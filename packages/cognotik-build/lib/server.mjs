/**
 * Hosted Realtime Web UI & Control Plane (`cbuild serve`).
 * Zero-dependency `node:http` + Server-Sent Events (SSE) server.
 */

import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { discoverWorkspace, serializeWorkspace } from './discover.mjs';
import { createPlan, VALID_TASKS } from './planner.mjs';
import { BuildScheduler } from './scheduler.mjs';
import { RunLogStore, listHistoricalRuns } from './logs.mjs';
import { renderHtmlReport } from './reporter-html.mjs';
import { buildFailureHandoff } from './failure-report.mjs';
import { fileExists, getGitInfo, makeRunId } from './utils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UI_HTML_PATH = path.join(__dirname, 'ui', 'index.html');

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
      if (raw.length > 2_000_000) {
        reject(new Error('Request body too large'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

export async function startServer(rootDir, options = {}) {
  const host = options.host || '127.0.0.1';
  const port = options.port ?? 4173;
  const runsBaseDir = options.logDir
    ? path.resolve(options.logDir)
    : path.join(rootDir, 'logs', 'runs');
  const token = crypto.randomBytes(16).toString('hex');
  const activeRuns = new Map(); // runId -> { scheduler, logStore, sseClients: Set<res> }

  let cachedWs = await discoverWorkspace(rootDir, { recurse: true, includeGitStatus: true });

  const broadcast = (runEntry, event, data) => {
    const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of runEntry.sseClients) {
      try {
        client.write(payload);
      } catch {
        runEntry.sseClients.delete(client);
      }
    }
  };

  const launchRun = async (body = {}) => {
    const tasks = Array.isArray(body.tasks) && body.tasks.length ? body.tasks : ['build'];
    const planOpts = {
      only: Array.isArray(body.only) ? body.only : [],
      skip: Array.isArray(body.skip) ? body.skip : [],
      changed: Boolean(body.changed),
      dryRun: Boolean(body.dryRun),
      noPush: Boolean(body.noPush),
      skipBuild: Boolean(body.skipBuild),
      skipMainVideo: Boolean(body.skipMainVideo),
      mainVideoOnly: Boolean(body.mainVideoOnly),
      check: Boolean(body.check),
    };
    const recurse = body.noRecurse ? false : true;
    const ws = await discoverWorkspace(rootDir, { recurse, includeGitStatus: true });
    cachedWs = ws;

    let planned;
    if (Array.isArray(body.retryTaskIds) && body.retryTaskIds.length) {
      const fullPlan = createPlan(ws, tasks, planOpts);
      const keep = new Set(body.retryTaskIds);
      planned = fullPlan
        .filter((t) => keep.has(t.id))
        .map((t) => ({ ...t, dependsOn: t.dependsOn.filter((d) => keep.has(d)) }));
    } else {
      planned = createPlan(ws, tasks, planOpts);
    }

    const runId = makeRunId(tasks);
    const logStore = new RunLogStore(rootDir, runId, { logDir: options.logDir });
    const git = getGitInfo(rootDir);
    const scheduler = new BuildScheduler(planned, logStore, {
      dryRun: Boolean(body.dryRun),
      failFast: Boolean(body.failFast),
      requestedTasks: tasks,
      rootDir,
      gitSha: git.sha,
      pools: body.pools || {},
    });

    const entry = { scheduler, logStore, sseClients: new Set() };
    activeRuns.set(runId, entry);

    scheduler.on('task:update', ({ task, pools }) => {
      const snapNow = scheduler.snapshot();
      broadcast(entry, 'task:update', {
        taskId: task.id,
        status: task.status,
        durationMs: task.durationMs,
        waitMs: task.waitMs,
        exitCode: task.exitCode,
        blockedBy: task.blockedBy,
        startedAt: task.startedAt,
        finishedAt: task.finishedAt,
        pools,
        counts: snapNow.counts,
        runStatus: snapNow.status,
      });
    });

    scheduler.on('task:log', ({ taskId, stream, raw, plain }) => {
      broadcast(entry, 'task:log', { taskId, stream, raw, plain });
    });

    scheduler.on('run:paused', () => broadcast(entry, 'run:paused', { paused: true }));
    scheduler.on('run:resumed', () => broadcast(entry, 'run:resumed', { paused: false }));

    scheduler.on('run:complete', (snap) => {
      try {
        const html = renderHtmlReport(snap, logStore);
        snap.reportHtmlPath = logStore.writeHtmlReport(html);
        logStore.writeRunJson(snap);
      } catch {
        // Never allow report rendering error to block run:complete broadcast
      }
      broadcast(entry, 'run:complete', snap);
      for (const client of entry.sseClients) {
        try {
          client.end();
        } catch {}
      }
      entry.sseClients.clear();
    });

    // Fire asynchronously
    scheduler.run().catch(() => {});

    return { runId, snapshot: scheduler.snapshot() };
  };

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${host}:${port}`);
      const pathname = url.pathname;
      const method = req.method || 'GET';

      // Auth check for mutating API routes
      if (method === 'POST' && pathname.startsWith('/api/')) {
        const hdr = req.headers['x-cbuild-token'];
        if (hdr !== token) {
          return sendJson(res, 403, { error: 'Invalid or missing session token' });
        }
      }

      // Root SPA
      if (method === 'GET' && pathname === '/') {
        const html = fs
          .readFileSync(UI_HTML_PATH, 'utf8')
          .replace('__CBUILD_TOKEN__', token);
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
        return res.end(html);
      }

      // Graph & workspace introspection
      if (method === 'GET' && pathname === '/api/graph') {
        if (url.searchParams.get('refresh') === '1') {
          cachedWs = await discoverWorkspace(rootDir, { recurse: true, includeGitStatus: true });
        }
        return sendJson(res, 200, {
          validTasks: VALID_TASKS,
          workspace: serializeWorkspace(cachedWs),
        });
      }

      // Dry-run planner
      if (method === 'POST' && pathname === '/api/plan') {
        const body = await readBody(req);
        const tasks = Array.isArray(body.tasks) && body.tasks.length ? body.tasks : ['build'];
        const ws = await discoverWorkspace(rootDir, {
          recurse: !body.noRecurse,
          includeGitStatus: true,
        });
        cachedWs = ws;
        const plan = createPlan(ws, tasks, body);
        return sendJson(res, 200, {
          tasks: plan.map((t) => ({
            id: t.id,
            task: t.task,
            scope: t.scope,
            targetId: t.targetId,
            repoId: t.repoId,
            dependsOn: t.dependsOn,
            locks: t.locks,
            noopReason: t.noopReason,
            steps: t.steps.map((s) => s.shell || s.label || [s.cmd, ...(s.args || [])].join(' ')),
          })),
        });
      }

      // List runs
      if (method === 'GET' && pathname === '/api/runs') {
        const historical = listHistoricalRuns(rootDir, options.logDir);
        const active = [...activeRuns.values()].map((e) => {
          const s = e.scheduler.snapshot();
          return {
            runId: s.runId,
            startedAt: s.startedAt,
            finishedAt: s.finishedAt,
            durationMs: s.durationMs,
            status: s.status,
            requestedTasks: s.requestedTasks,
            counts: s.counts,
          };
        });
        const seen = new Set(active.map((a) => a.runId));
        const merged = [...active, ...historical.filter((h) => !seen.has(h.runId))];
        return sendJson(res, 200, { runs: merged });
      }

      // Start new run
      if (method === 'POST' && pathname === '/api/runs') {
        const body = await readBody(req);
        const result = await launchRun(body);
        return sendJson(res, 201, result);
      }

      // Run-specific routes: /api/runs/:id/...
      const runMatch = pathname.match(/^\/api\/runs\/([^/]+)(?:\/(.*))?$/);
      if (runMatch) {
        const runId = decodeURIComponent(runMatch[1]);
        const sub = runMatch[2] || '';
        const entry = activeRuns.get(runId);

        if (method === 'GET' && sub === '') {
          if (entry) return sendJson(res, 200, entry.scheduler.snapshot());
          const p = path.join(runsBaseDir, runId, 'run.json');
          if (fileExists(p)) return sendJson(res, 200, JSON.parse(fs.readFileSync(p, 'utf8')));
          return sendJson(res, 404, { error: 'Run not found' });
        }

        if (method === 'GET' && sub === 'stream') {
          res.writeHead(200, {
            'Content-Type': 'text/event-stream; charset=utf-8',
            'Cache-Control': 'no-cache',
            Connection: 'keep-alive',
          });
          if (entry) {
            const snapNow = entry.scheduler.snapshot();
            res.write(`event: snapshot\ndata: ${JSON.stringify(snapNow)}\n\n`);
            if (snapNow.status === 'passed' || snapNow.status === 'failed') {
              res.write(`event: run:complete\ndata: ${JSON.stringify(snapNow)}\n\n`);
              res.end();
            } else {
              entry.sseClients.add(res);
              req.on('close', () => entry.sseClients.delete(res));
            }
          } else {
            const p = path.join(runsBaseDir, runId, 'run.json');
            if (fileExists(p)) {
              res.write(`event: snapshot\ndata: ${fs.readFileSync(p, 'utf8')}\n\n`);
            }
            res.end();
          }
          return;
        }

        if (method === 'GET' && sub === 'failure-handoff') {
          const tailLines = Number.parseInt(url.searchParams.get('tailLines') || '25', 10) || 25;
          let snap = entry ? entry.scheduler.snapshot() : null;
          if (!snap) {
            const p = path.join(runsBaseDir, runId, 'run.json');
            if (fileExists(p)) snap = JSON.parse(fs.readFileSync(p, 'utf8'));
          }
          if (!snap) return sendJson(res, 404, { error: 'Run not found' });
          const store = entry ? entry.logStore : new RunLogStore(rootDir, runId, { logDir: options.logDir });
          const markdown = buildFailureHandoff(snap, store, { tailLines });
          if (!entry) store.close();
          return sendJson(res, 200, {
            runId,
            failedCount: snap.counts?.failed || 0,
            blockedCount: snap.counts?.blocked || 0,
            markdown,
          });
        }

        if (method === 'GET' && sub === 'report') {
          const p = entry ? entry.logStore.reportHtmlPath : path.join(runsBaseDir, runId, 'report.html');
          if (!fileExists(p)) return sendJson(res, 404, { error: 'Report not generated yet' });
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
          return res.end(fs.readFileSync(p, 'utf8'));
        }

        const taskLogMatch = sub.match(/^tasks\/(.+)\/log$/);
        if (method === 'GET' && taskLogMatch) {
          const taskId = decodeURIComponent(taskLogMatch[1]);
          const store = entry ? entry.logStore : new RunLogStore(rootDir, runId, { logDir: options.logDir });
          const raw = store.readTaskLog(taskId, { plain: false });
          if (!entry) store.close();
          return sendJson(res, 200, { taskId, log: raw });
        }

        const taskCancelMatch = sub.match(/^tasks\/(.+)\/cancel$/);
        if (method === 'POST' && taskCancelMatch) {
          if (!entry) return sendJson(res, 404, { error: 'Run not active' });
          const ok = entry.scheduler.cancelTask(decodeURIComponent(taskCancelMatch[1]));
          return sendJson(res, 200, { ok });
        }

        if (method === 'POST' && sub === 'pause') {
          if (!entry) return sendJson(res, 404, { error: 'Run not active' });
          entry.scheduler.pause();
          return sendJson(res, 200, { paused: true });
        }

        if (method === 'POST' && sub === 'resume') {
          if (!entry) return sendJson(res, 404, { error: 'Run not active' });
          entry.scheduler.resume();
          return sendJson(res, 200, { paused: false });
        }

        if (method === 'POST' && sub === 'cancel') {
          if (!entry) return sendJson(res, 404, { error: 'Run not active' });
          entry.scheduler.cancelRun();
          return sendJson(res, 200, { cancelled: true });
        }

        if (method === 'POST' && sub === 'retry') {
          let prevSnap = entry ? entry.scheduler.snapshot() : null;
          if (!prevSnap) {
            const p = path.join(runsBaseDir, runId, 'run.json');
            if (fileExists(p)) prevSnap = JSON.parse(fs.readFileSync(p, 'utf8'));
          }
          if (!prevSnap) return sendJson(res, 404, { error: 'Run not found' });
          const retryIds = prevSnap.tasks
            .filter((t) => t.status === 'failed' || t.status === 'blocked' || t.status === 'cancelled')
            .map((t) => t.id);
          if (retryIds.length === 0) {
            return sendJson(res, 400, { error: 'No failed or blocked tasks to retry' });
          }
          const result = await launchRun({
            tasks: prevSnap.requestedTasks,
            dryRun: prevSnap.dryRun,
            retryTaskIds: retryIds,
          });
          return sendJson(res, 201, result);
        }
      }

      // Linked reports
      if (method === 'GET' && pathname === '/api/reports/site-map') {
        const p = path.join(rootDir, 'reports', 'site-map.html');
        if (!fileExists(p)) return sendJson(res, 404, { error: 'reports/site-map.html not found' });
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(p, 'utf8'));
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 500, { error: err?.message || 'Internal server error' });
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, host, () => resolve());
  });

  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : port;
  const url = `http://${host}:${actualPort}`;

  return {
    server,
    url,
    port: actualPort,
    token,
    close: () =>
      new Promise((resolve) => {
        for (const e of activeRuns.values()) {
          for (const c of e.sseClients) {
            try {
              c.end();
            } catch {}
          }
        }
        server.close(() => resolve());
      }),
  };
}
