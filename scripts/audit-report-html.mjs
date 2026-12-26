/**
 * scripts/audit-report-html.mjs
 *
 * Generates a static, interactive HTML health dashboard viewer driven by an
 * external JSON audit payload (default: module-health.json) produced by
 * scripts/audit-modules.mjs. Optionally supports embedding JSON inline when
 * `embedReport` is provided.
 */

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Safely embed JSON inside a <script> tag without allowing </script> breakout.
 */
function safeJsonEmbed(data) {
  return JSON.stringify(data)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

/**
 * Render the HTML report viewer.
 *
 * @param {object} [options]
 * @param {string} [options.dataUrl='module-health.json'] Default relative URL to fetch JSON data from.
 * @param {object|null} [options.embedReport=null] Optional report object to embed inline (--embed mode).
 */
export function renderHtmlReport(options = {}) {
  // Backwards-compatible support for callers passing a raw report object directly
  const isLegacyReportArg = options && typeof options === 'object' && Array.isArray(options.modules) && options.meta;
  const dataUrl = isLegacyReportArg ? 'module-health.json' : (options.dataUrl || 'module-health.json');
  const embedReport = isLegacyReportArg ? options : (options.embedReport || null);

  const title = embedReport?.meta?.rootName
    ? `Uberrepo Module Health Audit — ${embedReport.meta.rootName}`
    : 'Uberrepo Module Health Audit';
  const embeddedScript = embedReport
    ? `\n  <script id="audit-data" type="application/json">${safeJsonEmbed(embedReport)}</script>`
    : '';

  return `<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)}</title>
  <style>
    :root {
      --bg: #0b0f17;
      --bg-elev: #111827;
      --bg-card: #141c2b;
      --bg-hover: #1a2438;
      --bg-detail: #0e1420;
      --border: #233047;
      --border-subtle: #1b2538;
      --text: #e6edf7;
      --text-muted: #93a4bd;
      --text-dim: #667892;
      --accent: #60a5fa;
      --accent-soft: rgba(96, 165, 250, 0.14);
      --ok: #34d399;
      --ok-bg: rgba(52, 211, 153, 0.14);
      --warn: #fbbf24;
      --warn-bg: rgba(251, 191, 36, 0.14);
      --crit: #f87171;
      --crit-bg: rgba(248, 113, 113, 0.16);
      --info: #94a3b8;
      --info-bg: rgba(148, 163, 184, 0.14);
      --purple: #a78bfa;
      --purple-bg: rgba(167, 139, 250, 0.15);
      --mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace;
      --sans: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Inter, Helvetica, Arial, sans-serif;
      --radius: 10px;
      --shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
    }

    [data-theme="light"] {
      --bg: #f4f6fa;
      --bg-elev: #ffffff;
      --bg-card: #ffffff;
      --bg-hover: #f0f4fb;
      --bg-detail: #f8fafd;
      --border: #d8e0ec;
      --border-subtle: #e7edf5;
      --text: #0f172a;
      --text-muted: #475569;
      --text-dim: #64748b;
      --accent: #2563eb;
      --accent-soft: rgba(37, 99, 235, 0.1);
      --ok: #059669;
      --ok-bg: rgba(5, 150, 105, 0.12);
      --warn: #b45309;
      --warn-bg: rgba(217, 119, 6, 0.13);
      --crit: #dc2626;
      --crit-bg: rgba(220, 38, 38, 0.12);
      --info: #475569;
      --info-bg: rgba(100, 116, 139, 0.12);
      --purple: #6d28d9;
      --purple-bg: rgba(109, 40, 217, 0.12);
      --shadow: 0 6px 18px rgba(15, 23, 42, 0.08);
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--text);
      font-family: var(--sans);
      font-size: 14px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }

    a { color: var(--accent); text-decoration: none; }
    a:hover { text-decoration: underline; }

    .container {
      max-width: 1580px;
      margin: 0 auto;
      padding: 22px 24px 56px;
    }

    /* Header */
    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 20px;
    }
    .header h1 {
      margin: 0 0 6px;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .meta-line {
      color: var(--text-muted);
      font-size: 12.5px;
      display: flex;
      flex-wrap: wrap;
      gap: 14px;
    }
    .meta-line code {
      font-family: var(--mono);
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      padding: 1px 6px;
      border-radius: 5px;
      font-size: 12px;
    }
    .header-actions {
      display: flex;
      gap: 8px;
      align-items: center;
    }

    /* Buttons & Inputs */
    .btn {
      background: var(--bg-card);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 7px 12px;
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      transition: background 0.12s, border-color 0.12s;
    }
    .btn:hover { background: var(--bg-hover); border-color: var(--accent); }
    .btn.active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
    }

    /* KPI Summary Grid */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
      gap: 10px;
      margin-bottom: 18px;
    }
    .kpi-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 13px 14px;
      cursor: pointer;
      transition: transform 0.1s, border-color 0.15s, background 0.15s;
      text-align: left;
      color: inherit;
    }
    .kpi-card:hover { border-color: var(--accent); transform: translateY(-1px); }
    .kpi-card.active { border-color: var(--accent); background: var(--accent-soft); }
    .kpi-label {
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      margin-bottom: 6px;
      font-weight: 600;
    }
    .kpi-value {
      font-size: 24px;
      font-weight: 700;
      font-variant-numeric: tabular-nums;
      line-height: 1.1;
    }
    .kpi-sub {
      margin-top: 4px;
      font-size: 11.5px;
      color: var(--text-dim);
    }
    .c-ok { color: var(--ok); }
    .c-warn { color: var(--warn); }
    .c-crit { color: var(--crit); }
    .c-info { color: var(--info); }
    .c-accent { color: var(--accent); }
    .c-purple { color: var(--purple); }

    /* Controls Bar */
    .controls {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 12px 14px;
      margin-bottom: 14px;
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      justify-content: space-between;
    }
    .controls-left, .controls-right {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
    }
    .search-input {
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 7px 11px;
      font-size: 13px;
      min-width: 260px;
      outline: none;
    }
    .search-input:focus { border-color: var(--accent); }
    .select-input {
      background: var(--bg);
      color: var(--text);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 7px 10px;
      font-size: 13px;
      outline: none;
    }
    .filter-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
    }
    .pill-btn {
      background: var(--bg);
      color: var(--text-muted);
      border: 1px solid var(--border);
      border-radius: 999px;
      padding: 4px 10px;
      font-size: 12px;
      cursor: pointer;
      font-weight: 500;
    }
    .pill-btn:hover { color: var(--text); border-color: var(--accent); }
    .pill-btn.active {
      background: var(--accent-soft);
      color: var(--accent);
      border-color: var(--accent);
    }

    /* Table */
    .table-wrap {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      overflow-x: auto;
      box-shadow: var(--shadow);
    }
    table {
      width: 100%;
      border-collapse: collapse;
      min-width: 1060px;
    }
    thead th {
      text-align: left;
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      background: var(--bg-elev);
      border-bottom: 1px solid var(--border);
      padding: 11px 12px;
      white-space: nowrap;
      user-select: none;
    }
    thead th.sortable { cursor: pointer; }
    thead th.sortable:hover { color: var(--text); }
    thead th .sort-ind { margin-left: 4px; opacity: 0.65; }

    tbody tr.mod-row {
      border-bottom: 1px solid var(--border-subtle);
      cursor: pointer;
      transition: background 0.1s;
    }
    tbody tr.mod-row:hover { background: var(--bg-hover); }
    tbody tr.mod-row.expanded { background: var(--bg-hover); }
    tbody td {
      padding: 10px 12px;
      vertical-align: middle;
    }

    /* Tree indentation */
    .module-cell {
      display: flex;
      align-items: center;
      gap: 6px;
      min-width: 240px;
    }
    .tree-prefix {
      font-family: var(--mono);
      color: var(--text-dim);
      white-space: pre;
      font-size: 12px;
      user-select: none;
    }
    .chevron {
      display: inline-block;
      width: 14px;
      text-align: center;
      color: var(--text-dim);
      font-size: 11px;
      transition: transform 0.15s;
      flex-shrink: 0;
    }
    tr.mod-row.expanded .chevron { transform: rotate(90deg); color: var(--accent); }
    .mod-path {
      font-family: var(--mono);
      font-size: 12.5px;
      font-weight: 600;
      color: var(--text);
    }
    .mod-repo {
      font-size: 11.5px;
      color: var(--text-muted);
      display: block;
      margin-top: 1px;
    }

    /* Badges */
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 5px;
      padding: 3px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
      white-space: nowrap;
      line-height: 1.25;
    }
    .badge-ok { background: var(--ok-bg); color: var(--ok); }
    .badge-warn { background: var(--warn-bg); color: var(--warn); }
    .badge-crit { background: var(--crit-bg); color: var(--crit); }
    .badge-info { background: var(--info-bg); color: var(--info); }
    .badge-purple { background: var(--purple-bg); color: var(--purple); }
    .badge-accent { background: var(--accent-soft); color: var(--accent); }

    .dot {
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: currentColor;
      display: inline-block;
      flex-shrink: 0;
    }

    .mono { font-family: var(--mono); font-size: 12px; }
    .sub-text {
      display: block;
      font-size: 11.5px;
      color: var(--text-muted);
      margin-top: 2px;
    }

    /* Expanded detail drawer */
    tr.detail-row td {
      padding: 0;
      background: var(--bg-detail);
      border-bottom: 1px solid var(--border);
    }
    .detail-box {
      padding: 16px 20px 18px 34px;
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(290px, 1fr));
      gap: 14px;
    }
    .detail-card {
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      border-radius: 8px;
      padding: 12px 14px;
    }
    .detail-card h4 {
      margin: 0 0 8px;
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      display: flex;
      justify-content: space-between;
      align-items: center;
    }
    .kv-list {
      margin: 0;
      display: grid;
      grid-template-columns: auto 1fr;
      gap: 4px 12px;
      font-size: 12.5px;
    }
    .kv-list dt { color: var(--text-dim); white-space: nowrap; }
    .kv-list dd { margin: 0; word-break: break-word; }

    .item-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
      font-size: 12.5px;
    }
    .item-list li {
      display: flex;
      justify-content: space-between;
      align-items: baseline;
      gap: 10px;
      padding-bottom: 5px;
      border-bottom: 1px dashed var(--border-subtle);
    }
    .item-list li:last-child { border-bottom: none; padding-bottom: 0; }
    .commit-msg {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      max-width: 320px;
      display: inline-block;
      vertical-align: bottom;
    }

    .finding-list {
      list-style: none;
      margin: 0;
      padding: 0;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .finding-list li {
      font-size: 12.5px;
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }

    .empty-state {
      text-align: center;
      padding: 40px 20px;
      color: var(--text-muted);
    }

    .status-banner {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 20px 22px;
      margin-bottom: 16px;
      display: none;
    }
    .status-banner.visible { display: block; }
    .status-banner.error { border-color: var(--crit); }
    .status-banner h2 {
      margin: 0 0 8px;
      font-size: 16px;
      font-weight: 600;
    }
    .status-banner p {
      margin: 0 0 10px;
      color: var(--text-muted);
      font-size: 13px;
    }
    .status-banner code {
      font-family: var(--mono);
      background: var(--bg);
      border: 1px solid var(--border-subtle);
      padding: 2px 6px;
      border-radius: 5px;
      font-size: 12px;
      color: var(--text);
    }
    .status-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      margin-top: 12px;
    }

    .drop-overlay {
      position: fixed;
      inset: 0;
      background: rgba(11, 15, 23, 0.78);
      border: 3px dashed var(--accent);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      pointer-events: none;
      font-size: 18px;
      font-weight: 600;
      color: var(--accent);
    }
    .drop-overlay.active { display: flex; }

    .footer {
      margin-top: 18px;
      font-size: 12px;
      color: var(--text-dim);
      display: flex;
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 10px;
    }

    @media print {
      .controls, .header-actions { display: none !important; }
      body { background: #fff; color: #000; }
      .table-wrap { box-shadow: none; }
    }
  </style>
</head>
<body data-report-url="${escapeHtml(dataUrl)}">
  <div class="drop-overlay" id="drop-overlay">Drop module-health.json to load report</div>
  <input type="file" id="file-input" accept=".json,application/json" style="display:none;" />
  <div class="container">
    <header class="header">
      <div>
        <h1>
          <span>Module Health Audit</span>
          <span class="badge badge-accent" id="hdr-root-name">Loading…</span>
        </h1>
        <div class="meta-line" id="hdr-meta"></div>
      </div>
      <div class="header-actions">
        <button class="btn" id="btn-load-file" title="Open a local module-health.json file">Load JSON…</button>
        <button class="btn" id="btn-reload" title="Re-fetch report JSON">Reload</button>
        <button class="btn" id="btn-expand-all" title="Expand or collapse all rows">Expand All</button>
        <button class="btn" id="btn-theme" title="Toggle light/dark theme">Light Mode</button>
      </div>
    </header>

    <section class="status-banner" id="status-banner" role="status"></section>

    <section class="kpi-grid" id="kpi-grid"></section>

    <section class="controls">
      <div class="controls-left">
        <input class="search-input" id="search" type="search" placeholder="Search path, owner/repo, issue… (press /)" />
        <select class="select-input" id="group-filter" aria-label="Filter by group"></select>
        <div class="filter-pills" id="filter-pills"></div>
      </div>
      <div class="controls-right">
        <button class="btn active" id="view-tree" title="Preserve nested submodule tree order">Tree View</button>
        <button class="btn" id="view-flat" title="Sortable flat table">Flat Sort</button>
      </div>
    </section>

    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th class="sortable" data-sort="path">Module / Repository<span class="sort-ind"></span></th>
            <th class="sortable" data-sort="health">Health<span class="sort-ind"></span></th>
            <th class="sortable" data-sort="release">Latest Release<span class="sort-ind"></span></th>
            <th class="sortable" data-sort="unreleased">Unreleased<span class="sort-ind"></span></th>
            <th class="sortable" data-sort="actions">Actions CI<span class="sort-ind"></span></th>
            <th class="sortable" data-sort="pages">Pages &amp; Live URL<span class="sort-ind"></span></th>
            <th class="sortable" data-sort="local">Local Git<span class="sort-ind"></span></th>
            <th class="sortable" data-sort="pushed">Last Push<span class="sort-ind"></span></th>
          </tr>
        </thead>
        <tbody id="tbody"></tbody>
      </table>
      <div class="empty-state" id="empty-state" style="display:none;">No modules match the current filter.</div>
    </div>

    <footer class="footer" id="footer"></footer>
  </div>${embeddedScript}
  <script>
    (function () {
      let REPORT = null;
      let MODULES = [];
      let DATA_SOURCE = '';

      const params = new URLSearchParams(window.location.search);
      const queryDataUrl = params.get('data');
      const defaultDataUrl = document.body.dataset.reportUrl || 'module-health.json';
      let currentDataUrl = queryDataUrl || defaultDataUrl;

      const state = {
        search: '',
        group: 'all',
        filter: 'all',
        view: 'tree', // 'tree' | 'flat'
        sortKey: 'health',
        sortDir: 'asc',
        expanded: new Set(),
      };

      const esc = (s) => String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');

      function relTime(iso) {
        if (!iso) return '—';
        const ms = Date.now() - new Date(iso).getTime();
        if (Number.isNaN(ms)) return iso;
        const sec = Math.floor(ms / 1000);
        if (sec < 60) return 'just now';
        const min = Math.floor(sec / 60);
        if (min < 60) return min + 'm ago';
        const hr = Math.floor(min / 60);
        if (hr < 24) return hr + 'h ago';
        const day = Math.floor(hr / 24);
        if (day < 30) return day + 'd ago';
        const mo = Math.floor(day / 30);
        if (mo < 12) return mo + 'mo ago';
        return (day / 365).toFixed(1) + 'y ago';
      }

      function shortDate(iso) {
        if (!iso) return '—';
        return String(iso).slice(0, 10);
      }

      const HEALTH_RANK = { critical: 0, warning: 1, healthy: 2, archived: 3, unknown: 4 };

      function matchesFilter(m) {
        if (state.group !== 'all' && m.group !== state.group) return false;
        switch (state.filter) {
          case 'critical': if (m.health.status !== 'critical') return false; break;
          case 'warning': if (m.health.status !== 'warning') return false; break;
          case 'healthy': if (m.health.status !== 'healthy') return false; break;
          case 'archived': if (m.health.status !== 'archived') return false; break;
          case 'ci_fail': if (!m.github?.actions || m.github.actions.summary !== 'failing') return false; break;
          case 'unreleased': if (!(m.github?.unreleased?.aheadBy > 0)) return false; break;
          case 'pages_issue': {
            const p = m.github?.pages;
            const live = m.liveCheck;
            const badPages = p?.enabled && (p.status === 'errored' || p.buildError);
            const badLive = live && live.checked && !live.ok;
            if (!badPages && !badLive) return false;
            break;
          }
          case 'local_drift': {
            const g = m.local;
            const drifted = g.dirtyCount > 0 || g.submoduleState !== 'clean' || m.github?.localBehindBy > 0;
            if (!drifted) return false;
            break;
          }
          default: break;
        }
        if (state.search) {
          const q = state.search.toLowerCase();
          const hay = [
            m.path,
            m.repoSlug,
            m.group,
            m.github?.repo?.description,
            m.github?.latestRelease?.tag,
            m.github?.pages?.url,
            m.liveCheck?.url,
            ...(m.health?.findings || []).map((f) => f.message),
          ].filter(Boolean).join(' ').toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      }

      function sortModules(list) {
        if (state.view === 'tree') return list;
        const dir = state.sortDir === 'asc' ? 1 : -1;
        return [...list].sort((a, b) => {
          let va, vb;
          switch (state.sortKey) {
            case 'path':
              return a.path.localeCompare(b.path) * dir;
            case 'health':
              va = HEALTH_RANK[a.health.status] ?? 9;
              vb = HEALTH_RANK[b.health.status] ?? 9;
              if (va !== vb) return (va - vb) * dir;
              return (a.health.score - b.health.score) * dir;
            case 'release':
              va = a.github?.latestRelease?.publishedAt ? Date.parse(a.github.latestRelease.publishedAt) : -1;
              vb = b.github?.latestRelease?.publishedAt ? Date.parse(b.github.latestRelease.publishedAt) : -1;
              return (va - vb) * dir;
            case 'unreleased':
              va = a.github?.unreleased?.aheadBy ?? -1;
              vb = b.github?.unreleased?.aheadBy ?? -1;
              return (va - vb) * dir;
            case 'actions': {
              const r = { failing: 0, in_progress: 1, passing: 2, cancelled: 3, none: 4 };
              va = r[a.github?.actions?.summary] ?? 5;
              vb = r[b.github?.actions?.summary] ?? 5;
              return (va - vb) * dir;
            }
            case 'pages': {
              const pr = (m) => {
                if (m.liveCheck?.checked && !m.liveCheck.ok) return 0;
                if (m.github?.pages?.status === 'errored') return 0;
                if (m.liveCheck?.checked && m.liveCheck.ok) return 2;
                if (m.github?.pages?.enabled) return 1;
                return 3;
              };
              return (pr(a) - pr(b)) * dir;
            }
            case 'local': {
              const lr = (m) => (m.local.dirtyCount > 0 ? 0 : m.local.submoduleState !== 'clean' ? 1 : m.github?.localBehindBy > 0 ? 2 : 3);
              return (lr(a) - lr(b)) * dir;
            }
            case 'pushed':
              va = a.github?.repo?.pushedAt ? Date.parse(a.github.repo.pushedAt) : -1;
              vb = b.github?.repo?.pushedAt ? Date.parse(b.github.repo.pushedAt) : -1;
              return (va - vb) * dir;
            default:
              return 0;
          }
        });
      }

      function renderHeader() {
        if (!REPORT) return;
        const rootName = REPORT.meta?.rootName || 'Report';
        document.title = 'Uberrepo Module Health Audit — ' + rootName;
        document.getElementById('hdr-root-name').textContent = rootName;
        const rate = REPORT.meta?.rateLimit
          ? \`API Quota: <code>\${REPORT.meta.rateLimit.remaining}/\${REPORT.meta.rateLimit.limit}</code>\`
          : '';
        const mode = REPORT.meta?.offline ? '<span>Mode: <code>offline (local only)</code></span>' : '';
        const src = DATA_SOURCE ? \`<span>Source: <code>\${esc(DATA_SOURCE)}</code></span>\` : '';
        document.getElementById('hdr-meta').innerHTML = [
          REPORT.meta?.generatedAt ? \`<span>Generated: <code>\${esc(new Date(REPORT.meta.generatedAt).toLocaleString())}</code></span>\` : '',
          \`<span>Modules: <code>\${REPORT.summary?.totalModules ?? MODULES.length}</code> (\${REPORT.summary?.uniqueRepos ?? 0} unique repos)</span>\`,
          typeof REPORT.meta?.durationMs === 'number' ? \`<span>Duration: <code>\${(REPORT.meta.durationMs / 1000).toFixed(1)}s</code></span>\` : '',
          rate,
          mode,
          src,
        ].filter(Boolean).join('');
      }

      function renderKpis() {
        const s = REPORT.summary;
        const cards = [
          { key: 'all', label: 'Total Modules', value: s.totalModules, sub: s.uniqueRepos + ' unique GitHub repos', cls: 'c-accent' },
          { key: 'healthy', label: 'Healthy', value: s.healthy, sub: Math.round((s.healthy / Math.max(1, s.totalModules)) * 100) + '% of tree', cls: 'c-ok' },
          { key: 'warning', label: 'Warnings', value: s.warning, sub: 'Drift / unreleased / stale', cls: 'c-warn' },
          { key: 'critical', label: 'Critical', value: s.critical, sub: 'Broken CI / Pages / errors', cls: 'c-crit' },
          { key: 'ci_fail', label: 'Failing Actions', value: s.failingActions, sub: s.passingActions + ' passing', cls: s.failingActions > 0 ? 'c-crit' : 'c-ok' },
          { key: 'unreleased', label: 'Unreleased', value: s.withUnreleased, sub: s.totalUnreleasedCommits + ' commits total', cls: s.withUnreleased > 0 ? 'c-warn' : 'c-ok' },
          { key: 'pages_issue', label: 'Pages / Live Issues', value: s.pagesBroken, sub: s.pagesHealthy + ' live OK / ' + s.pagesEnabled + ' GH Pages', cls: s.pagesBroken > 0 ? 'c-crit' : 'c-ok' },
          { key: 'local_drift', label: 'Local Drift', value: s.localDrift, sub: s.dirtyModules + ' dirty · ' + s.behindRemote + ' behind', cls: s.localDrift > 0 ? 'c-purple' : 'c-ok' },
        ];
        document.getElementById('kpi-grid').innerHTML = cards.map((k) => \`
          <button class="kpi-card \${state.filter === k.key ? 'active' : ''}" data-kpi="\${k.key}">
            <div class="kpi-label">\${esc(k.label)}</div>
            <div class="kpi-value \${k.cls}">\${k.value}</div>
            <div class="kpi-sub">\${esc(k.sub)}</div>
          </button>
        \`).join('');
      }

      function renderControls() {
        const groups = ['all', ...Array.from(new Set(MODULES.map((m) => m.group)))];
        const sel = document.getElementById('group-filter');
        sel.innerHTML = groups.map((g) => \`<option value="\${esc(g)}" \${state.group === g ? 'selected' : ''}>\${g === 'all' ? 'All Groups (' + MODULES.length + ')' : esc(g)}</option>\`).join('');

        const pills = [
          { key: 'all', label: 'All' },
          { key: 'critical', label: 'Critical' },
          { key: 'warning', label: 'Warning' },
          { key: 'healthy', label: 'Healthy' },
          { key: 'ci_fail', label: 'CI Failing' },
          { key: 'unreleased', label: 'Unreleased' },
          { key: 'pages_issue', label: 'Pages Issues' },
          { key: 'local_drift', label: 'Local Drift' },
          { key: 'archived', label: 'Archived' },
        ];
        document.getElementById('filter-pills').innerHTML = pills.map((p) => \`
          <button class="pill-btn \${state.filter === p.key ? 'active' : ''}" data-filter="\${p.key}">\${esc(p.label)}</button>
        \`).join('');
      }

      function badgeHealth(h) {
        const map = {
          healthy: ['badge-ok', 'Healthy'],
          warning: ['badge-warn', 'Warning'],
          critical: ['badge-crit', 'Critical'],
          archived: ['badge-info', 'Archived'],
          unknown: ['badge-info', 'Unknown'],
        };
        const [cls, label] = map[h.status] || ['badge-info', h.status];
        const count = (h.findings || []).length;
        const sub = count > 0 ? \`<span class="sub-text">\${count} issue\${count === 1 ? '' : 's'} (score \${h.score})</span>\` : \`<span class="sub-text">score \${h.score}</span>\`;
        return \`<span class="badge \${cls}"><span class="dot"></span>\${label}</span>\${sub}\`;
      }

      function badgeRelease(m) {
        const gh = m.github;
        if (!gh || gh.error) return '<span class="badge badge-info">—</span>';
        const rel = gh.latestRelease;
        if (rel) {
          const pre = rel.prerelease ? ' (pre)' : '';
          const link = rel.url ? \`<a href="\${esc(rel.url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">\${esc(rel.tag)}\${pre}</a>\` : esc(rel.tag + pre);
          return \`<span class="mono">\${link}</span><span class="sub-text">\${relTime(rel.publishedAt)}</span>\`;
        }
        if (gh.latestTag) {
          return \`<span class="badge badge-info">tag: \${esc(gh.latestTag.name)}</span><span class="sub-text">no GH release</span>\`;
        }
        return '<span class="badge badge-info">None</span>';
      }

      function badgeUnreleased(m) {
        const u = m.github?.unreleased;
        if (!u) return '<span class="sub-text">—</span>';
        if (u.aheadBy === 0) {
          return '<span class="badge badge-ok">0</span><span class="sub-text">up to date</span>';
        }
        if (typeof u.aheadBy === 'number' && u.aheadBy > 0) {
          const cls = u.aheadBy >= 20 ? 'badge-warn' : 'badge-accent';
          const base = u.baseRef ? \`since \${esc(u.baseRef)}\` : '';
          return \`<span class="badge \${cls}">+\${u.aheadBy}</span><span class="sub-text">\${base}</span>\`;
        }
        return \`<span class="sub-text">\${esc(u.note || '—')}</span>\`;
      }

      function badgeActions(m) {
        const a = m.github?.actions;
        if (!a) return '<span class="sub-text">—</span>';
        if (a.summary === 'none') {
          if (m.local?.hasWorkflows) {
            return '<span class="badge badge-info">No runs</span><span class="sub-text">workflows present</span>';
          }
          return '<span class="sub-text">No workflows</span>';
        }
        const map = {
          passing: ['badge-ok', 'Passing'],
          failing: ['badge-crit', 'Failing'],
          in_progress: ['badge-accent', 'Running'],
          cancelled: ['badge-warn', 'Cancelled'],
        };
        const [cls, label] = map[a.summary] || ['badge-info', a.summary];
        const latest = a.runs?.[0];
        const sub = latest ? \`\${esc(latest.name)} · \${relTime(latest.updatedAt)}\` : '';
        return \`<span class="badge \${cls}"><span class="dot"></span>\${label}</span><span class="sub-text">\${sub}</span>\`;
      }

      function badgePages(m) {
        const p = m.github?.pages;
        const live = m.liveCheck;
        if (!p?.enabled && !live?.url) {
          return '<span class="sub-text">Not configured</span>';
        }
        const parts = [];
        if (p?.enabled) {
          const pCls = p.status === 'built' ? 'badge-ok' : p.status === 'errored' ? 'badge-crit' : 'badge-warn';
          parts.push(\`<span class="badge \${pCls}">GH: \${esc(p.status || 'enabled')}</span>\`);
        }
        if (live?.checked) {
          const lCls = live.ok ? 'badge-ok' : 'badge-crit';
          const lLabel = live.ok ? \`HTTP \${live.status} (\${live.latencyMs}ms)\` : (live.status ? \`HTTP \${live.status}\` : 'Unreachable');
          parts.push(\`<span class="badge \${lCls}">\${esc(lLabel)}</span>\`);
        }
        const url = live?.url || p?.url;
        const host = url ? url.replace(/^https?:\\/\\//, '').replace(/\\/$/, '') : '';
        const link = url ? \`<span class="sub-text"><a href="\${esc(url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">\${esc(host)}</a></span>\` : '';
        return \`<div style="display:flex;flex-wrap:wrap;gap:4px;">\${parts.join('')}</div>\${link}\`;
      }

      function badgeLocal(m) {
        const g = m.local;
        const tags = [];
        if (g.submoduleState === 'uninitialized') {
          tags.push('<span class="badge badge-warn">uninit</span>');
        } else if (g.submoduleState === 'conflict') {
          tags.push('<span class="badge badge-crit">conflict</span>');
        } else if (g.submoduleState === 'modified') {
          tags.push('<span class="badge badge-purple">+gitlink</span>');
        }
        if (g.dirtyCount > 0) {
          tags.push(\`<span class="badge badge-warn">\${g.dirtyCount} dirty</span>\`);
        }
        if (m.github?.localBehindBy > 0) {
          tags.push(\`<span class="badge badge-warn">-\${m.github.localBehindBy} behind</span>\`);
        }
        if (tags.length === 0) {
          tags.push('<span class="badge badge-ok">clean</span>');
        }
        const ref = g.branch || (g.sha ? g.sha.slice(0, 7) : '—');
        return \`<div style="display:flex;flex-wrap:wrap;gap:4px;">\${tags.join('')}</div><span class="sub-text mono">\${esc(ref)}</span>\`;
      }

      function renderDetail(m) {
        const gh = m.github || {};
        const repo = gh.repo || {};
        const pages = gh.pages || {};
        const live = m.liveCheck || {};
        const actions = gh.actions || {};
        const unrel = gh.unreleased || {};
        const findings = m.health?.findings || [];

        const findingsHtml = findings.length === 0
          ? '<span class="badge badge-ok">No issues detected</span>'
          : \`<ul class="finding-list">\${findings.map((f) => {
              const cls = f.severity === 'critical' ? 'badge-crit' : f.severity === 'warning' ? 'badge-warn' : 'badge-info';
              return \`<li><span class="badge \${cls}">\${esc(f.severity)}</span><span>\${esc(f.message)}</span></li>\`;
            }).join('')}</ul>\`;

        const runsHtml = (actions.runs || []).length === 0
          ? '<div class="sub-text">No recent workflow runs.</div>'
          : \`<ul class="item-list">\${actions.runs.slice(0, 6).map((r) => {
              const st = r.conclusion || r.status || 'unknown';
              const cls = st === 'success' ? 'badge-ok' : (st === 'failure' || st === 'timed_out') ? 'badge-crit' : st === 'in_progress' || st === 'queued' ? 'badge-accent' : 'badge-warn';
              return \`<li>
                <div>
                  <a href="\${esc(r.url)}" target="_blank" rel="noopener">\${esc(r.name)}</a>
                  <span class="sub-text mono">\${esc(r.branch || '')} · \${esc(r.event || '')}</span>
                </div>
                <div style="text-align:right;white-space:nowrap;">
                  <span class="badge \${cls}">\${esc(st)}</span>
                  <span class="sub-text">\${relTime(r.updatedAt)}</span>
                </div>
              </li>\`;
            }).join('')}</ul>\`;

        const commitsHtml = (unrel.commits || []).length === 0
          ? \`<div class="sub-text">\${esc(unrel.note || 'No unreleased commits.')}</div>\`
          : \`<ul class="item-list">\${unrel.commits.slice(0, 8).map((c) => \`<li>
              <div>
                <a class="mono" href="\${esc(c.url)}" target="_blank" rel="noopener">\${esc(c.sha)}</a>
                <span class="commit-msg" title="\${esc(c.message)}">\${esc(c.message)}</span>
              </div>
              <span class="sub-text" style="white-space:nowrap;">\${relTime(c.date)}</span>
            </li>\`).join('')}\${unrel.aheadBy > 8 && unrel.compareUrl ? \`<li><a href="\${esc(unrel.compareUrl)}" target="_blank" rel="noopener">View all \${unrel.aheadBy} commits on GitHub →</a></li>\` : ''}</ul>\`;

        return \`
          <tr class="detail-row">
            <td colspan="8">
              <div class="detail-box">
                <div class="detail-card">
                  <h4>Health Findings <span>score \${m.health.score}/100</span></h4>
                  \${findingsHtml}
                </div>

                <div class="detail-card">
                  <h4>Repository &amp; Local Git</h4>
                  <dl class="kv-list">
                    <dt>Path</dt><dd class="mono">\${esc(m.path)} (depth \${m.depth})</dd>
                    <dt>Remote</dt><dd>\${m.repoUrl ? \`<a href="\${esc(m.repoUrl)}" target="_blank" rel="noopener">\${esc(m.repoSlug || m.repoUrl)}</a>\` : '—'}</dd>
                    <dt>Default Branch</dt><dd class="mono">\${esc(repo.defaultBranch || '—')} \${repo.visibility ? '(' + esc(repo.visibility) + ')' : ''}</dd>
                    <dt>Local HEAD</dt><dd class="mono">\${esc(m.local.sha ? m.local.sha.slice(0, 10) : '—')} \${m.local.branch ? '(' + esc(m.local.branch) + ')' : '(detached)'}</dd>
                    <dt>Remote HEAD</dt><dd class="mono">\${esc(gh.defaultBranchSha ? gh.defaultBranchSha.slice(0, 10) : '—')}\${gh.localBehindBy > 0 ? \` <span class="c-warn">(\${gh.localBehindBy} commits behind)</span>\` : ''}</dd>
                    <dt>Submodule</dt><dd>\${esc(m.local.submoduleState)}\${m.local.dirtyCount > 0 ? \` · \${m.local.dirtyCount} dirty file(s)\` : ''}</dd>
                    <dt>Issues / PRs</dt><dd>\${repo.openIssues ?? '—'} open issues · \${gh.openPrCount ?? '—'} open PRs</dd>
                    <dt>License</dt><dd>\${esc(repo.license || 'None')}</dd>
                  </dl>
                </div>

                <div class="detail-card">
                  <h4>Recent Actions Runs</h4>
                  \${runsHtml}
                </div>

                <div class="detail-card">
                  <h4>Unreleased Commits \${unrel.compareUrl ? \`<a href="\${esc(unrel.compareUrl)}" target="_blank" rel="noopener">compare</a>\` : ''}</h4>
                  \${commitsHtml}
                </div>

                <div class="detail-card">
                  <h4>Pages &amp; Live URL Validity</h4>
                  <dl class="kv-list">
                    <dt>GH Pages</dt><dd>\${pages.enabled ? esc(pages.status || 'enabled') : 'Not enabled'}</dd>
                    \${pages.enabled ? \`
                      <dt>Build Type</dt><dd>\${esc(pages.buildType || '—')}\${pages.sourceBranch ? ' (' + esc(pages.sourceBranch) + (pages.sourcePath ? ':' + esc(pages.sourcePath) : '') + ')' : ''}</dd>
                      <dt>HTTPS</dt><dd>\${pages.httpsEnforced ? 'Enforced' : 'Not enforced'}\${pages.httpsCertState ? ' · cert: ' + esc(pages.httpsCertState) : ''}</dd>
                      \${pages.cname ? \`<dt>CNAME</dt><dd class="mono">\${esc(pages.cname)}</dd>\` : ''}
                      \${pages.buildError ? \`<dt>Build Error</dt><dd class="c-crit">\${esc(pages.buildError)}</dd>\` : ''}
                    \` : ''}
                    <dt>Checked URL</dt><dd>\${live.url ? \`<a href="\${esc(live.url)}" target="_blank" rel="noopener">\${esc(live.url)}</a>\` : '—'}</dd>
                    \${live.checked ? \`
                      <dt>HTTP Result</dt><dd class="\${live.ok ? 'c-ok' : 'c-crit'}">\${live.status ? 'HTTP ' + live.status : 'Error'} · \${live.latencyMs}ms\${live.error ? ' — ' + esc(live.error) : ''}</dd>
                      \${live.finalUrl && live.finalUrl !== live.url ? \`<dt>Final URL</dt><dd class="mono">\${esc(live.finalUrl)}</dd>\` : ''}
                      \${live.title ? \`<dt>Page Title</dt><dd>\${esc(live.title)}</dd>\` : ''}
                      \${live.contentType ? \`<dt>Content-Type</dt><dd class="mono">\${esc(live.contentType)}</dd>\` : ''}
                    \` : ''}
                  </dl>
                </div>
              </div>
            </td>
          </tr>
        \`;
      }

      function treePrefix(m) {
        if (state.view !== 'tree' || m.depth === 0) return '';
        return '  '.repeat(m.depth - 1) + '└─ ';
      }

      function renderTable() {
        const filtered = sortModules(MODULES.filter(matchesFilter));
        const tbody = document.getElementById('tbody');
        const empty = document.getElementById('empty-state');

        if (filtered.length === 0) {
          tbody.innerHTML = '';
          empty.style.display = 'block';
        } else {
          empty.style.display = 'none';
          tbody.innerHTML = filtered.map((m) => {
            const isExp = state.expanded.has(m.path);
            const repoLink = m.repoUrl
              ? \`<a href="\${esc(m.repoUrl)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">\${esc(m.repoSlug || m.repoUrl)}</a>\`
              : esc(m.repoSlug || 'no remote');
            const pushed = m.github?.repo?.pushedAt;
            const row = \`
              <tr class="mod-row \${isExp ? 'expanded' : ''}" data-path="\${esc(m.path)}">
                <td>
                  <div class="module-cell">
                    <span class="tree-prefix">\${esc(treePrefix(m))}</span>
                    <span class="chevron">▸</span>
                    <div>
                      <span class="mod-path">\${esc(m.path)}</span>
                      <span class="mod-repo">\${repoLink}\${m.duplicateOf ? ' <span class="badge badge-info">shared</span>' : ''}</span>
                    </div>
                  </div>
                </td>
                <td>\${badgeHealth(m.health)}</td>
                <td>\${badgeRelease(m)}</td>
                <td>\${badgeUnreleased(m)}</td>
                <td>\${badgeActions(m)}</td>
                <td>\${badgePages(m)}</td>
                <td>\${badgeLocal(m)}</td>
                <td>
                  <span>\${relTime(pushed)}</span>
                  <span class="sub-text">\${shortDate(pushed)}</span>
                </td>
              </tr>
            \`;
            return isExp ? row + renderDetail(m) : row;
          }).join('');
        }

        // Update sort indicators
        document.querySelectorAll('thead th.sortable').forEach((th) => {
          const ind = th.querySelector('.sort-ind');
          if (state.view === 'flat' && th.dataset.sort === state.sortKey) {
            ind.textContent = state.sortDir === 'asc' ? '▲' : '▼';
          } else {
            ind.textContent = '';
          }
        });

        document.getElementById('footer').innerHTML = \`
          <span>Showing <strong>\${filtered.length}</strong> of \${MODULES.length} modules (\${state.view === 'tree' ? 'nested tree order' : 'sorted by ' + state.sortKey}).</span>
          <span>Click any row to expand details · Press <code>/</code> to search</span>
        \`;
      }

      function showStatus(html, { isError = false } = {}) {
        const banner = document.getElementById('status-banner');
        banner.innerHTML = html;
        banner.classList.add('visible');
        banner.classList.toggle('error', isError);
      }

      function hideStatus() {
        const banner = document.getElementById('status-banner');
        banner.classList.remove('visible', 'error');
        banner.innerHTML = '';
      }

      function loadReportData(data, sourceLabel) {
        if (!data || !Array.isArray(data.modules)) {
          throw new Error('Invalid audit report JSON: missing "modules" array.');
        }
        REPORT = data;
        MODULES = data.modules;
        DATA_SOURCE = sourceLabel;
        hideStatus();
        renderAll();
      }

      async function fetchReport(url) {
        currentDataUrl = url;
        document.getElementById('hdr-root-name').textContent = 'Loading…';
        showStatus(\`<h2>Loading report data…</h2><p>Fetching <code>\${esc(url)}</code></p>\`);
        try {
          const res = await fetch(url, { cache: 'no-store' });
          if (!res.ok) {
            throw new Error(\`HTTP \${res.status} \${res.statusText || ''}\`.trim());
          }
          const data = await res.json();
          loadReportData(data, url);
        } catch (err) {
          const isFileProto = window.location.protocol === 'file:';
          const hint = isFileProto
            ? '<p>Browsers block <code>fetch()</code> for local <code>file://</code> pages. Serve this directory over HTTP (e.g. <code>npx serve reports</code> or <code>python3 -m http.server</code>), or open the JSON file directly below.</p>'
            : '<p>Verify that the JSON file exists at the configured path, pass <code>?data=path/to/module-health.json</code>, or load a local JSON file below.</p>';
          document.getElementById('hdr-root-name').textContent = 'Not Loaded';
          showStatus(
            \`<h2>Unable to load audit JSON</h2>
            <p>Failed to load <code>\${esc(url)}</code>: \${esc(err.message || String(err))}</p>
            \${hint}
            <div class="status-actions">
              <button class="btn active" id="btn-status-open">Open JSON File…</button>
              <button class="btn" id="btn-status-retry">Retry Fetch</button>
            </div>\`,
            { isError: true }
          );
          document.getElementById('btn-status-open')?.addEventListener('click', () => {
            document.getElementById('file-input').click();
          });
          document.getElementById('btn-status-retry')?.addEventListener('click', () => {
            fetchReport(currentDataUrl);
          });
        }
      }

      function loadFileObject(file) {
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          try {
            const parsed = JSON.parse(String(reader.result || ''));
            loadReportData(parsed, file.name);
          } catch (err) {
            showStatus(
              \`<h2>Invalid JSON file</h2><p>Could not parse <code>\${esc(file.name)}</code>: \${esc(err.message || String(err))}</p>\`,
              { isError: true }
            );
          }
        };
        reader.onerror = () => {
          showStatus(\`<h2>File read error</h2><p>Could not read <code>\${esc(file.name)}</code>.</p>\`, { isError: true });
        };
        reader.readAsText(file);
      }

      function renderAll() {
        if (!REPORT) return;
        renderHeader();
        renderKpis();
        renderControls();
        renderTable();
      }

      // Event Listeners
      document.getElementById('btn-load-file').addEventListener('click', () => {
        document.getElementById('file-input').click();
      });

      document.getElementById('file-input').addEventListener('change', (e) => {
        const file = e.target.files?.[0];
        if (file) loadFileObject(file);
        e.target.value = '';
      });

      document.getElementById('btn-reload').addEventListener('click', () => {
        fetchReport(currentDataUrl);
      });

      let dragDepth = 0;
      const dropOverlay = document.getElementById('drop-overlay');
      window.addEventListener('dragenter', (e) => {
        if (e.dataTransfer?.types?.includes('Files')) {
          dragDepth++;
          dropOverlay.classList.add('active');
        }
      });
      window.addEventListener('dragleave', () => {
        dragDepth = Math.max(0, dragDepth - 1);
        if (dragDepth === 0) dropOverlay.classList.remove('active');
      });
      window.addEventListener('dragover', (e) => {
        e.preventDefault();
      });
      window.addEventListener('drop', (e) => {
        e.preventDefault();
        dragDepth = 0;
        dropOverlay.classList.remove('active');
        const file = e.dataTransfer?.files?.[0];
        if (file) loadFileObject(file);
      });

      document.getElementById('kpi-grid').addEventListener('click', (e) => {
        if (!REPORT) return;
        const card = e.target.closest('.kpi-card');
        if (!card) return;
        const k = card.dataset.kpi;
        state.filter = state.filter === k ? 'all' : k;
        renderKpis();
        renderControls();
        renderTable();
      });

      document.getElementById('filter-pills').addEventListener('click', (e) => {
        const btn = e.target.closest('.pill-btn');
        if (!btn) return;
        state.filter = btn.dataset.filter;
        renderKpis();
        renderControls();
        renderTable();
      });

      document.getElementById('group-filter').addEventListener('change', (e) => {
        state.group = e.target.value;
        renderTable();
      });

      document.getElementById('search').addEventListener('input', (e) => {
        state.search = e.target.value.trim();
        renderTable();
      });

      document.getElementById('view-tree').addEventListener('click', () => {
        state.view = 'tree';
        document.getElementById('view-tree').classList.add('active');
        document.getElementById('view-flat').classList.remove('active');
        renderTable();
      });

      document.getElementById('view-flat').addEventListener('click', () => {
        state.view = 'flat';
        document.getElementById('view-flat').classList.add('active');
        document.getElementById('view-tree').classList.remove('active');
        renderTable();
      });

      document.querySelector('thead').addEventListener('click', (e) => {
        const th = e.target.closest('th.sortable');
        if (!th) return;
        const key = th.dataset.sort;
        if (state.view !== 'flat') {
          state.view = 'flat';
          document.getElementById('view-tree').classList.remove('active');
          document.getElementById('view-flat').classList.add('active');
          state.sortKey = key;
          state.sortDir = 'asc';
        } else if (state.sortKey === key) {
          state.sortDir = state.sortDir === 'asc' ? 'desc' : 'asc';
        } else {
          state.sortKey = key;
          state.sortDir = 'asc';
        }
        renderTable();
      });

      document.getElementById('tbody').addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const row = e.target.closest('tr.mod-row');
        if (!row) return;
        const p = row.dataset.path;
        if (state.expanded.has(p)) state.expanded.delete(p);
        else state.expanded.add(p);
        renderTable();
      });

      document.getElementById('btn-expand-all').addEventListener('click', () => {
        const visible = MODULES.filter(matchesFilter);
        const allOpen = visible.length > 0 && visible.every((m) => state.expanded.has(m.path));
        if (allOpen) {
          state.expanded.clear();
          document.getElementById('btn-expand-all').textContent = 'Expand All';
        } else {
          visible.forEach((m) => state.expanded.add(m.path));
          document.getElementById('btn-expand-all').textContent = 'Collapse All';
        }
        renderTable();
      });

      document.getElementById('btn-theme').addEventListener('click', () => {
        const html = document.documentElement;
        const next = html.dataset.theme === 'dark' ? 'light' : 'dark';
        html.dataset.theme = next;
        document.getElementById('btn-theme').textContent = next === 'dark' ? 'Light Mode' : 'Dark Mode';
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === '/' && document.activeElement?.tagName !== 'INPUT') {
          e.preventDefault();
          document.getElementById('search').focus();
        }
      });

      // Initial load: explicit ?data= URL wins, then embedded JSON fallback, then default JSON URL
      const embeddedEl = document.getElementById('audit-data');
      if (!queryDataUrl && embeddedEl && embeddedEl.textContent.trim()) {
        try {
          loadReportData(JSON.parse(embeddedEl.textContent), 'embedded');
        } catch (err) {
          showStatus(\`<h2>Embedded JSON error</h2><p>\${esc(err.message || String(err))}</p>\`, { isError: true });
        }
      } else {
        fetchReport(currentDataUrl);
      }
    })();
  </script>
</body>
</html>
`;
}
