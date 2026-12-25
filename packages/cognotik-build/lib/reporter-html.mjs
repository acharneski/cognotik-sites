/**
 * Self-contained single-file HTML Run Report generator.
 * Includes:
 *   - KPI summary cards (passed/failed/blocked/skipped, wall vs CPU time, parallel speedup)
 *   - Interactive Gantt Waterfall (lane & repo grouping, wait vs exec time, critical path highlight)
 *   - Dependency Graph / Tree overview
 *   - Filterable task table + ANSI-colored searchable log viewer + copy repro command
 *   - Dark / Light theme toggle, works offline via file://
 */

import { escapeHtml } from './utils.mjs';
import { buildFailureHandoff } from './failure-report.mjs';

function buildEmbeddedPayload(snap, logStore) {
  const logs = {};
  for (const t of snap.tasks) {
    const raw = logStore.readTaskLog(t.id, { plain: false });
    if (raw) {
      // Cap individual embedded log at 200KB to keep HTML snappy
      logs[t.id] = raw.length > 200_000 ? raw.slice(-200_000) : raw;
    }
  }
  return {
    run: snap,
    logs,
    failureHandoff: (snap.counts?.failed || 0) > 0 ? buildFailureHandoff(snap, logStore) : '',
  };
}

export function renderHtmlReport(snap, logStore) {
  const payload = buildEmbeddedPayload(snap, logStore);
  // Escape closing script tags inside JSON
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const title = `cbuild Report — ${snap.runId}`;

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(title)}</title>
<style>
  :root[data-theme="dark"] {
    --bg: #0b0f17;
    --panel: #131926;
    --panel-2: #1a2234;
    --border: #263147;
    --text: #e6edf7;
    --muted: #8b9bb4;
    --accent: #58a6ff;
    --pass: #3fb950;
    --fail: #f85149;
    --block: #d29922;
    --skip: #6e7681;
    --cancel: #bc8cff;
    --run: #39c5cf;
    --code-bg: #080c12;
  }
  :root[data-theme="light"] {
    --bg: #f5f7fb;
    --panel: #ffffff;
    --panel-2: #eef2f8;
    --border: #d5deeb;
    --text: #161d29;
    --muted: #5a677d;
    --accent: #0969da;
    --pass: #1a7f37;
    --fail: #cf222e;
    --block: #9a6700;
    --skip: #6e7781;
    --cancel: #8250df;
    --run: #0e8a93;
    --code-bg: #11161f;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
  }
  header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 24px;
    background: var(--panel);
    border-bottom: 1px solid var(--border);
    gap: 16px;
    flex-wrap: wrap;
  }
  .brand { display: flex; align-items: center; gap: 12px; }
  .brand h1 { margin: 0; font-size: 18px; font-weight: 700; letter-spacing: -0.02em; }
  .pill {
    display: inline-flex; align-items: center; gap: 6px;
    padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600;
    border: 1px solid var(--border); background: var(--panel-2);
  }
  .pill.passed { color: var(--pass); border-color: color-mix(in srgb, var(--pass) 45%, transparent); }
  .pill.failed { color: var(--fail); border-color: color-mix(in srgb, var(--fail) 45%, transparent); }
  .pill.blocked { color: var(--block); border-color: color-mix(in srgb, var(--block) 45%, transparent); }
  .pill.skipped { color: var(--skip); }
  .pill.cancelled { color: var(--cancel); }
  .btn {
    background: var(--panel-2); color: var(--text); border: 1px solid var(--border);
    border-radius: 6px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer;
  }
  .btn:hover { border-color: var(--accent); color: var(--accent); }
  .btn.active { background: var(--accent); color: #fff; border-color: var(--accent); }
  main { max-width: 1440px; margin: 0 auto; padding: 20px 24px 60px; display: grid; gap: 20px; }
  .kpis { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 12px; }
  .kpi {
    background: var(--panel); border: 1px solid var(--border); border-radius: 10px; padding: 14px 16px;
  }
  .kpi .label { font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
  .kpi .val { font-size: 24px; font-weight: 700; margin-top: 4px; }
  .card {
    background: var(--panel); border: 1px solid var(--border); border-radius: 10px; overflow: hidden;
  }
  .card-head {
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 10px;
    padding: 12px 16px; background: var(--panel-2); border-bottom: 1px solid var(--border);
  }
  .card-head h2 { margin: 0; font-size: 14px; font-weight: 700; }
  .controls { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
  input[type="search"] {
    background: var(--bg); color: var(--text); border: 1px solid var(--border);
    border-radius: 6px; padding: 6px 10px; font-size: 12px; min-width: 220px;
  }
  .gantt-wrap { padding: 14px 16px; overflow-x: auto; }
  .gantt-row {
    display: grid; grid-template-columns: 240px 1fr 72px; align-items: center; gap: 10px;
    padding: 4px 0; border-bottom: 1px solid color-mix(in srgb, var(--border) 50%, transparent);
    cursor: pointer;
  }
  .gantt-row:hover { background: color-mix(in srgb, var(--accent) 8%, transparent); }
  .gantt-label {
    font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .gantt-track { position: relative; height: 18px; background: var(--panel-2); border-radius: 4px; overflow: hidden; }
  .gantt-wait { position: absolute; top: 4px; bottom: 4px; background: var(--skip); opacity: 0.35; border-radius: 2px; }
  .gantt-bar { position: absolute; top: 2px; bottom: 2px; border-radius: 3px; min-width: 3px; }
  .gantt-bar.passed { background: var(--pass); }
  .gantt-bar.failed { background: var(--fail); }
  .gantt-bar.blocked { background: var(--block); }
  .gantt-bar.skipped { background: var(--skip); opacity: 0.45; }
  .gantt-bar.cancelled { background: var(--cancel); }
  .gantt-bar.critical { outline: 2px solid #fff; outline-offset: -1px; }
  .gantt-dur { font-size: 11px; color: var(--muted); text-align: right; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; font-size: 12.5px; }
  th, td { padding: 9px 12px; text-align: left; border-bottom: 1px solid var(--border); }
  th { font-size: 11px; text-transform: uppercase; letter-spacing: 0.05em; color: var(--muted); background: var(--panel-2); }
  tr.task-row { cursor: pointer; }
  tr.task-row:hover { background: color-mix(in srgb, var(--accent) 7%, transparent); }
  tr.task-row.selected { background: color-mix(in srgb, var(--accent) 14%, transparent); }
  .mono { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px; }
  .log-drawer {
    background: var(--code-bg); color: #e6edf3; padding: 14px 16px;
    font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 12px;
    max-height: 460px; overflow: auto; white-space: pre-wrap; word-break: break-word;
  }
  .meta-line { font-size: 12px; color: var(--muted); }
  .dag-grid {
    display: grid; grid-template-columns: repeat(auto-fill, minmax(260px, 1fr));
    gap: 10px; padding: 14px 16px;
  }
  .dag-repo {
    border: 1px solid var(--border); border-radius: 8px; padding: 10px 12px; background: var(--panel-2);
  }
  .dag-repo h3 { margin: 0 0 8px; font-size: 12px; font-family: ui-monospace, monospace; color: var(--accent); }
  .dag-item {
    display: flex; justify-content: space-between; align-items: center; gap: 6px;
    padding: 4px 6px; border-radius: 4px; cursor: pointer; font-size: 12px;
  }
  .dag-item:hover { background: color-mix(in srgb, var(--accent) 12%, transparent); }
  .dot { width: 8px; height: 8px; border-radius: 50%; display: inline-block; flex-shrink: 0; }
  .dot.passed { background: var(--pass); }
  .dot.failed { background: var(--fail); }
  .dot.blocked { background: var(--block); }
  .dot.skipped { background: var(--skip); }
  .dot.cancelled { background: var(--cancel); }
  .ansi-31 { color: #ff7b72; } .ansi-32 { color: #3fb950; } .ansi-33 { color: #d29922; }
  .ansi-34 { color: #58a6ff; } .ansi-35 { color: #bc8cff; } .ansi-36 { color: #39c5cf; }
  .ansi-90 { color: #8b949e; } .ansi-1 { font-weight: 700; }
</style>
</head>
<body>
<header>
  <div class="brand">
    <h1>cbuild Run Report</h1>
    <span id="status-pill" class="pill"></span>
    <span id="run-meta" class="meta-line"></span>
  </div>
  <div class="controls">
    <button class="btn" id="copy-handoff" style="display:none;border-color:var(--fail);color:var(--fail);">Copy Failure Handoff</button>
    <button class="btn" id="theme-toggle">Toggle Theme</button>
  </div>
</header>

<main>
  <section class="kpis" id="kpis"></section>

  <section class="card">
    <div class="card-head">
      <h2>Execution Timeline (Gantt Waterfall)</h2>
      <div class="controls">
        <button class="btn active" id="gantt-active">Active Only</button>
        <button class="btn" id="gantt-all">Include Skipped</button>
        <span class="meta-line" id="critical-info"></span>
      </div>
    </div>
    <div class="gantt-wrap" id="gantt"></div>
  </section>

  <section class="card">
    <div class="card-head">
      <h2>Repository &amp; Module Breakdown</h2>
      <span class="meta-line">Grouped by owning git repository</span>
    </div>
    <div class="dag-grid" id="dag-grid"></div>
  </section>

  <section class="card">
    <div class="card-head">
      <h2>Tasks &amp; Log Inspector</h2>
      <div class="controls">
        <input type="search" id="search" placeholder="Filter tasks, repos, ecosystems..." />
        <button class="btn active" data-filter="all">All</button>
        <button class="btn" data-filter="failed">Failed</button>
        <button class="btn" data-filter="blocked">Blocked</button>
        <button class="btn" data-filter="passed">Passed</button>
        <button class="btn" data-filter="skipped">Skipped</button>
      </div>
    </div>
    <div style="overflow-x:auto;">
      <table>
        <thead>
          <tr>
            <th>Status</th>
            <th>Task ID</th>
            <th>Repo</th>
            <th>Locks</th>
            <th>Wait</th>
            <th>Duration</th>
            <th>Details</th>
          </tr>
        </thead>
        <tbody id="task-tbody"></tbody>
      </table>
    </div>
  </section>

  <section class="card" id="log-card" style="display:none;">
    <div class="card-head">
      <h2 id="log-title">Task Log</h2>
      <div class="controls">
        <input type="search" id="log-search" placeholder="Search in log..." />
        <button class="btn" id="copy-repro">Copy Repro Command</button>
      </div>
    </div>
    <div class="log-drawer" id="log-body"></div>
  </section>
</main>

<script id="cbuild-data" type="application/json">${safeJson}</script>
<script>
(function() {
  const data = JSON.parse(document.getElementById('cbuild-data').textContent);
  const run = data.run;
  const logs = data.logs || {};
  const criticalSet = new Set((run.criticalPath && run.criticalPath.path) || []);

  function fmtMs(ms) {
    if (ms == null) return '—';
    if (ms < 1000) return Math.round(ms) + 'ms';
    if (ms < 60000) return (ms / 1000).toFixed(1) + 's';
    const m = Math.floor(ms / 60000);
    const s = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0');
    return m + 'm' + s + 's';
  }

  function esc(s) {
    return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }

  function ansiToHtml(text) {
    const parts = String(text || '').split(/(\\x1b\\[[0-9;]*m)/g);
    let open = false;
    let out = '';
    for (const p of parts) {
      if (p.startsWith('\\x1b[')) {
        const codes = p.slice(2, -1).split(';').filter(Boolean);
        if (open) { out += '</span>'; open = false; }
        if (codes.length && codes[0] !== '0') {
          const cls = codes.map(c => 'ansi-' + c).join(' ');
          out += '<span class="' + cls + '">';
          open = true;
        }
      } else {
        out += esc(p);
      }
    }
    if (open) out += '</span>';
    return out;
  }

  // Header
  const pill = document.getElementById('status-pill');
  pill.textContent = run.status.toUpperCase();
  pill.className = 'pill ' + run.status;
  document.getElementById('run-meta').textContent =
    run.runId + (run.gitSha ? ' · git ' + run.gitSha : '') + (run.dryRun ? ' · DRY-RUN' : '');

  // Failure handoff copy button
  if (data.failureHandoff) {
    const hb = document.getElementById('copy-handoff');
    hb.style.display = 'inline-block';
    hb.addEventListener('click', () => {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(data.failureHandoff);
        hb.textContent = 'Copied Handoff!';
        setTimeout(() => { hb.textContent = 'Copy Failure Handoff'; }, 1500);
      } else {
        window.prompt('Copy failure handoff report:', data.failureHandoff);
      }
    });
  }

  // Theme toggle
  document.getElementById('theme-toggle').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme');
    document.documentElement.setAttribute('data-theme', cur === 'dark' ? 'light' : 'dark');
  });

  // KPIs
  const kpis = [
    ['Total Tasks', run.counts.total, ''],
    ['Passed', run.counts.passed, 'var(--pass)'],
    ['Failed', run.counts.failed, run.counts.failed ? 'var(--fail)' : ''],
    ['Blocked', run.counts.blocked, run.counts.blocked ? 'var(--block)' : ''],
    ['Skipped', run.counts.skipped, 'var(--skip)'],
    ['Wall Time', fmtMs(run.durationMs), ''],
    ['CPU Sum', fmtMs(run.sumTaskMs), ''],
    ['Speedup', (run.speedup || 1) + 'x', 'var(--accent)'],
  ];
  document.getElementById('kpis').innerHTML = kpis.map(([l, v, col]) =>
    '<div class="kpi"><div class="label">' + l + '</div><div class="val" style="' +
    (col ? 'color:' + col : '') + '">' + v + '</div></div>'
  ).join('');

  if (run.criticalPath && run.criticalPath.path && run.criticalPath.path.length) {
    document.getElementById('critical-info').textContent =
      'Critical path: ' + fmtMs(run.criticalPath.ms) + ' (' + run.criticalPath.path.length + ' tasks)';
  }

  // Gantt
  let showSkippedGantt = false;
  function renderGantt() {
    const tasks = run.tasks.filter(t => showSkippedGantt || t.status !== 'skipped');
    const startMin = Math.min(...tasks.map(t => t.startedAt || t.queuedAt || Date.now()));
    const endMax = Math.max(...tasks.map(t => t.finishedAt || t.startedAt || startMin + 1), startMin + 1);
    const span = Math.max(1, endMax - startMin);
    const el = document.getElementById('gantt');
    if (!tasks.length) {
      el.innerHTML = '<div class="meta-line">No executed tasks to display.</div>';
      return;
    }
    el.innerHTML = tasks
      .slice()
      .sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0))
      .map(t => {
        const s = t.startedAt || startMin;
        const e = t.finishedAt || s;
        const left = ((s - startMin) / span) * 100;
        const width = Math.max(0.4, ((e - s) / span) * 100);
        const crit = criticalSet.has(t.id) ? ' critical' : '';
        return '<div class="gantt-row" data-task="' + esc(t.id) + '">' +
          '<div class="gantt-label" title="' + esc(t.id) + '">' + esc(t.id) + '</div>' +
          '<div class="gantt-track"><div class="gantt-bar ' + t.status + crit + '" style="left:' +
          left.toFixed(2) + '%;width:' + width.toFixed(2) + '%"></div></div>' +
          '<div class="gantt-dur">' + fmtMs(t.durationMs) + '</div></div>';
      }).join('');
    el.querySelectorAll('.gantt-row').forEach(r => {
      r.addEventListener('click', () => selectTask(r.getAttribute('data-task')));
    });
  }
  document.getElementById('gantt-active').addEventListener('click', (e) => {
    showSkippedGantt = false;
    e.target.classList.add('active');
    document.getElementById('gantt-all').classList.remove('active');
    renderGantt();
  });
  document.getElementById('gantt-all').addEventListener('click', (e) => {
    showSkippedGantt = true;
    e.target.classList.add('active');
    document.getElementById('gantt-active').classList.remove('active');
    renderGantt();
  });
  renderGantt();

  // Repo breakdown
  const byRepo = new Map();
  for (const t of run.tasks) {
    const r = t.repoId || '.';
    if (!byRepo.has(r)) byRepo.set(r, []);
    byRepo.get(r).push(t);
  }
  document.getElementById('dag-grid').innerHTML = [...byRepo.entries()].map(([repo, items]) =>
    '<div class="dag-repo"><h3>' + esc(repo) + '</h3>' +
    items.map(t =>
      '<div class="dag-item" data-task="' + esc(t.id) + '">' +
      '<span style="display:flex;align-items:center;gap:6px;overflow:hidden;">' +
      '<span class="dot ' + t.status + '"></span>' +
      '<span class="mono" style="overflow:hidden;text-overflow:ellipsis;">' + esc(t.id) + '</span></span>' +
      '<span class="meta-line">' + fmtMs(t.durationMs) + '</span></div>'
    ).join('') + '</div>'
  ).join('');
  document.querySelectorAll('.dag-item').forEach(el => {
    el.addEventListener('click', () => selectTask(el.getAttribute('data-task')));
  });

  // Table + filter
  let statusFilter = 'all';
  let searchQuery = '';
  let selectedTaskId = null;

  function renderTable() {
    const rank = { failed: 0, blocked: 1, cancelled: 2, passed: 3, skipped: 4 };
    const rows = run.tasks
      .filter(t => statusFilter === 'all' || t.status === statusFilter)
      .filter(t => !searchQuery || (t.id + ' ' + t.repoId + ' ' + (t.ecosystems || []).join(' ')).toLowerCase().includes(searchQuery))
      .sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || b.durationMs - a.durationMs);

    const tbody = document.getElementById('task-tbody');
    tbody.innerHTML = rows.map(t => {
      const detail = t.status === 'failed' ? 'exit ' + t.exitCode + (t.failedStep ? ' (' + t.failedStep + ')' : '')
        : t.status === 'blocked' ? 'blocked by ' + t.blockedBy
        : t.noopReason || (t.steps.length + ' step(s)');
      return '<tr class="task-row' + (t.id === selectedTaskId ? ' selected' : '') + '" data-task="' + esc(t.id) + '">' +
        '<td><span class="pill ' + t.status + '">' + t.status.toUpperCase() + '</span></td>' +
        '<td class="mono">' + esc(t.id) + '</td>' +
        '<td class="mono">' + esc(t.repoId) + '</td>' +
        '<td class="mono meta-line">' + esc((t.locks || []).join(', ')) + '</td>' +
        '<td class="meta-line">' + fmtMs(t.waitMs) + '</td>' +
        '<td class="mono">' + fmtMs(t.durationMs) + '</td>' +
        '<td class="meta-line">' + esc(detail) + '</td></tr>';
    }).join('');
    tbody.querySelectorAll('.task-row').forEach(tr => {
      tr.addEventListener('click', () => selectTask(tr.getAttribute('data-task')));
    });
  }

  function selectTask(taskId) {
    selectedTaskId = taskId;
    renderTable();
    const task = run.tasks.find(t => t.id === taskId);
    if (!task) return;
    const card = document.getElementById('log-card');
    card.style.display = 'block';
    document.getElementById('log-title').textContent = 'Log: ' + task.id + ' (' + task.status.toUpperCase() + ')';
    renderLogBody(task);
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }

  function renderLogBody(task) {
    const q = document.getElementById('log-search').value.trim().toLowerCase();
    const raw = logs[task.id] || (task.noopReason ? '[no-op] ' + task.noopReason : '(no log output captured)');
    const lines = raw.split(/\\r?\\n/);
    const filtered = q ? lines.filter(l => l.toLowerCase().includes(q)) : lines;
    document.getElementById('log-body').innerHTML = ansiToHtml(filtered.join('\\n'));
  }

  document.getElementById('log-search').addEventListener('input', () => {
    const task = run.tasks.find(t => t.id === selectedTaskId);
    if (task) renderLogBody(task);
  });

  document.getElementById('copy-repro').addEventListener('click', () => {
    const task = run.tasks.find(t => t.id === selectedTaskId);
    if (!task) return;
    const cmd = 'cd ' + JSON.stringify(task.cwd) + ' && ' + task.steps.map(s => s.cmd).join(' && ');
    navigator.clipboard?.writeText(cmd);
    document.getElementById('copy-repro').textContent = 'Copied!';
    setTimeout(() => { document.getElementById('copy-repro').textContent = 'Copy Repro Command'; }, 1200);
  });

  document.getElementById('search').addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderTable();
  });

  document.querySelectorAll('[data-filter]').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('[data-filter]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      statusFilter = btn.getAttribute('data-filter');
      renderTable();
    });
  });

  renderTable();
  // Auto-open first failed task if any
  const firstFail = run.tasks.find(t => t.status === 'failed');
  if (firstFail) selectTask(firstFail.id);
})();
</script>
</body>
</html>`;
}
