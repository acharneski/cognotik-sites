/**
 * Lock-aware parallel DAG scheduler.
 *
 * Enforces:
 *   - Topological dependency order (`dependsOn`)
 *   - Typed resource pools (cpu, cargo, pkg-install, browser, aws, llm)
 *   - Exclusive mutexes (repo:<id>, bucket:<name>, global)
 *   - Ephemeral port allocation for `pool:browser` tasks
 *   - Fail-at-end by default with downstream `blocked` propagation
 *   - Optional `--fail-fast`, live pause/resume, and per-task / full-run cancellation
 */

import os from 'node:os';
import { EventEmitter } from 'node:events';
import { runTaskSteps } from './runner.mjs';
import { buildFailureHandoff } from './failure-report.mjs';

export function defaultPoolLimits(overrides = {}) {
  const cpus = os.cpus().length || 4;
  const totalMemGb = os.totalmem() / 1024 ** 3;
  const pos = (v, fallback) => {
    const n = Number(v);
    return Number.isFinite(n) && n >= 1 ? Math.floor(n) : fallback;
  };
  return {
    cpu: pos(overrides.cpu, Math.max(1, Math.min(cpus - 1, 6))),
    cargo: pos(overrides.cargo, 1),
    'pkg-install': pos(overrides['pkg-install'], 3),
    browser: pos(overrides.browser, totalMemGb < 16 ? 1 : 2),
    aws: pos(overrides.aws, 4),
    llm: pos(overrides.llm, 2),
  };
}

class LockManager {
  constructor(poolLimits) {
    this.limits = { ...poolLimits };
    this.activePools = new Map();
    this.activeMutexes = new Set();
    this.allocatedPorts = new Set();
    this.nextPort = 18100;
  }

  canAcquire(locks) {
    for (const lock of locks) {
      if (lock.startsWith('pool:')) {
        const name = lock.slice(5);
        const limit = this.limits[name] ?? 1;
        const cur = this.activePools.get(name) || 0;
        if (cur >= limit) return false;
      } else if (lock.startsWith('mutex:')) {
        if (this.activeMutexes.has(lock)) return false;
      }
    }
    return true;
  }

  acquire(locks) {
    let port = null;
    for (const lock of locks) {
      if (lock.startsWith('pool:')) {
        const name = lock.slice(5);
        this.activePools.set(name, (this.activePools.get(name) || 0) + 1);
        if (name === 'browser') {
          port = this._allocPort();
        }
      } else if (lock.startsWith('mutex:')) {
        this.activeMutexes.add(lock);
      }
    }
    return { port };
  }

  release(locks, lease) {
    for (const lock of locks) {
      if (lock.startsWith('pool:')) {
        const name = lock.slice(5);
        const cur = this.activePools.get(name) || 0;
        if (cur <= 1) this.activePools.delete(name);
        else this.activePools.set(name, cur - 1);
      } else if (lock.startsWith('mutex:')) {
        this.activeMutexes.delete(lock);
      }
    }
    if (lease?.port) {
      this.allocatedPorts.delete(lease.port);
    }
  }

  _allocPort() {
    while (this.allocatedPorts.has(this.nextPort)) {
      this.nextPort++;
      if (this.nextPort > 19999) this.nextPort = 18100;
    }
    const p = this.nextPort++;
    this.allocatedPorts.add(p);
    return p;
  }

  metrics() {
    const pools = {};
    for (const [name, limit] of Object.entries(this.limits)) {
      pools[name] = {
        active: this.activePools.get(name) || 0,
        limit,
      };
    }
    return {
      pools,
      mutexCount: this.activeMutexes.size,
    };
  }
}

