/**
 * Zero-dependency Interactive ANSI TUI:
 *   1. Pre-run selector (when invoked with `cbuild -i` and no tasks):
 *      choose tasks, target filters, and flags.
 *   2. Live execution dashboard:
 *      progress bar, pool utilization, scrollable task list, live log tail,
 *      pause/resume (`p`), cancel selected (`k`), follow (`f`), quit (`q`).
 */

import readline from 'node:readline';
import { c, fmtMs } from './utils.mjs';
import { VALID_TASKS } from './planner.mjs';

const ICONS = {
  queued: `${c.gray}○${c.reset}`,
  running: `${c.cyan}▶${c.reset}`,
  passed: `${c.green}✓${c.reset}`,
  failed: `${c.red}✗${c.reset}`,
  blocked: `${c.yellow}⊘${c.reset}`,
  skipped: `${c.dim}·${c.reset}`,
  cancelled: `${c.magenta}■${c.reset}`,
};

export async function runInteractivePrompt(ws, initialOptions = {}) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  const ask = (q) => new Promise((res) => rl.question(q, res));

  console.log(`\n${c.bold}${c.cyan}cbuild Interactive Mode${c.reset}`);
  console.log(
    `${c.dim}Workspace: ${ws.rootDir} (${ws.repos.size} repos, ${ws.modules.size} modules)${c.reset}\n`
  );
  console.log(`${c.bold}Available tasks:${c.reset}`);
  VALID_TASKS.forEach((t, idx) => {
    console.log(`  ${c.cyan}${idx + 1}${c.reset}. ${t}`);
  });

  const rawTasks = (await ask(`\nSelect tasks (names or numbers, space/comma separated) [build]: `)).trim();
  let tasks = ['build'];
  if (rawTasks) {
    tasks = rawTasks
      .split(/[\s,]+/)
      .filter(Boolean)
      .map((tok) => {
        const num = Number.parseInt(tok, 10);
        if (!Number.isNaN(num) && num >= 1 && num <= VALID_TASKS.length) {
          return VALID_TASKS[num - 1];
        }
        return tok;
      });
  }

  const rawOnly = (await ask(`Filter --only (substring/glob, blank for all): `)).trim();
  const rawDry = (await ask(`Dry run? [y/N]: `)).trim().toLowerCase();
  const rawChanged = (await ask(`Changed repos only (--changed)? [y/N]: `)).trim().toLowerCase();
  rl.close();

  return {
    tasks,
    options: {
      ...initialOptions,
      only: rawOnly ? rawOnly.split(',').map((s) => s.trim()).filter(Boolean) : initialOptions.only || [],
      dryRun: rawDry === 'y' || rawDry === 'yes' || Boolean(initialOptions.dryRun),
      changed: rawChanged === 'y' || rawChanged === 'yes' || Boolean(initialOptions.changed),
    },
  };
}

