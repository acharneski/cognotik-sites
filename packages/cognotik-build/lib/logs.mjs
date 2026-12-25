/**
 * Run directory & log storage manager:
 *   logs/runs/<run-id>/
 *     run.json         — Full metadata, DAG, lock metrics, task outcomes
 *     events.ndjson    — Append-only structured event log
 *     tasks/<id>.log   — Raw combined stdout/stderr (with ANSI, secrets redacted)
 *     tasks/<id>.txt   — Plain text (ANSI stripped)
 *     failed.log       — Consolidated full logs of failed tasks
 *     report.html      — Self-contained interactive HTML report
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileExists, redactSecrets, safeFileName, stripAnsi } from './utils.mjs';

export class RunLogStore {
  constructor(rootDir, runId, options = {}) {
    this.rootDir = rootDir;
    this.runId = runId;
    this.runsBaseDir = options.logDir
      ? path.resolve(options.logDir)
      : path.join(rootDir, 'logs', 'runs');
    this.runDir = path.join(this.runsBaseDir, runId);
    this.tasksDir = path.join(this.runDir, 'tasks');
    this.eventsPath = path.join(this.runDir, 'events.ndjson');
    this.runJsonPath = path.join(this.runDir, 'run.json');
    this.failedLogPath = path.join(this.runDir, 'failed.log');
    this.failureHandoffPath = path.join(this.runDir, 'failure-handoff.md');
    this.reportHtmlPath = path.join(this.runDir, 'report.html');
    this.latestReportPath = path.join(rootDir, 'reports', 'build-latest.html');
    this.keepRuns = options.keepRuns ?? 15;
    this.keepLogs = Boolean(options.keepLogs);
    this._streams = new Map();
    this._seq = 0;

    fs.mkdirSync(this.tasksDir, { recursive: true });
    this._eventsFd = fs.openSync(this.eventsPath, 'a');
  }

  taskLogPaths(taskId) {
    const base = safeFileName(taskId);
    return {
      raw: path.join(this.tasksDir, `${base}.log`),
      plain: path.join(this.tasksDir, `${base}.txt`),
    };
  }

  recordEvent(type, payload = {}) {
    const evt = {
      seq: ++this._seq,
      ts: new Date().toISOString(),
      type,
      ...payload,
    };
    try {
      fs.writeSync(this._eventsFd, JSON.stringify(evt) + '\n');
    } catch {
      // ignore if closed
    }
    return evt;
  }

  appendTaskLog(taskId, streamName, chunk) {
    const redacted = redactSecrets(chunk);
    const plain = stripAnsi(redacted);
    const paths = this.taskLogPaths(taskId);

    let pair = this._streams.get(taskId);
    if (!pair) {
      pair = {
        rawFd: fs.openSync(paths.raw, 'a'),
        plainFd: fs.openSync(paths.plain, 'a'),
      };
      this._streams.set(taskId, pair);
    }
    fs.writeSync(pair.rawFd, redacted);
    fs.writeSync(pair.plainFd, plain);
    return { redacted, plain };
  }

  closeTaskLog(taskId) {
    const pair = this._streams.get(taskId);
    if (!pair) return;
    try {
      fs.closeSync(pair.rawFd);
    } catch {}
    try {
      fs.closeSync(pair.plainFd);
    } catch {}
    this._streams.delete(taskId);
  }

  readTaskLog(taskId, { plain = false } = {}) {
    const paths = this.taskLogPaths(taskId);
    const target = plain ? paths.plain : paths.raw;
    if (!fileExists(target)) return '';
    return fs.readFileSync(target, 'utf8');
  }

  readTaskLogTail(taskId, lines = 30) {
    const txt = this.readTaskLog(taskId, { plain: true });
    if (!txt) return '';
    const arr = txt.split(/\r?\n/);
    if (arr.length && arr[arr.length - 1] === '') arr.pop();
    return arr.slice(-lines).join('\n');
  }

  writeRunJson(summary) {
    fs.writeFileSync(this.runJsonPath, JSON.stringify(summary, null, 2) + '\n', 'utf8');
  }

  writeFailedLog(failedTasks) {
    if (!failedTasks || failedTasks.length === 0) return null;
    const chunks = [];
    for (const t of failedTasks) {
      const log = this.readTaskLog(t.id, { plain: true });
      chunks.push(
        '========================================================================\n' +
          `FAILED: ${t.id} (exit ${t.exitCode}, ${t.durationMs}ms)\n` +
          `CWD:    ${t.cwd}\n` +
          `LOG:    ${this.taskLogPaths(t.id).plain}\n` +
          '========================================================================\n' +
          log +
          '\n'
      );
    }
    fs.writeFileSync(this.failedLogPath, chunks.join('\n'), 'utf8');
    return this.failedLogPath;
  }

  writeFailureHandoff(markdown) {
    if (!markdown) return null;
    fs.writeFileSync(this.failureHandoffPath, markdown, 'utf8');
    return this.failureHandoffPath;
  }

  writeHtmlReport(html) {
    fs.writeFileSync(this.reportHtmlPath, html, 'utf8');
    try {
      fs.mkdirSync(path.dirname(this.latestReportPath), { recursive: true });
      fs.writeFileSync(this.latestReportPath, html, 'utf8');
    } catch {
      // non-fatal if reports/ is unwritable
    }
    return this.reportHtmlPath;
  }

  close() {
    for (const id of [...this._streams.keys()]) {
      this.closeTaskLog(id);
    }
    if (this._eventsFd != null) {
      try {
        fs.closeSync(this._eventsFd);
      } catch {}
      this._eventsFd = null;
    }
  }

  pruneOldRuns() {
    if (this.keepLogs || !fileExists(this.runsBaseDir)) return;
    try {
      const entries = fs
        .readdirSync(this.runsBaseDir, { withFileTypes: true })
        .filter((e) => e.isDirectory())
        .map((e) => e.name)
        .sort()
        .reverse();

      const passedToPrune = [];
      let kept = 0;
      for (const name of entries) {
        if (name === this.runId) {
          kept++;
          continue;
        }
        const metaPath = path.join(this.runsBaseDir, name, 'run.json');
        let failed = false;
        try {
          const meta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
          failed = (meta.counts?.failed || 0) > 0;
        } catch {}
        if (failed) continue; // always keep failed runs unless manually cleared
        kept++;
        if (kept > this.keepRuns) {
          passedToPrune.push(path.join(this.runsBaseDir, name));
        }
      }
      for (const dir of passedToPrune) {
        fs.rmSync(dir, { recursive: true, force: true });
      }
    } catch {
      // ignore pruning errors
    }
  }
}

export function listHistoricalRuns(rootDir, logDir) {
  const base = logDir ? path.resolve(logDir) : path.join(rootDir, 'logs', 'runs');
  if (!fileExists(base)) return [];
  const entries = fs
    .readdirSync(base, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => e.name)
    .sort()
    .reverse();

  const runs = [];
  for (const id of entries) {
    const runJson = path.join(base, id, 'run.json');
    if (!fileExists(runJson)) continue;
    try {
      const data = JSON.parse(fs.readFileSync(runJson, 'utf8'));
      runs.push({
        runId: data.runId || id,
        startedAt: data.startedAt,
        finishedAt: data.finishedAt,
        durationMs: data.durationMs,
        status: data.status,
        requestedTasks: data.requestedTasks || [],
        counts: data.counts || {},
        reportPath: path.join(base, id, 'report.html'),
      });
    } catch {
      // skip corrupt run.json
    }
  }
  return runs;
}
