/**
 * scripts/crawl-report-html.mjs
 *
 * Generates a self-contained, interactive HTML page-level map dashboard
 * from the JSON crawl payload produced by scripts/crawl-sites.mjs.
 */

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function safeJsonEmbed(data) {
  return JSON.stringify(data)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

export function renderCrawlHtmlReport(report) {
  const title = 'Cognotik Site Map & Health Report';
  const embeddedData = safeJsonEmbed(report);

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
      --cyan: #22d3ee;
      --cyan-bg: rgba(34, 211, 238, 0.14);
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
      --cyan: #0891b2;
      --cyan-bg: rgba(8, 145, 178, 0.12);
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
      max-width: 1640px;
      margin: 0 auto;
      padding: 22px 24px 64px;
    }

    .header {
      display: flex;
      flex-wrap: wrap;
      align-items: flex-start;
      justify-content: space-between;
      gap: 16px;
      margin-bottom: 20px;
    }
    .header h1 {
      margin: 0 0 4px;
      font-size: 22px;
      font-weight: 700;
      letter-spacing: -0.02em;
    }
    .header .subtitle {
      color: var(--text-muted);
      font-size: 13px;
    }
    .header-actions {
      display: flex;
      gap: 8px;
      flex-wrap: wrap;
    }

    .btn {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      padding: 7px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-card);
      color: var(--text);
      font-size: 12.5px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s;
    }
    .btn:hover { background: var(--bg-hover); border-color: var(--accent); }
    .btn.active { background: var(--accent-soft); border-color: var(--accent); color: var(--accent); }

    /* KPI Grid */
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(185px, 1fr));
      gap: 12px;
      margin-bottom: 20px;
    }
    .kpi {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px 16px;
      cursor: pointer;
      transition: border-color 0.15s, transform 0.12s;
    }
    .kpi:hover { border-color: var(--accent); transform: translateY(-1px); }
    .kpi-label {
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: var(--text-muted);
      margin-bottom: 6px;
    }
    .kpi-value {
      font-size: 26px;
      font-weight: 700;
      letter-spacing: -0.02em;
      line-height: 1.1;
    }
    .kpi-sub {
      font-size: 12px;
      color: var(--text-muted);
      margin-top: 6px;
    }
    .kpi.ok .kpi-value { color: var(--ok); }
    .kpi.warn .kpi-value { color: var(--warn); }
    .kpi.crit .kpi-value { color: var(--crit); }
    .kpi.accent .kpi-value { color: var(--accent); }

    /* Alert Summary Panel */
    .summary-panel {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 14px 18px;
      margin-bottom: 20px;
    }
    .summary-panel h2 {
      margin: 0 0 10px;
      font-size: 14px;
      font-weight: 600;
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .alert-list {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
      gap: 8px;
      max-height: 220px;
      overflow-y: auto;
    }
    .alert-item {
      display: flex;
      align-items: flex-start;
      justify-content: space-between;
      gap: 10px;
      padding: 8px 10px;
      border-radius: 7px;
      background: var(--bg-detail);
      border: 1px solid var(--border-subtle);
      font-size: 12.5px;
      cursor: pointer;
    }
    .alert-item:hover { border-color: var(--accent); }
    .alert-url {
      font-family: var(--mono);
      font-size: 11.5px;
      word-break: break-all;
      color: var(--text);
    }
    .alert-meta {
      color: var(--text-muted);
      font-size: 11.5px;
      margin-top: 2px;
    }

    /* Section Tabs */
    .tabs {
      display: flex;
      gap: 6px;
      margin-bottom: 14px;
      border-bottom: 1px solid var(--border);
      padding-bottom: 10px;
    }

    /* Toolbar */
    .toolbar {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
      margin-bottom: 14px;
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      padding: 12px 14px;
    }
    .search-input {
      flex: 1 1 260px;
      padding: 8px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-detail);
      color: var(--text);
      font-size: 13px;
      outline: none;
    }
    .search-input:focus { border-color: var(--accent); }
    .select {
      padding: 8px 10px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--bg-detail);
      color: var(--text);
      font-size: 12.5px;
    }
    .count-label {
      color: var(--text-muted);
      font-size: 12.5px;
      margin-left: auto;
    }

    /* Tables */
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
      font-size: 13px;
    }
    th {
      text-align: left;
      padding: 11px 12px;
      font-size: 11.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
      background: var(--bg-elev);
      border-bottom: 1px solid var(--border);
      white-space: nowrap;
    }
    td {
      padding: 10px 12px;
      border-bottom: 1px solid var(--border-subtle);
      vertical-align: middle;
    }
    tr.data-row { cursor: pointer; transition: background 0.12s; }
    tr.data-row:hover { background: var(--bg-hover); }
    tr.detail-row td {
      background: var(--bg-detail);
      padding: 16px 18px;
      border-bottom: 1px solid var(--border);
    }

    /* Badges */
    .badge {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 2px 8px;
      border-radius: 999px;
      font-size: 11.5px;
      font-weight: 600;
      white-space: nowrap;
    }
    .badge.ok { background: var(--ok-bg); color: var(--ok); }
    .badge.warn { background: var(--warn-bg); color: var(--warn); }
    .badge.crit { background: var(--crit-bg); color: var(--crit); }
    .badge.info { background: var(--info-bg); color: var(--info); }
    .badge.purple { background: var(--purple-bg); color: var(--purple); }
    .badge.cyan { background: var(--cyan-bg); color: var(--cyan); }
    .badge.accent { background: var(--accent-soft); color: var(--accent); }

    .mono { font-family: var(--mono); }
    .muted { color: var(--text-muted); }
    .dim { color: var(--text-dim); }

    /* Snapshot Thumbnails */
    .thumb {
      width: 96px;
      height: 60px;
      object-fit: cover;
      object-position: top;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--bg-detail);
      display: block;
      cursor: zoom-in;
      transition: transform 0.15s, border-color 0.15s;
    }
    .thumb:hover { transform: scale(1.06); border-color: var(--accent); }
    .thumb-placeholder {
      width: 96px;
      height: 60px;
      border-radius: 6px;
      border: 1px dashed var(--border);
      display: flex;
      align-items: center;
      justify-content: center;
      font-size: 11px;
      color: var(--text-dim);
    }

    /* Detail Grid */
    .detail-grid {
      display: grid;
      grid-template-columns: 320px 1fr;
      gap: 18px;
      align-items: start;
    }
    @media (max-width: 960px) {
      .detail-grid { grid-template-columns: 1fr; }
    }
    .detail-snap {
      width: 100%;
      border-radius: 8px;
      border: 1px solid var(--border);
      cursor: zoom-in;
      display: block;
    }
    .detail-section {
      margin-bottom: 14px;
    }
    .detail-section h3 {
      margin: 0 0 8px;
      font-size: 12.5px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-muted);
    }
    .console-box {
      background: #070b12;
      color: #dbe6f5;
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px 12px;
      font-family: var(--mono);
      font-size: 11.5px;
      max-height: 280px;
      overflow-y: auto;
      line-height: 1.5;
    }
    [data-theme="light"] .console-box {
      background: #0f172a;
      color: #e2e8f0;
    }
    .log-line {
      padding: 3px 0;
      border-bottom: 1px solid rgba(148, 163, 184, 0.12);
      word-break: break-word;
    }
    .log-line:last-child { border-bottom: none; }
    .log-error { color: #fca5a5; }
    .log-warning { color: #fcd34d; }
    .log-info { color: #93c5fd; }
    .log-log { color: #cbd5e1; }
    .log-debug { color: #94a3b8; }

    .finding-item {
      padding: 7px 10px;
      border-radius: 6px;
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      margin-bottom: 6px;
      font-size: 12.5px;
    }

    .observers-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(220px, 1fr));
      gap: 8px;
    }
    .observer-card {
      background: var(--bg-card);
      border: 1px solid var(--border-subtle);
      border-radius: 7px;
      padding: 8px 10px;
      font-size: 12px;
    }

    /* Lightbox Modal */
    .modal {
      position: fixed;
      inset: 0;
      background: rgba(5, 8, 15, 0.85);
      display: none;
      align-items: center;
      justify-content: center;
      z-index: 1000;
      padding: 24px;
    }
    .modal.open { display: flex; }
    .modal-inner {
      max-width: 92vw;
      max-height: 92vh;
      display: flex;
      flex-direction: column;
      gap: 10px;
      align-items: center;
    }
    .modal-inner img {
      max-width: 100%;
      max-height: 82vh;
      border-radius: 10px;
      border: 1px solid var(--border);
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
    }
    .modal-caption {
      color: #e2e8f0;
      font-family: var(--mono);
      font-size: 12.5px;
      text-align: center;
    }

    .edge-chips {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    .edge-chip {
      font-family: var(--mono);
      font-size: 11.5px;
      padding: 4px 8px;
      border-radius: 6px;
      background: var(--bg-detail);
      border: 1px solid var(--border-subtle);
      color: var(--text-muted);
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <h1>Cognotik Site Map &amp; Page Health Report</h1>
        <div class="subtitle" id="metaSubtitle"></div>
      </div>
      <div class="header-actions">
        <button class="btn" id="themeBtn">Toggle Theme</button>
        <button class="btn" id="downloadJsonBtn">Download JSON</button>
      </div>
    </div>

    <div class="kpi-grid" id="kpiGrid"></div>
    <div class="summary-panel" id="warningsErrorsPanel"></div>

    <div class="tabs">
      <button class="btn active" data-tab="pages">Page-Level Map</button>
      <button class="btn" data-tab="sites">Sites Overview &amp; Link Graph</button>
    </div>

    <div id="pagesView">
      <div class="toolbar">
        <input class="search-input" id="searchInput" type="search" placeholder="Search URL, title, console log, or Site Doctor finding..." />
        <select class="select" id="categoryFilter">
          <option value="all">All Sources</option>
          <option value="webring">Webring</option>
          <option value="cognotik-linked">Discovered *.cognotik.com</option>
          <option value="github-pages">GitHub Pages</option>
        </select>
        <select class="select" id="siteFilter">
          <option value="all">All Sites</option>
        </select>
        <select class="select" id="statusFilter">
          <option value="all">All Pages</option>
          <option value="error">Errors Only</option>
          <option value="warning">Warnings Only</option>
          <option value="issues">Any Warnings or Errors</option>
          <option value="console-error">Console Errors</option>
          <option value="console-warn">Console Warnings</option>
          <option value="page-error">Uncaught Page Errors</option>
          <option value="http-error">HTTP &gt;= 400 / Failed</option>
          <option value="sitedr-issue">Site Doctor Issues</option>
          <option value="healthy">Healthy Only</option>
        </select>
        <span class="count-label" id="pageCountLabel"></span>
      </div>

      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Snapshot</th>
              <th>Page / Site</th>
              <th>HTTP</th>
              <th>Console &amp; Runtime</th>
              <th>Site Doctor</th>
              <th>Health</th>
            </tr>
          </thead>
          <tbody id="pagesBody"></tbody>
        </table>
      </div>
    </div>

    <div id="sitesView" style="display:none">
      <div class="table-wrap" style="margin-bottom:18px">
        <table>
          <thead>
            <tr>
              <th>Site</th>
              <th>Source</th>
              <th>Pages</th>
              <th>Page Health</th>
              <th>Console Err / Warn / PageErr</th>
              <th>Site Doctor</th>
              <th>Discovery</th>
            </tr>
          </thead>
          <tbody id="sitesBody"></tbody>
        </table>
      </div>
      <div class="summary-panel" id="linkGraphPanel"></div>
    </div>
  </div>

  <div class="modal" id="lightboxModal">
    <div class="modal-inner">
      <img id="lightboxImg" src="" alt="Page snapshot" />
      <div class="modal-caption" id="lightboxCaption"></div>
    </div>
  </div>

  <script id="reportData" type="application/json">${embeddedData}</script>
  <script>
    const REPORT = JSON.parse(document.getElementById('reportData').textContent);

    const state = {
      tab: 'pages',
      search: '',
      category: 'all',
      site: 'all',
      status: 'all',
      expandedUrl: null,
      logFilter: 'all',
    };

    function esc(s) {
      return String(s ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
    }

    function catBadge(cat) {
      if (cat === 'webring') return '<span class="badge accent">Webring</span>';
      if (cat === 'cognotik-linked') return '<span class="badge cyan">*.cognotik.com</span>';
      return '<span class="badge purple">GitHub Pages</span>';
    }

    function healthBadge(st) {
      if (st === 'healthy') return '<span class="badge ok">Healthy</span>';
      if (st === 'warning') return '<span class="badge warn">Warning</span>';
      return '<span class="badge crit">Error</span>';
    }

    function httpBadge(st) {
      if (!st) return '<span class="badge crit">ERR</span>';
      if (st >= 200 && st < 300) return '<span class="badge ok">' + st + '</span>';
      if (st >= 300 && st < 400) return '<span class="badge info">' + st + '</span>';
      return '<span class="badge crit">' + st + '</span>';
    }

    function initMeta() {
      const m = REPORT.meta || {};
      const dur = ((m.durationMs || 0) / 1000).toFixed(1);
      document.getElementById('metaSubtitle').textContent =
        'Generated ' + new Date(m.generatedAt).toLocaleString() +
        ' • Duration ' + dur + 's' +
        ' • Site Doctor + Playwright (' + (m.playwrightEnabled ? 'snapshots & console logs captured' : 'Playwright disabled') + ')';
    }

    function renderKpis() {
      const s = REPORT.summary;
      const cards = [
        {
          label: 'Total Sites',
          value: s.totalSites,
          sub: 'Webring: ' + s.byCategory.webring + ' • *.cognotik.com: ' + s.byCategory.cognotikLinked + ' • GH Pages: ' + s.byCategory.githubPages,
          cls: 'accent',
          onClick: () => switchTab('sites'),
        },
        {
          label: 'Total Pages',
          value: s.totalPages,
          sub: 'Healthy: ' + s.healthyPages + ' • Warn: ' + s.warningPages + ' • Error: ' + s.errorPages,
          cls: s.errorPages > 0 ? 'crit' : s.warningPages > 0 ? 'warn' : 'ok',
          onClick: () => applyQuickFilter('all'),
        },
        {
          label: 'Console Errors',
          value: s.totalConsoleErrors,
          sub: s.pagesWithConsoleErrors + ' page(s) • ' + s.totalPageErrors + ' uncaught pageerror(s)',
          cls: s.totalConsoleErrors + s.totalPageErrors > 0 ? 'crit' : 'ok',
          onClick: () => applyQuickFilter('console-error'),
        },
        {
          label: 'Console Warnings',
          value: s.totalConsoleWarnings,
          sub: s.pagesWithConsoleWarnings + ' page(s) with console.warn',
          cls: s.totalConsoleWarnings > 0 ? 'warn' : 'ok',
          onClick: () => applyQuickFilter('console-warn'),
        },
        {
          label: 'HTTP / Network Errors',
          value: s.httpErrorPages,
          sub: s.totalFailedRequests + ' failed subresource request(s)',
          cls: s.httpErrorPages > 0 ? 'crit' : s.totalFailedRequests > 0 ? 'warn' : 'ok',
          onClick: () => applyQuickFilter('http-error'),
        },
        {
          label: 'Site Doctor Findings',
          value: s.totalSitedrErrors + 'E / ' + s.totalSitedrWarnings + 'W',
          sub: 'SEO, TLS, Social, Robots & AI diagnostics',
          cls: s.totalSitedrErrors > 0 ? 'crit' : s.totalSitedrWarnings > 0 ? 'warn' : 'ok',
          onClick: () => applyQuickFilter('sitedr-issue'),
        },
        {
          label: 'Snapshots Captured',
          value: s.snapshotsCaptured,
          sub: 'of ' + s.totalPages + ' page(s) via Playwright',
          cls: 'ok',
          onClick: () => applyQuickFilter('all'),
        },
      ];

      const grid = document.getElementById('kpiGrid');
      grid.innerHTML = '';
      for (const c of cards) {
        const el = document.createElement('div');
        el.className = 'kpi ' + c.cls;
        el.innerHTML =
          '<div class="kpi-label">' + esc(c.label) + '</div>' +
          '<div class="kpi-value">' + esc(c.value) + '</div>' +
          '<div class="kpi-sub">' + esc(c.sub) + '</div>';
        el.addEventListener('click', c.onClick);
        grid.appendChild(el);
      }
    }

    function renderWarningsErrorsSummary() {
      const panel = document.getElementById('warningsErrorsPanel');
      const flagged = REPORT.pages.filter((p) => {
        const st = p.httpStatus ?? p.sitedr?.status ?? 0;
        const pw = p.playwright;
        return (
          st === 0 ||
          st >= 400 ||
          (pw && (pw.consoleCounts.error > 0 || pw.consoleCounts.warning > 0 || pw.pageErrors.length > 0 || !pw.loaded))
        );
      });

      if (flagged.length === 0) {
        panel.innerHTML =
          '<h2><span class="badge ok">Clean Runtime</span> No HTTP errors, console warnings, console errors, or uncaught page errors detected.</h2>';
        return;
      }

      const itemsHtml = flagged
        .map((p) => {
          const badges = [];
          const st = p.httpStatus ?? p.sitedr?.status ?? 0;
          if (st === 0 || st >= 400) badges.push('<span class="badge crit">HTTP ' + st + '</span>');
          if (p.playwright?.pageErrors?.length) {
            badges.push('<span class="badge crit">' + p.playwright.pageErrors.length + ' pageErr</span>');
          }
          if (p.playwright?.consoleCounts?.error) {
            badges.push('<span class="badge crit">' + p.playwright.consoleCounts.error + ' err</span>');
          }
          if (p.playwright?.consoleCounts?.warning) {
            badges.push('<span class="badge warn">' + p.playwright.consoleCounts.warning + ' warn</span>');
          }
          const firstMsg =
            p.playwright?.pageErrors?.[0]?.message ||
            p.playwright?.consoleLogs?.find((l) => l.type === 'error')?.text ||
            p.playwright?.consoleLogs?.find((l) => l.type === 'warning')?.text ||
            p.playwright?.loadError ||
            'HTTP ' + st;
          return (
            '<div class="alert-item" data-jump-url="' + esc(p.finalUrl) + '">' +
              '<div style="min-width:0">' +
                '<div class="alert-url">' + esc(p.finalUrl) + '</div>' +
                '<div class="alert-meta">' + esc(String(firstMsg).slice(0, 120)) + '</div>' +
              '</div>' +
              '<div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">' + badges.join('') + '</div>' +
            '</div>'
          );
        })
        .join('');

      panel.innerHTML =
        '<h2>Warnings &amp; Errors Summary <span class="badge crit">' + flagged.length + ' page(s)</span></h2>' +
        '<div class="alert-list">' + itemsHtml + '</div>';

      panel.querySelectorAll('[data-jump-url]').forEach((el) => {
        el.addEventListener('click', () => {
          const url = el.getAttribute('data-jump-url');
          switchTab('pages');
          state.search = url;
          state.status = 'all';
          state.category = 'all';
          state.site = 'all';
          state.expandedUrl = url;
          syncInputs();
          renderPages();
        });
      });
    }

    function populateSiteSelect() {
      const sel = document.getElementById('siteFilter');
      for (const s of REPORT.sites) {
        const opt = document.createElement('option');
        opt.value = s.key;
        opt.textContent = s.seedUrl + ' (' + s.stats.pageCount + ')';
        sel.appendChild(opt);
      }
    }

    function filterPages() {
      const q = state.search.trim().toLowerCase();
      return REPORT.pages.filter((p) => {
        if (state.category !== 'all' && p.siteCategory !== state.category) return false;
        if (state.site !== 'all' && p.siteKey !== state.site) return false;

        const st = p.httpStatus ?? p.sitedr?.status ?? 0;
        const pw = p.playwright;
        const sd = p.sitedr;

        if (state.status === 'error' && p.health.status !== 'error') return false;
        if (state.status === 'warning' && p.health.status !== 'warning') return false;
        if (state.status === 'issues' && p.health.status === 'healthy') return false;
        if (state.status === 'healthy' && p.health.status !== 'healthy') return false;
        if (state.status === 'console-error' && !(pw && (pw.consoleCounts.error > 0 || pw.pageErrors.length > 0))) return false;
        if (state.status === 'console-warn' && !(pw && pw.consoleCounts.warning > 0)) return false;
        if (state.status === 'page-error' && !(pw && pw.pageErrors.length > 0)) return false;
        if (state.status === 'http-error' && !(st === 0 || st >= 400 || (pw && pw.failedRequests.length > 0))) return false;
        if (state.status === 'sitedr-issue' && !(sd && (sd.diagCounts.error > 0 || sd.diagCounts.warning > 0))) return false;

        if (q) {
          const hay = [
            p.finalUrl,
            p.url,
            p.siteLabel,
            p.siteHost,
            pw?.renderedTitle,
            sd?.title,
            ...(p.health.issues || []).map((i) => i.message),
            ...(pw?.consoleLogs || []).map((l) => l.text),
            ...(pw?.pageErrors || []).map((e) => e.message),
          ]
            .filter(Boolean)
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });
    }

    function renderDetailRow(p) {
      const pw = p.playwright;
      const sd = p.sitedr;

      const snapHtml = pw?.snapshotPath
        ? '<img class="detail-snap" src="' + esc(pw.snapshotPath) + '" data-lightbox="' + esc(pw.snapshotPath) + '" data-caption="' + esc(p.finalUrl) + '" alt="Snapshot" />'
        : '<div class="thumb-placeholder" style="width:100%;height:180px">No snapshot captured</div>';

      const issuesHtml = p.health.issues.length
        ? p.health.issues
            .map(
              (i) =>
                '<div class="finding-item">' +
                '<span class="badge ' + (i.severity === 'error' ? 'crit' : 'warn') + '">' + esc(i.source) + '</span> ' +
                esc(i.message) +
                '</div>'
            )
            .join('')
        : '<div class="muted">No warnings or errors detected on this page.</div>';

      let consoleHtml = '<div class="muted">Playwright was not run on this page.</div>';
      if (pw) {
        const logs = pw.consoleLogs || [];
        const filteredLogs =
          state.logFilter === 'all'
            ? logs
            : state.logFilter === 'error'
              ? logs.filter((l) => l.type === 'error')
              : state.logFilter === 'warning'
                ? logs.filter((l) => l.type === 'warning')
                : logs.filter((l) => l.type !== 'error' && l.type !== 'warning');

        const filterBtns =
          '<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">' +
          ['all', 'error', 'warning', 'other']
            .map((f) => {
              const label =
                f === 'all'
                  ? 'All (' + logs.length + ')'
                  : f === 'error'
                    ? 'Errors (' + pw.consoleCounts.error + ')'
                    : f === 'warning'
                      ? 'Warnings (' + pw.consoleCounts.warning + ')'
                      : 'Log/Info (' + (logs.length - pw.consoleCounts.error - pw.consoleCounts.warning) + ')';
              return (
                '<button class="btn ' + (state.logFilter === f ? 'active' : '') + '" data-log-filter="' + f + '">' +
                label +
                '</button>'
              );
            })
            .join('') +
          '</div>';

        const lines = filteredLogs.length
          ? filteredLogs
              .map(
                (l) =>
                  '<div class="log-line log-' + esc(l.type) + '">' +
                  '<strong>[' + esc(l.type.toUpperCase()) + ']</strong> ' +
                  esc(l.text) +
                  (l.location ? ' <span class="dim">(' + esc(l.location) + ')</span>' : '') +
                  '</div>'
              )
              .join('')
          : '<div class="dim">(no matching console messages)</div>';

        consoleHtml = filterBtns + '<div class="console-box">' + lines + '</div>';
      }

      const pageErrorsHtml =
        pw && pw.pageErrors.length
          ? '<div class="detail-section"><h3>Uncaught Page Errors (' + pw.pageErrors.length + ')</h3><div class="console-box">' +
            pw.pageErrors
              .map(
                (e) =>
                  '<div class="log-line log-error"><strong>[PAGEERROR]</strong> ' +
                  esc(e.message) +
                  (e.stack ? '<pre style="margin:4px 0 0;white-space:pre-wrap;opacity:0.8">' + esc(e.stack) + '</pre>' : '') +
                  '</div>'
              )
              .join('') +
            '</div></div>'
          : '';

      const netIssues = [...(pw?.failedRequests || []), ...(pw?.httpErrors || [])];
      const netHtml = netIssues.length
        ? '<div class="detail-section"><h3>Failed Requests &amp; HTTP &gt;= 400 Subresources (' + netIssues.length + ')</h3><div class="console-box">' +
          (pw?.failedRequests || [])
            .map((r) => '<div class="log-line log-error">[FAILED ' + esc(r.method) + ' ' + esc(r.resourceType) + '] ' + esc(r.url) + ' — ' + esc(r.failure) + '</div>')
            .join('') +
          (pw?.httpErrors || [])
            .map((r) => '<div class="log-line log-warning">[HTTP ' + esc(r.status) + ' ' + esc(r.resourceType) + '] ' + esc(r.url) + '</div>')
            .join('') +
          '</div></div>'
        : '';

      const sdDiags = (sd?.diagnostics || []).filter((d) => d.severity === 'error' || d.severity === 'warning');
      const sdHtml = sdDiags.length
        ? '<div class="detail-section"><h3>Site Doctor Diagnostics (' + sdDiags.length + ' warnings/errors)</h3>' +
          sdDiags
            .slice(0, 20)
            .map(
              (d) =>
                '<div class="finding-item">' +
                '<span class="badge ' + (d.severity === 'error' ? 'crit' : 'warn') + '">' + esc(d.domain) + '</span> ' +
                '<strong>' + esc(d.title) + '</strong> — ' + esc(d.message) +
                (d.fix ? '<div class="muted" style="margin-top:3px">Fix: ' + esc(d.fix) + '</div>' : '') +
                '</div>'
            )
            .join('') +
          '</div>'
        : '';

      const observersHtml = sd?.observers?.length
        ? '<div class="detail-section"><h3>Site Doctor Observers</h3><div class="observers-grid">' +
          sd.observers
            .map(
              (o) =>
                '<div class="observer-card"><strong>' + esc(o.label) + '</strong><div class="muted" style="margin-top:3px">' + esc(o.verdict) + '</div></div>'
            )
            .join('') +
          '</div></div>'
        : '';

      return (
        '<tr class="detail-row"><td colspan="6">' +
          '<div class="detail-grid">' +
            '<div>' +
              snapHtml +
              '<div style="margin-top:10px;font-size:12px" class="muted">' +
                '<div><strong>URL:</strong> <a href="' + esc(p.finalUrl) + '" target="_blank" rel="noopener">' + esc(p.finalUrl) + '</a></div>' +
                (sd?.canonical ? '<div><strong>Canonical:</strong> <span class="mono">' + esc(sd.canonical) + '</span></div>' : '') +
                (pw ? '<div><strong>Playwright Load:</strong> ' + pw.loadTimeMs + ' ms</div>' : '') +
                '<div><strong>Discovered via:</strong> ' + esc(p.discoveredVia) + '</div>' +
              '</div>' +
            '</div>' +
            '<div style="min-width:0">' +
              '<div class="detail-section"><h3>Issues Summary</h3>' + issuesHtml + '</div>' +
              '<div class="detail-section"><h3>Captured Console Logs</h3>' + consoleHtml + '</div>' +
              pageErrorsHtml +
              netHtml +
              sdHtml +
              observersHtml +
            '</div>' +
          '</div>' +
        '</td></tr>'
      );
    }

    function renderPages() {
      const list = filterPages();
      document.getElementById('pageCountLabel').textContent =
        'Showing ' + list.length + ' of ' + REPORT.pages.length + ' page(s)';

      const tbody = document.getElementById('pagesBody');
      if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="text-align:center;padding:28px">No pages match the current filter.</td></tr>';
        return;
      }

      const rows = [];
      for (const p of list) {
        const pw = p.playwright;
        const sd = p.sitedr;
        const st = p.httpStatus ?? sd?.status ?? 0;
        const title = pw?.renderedTitle || sd?.title || '(untitled)';
        const snapCell = pw?.snapshotPath
          ? '<img class="thumb" loading="lazy" src="' + esc(pw.snapshotPath) + '" data-lightbox="' + esc(pw.snapshotPath) + '" data-caption="' + esc(p.finalUrl) + '" alt="Snapshot" />'
          : '<div class="thumb-placeholder">none</div>';

        const rtBadges = [];
        if (pw) {
          if (pw.pageErrors.length > 0) rtBadges.push('<span class="badge crit">' + pw.pageErrors.length + ' pageErr</span>');
          if (pw.consoleCounts.error > 0) rtBadges.push('<span class="badge crit">' + pw.consoleCounts.error + ' err</span>');
          if (pw.consoleCounts.warning > 0) rtBadges.push('<span class="badge warn">' + pw.consoleCounts.warning + ' warn</span>');
          if (pw.failedRequests.length > 0) rtBadges.push('<span class="badge warn">' + pw.failedRequests.length + ' netFail</span>');
          if (rtBadges.length === 0) {
            rtBadges.push('<span class="badge ok">clean</span>');
          }
          if (pw.consoleCounts.total > 0) {
            rtBadges.push('<span class="badge info">' + pw.consoleCounts.total + ' logs</span>');
          }
        } else {
          rtBadges.push('<span class="badge info">n/a</span>');
        }

        const sdBadges = [];
        if (sd) {
          if (sd.diagCounts.error > 0) sdBadges.push('<span class="badge crit">' + sd.diagCounts.error + ' err</span>');
          if (sd.diagCounts.warning > 0) sdBadges.push('<span class="badge warn">' + sd.diagCounts.warning + ' warn</span>');
          if (sdBadges.length === 0) sdBadges.push('<span class="badge ok">ok</span>');
        } else {
          sdBadges.push('<span class="badge info">n/a</span>');
        }

        rows.push(
          '<tr class="data-row" data-url="' + esc(p.finalUrl) + '">' +
            '<td>' + snapCell + '</td>' +
            '<td>' +
              '<div style="font-weight:600;margin-bottom:2px">' + esc(title.slice(0, 90)) + '</div>' +
              '<div class="mono" style="font-size:11.5px;word-break:break-all"><a href="' + esc(p.finalUrl) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">' + esc(p.finalUrl) + '</a></div>' +
              '<div style="margin-top:4px;display:flex;gap:5px;flex-wrap:wrap">' +
                catBadge(p.siteCategory) +
                '<span class="badge info">' + esc(p.discoveredVia) + '</span>' +
              '</div>' +
            '</td>' +
            '<td>' + httpBadge(st) + (pw ? '<div class="dim" style="font-size:11px;margin-top:3px">' + pw.loadTimeMs + ' ms</div>' : '') + '</td>' +
            '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' + rtBadges.join('') + '</div></td>' +
            '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' + sdBadges.join('') + '</div></td>' +
            '<td>' + healthBadge(p.health.status) + '</td>' +
          '</tr>'
        );

        if (state.expandedUrl === p.finalUrl) {
          rows.push(renderDetailRow(p));
        }
      }

      tbody.innerHTML = rows.join('');

      tbody.querySelectorAll('tr.data-row').forEach((tr) => {
        tr.addEventListener('click', () => {
          const u = tr.getAttribute('data-url');
          state.expandedUrl = state.expandedUrl === u ? null : u;
          state.logFilter = 'all';
          renderPages();
        });
      });

      tbody.querySelectorAll('[data-lightbox]').forEach((img) => {
        img.addEventListener('click', (e) => {
          e.stopPropagation();
          openLightbox(img.getAttribute('data-lightbox'), img.getAttribute('data-caption'));
        });
      });

      tbody.querySelectorAll('[data-log-filter]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.logFilter = btn.getAttribute('data-log-filter');
          renderPages();
        });
      });
    }

    function renderSites() {
      const tbody = document.getElementById('sitesBody');
      tbody.innerHTML = REPORT.sites
        .map((s) => {
          const sdErr = s.sitedrSummary?.total_errors ?? 0;
          const sdWarn = s.sitedrSummary?.total_warnings ?? 0;
          return (
            '<tr class="data-row" data-site-key="' + esc(s.key) + '">' +
              '<td>' +
                '<div style="font-weight:600">' + esc(s.label) + '</div>' +
                '<div class="mono" style="font-size:11.5px"><a href="' + esc(s.seedUrl) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">' + esc(s.seedUrl) + '</a></div>' +
                (s.repoSlug ? '<div class="dim" style="font-size:11px">' + esc(s.repoSlug) + '</div>' : '') +
              '</td>' +
              '<td>' + catBadge(s.category) + '</td>' +
              '<td class="mono">' + s.stats.pageCount + '</td>' +
              '<td>' +
                '<span class="badge ok">' + s.stats.healthy + ' ok</span> ' +
                (s.stats.warning ? '<span class="badge warn">' + s.stats.warning + ' warn</span> ' : '') +
                (s.stats.error ? '<span class="badge crit">' + s.stats.error + ' err</span>' : '') +
              '</td>' +
              '<td>' +
                '<span class="badge ' + (s.stats.consoleErrors ? 'crit' : 'ok') + '">' + s.stats.consoleErrors + ' err</span> ' +
                '<span class="badge ' + (s.stats.consoleWarnings ? 'warn' : 'info') + '">' + s.stats.consoleWarnings + ' warn</span> ' +
                (s.stats.pageErrors ? '<span class="badge crit">' + s.stats.pageErrors + ' pageErr</span>' : '') +
              '</td>' +
              '<td>' +
                (s.crawlError
                  ? '<span class="badge crit">crawl err</span>'
                  : '<span class="badge ' + (sdErr ? 'crit' : 'ok') + '">' + sdErr + 'E</span> <span class="badge ' + (sdWarn ? 'warn' : 'info') + '">' + sdWarn + 'W</span>') +
              '</td>' +
              '<td style="font-size:11.5px" class="muted">' +
                'robots: ' + (s.robotsStatus ?? 'n/a') + ' • sitemap: ' + s.sitemapUrlCount + ' • llms.txt: ' + (s.hasLlmsTxt ? 'yes' : 'no') +
                '<div class="dim">via: ' + esc((s.discoveredFrom || []).join(', ')) + '</div>' +
              '</td>' +
            '</tr>'
          );
        })
        .join('');

      tbody.querySelectorAll('tr[data-site-key]').forEach((tr) => {
        tr.addEventListener('click', () => {
          state.site = tr.getAttribute('data-site-key');
          state.category = 'all';
          state.status = 'all';
          syncInputs();
          switchTab('pages');
          renderPages();
        });
      });

      const lg = document.getElementById('linkGraphPanel');
      const edges = REPORT.siteEdges || [];
      lg.innerHTML =
        '<h2>Discovered Cross-Site Links within *.cognotik.com (' + edges.length + ' edges)</h2>' +
        (edges.length
          ? '<div class="edge-chips">' +
            edges
              .map((e) => '<span class="edge-chip">' + esc(e.from.replace('https://', '').replace(/\/$/, '')) + ' → ' + esc(e.to.replace('https://', '').replace(/\/$/, '')) + ' (' + e.count + ')</span>')
              .join('') +
            '</div>'
          : '<div class="muted">No cross-site links recorded.</div>');
    }

    function openLightbox(src, caption) {
      document.getElementById('lightboxImg').src = src;
      document.getElementById('lightboxCaption').textContent = caption || '';
      document.getElementById('lightboxModal').classList.add('open');
    }

    function switchTab(tab) {
      state.tab = tab;
      document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tab));
      document.getElementById('pagesView').style.display = tab === 'pages' ? '' : 'none';
      document.getElementById('sitesView').style.display = tab === 'sites' ? '' : 'none';
    }

    function applyQuickFilter(statusVal) {
      switchTab('pages');
      state.status = statusVal;
      syncInputs();
      renderPages();
    }

    function syncInputs() {
      document.getElementById('searchInput').value = state.search;
      document.getElementById('categoryFilter').value = state.category;
      document.getElementById('siteFilter').value = state.site;
      document.getElementById('statusFilter').value = state.status;
    }

    document.getElementById('themeBtn').addEventListener('click', () => {
      const root = document.documentElement;
      root.setAttribute('data-theme', root.getAttribute('data-theme') === 'dark' ? 'light' : 'dark');
    });

    document.getElementById('downloadJsonBtn').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(REPORT, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'site-map.json';
      a.click();
    });

    document.getElementById('lightboxModal').addEventListener('click', () => {
      document.getElementById('lightboxModal').classList.remove('open');
    });

    document.querySelectorAll('[data-tab]').forEach((b) => {
      b.addEventListener('click', () => switchTab(b.getAttribute('data-tab')));
    });

    document.getElementById('searchInput').addEventListener('input', (e) => {
      state.search = e.target.value;
      renderPages();
    });
    document.getElementById('categoryFilter').addEventListener('change', (e) => {
      state.category = e.target.value;
      renderPages();
    });
    document.getElementById('siteFilter').addEventListener('change', (e) => {
      state.site = e.target.value;
      renderPages();
    });
    document.getElementById('statusFilter').addEventListener('change', (e) => {
      state.status = e.target.value;
      renderPages();
    });

    initMeta();
    renderKpis();
    renderWarningsErrorsSummary();
    populateSiteSelect();
    renderSites();
    renderPages();
  </script>
</body>
</html>
`;
}