export function attachInteractiveDashboard(scheduler, logStore) {
  if (!process.stdout.isTTY || !process.stdin.isTTY) {
    return () => {};
  }

  let selectedIdx = 0;
  let follow = true;
  let done = false;
  const logBuffers = new Map();

  const getTasks = () => [...scheduler.states.values()];

  scheduler.on('task:log', ({ taskId, plain }) => {
    const prev = logBuffers.get(taskId) || [];
    const lines = plain.split(/\r?\n/);
    for (const l of lines) {
      if (l.length > 0) prev.push(l);
    }
    if (prev.length > 200) prev.splice(0, prev.length - 200);
    logBuffers.set(taskId, prev);
  });

  scheduler.on('task:update', ({ task }) => {
    if (follow && (task.status === 'running' || task.status === 'failed')) {
      const idx = getTasks().findIndex((t) => t.id === task.id);
      if (idx >= 0) selectedIdx = idx;
    }
  });

  const render = () => {
    const cols = process.stdout.columns || 100;
    const rows = process.stdout.rows || 30;
    const snap = scheduler.snapshot();
    const tasks = getTasks();
    if (selectedIdx >= tasks.length) selectedIdx = Math.max(0, tasks.length - 1);

    const { counts } = snap;
    const completed = counts.passed + counts.failed + counts.blocked + counts.skipped + counts.cancelled;
    const pct = counts.total ? Math.round((completed / counts.total) * 100) : 100;
    const barW = Math.min(24, Math.max(10, Math.floor(cols * 0.2)));
    const filled = Math.round((pct / 100) * barW);
    const bar = `${c.green}${'█'.repeat(filled)}${c.gray}${'░'.repeat(barW - filled)}${c.reset}`;

    const poolStr = Object.entries(snap.pools.pools)
      .map(([k, v]) => `${k}:${v.active}/${v.limit}`)
      .join(' ');

    const lines = [];
    lines.push(
      `${c.bold}cbuild TUI${c.reset} ${bar} ${pct}%  ` +
        `${c.green}✓${counts.passed}${c.reset} ` +
        `${c.red}✗${counts.failed}${c.reset} ` +
        `${c.yellow}⊘${counts.blocked}${c.reset} ` +
        `${c.dim}·${counts.skipped}${c.reset}  ` +
        `${fmtMs(snap.durationMs)} ${snap.paused ? `${c.yellow}[PAUSED]${c.reset}` : ''}`
    );
    lines.push(`${c.dim}Pools: ${poolStr}  |  Keys: ↑/↓ select  f follow(${follow ? 'on' : 'off'})  p pause  k cancel-task  q quit${c.reset}`);
    lines.push('─'.repeat(Math.min(cols, 120)));

    const bodyRows = Math.max(6, rows - 5);
    const listHeight = Math.max(4, Math.floor(bodyRows * 0.52));
    const logHeight = Math.max(3, bodyRows - listHeight - 1);

    const startIdx = Math.max(0, Math.min(selectedIdx - Math.floor(listHeight / 2), tasks.length - listHeight));
    const visible = tasks.slice(startIdx, startIdx + listHeight);

    for (let i = 0; i < listHeight; i++) {
      const t = visible[i];
      if (!t) {
        lines.push('');
        continue;
      }
      const isSel = startIdx + i === selectedIdx;
      const prefix = isSel ? `${c.cyan}>${c.reset}` : ' ';
      const icon = ICONS[t.status] || ' ';
      const dur = t.status === 'running' ? fmtMs(Date.now() - t.startedAt) : fmtMs(t.durationMs);
      const idStr = t.id.slice(0, Math.max(20, cols - 24)).padEnd(Math.max(20, cols - 24));
      lines.push(`${prefix} ${icon} ${isSel ? c.bold : ''}${idStr}${c.reset} ${c.dim}${dur.padStart(8)}${c.reset}`);
    }

    const sel = tasks[selectedIdx];
    lines.push(`${c.dim}── Log: ${sel ? sel.id : '(none)'} ──${c.reset}`);
    const selLogs = sel ? (logBuffers.get(sel.id) || (sel.noopReason ? [`[no-op] ${sel.noopReason}`] : ['(waiting for output...)'])) : [];
    const tail = selLogs.slice(-logHeight);
    for (let i = 0; i < logHeight; i++) {
      lines.push((tail[i] || '').slice(0, cols - 1));
    }

    process.stdout.write('\x1b[2J\x1b[H' + lines.join('\n') + '\n');
  };

  const timer = setInterval(render, 200);
  timer.unref();

  readline.emitKeypressEvents(process.stdin);
  const wasRaw = process.stdin.isRaw;
  try {
    process.stdin.setRawMode(true);
  } catch {}
  process.stdin.resume();

  const onKey = (str, key) => {
    if (!key) return;
    if (key.ctrl && key.name === 'c') {
      scheduler.cancelRun();
      return;
    }
    if (key.name === 'up') {
      follow = false;
      selectedIdx = Math.max(0, selectedIdx - 1);
      render();
    } else if (key.name === 'down') {
      follow = false;
      selectedIdx = Math.min(getTasks().length - 1, selectedIdx + 1);
      render();
    } else if (str === 'f') {
      follow = !follow;
      render();
    } else if (str === 'p') {
      if (scheduler.paused) scheduler.resume();
      else scheduler.pause();
      render();
    } else if (str === 'k') {
      const sel = getTasks()[selectedIdx];
      if (sel) scheduler.cancelTask(sel.id);
      render();
    } else if (str === 'q') {
      if (!done) scheduler.cancelRun();
    }
  };

  process.stdin.on('keypress', onKey);
  render();

  const cleanup = () => {
    done = true;
    clearInterval(timer);
    process.stdin.off('keypress', onKey);
    try {
      process.stdin.setRawMode(Boolean(wasRaw));
    } catch {}
    process.stdin.pause();
    process.stdout.write('\x1b[2J\x1b[H');
  };

  scheduler.once('run:complete', () => {
    render();
    cleanup();
  });

  return cleanup;
}