export class BuildScheduler extends EventEmitter {
  constructor(tasks, logStore, options = {}) {
    super();
    this.logStore = logStore;
    this.options = {
      dryRun: Boolean(options.dryRun),
      failFast: Boolean(options.failFast),
      requestedTasks: options.requestedTasks || [],
      cliArgs: options.cliArgs || [],
      rootDir: options.rootDir || process.cwd(),
      gitSha: options.gitSha || '',
      dscrClient: options.dscrClient || null,
      dscrGraphId: options.dscrGraphId || null,
    };
    this.locks = new LockManager(defaultPoolLimits(options.pools));
    this.paused = false;
    this.cancelled = false;
    this.runAbort = new AbortController();
    this.taskAborts = new Map();

    // Build internal state map
    this.states = new Map();
    this.dependents = new Map();
    for (const t of tasks) {
      this.states.set(t.id, {
        ...t,
        status: 'queued', // queued | running | passed | failed | blocked | skipped | cancelled
        queuedAt: Date.now(),
        startedAt: null,
        finishedAt: null,
        waitMs: 0,
        durationMs: 0,
        exitCode: null,
        signal: null,
        failedStep: null,
        blockedBy: null,
        lane: null,
      });
      this.dependents.set(t.id, []);
    }
    for (const t of tasks) {
      for (const dep of t.dependsOn || []) {
        if (this.dependents.has(dep)) {
          this.dependents.get(dep).push(t.id);
        }
      }
    }

    this._activeCount = 0;
    this._lanePool = [];
    this._nextLane = 0;
    this._resolveRun = null;
  }

  pause() {
    if (this.paused) return;
    this.paused = true;
    this.logStore.recordEvent('run:paused');
    this.emit('run:paused');
  }

  resume() {
    if (!this.paused) return;
    this.paused = false;
    this.logStore.recordEvent('run:resumed');
    this.emit('run:resumed');
    this._pump();
  }

  cancelTask(taskId) {
    const st = this.states.get(taskId);
    if (!st) return false;
    if (st.status === 'running') {
      this.taskAborts.get(taskId)?.abort();
      return true;
    }
    if (st.status === 'queued') {
      st.status = 'cancelled';
      st.finishedAt = Date.now();
      this._emitTaskUpdate(st);
      this._propagateBlocked(taskId);
      this._checkDone();
      return true;
    }
    return false;
  }

  cancelRun() {
    if (this.cancelled) return;
    this.cancelled = true;
    this.runAbort.abort();
    for (const ac of this.taskAborts.values()) {
      ac.abort();
    }
    for (const st of this.states.values()) {
      if (st.status === 'queued') {
        st.status = 'cancelled';
        st.finishedAt = Date.now();
        this._emitTaskUpdate(st);
      }
    }
    this.logStore.recordEvent('run:cancelled');
    this.emit('run:cancelled');
    this._checkDone();
  }

  snapshot() {
    const tasks = [...this.states.values()].map((s) => ({
      id: s.id,
      task: s.task,
      scope: s.scope,
      targetId: s.targetId,
      repoId: s.repoId,
      cwd: s.cwd,
      ecosystems: s.ecosystems || [],
      dependsOn: s.dependsOn || [],
      locks: s.locks || [],
      steps: s.steps.map((st) => ({ label: st.label, cmd: st.shell || [st.cmd, ...(st.args || [])].join(' ') })),
      status: s.status,
      noopReason: s.noopReason || null,
      queuedAt: s.queuedAt,
      startedAt: s.startedAt,
      finishedAt: s.finishedAt,
      waitMs: s.waitMs,
      durationMs: s.durationMs,
      exitCode: s.exitCode,
      signal: s.signal,
      failedStep: s.failedStep,
      blockedBy: s.blockedBy,
      lane: s.lane,
    }));

    const counts = {
      total: tasks.length,
      queued: 0,
      running: 0,
      passed: 0,
      failed: 0,
      blocked: 0,
      skipped: 0,
      cancelled: 0,
    };
    let sumTaskMs = 0;
    for (const t of tasks) {
      counts[t.status] = (counts[t.status] || 0) + 1;
      sumTaskMs += t.durationMs || 0;
    }

    const now = Date.now();
    const durationMs = this._startedAt ? (this._finishedAt || now) - this._startedAt : 0;

    return {
      runId: this.logStore.runId,
      rootDir: this.options.rootDir,
      gitSha: this.options.gitSha,
      requestedTasks: this.options.requestedTasks,
      cliArgs: this.options.cliArgs,
      dryRun: this.options.dryRun,
      failFast: this.options.failFast,
      paused: this.paused,
      startedAt: this._startedAt ? new Date(this._startedAt).toISOString() : null,
      finishedAt: this._finishedAt ? new Date(this._finishedAt).toISOString() : null,
      durationMs,
      sumTaskMs,
      speedup: durationMs > 0 && sumTaskMs > 0 ? Number((sumTaskMs / durationMs).toFixed(2)) : 1,
      status: this._finishedAt
        ? counts.failed > 0 || counts.cancelled > 0
          ? 'failed'
          : 'passed'
        : this.paused
          ? 'paused'
          : 'running',
      counts,
      pools: this.locks.metrics(),
      criticalPath: this._computeCriticalPath(),
      tasks,
    };
  }

