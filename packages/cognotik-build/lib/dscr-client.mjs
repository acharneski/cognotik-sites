/**
 * Zero-dependency HTTP client for Deep Screen (`dscr`) daemon.
 * Supports authenticating via `DEEP_SCREEN_TOKEN` (agent Bearer) or
 * `<data_dir>/daemon.human.token` (`X-DSCR-Human-Token`).
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

export function defaultDscrDataDir() {
  if (process.env.DEEP_SCREEN_DATA_DIR?.trim()) {
    return process.env.DEEP_SCREEN_DATA_DIR.trim();
  }
  if (process.env.XDG_DATA_HOME?.trim()) {
    return path.join(process.env.XDG_DATA_HOME.trim(), 'deep-screen');
  }
  return path.join(os.homedir(), '.local', 'share', 'deep-screen');
}

export function readHumanTokenFile(dataDir = defaultDscrDataDir()) {
  try {
    const raw = fs.readFileSync(path.join(dataDir, 'daemon.human.token'), 'utf8').trim();
    return raw || null;
  } catch {
    return null;
  }
}

export function findDscrBinary(rootDir = process.cwd()) {
  if (process.env.DEEP_SCREEN_BIN && fs.existsSync(process.env.DEEP_SCREEN_BIN)) {
    return process.env.DEEP_SCREEN_BIN;
  }
  const candidates = [
    path.join(rootDir, 'Tools', 'tools', 'deep-screen', 'target', 'release', 'dscr'),
    path.join(rootDir, 'Tools', 'tools', 'deep-screen', 'target', 'debug', 'dscr'),
    path.join(os.homedir(), '.local', 'bin', 'dscr'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  const which = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['dscr'], {
    encoding: 'utf8',
  });
  if (which.status === 0 && which.stdout.trim()) {
    return which.stdout.trim().split(/\r?\n/)[0];
  }
  return null;
}

export class DscrClient {
  constructor(options = {}) {
    this.baseUrl = (options.url || process.env.DEEP_SCREEN_URL || 'http://127.0.0.1:7890').replace(/\/+$/, '');
    this.dataDir = options.dataDir || defaultDscrDataDir();
    this.agentToken = options.token || process.env.DEEP_SCREEN_TOKEN || null;
    this.humanToken = options.humanToken ?? readHumanTokenFile(this.dataDir);
    this.pluginId = options.pluginId || null;
  }

  _headers(extra = {}) {
    const h = { 'Content-Type': 'application/json', ...extra };
    if (this.agentToken) {
      h['Authorization'] = `Bearer ${this.agentToken}`;
    } else if (this.humanToken) {
      h['X-DSCR-Human-Token'] = this.humanToken;
    }
    if (this.pluginId) {
      h['X-DSCR-Plugin'] = this.pluginId;
    }
    return h;
  }

  async _json(method, endpoint, body) {
    const res = await fetch(`${this.baseUrl}${endpoint}`, {
      method,
      headers: this._headers(),
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed = null;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }
    if (!res.ok) {
      const msg = parsed?.error || `HTTP ${res.status} on ${method} ${endpoint}`;
      const err = new Error(msg);
      err.status = res.status;
      err.body = parsed;
      throw err;
    }
    return parsed;
  }

  async health() {
    try {
      const res = await fetch(`${this.baseUrl}/api/v1/health`, {
        headers: this._headers(),
        signal: AbortSignal.timeout(1500),
      });
      if (!res.ok) return null;
      return await res.json();
    } catch {
      return null;
    }
  }

  async submitOperation(req) {
    return this._json('POST', '/api/v1/operations', req);
  }

  async submitGraphBulk(req) {
    return this._json('POST', '/api/v1/graphs/submit', req);
  }

  async getOperation(opId) {
    return this._json('GET', `/api/v1/operations/${encodeURIComponent(opId)}`);
  }

  async getGraph(graphId) {
    return this._json('GET', `/api/v1/graphs/${encodeURIComponent(graphId)}`);
  }

  async cancelOperation(opId) {
    return this._json('DELETE', `/api/v1/operations/${encodeURIComponent(opId)}`);
  }

  async readLogs(execId, stream = 'stdout', offset = 0, limit = 65536) {
    const qs = new URLSearchParams({
      stream,
      offset: String(offset),
      limit: String(limit),
    });
    return this._json('GET', `/api/v1/executions/${encodeURIComponent(execId)}/logs?${qs}`);
  }

  /**
   * Execute a single OS command step via Deep Screen, streaming stdout/stderr incrementally
   * and respecting AbortSignal cancellation.
   */
  async runCommandStep({
    command,
    cwd,
    workspace,
    env = {},
    timeoutMs,
    locks = [],
    allocatePortEnvs = [],
    graphId,
    intent = {},
    signal,
    onChunk,
  }) {
    const submitRes = await this.submitOperation({
      command,
      cwd,
      workspace: workspace || cwd,
      env_overrides: env,
      interactive: false,
      timeout_ms: timeoutMs ?? null,
      max_retries: 0,
      locks,
      allocate_port_envs: allocatePortEnvs,
      graph_id: graphId || null,
      intent: {
        summary: intent.summary || command.join(' '),
        tags: intent.tags || ['cbuild'],
      },
    });

    const opId = submitRes?.operation?.id;
    if (!opId) {
      throw new Error('Deep Screen did not return an operation id');
    }

    let cancelled = false;
    const onAbort = () => {
      cancelled = true;
      this.cancelOperation(opId).catch(() => {});
    };
    if (signal) {
      if (signal.aborted) onAbort();
      else signal.addEventListener('abort', onAbort, { once: true });
    }

    let stdoutOffset = 0;
    let stderrOffset = 0;
    let lastExecId = null;

    const drainLogs = async (execId) => {
      if (!execId) return;
      for (const [stream, getOff, setOff] of [
        ['stdout', () => stdoutOffset, (v) => (stdoutOffset = v)],
        ['stderr', () => stderrOffset, (v) => (stderrOffset = v)],
      ]) {
        try {
          const chunk = await this.readLogs(execId, stream, getOff(), 65536);
          if (chunk?.text) {
            onChunk?.(stream, chunk.text);
          }
          if (typeof chunk?.next_offset === 'number' && chunk.next_offset > getOff()) {
            setOff(chunk.next_offset);
          }
        } catch {
          // Log file may not be created yet while Starting
        }
      }
    };

    try {
      while (true) {
        const snap = await this.getOperation(opId);
        const op = snap?.operation;
        const execs = snap?.executions || [];
        const latestExec = execs[execs.length - 1] || null;
        if (latestExec) {
          lastExecId = latestExec.id;
          await drainLogs(lastExecId);
        }

        const state = op?.state;
        if (state === 'succeeded' || state === 'failed' || state === 'cancelled' || state === 'denied') {
          if (lastExecId) await drainLogs(lastExecId);
          const ok = state === 'succeeded';
          const code = latestExec?.exit_code ?? (ok ? 0 : state === 'cancelled' ? 130 : 1);
          const sig = latestExec?.exit_signal || (cancelled ? 'ABORTED' : null);
          if (state === 'denied') {
            onChunk?.('stderr', `[dscr] Operation ${opId} denied by policy.\n`);
          }
          return { ok, code, signal: sig, opId, execId: lastExecId };
        }

        await new Promise((r) => setTimeout(r, 120));
      }
    } finally {
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }
}

