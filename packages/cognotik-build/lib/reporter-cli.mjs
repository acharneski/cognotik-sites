/**
 * Non-interactive terminal reporter: compact live status lines,
 * end-of-run summary table, and failed log tail excerpts.
 */

import { c, fmtMs } from './utils.mjs';

const STATUS_BADGE = {
  passed: `${c.green}PASS${c.reset}`,
  failed: `${c.red}${c.bold}FAIL${c.reset}`,
  blocked: `${c.yellow}BLKD${c.reset}`,
  skipped: `${c.dim}SKIP${c.reset}`,
  cancelled: `${c.magenta}CNCL${c.reset}`,
  running: `${c.cyan}RUN ${c.reset}`,
  queued: `${c.gray}WAIT${c.reset}`,
};

export function attachCliReporter(scheduler, logStore, options = {}) {
  const verbose = Boolean(options.verbose);
  const tailLines = options.tailLines ?? 30;
  const jsonMode = Boolean(options.json);

  if (jsonMode) return;

  scheduler.on('run:start', (snap) => {
    console.log(
      `${c.bold}cbuild${c.reset} run ${c.cyan}${snap.runId}${c.reset} ` +
        `(${snap.counts.total} task${snap.counts.total === 1 ? '' : 's'}${snap.dryRun ? ', dry-run' : ''})`
    );
  });

  scheduler.on('task:update', ({ task }) => {
    if (task.status === 'running') {
      console.log(`  ${STATUS_BADGE.running} ${c.bold}${task.id}${c.reset}`);
    } else if (task.status === 'passed') {
      console.log(`  ${STATUS_BADGE.passed} ${task.id} ${c.dim}(${fmtMs(task.durationMs)})${c.reset}`);
    } else if (task.status === 'failed') {
      console.log(
        `  ${STATUS_BADGE.failed} ${c.red}${task.id}${c.reset} ` +
          `${c.dim}(exit ${task.exitCode}, ${fmtMs(task.durationMs)})${c.reset}`
      );
    } else if (task.status === 'blocked') {
      console.log(
        `  ${STATUS_BADGE.blocked} ${c.yellow}${task.id}${c.reset} ${c.dim}(blocked by ${task.blockedBy})${c.reset}`
      );
    } else if (task.status === 'skipped' && verbose) {
      console.log(
        `  ${STATUS_BADGE.skipped} ${c.dim}${task.id} (${task.noopReason || 'skipped'})${c.reset}`
      );
    } else if (task.status === 'cancelled') {
      console.log(`  ${STATUS_BADGE.cancelled} ${task.id}`);
    }
  });

  if (verbose) {
    scheduler.on('task:log', ({ taskId, plain }) => {
      for (const line of plain.split(/\r?\n/)) {
        if (line.length > 0) {
          process.stdout.write(`${c.dim}[${taskId}]${c.reset} ${line}\n`);
        }
      }
    });
  }

  scheduler.on('run:complete', (snap) => {
    printRunSummary(snap, logStore, { tailLines });
  });
}

export function printRunSummary(snap, logStore, { tailLines = 30 } = {}) {
  const { counts } = snap;
  console.log('');
  console.log(
    `${c.bold}==> Run Summary (${snap.runId})${c.reset}  ` +
      `total=${counts.total} ` +
      `${c.green}passed=${counts.passed}${c.reset} ` +
      `${counts.failed ? c.red : c.dim}failed=${counts.failed}${c.reset} ` +
      `${counts.blocked ? c.yellow : c.dim}blocked=${counts.blocked}${c.reset} ` +
      `${c.dim}skipped=${counts.skipped}${c.reset}  ` +
      `wall=${fmtMs(snap.durationMs)} cpu=${fmtMs(snap.sumTaskMs)} (${snap.speedup}x)`
  );

  const sorted = [...snap.tasks].sort((a, b) => {
    const rank = { failed: 0, blocked: 1, cancelled: 2, passed: 3, skipped: 4 };
    const r = (rank[a.status] ?? 5) - (rank[b.status] ?? 5);
    if (r !== 0) return r;
    return a.id.localeCompare(b.id);
  });

  for (const t of sorted) {
    if (t.status === 'skipped' && counts.total > 25) continue;
    const badge = STATUS_BADGE[t.status] || t.status;
    const extra =
      t.status === 'failed'
        ? `exit ${t.exitCode}, ${fmtMs(t.durationMs)}  ${logStore.taskLogPaths(t.id).plain}`
        : t.status === 'blocked'
          ? `blocked by ${t.blockedBy}`
          : t.status === 'skipped'
            ? t.noopReason || 'no-op'
            : fmtMs(t.durationMs);
    console.log(`  ${badge}  ${t.id.padEnd(46)} ${c.dim}${extra}${c.reset}`);
  }

  const failed = sorted.filter((t) => t.status === 'failed');
  if (failed.length > 0 && tailLines > 0) {
    console.log(`\n${c.red}${c.bold}==> Failed Task Log Tails (last ${tailLines} lines)${c.reset}`);
    for (const t of failed) {
      const logPath = logStore.taskLogPaths(t.id).plain;
      console.log(`\n${c.red}--- FAILED: ${t.id} (exit ${t.exitCode}) ---${c.reset}`);
      console.log(`${c.dim}Full log: ${logPath}${c.reset}`);
      const tail = logStore.readTaskLogTail(t.id, tailLines);
      if (tail) {
        for (const line of tail.split('\n')) {
          console.log(`  | ${line}`);
        }
      }
    }
    if (snap.failedLogPath) {
      console.log(`\n${c.yellow}Combined failed logs:${c.reset} ${snap.failedLogPath}`);
    }
    if (snap.failureHandoffPath) {
      console.log(`${c.yellow}Failure handoff (MD):${c.reset} ${snap.failureHandoffPath}`);
    }
  }

  if (snap.reportHtmlPath) {
    console.log(`${c.cyan}HTML report:${c.reset}          ${snap.reportHtmlPath}`);
  }
}

export function printPlan(tasks) {
  console.log(`${c.bold}Execution Plan (${tasks.length} task${tasks.length === 1 ? '' : 's'}):${c.reset}`);
  for (const t of tasks) {
    const deps = t.dependsOn?.length ? ` ${c.dim}after [${t.dependsOn.join(', ')}]${c.reset}` : '';
    const locks = t.locks?.length ? ` ${c.cyan}[${t.locks.join(', ')}]${c.reset}` : '';
    const noop = t.noopReason ? ` ${c.dim}(no-op: ${t.noopReason})${c.reset}` : '';
    console.log(`  • ${c.bold}${t.id}${c.reset}${locks}${deps}${noop}`);
    if (!t.noopReason) {
      for (const s of t.steps) {
        const label = s.shell || (s.fn ? s.label : [s.cmd, ...(s.args || [])].join(' '));
        console.log(`      ${c.dim}$ ${label}${c.reset}`);
      }
    }
  }
}