  run() {
    this._startedAt = Date.now();
    this.logStore.recordEvent('run:start', {
      runId: this.logStore.runId,
      taskCount: this.states.size,
      requestedTasks: this.options.requestedTasks,
    });
    this.emit('run:start', this.snapshot());

    return new Promise((resolve) => {
      this._resolveRun = resolve;
      // Immediately mark no-op tasks as skipped
      for (const st of this.states.values()) {
        if (st.noopReason) {
          st.status = 'skipped';
          st.startedAt = Date.now();
          st.finishedAt = st.startedAt;
          this._emitTaskUpdate(st);
        }
      }
      this._pump();
      this._checkDone();
    });
  }

  _allocLane() {
    if (this._lanePool.length > 0) {
      this._lanePool.sort((a, b) => a - b);
      return this._lanePool.shift();
    }
    return this._nextLane++;
  }

  _releaseLane(lane) {
    if (lane != null) this._lanePool.push(lane);
  }

  _depsSatisfied(st) {
    for (const depId of st.dependsOn || []) {
      const dep = this.states.get(depId);
      if (!dep) continue;
      if (dep.status !== 'passed' && dep.status !== 'skipped') {
        return false;
      }
    }
    return true;
  }

  _propagateBlocked(failedId) {
    const queue = [...(this.dependents.get(failedId) || [])];
    while (queue.length > 0) {
      const id = queue.shift();
      const st = this.states.get(id);
      if (!st || st.status !== 'queued') continue;
      st.status = 'blocked';
      st.blockedBy = failedId;
      st.finishedAt = Date.now();
      this._emitTaskUpdate(st);
      for (const next of this.dependents.get(id) || []) {
        queue.push(next);
      }
    }
  }

  _emitTaskUpdate(st) {
    const payload = {
      taskId: st.id,
      status: st.status,
      exitCode: st.exitCode,
      durationMs: st.durationMs,
      waitMs: st.waitMs,
      blockedBy: st.blockedBy,
      noopReason: st.noopReason,
      lane: st.lane,
      startedAt: st.startedAt,
      finishedAt: st.finishedAt,
    };
    this.logStore.recordEvent('task:update', payload);
    this.emit('task:update', { task: st, pools: this.locks.metrics() });
  }

  _pump() {
    if (this.paused || this.cancelled) return;

    // Schedule ready tasks; prioritize deeper/more-blocking tasks first
    const ready = [];
    for (const st of this.states.values()) {
      if (st.status !== 'queued') continue;
      if (!this._depsSatisfied(st)) continue;
      ready.push(st);
    }

    ready.sort((a, b) => {
      const depDiff = (this.dependents.get(b.id)?.length || 0) - (this.dependents.get(a.id)?.length || 0);
      if (depDiff !== 0) return depDiff;
      return a.id.localeCompare(b.id);
    });

    for (const st of ready) {
      const locks = st.locks || ['pool:cpu'];
      if (!this.locks.canAcquire(locks)) continue;
      const lease = this.locks.acquire(locks);
      this._startTask(st, locks, lease);
    }
  }

