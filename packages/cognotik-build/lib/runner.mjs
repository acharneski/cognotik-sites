/**
 * Child process & in-process step runner with streaming logs, secret redaction,
 * timeout support, and AbortSignal cancellation.
 */

import { spawn } from 'node:child_process';
import { redactSecrets } from './utils.mjs';

export function formatStepCommand(step) {
  if (step.fn) return step.label || '(internal)';
  if (step.shell) return step.shell;
  return [step.cmd, ...(step.args || [])].join(' ');
}

export async function runStep(
  step,
  { cwd, env = {}, dryRun = false, signal, defaultTimeoutMs = 300_000, onChunk, dscrClient = null, dscrMeta = null }
) {
  const stepCwd = step.cwd || cwd;
  const cmdStr = formatStepCommand(step);
  const timeoutMs = step.timeoutMs ?? defaultTimeoutMs;

  if (dryRun) {
    onChunk?.('stdout', `[dry-run] (cd ${stepCwd} && ${cmdStr})\n`);
    return { ok: true, code: 0, signal: null };
  }

  if (signal?.aborted) {
    return { ok: false, code: 130, signal: 'ABORTED' };
  }

  // In-process JS function step (used for sync-ring, distribute, etc.)
  if (typeof step.fn === 'function') {
    const log = (msg) => onChunk?.('stdout', redactSecrets(String(msg).endsWith('\n') ? msg : `${msg}\n`));
    const errLog = (msg) => onChunk?.('stderr', redactSecrets(String(msg).endsWith('\n') ? msg : `${msg}\n`));
    try {
      const res = await step.fn({ cwd: stepCwd, env, dryRun, signal, log, errLog });
      const ok = res === undefined ? true : Boolean(res.ok ?? res);
      return { ok, code: ok ? 0 : (res?.code ?? 1), signal: null };
    } catch (err) {
      errLog(`ERROR: ${err?.stack || err?.message || err}`);
      return { ok: false, code: 1, signal: null };
    }
  }

  // Deep Screen execution backend: delegate OS process supervision to `dscr` daemon
  if (dscrClient) {
    const command = step.shell ? ['bash', '-lc', step.shell] : [step.cmd, ...(step.args || [])];
    const stepEnv = {
      AWS_PAGER: '',
      FORCE_COLOR: process.env.NO_COLOR ? '0' : '1',
      ...env,
      ...(step.env || {}),
    };
    return dscrClient.runCommandStep({
      command,
      cwd: stepCwd,
      workspace: dscrMeta?.workspace || stepCwd,
      env: stepEnv,
      timeoutMs,
      locks: dscrMeta?.locks || [],
      graphId: dscrMeta?.graphId || null,
      intent: {
        summary: dscrMeta?.summary || cmdStr,
        tags: dscrMeta?.tags || ['cbuild'],
      },
      signal,
      onChunk,
    });
  }

  return new Promise((resolve) => {
    const mergedEnv = {
      ...process.env,
      AWS_PAGER: '',
      FORCE_COLOR: process.env.NO_COLOR ? '0' : '1',
      ...env,
      ...(step.env || {}),
    };

    const spawnOpts = {
      cwd: stepCwd,
      env: mergedEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: process.platform !== 'win32',
    };

    const child = step.shell
      ? spawn('bash', ['-lc', step.shell], spawnOpts)
      : spawn(step.cmd, step.args || [], spawnOpts);

    let settled = false;
    let timer = null;

    const killTree = (sig = 'SIGTERM') => {
      try {
        if (child.pid && process.platform !== 'win32') {
          process.kill(-child.pid, sig);
        } else {
          child.kill(sig);
        }
      } catch {
        try {
          child.kill(sig);
        } catch {}
      }
    };

    const onAbort = () => {
      onChunk?.('stderr', '\n[cbuild] Task cancelled (sending SIGTERM)...\n');
      killTree('SIGTERM');
      setTimeout(() => {
        if (!settled) killTree('SIGKILL');
      }, 3000).unref();
    };

    if (signal) {
      if (signal.aborted) {
        onAbort();
      } else {
        signal.addEventListener('abort', onAbort, { once: true });
      }
    }

    if (timeoutMs && timeoutMs > 0) {
      timer = setTimeout(() => {
        onChunk?.('stderr', `\n[cbuild] Step timed out after ${Math.round(timeoutMs / 1000)}s\n`);
        killTree('SIGTERM');
        setTimeout(() => {
          if (!settled) killTree('SIGKILL');
        }, 3000).unref();
      }, timeoutMs);
      timer.unref();
    }

    child.stdout?.on('data', (buf) => onChunk?.('stdout', buf.toString('utf8')));
    child.stderr?.on('data', (buf) => onChunk?.('stderr', buf.toString('utf8')));

    const finish = (code, sig) => {
      if (settled) return;
      settled = true;
      if (timer) clearTimeout(timer);
      if (signal) signal.removeEventListener('abort', onAbort);
      const ok = code === 0 && !sig;
      resolve({ ok, code: code ?? (sig ? 130 : 1), signal: sig || null });
    };

    child.on('error', (err) => {
      onChunk?.('stderr', `[cbuild] Failed to spawn command: ${err.message}\n`);
      finish(127, null);
    });

    child.on('close', (code, sig) => {
      finish(code, sig);
    });
  });
}

export async function runTaskSteps(task, context) {
  const { dryRun, signal, logStore, onChunk, extraEnv, defaultTimeoutMs, dscrClient, dscrGraphId, rootDir } = context;

  for (let i = 0; i < task.steps.length; i++) {
    const step = task.steps[i];
    const header = `\n$ ${formatStepCommand(step)}\n`;
    const emitted = logStore.appendTaskLog(task.id, 'stdout', header);
    onChunk?.(task.id, 'stdout', emitted.redacted, emitted.plain);

    const taskDefaultTimeout =
      defaultTimeoutMs ?? (task.task === 'demo' || task.task === 'crawl' ? 1_800_000 : task.task === 'build' || task.task === 'install' ? 600_000 : 300_000);

    const res = await runStep(step, {
      cwd: task.cwd,
      env: { ...(task.env || {}), ...(extraEnv || {}) },
      dryRun,
      signal,
      defaultTimeoutMs: taskDefaultTimeout,
      dscrClient,
      dscrMeta: dscrClient
        ? {
            workspace: rootDir || task.cwd,
            graphId: dscrGraphId || null,
            locks: task.locks || [],
            summary: `${task.id}: ${step.label || formatStepCommand(step)}`,
            tags: ['cbuild', `task:${task.task}`, `repo:${task.repoId || task.targetId}`, `target:${task.id}`],
          }
        : null,
      onChunk: (streamName, chunk) => {
        const saved = logStore.appendTaskLog(task.id, streamName, chunk);
        onChunk?.(task.id, streamName, saved.redacted, saved.plain);
      },
    });

    if (!res.ok && !step.ignoreFailure) {
      return { ok: false, exitCode: res.code, signal: res.signal, failedStep: step.label };
    }
  }

  return { ok: true, exitCode: 0, signal: null, failedStep: null };
}