/**
 * Compile a `cbuild` planned TaskInstance[] array into a Deep Screen `BulkSubmitGraphRequest`.
 */
export function compilePlanToBulkGraph(planned, { graphId, workspace, dryRun = false } = {}) {
  const nodes = [];
  const edges = [];
  const taskEndClientId = new Map();
  const taskStartClientId = new Map();

  for (const t of planned) {
    if (t.noopReason || !t.steps || t.steps.length === 0) continue;
    const stepIds = [];
    for (let i = 0; i < t.steps.length; i++) {
      const step = t.steps[i];
      const clientId = t.steps.length === 1 ? t.id : `${t.id}#${i + 1}`;
      stepIds.push(clientId);
      const command = dryRun
        ? ['echo', `[dry-run] (cd ${step.cwd || t.cwd} && ${step.shell || [step.cmd, ...(step.args || [])].join(' ')})`]
        : step.shell
          ? ['bash', '-lc', step.shell]
          : [step.cmd, ...(step.args || [])];
      const allocatePortEnvs = (t.locks || []).includes('pool:browser')
        ? ['COGNOTIK_DEMO_PORT', 'PORT']
        : [];
      nodes.push({
        client_id: clientId,
        operation: {
          command,
          cwd: step.cwd || t.cwd,
          workspace: workspace || t.cwd,
          env_overrides: { AWS_PAGER: '', ...(t.env || {}), ...(step.env || {}) },
          interactive: false,
          timeout_ms: step.timeoutMs ?? (t.task === 'demo' || t.task === 'crawl' ? 1_800_000 : 600_000),
          max_retries: 0,
          locks: t.locks || ['pool:cpu'],
          allocate_port_envs: allocatePortEnvs,
          intent: {
            summary: `${t.id}: ${step.label || command.join(' ')}`,
            tags: ['cbuild', `task:${t.task}`, `repo:${t.repoId || t.targetId}`, `target:${t.id}`],
          },
        },
      });
      if (i > 0) {
        edges.push({
          from_client_id: stepIds[i - 1],
          to_client_id: clientId,
          condition: 'on_success',
        });
      }
    }
    taskStartClientId.set(t.id, stepIds[0]);
    taskEndClientId.set(t.id, stepIds[stepIds.length - 1]);
  }

  for (const t of planned) {
    const toId = taskStartClientId.get(t.id);
    if (!toId) continue;
    for (const dep of t.dependsOn || []) {
      const fromId = taskEndClientId.get(dep);
      if (fromId) {
        edges.push({
          from_client_id: fromId,
          to_client_id: toId,
          condition: 'on_success',
        });
      }
    }
  }

  return {
    graph_id: graphId || null,
    workspace: workspace || process.cwd(),
    nodes,
    edges,
  };
}