  async _startTask(st, locks, lease) {
    this._activeCount++;
    st.status = 'running';
    st.startedAt = Date.now();
    st.waitMs = st.startedAt - st.queuedAt;
    st.lane = this._allocLane();

    const ac = new AbortController();
    this.taskAborts.set(st.id, ac);
    this._emitTaskUpdate(st);

    const extraEnv = lease?.port ? { COGNOTIK_DEMO_PORT: String(lease.port), PORT: String(lease.port) } : {};

    let result;
    try {
      result = await runTaskSteps(st, {
        dryRun: this.options.dryRun,
        signal: ac.signal,
        logStore: this.logStore,
        extraEnv,
        dscrClient: this.options.dscrClient,
        dscrGraphId: this.options.dscrGraphId || `cbuild_${this.logStore.runId}`,
        rootDir: this.options.rootDir,
        onChunk: (taskId, stream, raw, plain) => {
          this.emit('task:log', { taskId, stream, raw, plain });
        },
      });
    } catch (err) {
      const msg = `\n[cbuild] Unexpected runner error: ${err?.stack || err?.message}\n`;
      this.logStore.appendTaskLog(st.id, 'stderr', msg);
      result = { ok: false, exitCode: 1, signal: null, failedStep: 'internal' };
    } finally {
      this.logStore.closeTaskLog(st.id);
      this.taskAborts.delete(st.id);
      this.locks.release(locks, lease);
      this._releaseLane(st.lane);
      this._activeCount--;
    }

    st.finishedAt = Date.now();
    st.durationMs = st.finishedAt - st.startedAt;
    st.exitCode = result.exitCode;
    st.signal = result.signal;
    st.failedStep = result.failedStep;

    if (ac.signal.aborted) {
      st.status = 'cancelled';
    } else if (result.ok) {
      st.status = 'passed';
    } else {
      st.status = 'failed';
    }

    this._emitTaskUpdate(st);

    if (st.status === 'failed' || st.status === 'cancelled') {
      this._propagateBlocked(st.id);
      if (this.options.failFast && !this.cancelled) {
        this.cancelRun();
        return;
      }
    }

    this._pump();
    this._checkDone();
  }

  _computeCriticalPath() {
    const memo = new Map();
    const visit = (id) => {
      if (memo.has(id)) return memo.get(id);
      const st = this.states.get(id);
      if (!st) return { ms: 0, path: [] };
      let best = { ms: 0, path: [] };
      for (const depId of st.dependsOn || []) {
        const sub = visit(depId);
        if (sub.ms > best.ms) best = sub;
      }
      const res = { ms: best.ms + (st.durationMs || 0), path: [...best.path, id] };
      memo.set(id, res);
      return res;
    };
    let overall = { ms: 0, path: [] };
    for (const id of this.states.keys()) {
      const cur = visit(id);
      if (cur.ms > overall.ms) overall = cur;
    }
    return overall;
  }

  _checkDone() {
    if (this._activeCount > 0) return;
    if (this.paused && !this.cancelled) return;

    // Try pumping once more in case a lock just freed
    if (!this.cancelled) {
      this._pump();
      if (this._activeCount > 0) return;
    }

    // No tasks are running and nothing else can be scheduled -> resolve any remaining queued tasks
    for (const st of this.states.values()) {
      if (st.status === 'queued') {
        const failedDep = (st.dependsOn || []).find((d) => {
          const ds = this.states.get(d);
          return ds && (ds.status === 'failed' || ds.status === 'blocked' || ds.status === 'cancelled');
        });
        st.status = 'blocked';
        st.blockedBy = failedDep || 'unschedulable';
        st.finishedAt = Date.now();
        this._emitTaskUpdate(st);
      }
    }
    if (this._finishedAt) return;
    this._finishedAt = Date.now();
    const snap = this.snapshot();
    const failedTasks = snap.tasks.filter((t) => t.status === 'failed');
    const failedLogPath = this.logStore.writeFailedLog(failedTasks);
    snap.failedLogPath = failedLogPath;
    if (failedTasks.length > 0) {
      snap.failureHandoffPath = this.logStore.writeFailureHandoff(buildFailureHandoff(snap, this.logStore));
    }
    this.logStore.writeRunJson(snap);
    this.logStore.recordEvent('run:complete', { status: snap.status, counts: snap.counts, durationMs: snap.durationMs });
    this.logStore.close();
    this.logStore.pruneOldRuns();
    this.emit('run:complete', snap);
    this._resolveRun?.(snap);
  }
}
