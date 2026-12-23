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

export function renderCrawlHtmlReport(report, options = {}) {
  const title = options.title || report.meta?.title || 'Site Doctor — Page-Level Site Map Report';
  const homeUrl = options.homeUrl || report.meta?.homeUrl || null;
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

    /* Social Preview Card */
    .social-card {
      max-width: 520px;
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 10px;
      overflow: hidden;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.2);
    }
    .social-card-img-wrap {
      position: relative;
      width: 100%;
      aspect-ratio: 1.91 / 1;
      background: var(--bg-elev);
      border-bottom: 1px solid var(--border-subtle);
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .social-card-img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      cursor: zoom-in;
      display: block;
    }
    .social-card-img-badge {
      position: absolute;
      bottom: 8px;
      right: 8px;
      background: rgba(11, 15, 23, 0.82);
      color: #e6edf7;
      padding: 2px 7px;
      border-radius: 5px;
      font-family: var(--mono);
      font-size: 11px;
    }
    .social-card-body {
      padding: 12px 14px;
    }
    .social-card-domain {
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--text-dim);
      margin-bottom: 4px;
    }
    .social-card-title {
      font-size: 15px;
      font-weight: 700;
      color: var(--text);
      margin-bottom: 4px;
      line-height: 1.3;
    }
    .social-card-desc {
      font-size: 12.5px;
      color: var(--text-muted);
      line-height: 1.4;
      display: -webkit-box;
      -webkit-line-clamp: 3;
      -webkit-box-orient: vertical;
      overflow: hidden;
    }
    .social-card-meta {
      margin-top: 8px;
      padding-top: 8px;
      border-top: 1px solid var(--border-subtle);
      display: flex;
      gap: 6px;
      flex-wrap: wrap;
      font-size: 11px;
      color: var(--text-dim);
    }

    /* Network Waterfall Table */
    .net-wrap {
      max-height: 300px;
      overflow-y: auto;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg-card);
    }
    .net-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 11.5px;
      font-family: var(--mono);
    }
    .net-table th {
      position: sticky;
      top: 0;
      padding: 6px 8px;
      font-size: 10.5px;
      background: var(--bg-elev);
      z-index: 1;
    }
    .net-table td {
      padding: 5px 8px;
      border-bottom: 1px solid var(--border-subtle);
      white-space: nowrap;
    }
    .net-url-cell {
      max-width: 340px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .wf-track {
      position: relative;
      width: 150px;
      height: 10px;
      background: var(--bg-detail);
      border-radius: 4px;
      overflow: hidden;
      display: inline-block;
      vertical-align: middle;
      margin-right: 6px;
    }
    .wf-bar {
      position: absolute;
      top: 1px;
      bottom: 1px;
      min-width: 2px;
      border-radius: 3px;
      background: var(--accent);
    }
    .wf-bar.slow { background: var(--warn); }
    .wf-bar.err { background: var(--crit); }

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

    /* Prefix-Grouped Tree Rows */
    .tree-cell {
      display: flex;
      align-items: flex-start;
      gap: 6px;
    }
    .tree-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      flex: 0 0 22px;
      border-radius: 6px;
      border: 1px solid var(--border);
      background: var(--bg-elev);
      color: var(--text);
      font-size: 11px;
      cursor: pointer;
      margin-top: 1px;
      transition: background 0.12s, border-color 0.12s;
    }
    .tree-toggle:hover {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: var(--accent);
    }
    .tree-leaf-dot {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      flex: 0 0 22px;
      color: var(--text-dim);
      font-size: 12px;
      margin-top: 1px;
    }
    tr.tree-child-row {
      background: color-mix(in srgb, var(--bg-detail) 45%, transparent);
    }
    .tree-branch-guide {
      border-left: 2px solid var(--border);
      padding-left: 10px;
    }

    /* Three.js 3D Site Map */
    .graph-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: var(--radius);
      margin-bottom: 18px;
      overflow: hidden;
      box-shadow: var(--shadow);
    }
    .graph-toolbar {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      padding: 12px 16px;
      border-bottom: 1px solid var(--border);
      background: var(--bg-elev);
    }
    .graph-stage {
      position: relative;
      width: 100%;
      height: 540px;
      background: radial-gradient(circle at 50% 45%, #111c33 0%, #070b14 100%);
      overflow: hidden;
    }
    [data-theme="light"] .graph-stage {
      background: radial-gradient(circle at 50% 45%, #eef4ff 0%, #dbe6f7 100%);
    }
    .graph-canvas {
      width: 100%;
      height: 100%;
      display: block;
    }
    .graph-labels {
      position: absolute;
      inset: 0;
      pointer-events: none;
      overflow: hidden;
    }
    .graph-label {
      position: absolute;
      transform: translate(-50%, -140%);
      font-family: var(--mono);
      font-size: 10.5px;
      font-weight: 600;
      padding: 2px 6px;
      border-radius: 5px;
      background: rgba(11, 15, 23, 0.78);
      color: #e6edf7;
      border: 1px solid rgba(148, 163, 184, 0.28);
      white-space: nowrap;
      transition: opacity 0.12s;
    }
    [data-theme="light"] .graph-label {
      background: rgba(255, 255, 255, 0.88);
      color: #0f172a;
      border-color: rgba(15, 23, 42, 0.2);
    }
    .graph-hud {
      position: absolute;
      left: 12px;
      bottom: 12px;
      max-width: calc(100% - 24px);
      padding: 7px 11px;
      border-radius: 8px;
      background: rgba(11, 15, 23, 0.86);
      border: 1px solid rgba(148, 163, 184, 0.28);
      color: #cbd5e1;
      font-family: var(--mono);
      font-size: 11px;
      pointer-events: auto;
      user-select: text;
      -webkit-user-select: text;
      word-break: break-word;
      z-index: 15;
    }
    .graph-hud.error {
      border-color: var(--crit);
      color: #fecaca;
    }
    [data-theme="light"] .graph-hud {
      background: rgba(255, 255, 255, 0.88);
      color: #334155;
      border-color: rgba(15, 23, 42, 0.16);
    }
    .graph-legend {
      position: absolute;
      right: 12px;
      bottom: 12px;
      display: flex;
      gap: 10px;
      flex-wrap: wrap;
      padding: 7px 11px;
      border-radius: 8px;
      background: rgba(11, 15, 23, 0.78);
      border: 1px solid rgba(148, 163, 184, 0.25);
      color: #cbd5e1;
      font-size: 11px;
      pointer-events: none;
    }
    [data-theme="light"] .graph-legend {
      background: rgba(255, 255, 255, 0.88);
      color: #334155;
      border-color: rgba(15, 23, 42, 0.16);
    }
    .legend-dot {
      display: inline-block;
      width: 9px;
      height: 9px;
      border-radius: 50%;
      margin-right: 4px;
      vertical-align: middle;
    }
    .graph-tooltip {
      position: absolute;
      display: none;
      pointer-events: none;
      z-index: 20;
      max-width: 320px;
      padding: 9px 12px;
      border-radius: 8px;
      background: rgba(11, 15, 23, 0.94);
      border: 1px solid var(--accent);
      color: #e6edf7;
      font-size: 12px;
      box-shadow: 0 10px 28px rgba(0, 0, 0, 0.45);
    }

    /* Inter-Page Links List */
    .links-box {
      max-height: 240px;
      overflow-y: auto;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--bg-card);
      padding: 6px 10px;
    }
    .link-row {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      padding: 5px 0;
      border-bottom: 1px solid var(--border-subtle);
      font-size: 12px;
    }
    .link-row:last-child { border-bottom: none; }
    .link-row-url {
      font-family: var(--mono);
      font-size: 11.5px;
      word-break: break-all;
    }
    .link-jump {
      cursor: pointer;
      color: var(--accent);
    }
    .link-jump:hover { text-decoration: underline; }

    /* Compact Row Icon & Icon Variants Grid */
    .page-title-row {
      display: flex;
      align-items: center;
      gap: 7px;
      margin-bottom: 2px;
    }
    .page-favicon {
      width: 18px;
      height: 18px;
      flex: 0 0 18px;
      border-radius: 4px;
      object-fit: contain;
      background: var(--bg-elev);
      border: 1px solid var(--border-subtle);
      padding: 1px;
    }
    .page-favicon-missing {
      width: 18px;
      height: 18px;
      flex: 0 0 18px;
      border-radius: 4px;
      border: 1px dashed var(--border);
      display: inline-flex;
      align-items: center;
      justify-content: center;
      font-size: 10px;
      color: var(--text-dim);
    }
    .icon-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(195px, 1fr));
      gap: 10px;
    }
    .icon-card {
      background: var(--bg-card);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 10px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      font-size: 11.5px;
    }
    .icon-card.broken { border-color: var(--crit); }
    .icon-preview-box {
      height: 64px;
      border-radius: 6px;
      border: 1px solid var(--border-subtle);
      background-image:
        linear-gradient(45deg, rgba(148,163,184,0.14) 25%, transparent 25%),
        linear-gradient(-45deg, rgba(148,163,184,0.14) 25%, transparent 25%),
        linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.14) 75%),
        linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.14) 75%);
      background-size: 14px 14px;
      background-position: 0 0, 0 7px, 7px -7px, -7px 0;
      display: flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
    }
    .icon-preview-img {
      max-width: 48px;
      max-height: 48px;
      object-fit: contain;
      cursor: zoom-in;
    }
  </style>
</head>
<body>
  <div class="container">
    <div class="header">
      <div>
        <h1>${escapeHtml(title)}</h1>
        <div class="subtitle" id="metaSubtitle"></div>
      </div>
      <div class="header-actions">
        ${homeUrl ? `<a class="btn" href="${escapeHtml(homeUrl)}">← Back to Site Doctor</a>` : ''}
        <button class="btn" id="themeBtn">Toggle Theme</button>
        <button class="btn" id="downloadJsonBtn">Download JSON</button>
      </div>
    </div>

    <div class="kpi-grid" id="kpiGrid"></div>
    <div class="summary-panel" id="warningsErrorsPanel"></div>

    <div class="tabs">
      <button class="btn active" data-tab="pages">Page-Level Map</button>
      <button class="btn" data-tab="sites">3D Site Map &amp; Sites</button>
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
        <button class="btn" id="expandAllBtn" title="Expand all URL groups">Expand All</button>
        <button class="btn" id="collapseAllBtn" title="Collapse all URL groups">Collapse All</button>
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
      <div class="graph-card">
        <div class="graph-toolbar">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap">
            <button class="btn" id="graphBackBtn" style="display:none">← Back to Site Graph</button>
            <strong id="graphTitle">3D Site Map (Three.js)</strong>
            <span class="muted" id="graphSubtitle" style="font-size:12px">Solved to maximize node separation while holding related sites at exact distance = 1.0 • Click or zoom into any site for its Page Graph</span>
          </div>
          <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap">
            <button class="btn" id="graphFilterTableBtn" style="display:none">Filter Page Table</button>
            <label id="graphModuleEdgesWrap" style="font-size:12px;display:inline-flex;align-items:center;gap:5px;cursor:pointer">
              <input type="checkbox" id="graphModuleEdges" checked />
              Include repo-parent links
            </label>
            <label style="font-size:12px;display:inline-flex;align-items:center;gap:5px;cursor:pointer">
              <input type="checkbox" id="graphAutoRotate" checked />
              Auto-rotate
            </label>
            <button class="btn" id="graphResolveBtn">Re-solve Layout</button>
            <button class="btn" id="graphResetCamBtn">Reset Camera</button>
          </div>
        </div>
        <div class="graph-stage" id="graphStage">
          <canvas class="graph-canvas" id="graphCanvas"></canvas>
          <div class="graph-labels" id="graphLabels"></div>
          <div class="graph-tooltip" id="graphTooltip"></div>
          <div class="graph-hud" id="graphHud">Initializing 3D solver...</div>
          <div class="graph-legend" id="graphLegend">
            <span><span class="legend-dot" style="background:#60a5fa"></span>Webring</span>
            <span><span class="legend-dot" style="background:#22d3ee"></span>*.cognotik.com</span>
            <span><span class="legend-dot" style="background:#a78bfa"></span>GitHub Pages</span>
            <span><span class="legend-dot" style="background:#f87171"></span>Has Errors</span>
          </div>
        </div>
      </div>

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
      socialIdx: 0,
      netFilter: 'all',
      linkTab: 'incoming',
      collapsedNodes: new Set(),
      treeInitialized: false,
    };

    const detailCache = new Map();

    function ensurePageDetail(p) {
      if (!p || !p.detailPath) return null;
      const existing = detailCache.get(p.detailPath);
      if (existing) return existing;
      const entry = { status: 'loading', data: null, error: null };
      detailCache.set(p.detailPath, entry);
      fetch(p.detailPath)
        .then((res) => {
          if (!res.ok) throw new Error('HTTP ' + res.status + ' loading ' + p.detailPath);
          return res.json();
        })
        .then((data) => {
          entry.status = 'loaded';
          entry.data = data;
          if (state.expandedUrl === p.finalUrl) renderPages();
        })
        .catch((err) => {
          console.error('[SiteMap Detail] Failed to load sidecar detail JSON:', p.detailPath, err);
          entry.status = 'error';
          entry.error = String(err?.message || err);
          if (state.expandedUrl === p.finalUrl) renderPages();
        });
      return entry;
    }

    function pageErrorCountOf(pw) {
      if (!pw) return 0;
      return typeof pw.pageErrorCount === 'number' ? pw.pageErrorCount : (pw.pageErrors?.length || 0);
    }

    function failedReqCountOf(pw) {
      if (!pw) return 0;
      return typeof pw.failedRequestCount === 'number' ? pw.failedRequestCount : (pw.failedRequests?.length || 0);
    }

    function normTreeUrl(raw) {
      return String(raw || '').trim().replace(/\\/+$/, '');
    }

    function buildPageTree(pages) {
      const nodesByNorm = new Map();
      const nodes = [];
      for (const p of pages) {
        const norm = normTreeUrl(p.finalUrl);
        if (nodesByNorm.has(norm)) continue;
        const node = {
          page: p,
          norm,
          parent: null,
          children: [],
          depth: 0,
          descendantCount: 0,
          subtreeErrors: 0,
          subtreeWarnings: 0,
        };
        nodesByNorm.set(norm, node);
        nodes.push(node);
      }

      // Sort shortest URL first so potential ancestors are always visited before descendants
      const sortedByLen = [...nodes].sort((a, b) => a.norm.length - b.norm.length || a.norm.localeCompare(b.norm));
      const roots = [];

      for (const node of sortedByLen) {
        let bestParent = null;
        // Walk backwards along '/' and '?' boundaries to find the longest matching ancestor
        let idx = node.norm.length;
        while (idx > 8) {
          const slashIdx = node.norm.lastIndexOf('/', idx - 1);
          const qIdx = node.norm.lastIndexOf('?', idx - 1);
          const cut = Math.max(slashIdx, qIdx);
          if (cut <= 8) break;
          const cand = node.norm.slice(0, cut);
          if (nodesByNorm.has(cand) && cand !== node.norm) {
            bestParent = nodesByNorm.get(cand);
            break;
          }
          idx = cut;
        }

        if (bestParent) {
          node.parent = bestParent;
          bestParent.children.push(node);
        } else {
          roots.push(node);
        }
      }

      // Preserve original page order within each sibling list
      const origOrder = new Map(pages.map((p, i) => [normTreeUrl(p.finalUrl), i]));
      function finalize(node, depth) {
        node.depth = depth;
        node.children.sort((a, b) => (origOrder.get(a.norm) ?? 0) - (origOrder.get(b.norm) ?? 0));
        let desc = 0;
        let errs = node.page.health.status === 'error' ? 1 : 0;
        let warns = node.page.health.status === 'warning' ? 1 : 0;
        for (const ch of node.children) {
          finalize(ch, depth + 1);
          desc += 1 + ch.descendantCount;
          errs += ch.subtreeErrors;
          warns += ch.subtreeWarnings;
        }
        node.descendantCount = desc;
        node.subtreeErrors = errs;
        node.subtreeWarnings = warns;
      }

      roots.sort((a, b) => (origOrder.get(a.norm) ?? 0) - (origOrder.get(b.norm) ?? 0));
      for (const r of roots) finalize(r, 0);

      // Default: collapse parent nodes initially so the top-level site/section tree is immediately scannable
      if (!state.treeInitialized) {
        state.treeInitialized = true;
        for (const n of nodes) {
          if (n.children.length > 0) state.collapsedNodes.add(n.norm);
        }
      }

      return { roots, nodes };
    }

    function formatBytes(bytes) {
      if (bytes == null || isNaN(bytes)) return '—';
      if (bytes < 1024) return bytes + ' B';
      if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
      return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
    }

    function shortAssetLabel(rawUrl) {
      try {
        const u = new URL(rawUrl);
        const p = u.pathname + u.search;
        return (u.hostname + p).slice(0, 80);
      } catch {
        return String(rawUrl || '').slice(0, 80);
      }
    }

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
      if (cat === 'seed') return '<span class="badge accent">Seed Site</span>';
      if (cat === 'cognotik-linked' || cat === 'linked') return '<span class="badge cyan">Linked Domain</span>';
      if (cat === 'github-pages') return '<span class="badge purple">GitHub Pages</span>';
      return '<span class="badge purple">' + esc(cat) + '</span>';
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
        if (p.blacklisted) return true;
        const st = p.httpStatus ?? p.sitedr?.status ?? 0;
        const pw = p.playwright;
        return (
          st === 0 ||
          st >= 400 ||
          (pw && (pw.consoleCounts.error > 0 || pw.consoleCounts.warning > 0 || pageErrorCountOf(pw) > 0 || !pw.loaded))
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
          const peCount = pageErrorCountOf(p.playwright);
          if (p.blacklisted) {
            badges.push('<span class="badge warn">Blacklisted</span>');
          } else if (st === 0 || st >= 400) {
            badges.push('<span class="badge crit">HTTP ' + st + '</span>');
          }
          if (peCount > 0) {
            badges.push('<span class="badge crit">' + peCount + ' pageErr</span>');
          }
          if (p.playwright?.consoleCounts?.error) {
            badges.push('<span class="badge crit">' + p.playwright.consoleCounts.error + ' err</span>');
          }
          if (p.playwright?.consoleCounts?.warning) {
            badges.push('<span class="badge warn">' + p.playwright.consoleCounts.warning + ' warn</span>');
          }
          const firstMsg =
            p.health?.issues?.find((i) => i.severity === 'error')?.message ||
            p.health?.issues?.[0]?.message ||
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
        if (state.status === 'console-error' && !(pw && (pw.consoleCounts.error > 0 || pageErrorCountOf(pw) > 0))) return false;
        if (state.status === 'console-warn' && !(pw && pw.consoleCounts.warning > 0)) return false;
        if (state.status === 'page-error' && !(pw && pageErrorCountOf(pw) > 0)) return false;
        if (state.status === 'http-error' && (p.blacklisted || !(st === 0 || st >= 400 || (pw && failedReqCountOf(pw) > 0)))) return false;
        if (state.status === 'sitedr-issue' && !(sd && (sd.diagCounts.error > 0 || sd.diagCounts.warning > 0))) return false;

        if (q) {
          const hay = [
            p.finalUrl,
            p.url,
            p.siteLabel,
            p.siteHost,
            p.title,
            pw?.renderedTitle,
            sd?.title,
            ...(p.health.issues || []).map((i) => i.message),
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
      const sidecar = p.detailPath ? ensurePageDetail(p) : null;
      const d = sidecar?.status === 'loaded' ? sidecar.data : null;

      const snapPath = p.snapshotPath || pw?.snapshotPath || null;
      const snapHtml = snapPath
        ? '<img class="detail-snap" src="' + esc(snapPath) + '" data-lightbox="' + esc(snapPath) + '" data-caption="' + esc(p.finalUrl) + '" alt="Snapshot" />'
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

      if (p.detailPath && sidecar && sidecar.status !== 'loaded') {
        const statusBody =
          sidecar.status === 'loading'
            ? '<div class="finding-item muted">Loading fine-grained console, network, icon, and link details from <span class="mono">' + esc(p.detailPath) + '</span>...</div>'
            : '<div class="finding-item" style="border-color:var(--crit)"><strong>Could not fetch sidecar detail file</strong> (<span class="mono">' + esc(p.detailPath) + '</span>): ' + esc(sidecar.error) + '<div class="muted" style="margin-top:4px">If viewing locally via file://, serve this folder over HTTP (e.g. <span class="mono">npx serve</span> or <span class="mono">python3 -m http.server</span>).</div></div>';
        return (
          '<tr class="detail-row"><td colspan="6">' +
            '<div class="detail-grid">' +
              '<div>' + snapHtml + '</div>' +
              '<div style="min-width:0"><div class="detail-section"><h3>Issues Summary</h3>' + issuesHtml + '</div>' + statusBody + '</div>' +
            '</div>' +
          '</td></tr>'
        );
      }

      // Merge sidecar details with inline fallbacks
      const consoleLogs = d?.consoleLogs ?? pw?.consoleLogs ?? [];
      const consoleCounts = d?.consoleCounts ?? pw?.consoleCounts ?? { error: 0, warning: 0, total: 0 };
      const pageErrors = d?.pageErrors ?? pw?.pageErrors ?? [];
      const failedRequests = d?.failedRequests ?? pw?.failedRequests ?? [];
      const httpErrors = d?.httpErrors ?? pw?.httpErrors ?? [];
      const networkAssets = d?.networkAssets ?? pw?.networkAssets ?? [];
      const networkSummary = d?.networkSummary ?? pw?.networkSummary ?? null;
      const icons = d?.icons ?? pw?.icons ?? [];
      const iconSummary = d?.iconSummary ?? p.icon ?? null;
      const linksObj = d?.links ?? p.links ?? { incoming: [], outgoing: [], incomingCount: 0, outgoingCount: 0 };
      const socialObj = d?.social ?? sd?.social ?? null;
      const diagnostics = d?.diagnostics ?? sd?.diagnostics ?? [];
      const observers = d?.observers ?? sd?.observers ?? [];

      let iconsHtml = '';
      if (icons.length > 0 || iconSummary) {
        const uniqMsg =
          iconSummary && iconSummary.okCount > 1
            ? (iconSummary.uniqueHashes === 1
                ? '<span class="badge ok">All ' + iconSummary.okCount + ' OK variants byte-identical</span>'
                : '<span class="badge info">' + iconSummary.uniqueHashes + ' distinct hashes across ' + iconSummary.okCount + ' OK variants</span>')
            : '';
        const cardsHtml = icons.length
          ? '<div class="icon-grid">' +
            icons
              .map((ic) => {
                const dimText = ic.width && ic.height ? ic.width + '×' + ic.height : (ic.sizes || 'n/a');
                const preview = ic.ok
                  ? '<img class="icon-preview-img" src="' + esc(ic.url) + '" data-lightbox="' + esc(ic.url) + '" data-caption="Icon (' + esc(ic.rel) + ' • ' + esc(ic.format) + '): ' + esc(ic.url) + '" alt="Icon variant" />'
                  : '<span class="log-error" style="font-size:11px;padding:4px;text-align:center">' + esc(ic.error || ('HTTP ' + ic.status)) + '</span>';
                return (
                  '<div class="icon-card' + (ic.ok ? '' : ' broken') + '">' +
                    '<div class="icon-preview-box">' + preview + '</div>' +
                    '<div style="display:flex;gap:4px;flex-wrap:wrap">' +
                      '<span class="badge ' + (ic.ok ? 'accent' : 'crit') + '">' + esc(ic.format || 'ICON') + '</span>' +
                      httpBadge(ic.status) +
                      (ic.sizes ? '<span class="badge info">' + esc(ic.sizes) + '</span>' : '') +
                    '</div>' +
                    '<div style="font-weight:600">' + esc(ic.rel || ic.source || 'icon') + '</div>' +
                    '<div class="muted" style="font-family:var(--mono);font-size:10.5px">' +
                      'actual: ' + esc(dimText) + ' • ' + formatBytes(ic.byteSize) +
                      (ic.hash ? '<br/>sha256: ' + esc(ic.hash) : '') +
                    '</div>' +
                    '<div class="mono" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' + esc(ic.url) + '">' +
                      '<a href="' + esc(ic.url) + '" target="_blank" rel="noopener">' + esc(shortAssetLabel(ic.url)) + '</a>' +
                    '</div>' +
                  '</div>'
                );
              })
              .join('') +
            '</div>'
          : '<div class="muted">No icon declarations or /favicon.ico found on this page.</div>';
        iconsHtml =
          '<div class="detail-section"><h3>Site &amp; Page Icons (' + icons.length + ' variant' + (icons.length === 1 ? '' : 's') + ') ' + uniqMsg + '</h3>' +
          cardsHtml +
          '</div>';
      }

      let consoleHtml = '<div class="muted">Playwright was not run on this page.</div>';
      if (pw) {
        const logs = consoleLogs;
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
                    ? 'Errors (' + consoleCounts.error + ')'
                    : f === 'warning'
                      ? 'Warnings (' + consoleCounts.warning + ')'
                      : 'Log/Info (' + (logs.length - consoleCounts.error - consoleCounts.warning) + ')';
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
        pageErrors.length
          ? '<div class="detail-section"><h3>Uncaught Page Errors (' + pageErrors.length + ')</h3><div class="console-box">' +
            pageErrors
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

      const netIssues = [...failedRequests, ...httpErrors];
      const netHtml = netIssues.length
        ? '<div class="detail-section"><h3>Failed Requests &amp; HTTP &gt;= 400 Subresources (' + netIssues.length + ')</h3><div class="console-box">' +
          failedRequests
            .map((r) => '<div class="log-line log-error">[FAILED ' + esc(r.method) + ' ' + esc(r.resourceType) + '] ' + esc(r.url) + ' — ' + esc(r.failure) + '</div>')
            .join('') +
          httpErrors
            .map((r) => '<div class="log-line log-warning">[HTTP ' + esc(r.status) + ' ' + esc(r.resourceType) + '] ' + esc(r.url) + '</div>')
            .join('') +
          '</div></div>'
        : '';

      const socialCards = socialObj?.cards || [];
      const missingTags = socialObj?.missingTags || [];
      let socialHtml = '';
      if (socialCards.length > 0 || missingTags.length > 0) {
        const activeIdx = Math.min(state.socialIdx, Math.max(0, socialCards.length - 1));
        const card = socialCards[activeIdx];
        const platformBtns =
          socialCards.length > 1
            ? '<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">' +
              socialCards
                .map(
                  (c, idx) =>
                    '<button class="btn ' + (idx === activeIdx ? 'active' : '') + '" data-social-idx="' + idx + '">' +
                    esc(c.platform) +
                    '</button>'
                )
                .join('') +
              '</div>'
            : '';

        let cardBody = '';
        if (card) {
          const probe = card.imageProbe;
          const probeBadge = probe
            ? '<span class="social-card-img-badge">' +
              (probe.width && probe.height ? probe.width + '×' + probe.height + ' • ' : '') +
              'HTTP ' + probe.status +
              (probe.byteSize ? ' • ' + formatBytes(probe.byteSize) : '') +
              '</span>'
            : '';
          const imgSection = card.imageUrl
            ? '<div class="social-card-img-wrap">' +
                '<img class="social-card-img" src="' + esc(card.imageUrl) + '" data-lightbox="' + esc(card.imageUrl) + '" data-caption="Social Image (' + esc(card.platform) + '): ' + esc(card.imageUrl) + '" alt="Social preview image" onerror="this.style.display=\\'none\\';this.nextElementSibling.style.display=\\'flex\\'" />' +
                '<div style="display:none;color:var(--crit);font-size:12px;padding:12px;text-align:center">Failed to load social image: ' + esc(card.imageUrl) + '</div>' +
                probeBadge +
              '</div>'
            : '<div class="social-card-img-wrap" style="aspect-ratio:4/1"><span class="dim" style="font-size:12px">No social preview image (og:image / twitter:image missing)</span></div>';

          const warnBadges = (card.warnings || [])
            .map((w) => '<span class="badge warn">' + esc(w) + '</span>')
            .join('');

          cardBody =
            '<div class="social-card"' + (card.accentColor ? ' style="border-left:4px solid ' + esc(card.accentColor) + '"' : '') + '>' +
              imgSection +
              '<div class="social-card-body">' +
                '<div class="social-card-domain">' + esc(card.displayUrl || p.siteHost) + ' • ' + esc(card.cardType || card.platform) + '</div>' +
                '<div class="social-card-title">' + esc(card.title || '(no title)') + (card.titleTruncated ? ' <span class="badge warn">truncated</span>' : '') + '</div>' +
                '<div class="social-card-desc">' + esc(card.description || '(no description)') + (card.descriptionTruncated ? ' <span class="badge warn">truncated</span>' : '') + '</div>' +
                '<div class="social-card-meta">' +
                  (card.titleSource ? '<span>title: <span class="mono">' + esc(card.titleSource) + '</span></span>' : '') +
                  (card.descriptionSource ? '<span>desc: <span class="mono">' + esc(card.descriptionSource) + '</span></span>' : '') +
                  (card.imageSource ? '<span>img: <span class="mono">' + esc(card.imageSource) + '</span></span>' : '') +
                '</div>' +
                (warnBadges ? '<div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap">' + warnBadges + '</div>' : '') +
              '</div>' +
            '</div>';
        }

        const missingHtml = missingTags.length
          ? '<div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;align-items:center"><span class="dim" style="font-size:11.5px">Missing tags:</span>' +
            missingTags.map((t) => '<span class="badge warn">' + esc(t) + '</span>').join('') +
            '</div>'
          : '';

        socialHtml = '<div class="detail-section"><h3>Social Preview</h3>' + platformBtns + cardBody + missingHtml + '</div>';
      }

      const assets = networkAssets;
      const netSum = networkSummary;
      let networkHtml = '';
      if (assets.length > 0) {
        const filteredAssets = assets.filter((a) => {
          if (state.netFilter === 'all') return true;
          if (state.netFilter === 'error') return Boolean(a.failure) || (a.status != null && a.status >= 400);
          if (state.netFilter === 'slow') return (a.durationMs || 0) >= 500;
          if (state.netFilter === 'code') return a.type === 'script' || a.type === 'stylesheet' || a.type === 'document';
          if (state.netFilter === 'media') return a.type === 'image' || a.type === 'media' || a.type === 'font';
          if (state.netFilter === 'data') return a.type === 'fetch' || a.type === 'xhr';
          return true;
        });

        const totalTimeline = Math.max(1, netSum?.timelineMs || pw?.loadTimeMs || 1000);
        const netBtns =
          '<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;align-items:center">' +
          [
            ['all', 'All (' + assets.length + ')'],
            ['error', 'Errors (' + ((netSum?.failedCount || 0) + (netSum?.errorStatusCount || 0)) + ')'],
            ['slow', 'Slow >500ms'],
            ['code', 'Doc/JS/CSS'],
            ['media', 'Img/Font/Media'],
            ['data', 'Fetch/XHR'],
          ]
            .map(
              ([val, lbl]) =>
                '<button class="btn ' + (state.netFilter === val ? 'active' : '') + '" data-net-filter="' + val + '">' + lbl + '</button>'
            )
            .join('') +
          (netSum
            ? '<span class="muted" style="font-size:11.5px;margin-left:auto">' +
              netSum.totalRequests + ' reqs • ' + formatBytes(netSum.totalBytes) + ' • ' + netSum.timelineMs + ' ms</span>'
            : '') +
          '</div>';

        const assetRows = filteredAssets.length
          ? filteredAssets
              .map((a) => {
                const isErr = Boolean(a.failure) || (a.status != null && a.status >= 400);
                const isSlow = !isErr && (a.durationMs || 0) >= 1000;
                const stBadge = a.failure
                  ? '<span class="badge crit" title="' + esc(a.failure) + '">FAIL</span>'
                  : httpBadge(a.status);
                const leftPct = Math.min(98, Math.max(0, ((a.startMs || 0) / totalTimeline) * 100));
                const widthPct = Math.min(100 - leftPct, Math.max(1.5, ((a.durationMs || 1) / totalTimeline) * 100));
                return (
                  '<tr>' +
                    '<td>' + stBadge + '</td>' +
                    '<td><span class="badge info">' + esc(a.type) + '</span></td>' +
                    '<td class="net-url-cell" title="' + esc(a.url) + '"><a href="' + esc(a.url) + '" target="_blank" rel="noopener">' + esc(shortAssetLabel(a.url)) + '</a>' +
                      (a.failure ? ' <span class="log-error">(' + esc(a.failure) + ')</span>' : '') +
                    '</td>' +
                    '<td>' + formatBytes(a.size) + '</td>' +
                    '<td>' +
                      '<span class="wf-track" title="start: ' + (a.startMs ?? 0) + 'ms, dur: ' + (a.durationMs ?? 0) + 'ms">' +
                        '<span class="wf-bar ' + (isErr ? 'err' : isSlow ? 'slow' : '') + '" style="left:' + leftPct.toFixed(1) + '%;width:' + widthPct.toFixed(1) + '%"></span>' +
                      '</span>' +
                      (a.durationMs != null ? a.durationMs + ' ms' : '—') +
                    '</td>' +
                  '</tr>'
                );
              })
              .join('')
          : '<tr><td colspan="5" class="dim" style="text-align:center;padding:12px">No assets match filter.</td></tr>';

        networkHtml =
          '<div class="detail-section"><h3>Network &amp; Assets Loading (' + assets.length + ')</h3>' +
          netBtns +
          '<div class="net-wrap"><table class="net-table"><thead><tr><th>Status</th><th>Type</th><th>Asset</th><th>Size</th><th>Timing</th></tr></thead><tbody>' +
          assetRows +
          '</tbody></table></div></div>';
      }

      const inLinks = linksObj.incoming || [];
      const outLinks = linksObj.outgoing || [];
      const outInCrawl = outLinks.filter((l) => l.inCrawl);
      const linkTabBtns =
        '<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap">' +
        [
          ['incoming', 'Incoming (' + inLinks.length + ')'],
          ['outgoing_crawl', 'Outgoing In-Crawl (' + outInCrawl.length + ')'],
          ['outgoing_all', 'All Outgoing (' + (linksObj.outgoingCount || outLinks.length) + ')'],
        ]
          .map(
            ([val, lbl]) =>
              '<button class="btn ' + (state.linkTab === val ? 'active' : '') + '" data-link-tab="' + val + '">' + lbl + '</button>'
          )
          .join('') +
        '</div>';

      const activeLinkList =
        state.linkTab === 'incoming'
          ? inLinks
          : state.linkTab === 'outgoing_crawl'
            ? outInCrawl
            : outLinks;

      const linkRowsHtml = activeLinkList.length
        ? activeLinkList
            .map((l) => {
              const canJump = state.linkTab === 'incoming' || l.inCrawl;
              const scopeBadge = l.sameSite
                ? '<span class="badge accent">same-site</span>'
                : canJump
                  ? '<span class="badge cyan">cross-site</span>'
                  : '<span class="badge info">external</span>';
              return (
                '<div class="link-row">' +
                  '<div style="min-width:0">' +
                    (l.title ? '<div style="font-weight:600;font-size:12px">' + esc(l.title.slice(0, 75)) + '</div>' : '') +
                    (canJump
                      ? '<span class="link-row-url link-jump" data-jump-page="' + esc(l.url) + '">' + esc(l.url) + '</span>'
                      : '<a class="link-row-url" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.url) + '</a>') +
                  '</div>' +
                  '<div style="display:flex;gap:6px;align-items:center;flex-shrink:0">' +
                    scopeBadge +
                    '<a href="' + esc(l.url) + '" target="_blank" rel="noopener" title="Open live URL" onclick="event.stopPropagation()">↗</a>' +
                  '</div>' +
                '</div>'
              );
            })
            .join('')
        : '<div class="dim" style="padding:8px 0">(no links in this category)</div>';

      const interPageLinksHtml =
        '<div class="detail-section"><h3>Inter-Page Links (Incoming &amp; Outgoing)</h3>' +
        linkTabBtns +
        '<div class="links-box">' + linkRowsHtml + '</div></div>';

      const sdDiags = diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning');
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

      const observersHtml = observers.length
        ? '<div class="detail-section"><h3>Site Doctor Observers</h3><div class="observers-grid">' +
          observers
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
                '<div style="margin-top:8px"><button type="button" class="btn" data-open-page-graph="' + esc(p.siteKey) + '">View Site in 3D Page Graph</button></div>' +
              '</div>' +
            '</div>' +
            '<div style="min-width:0">' +
              '<div class="detail-section"><h3>Issues Summary</h3>' + issuesHtml + '</div>' +
              iconsHtml +
              interPageLinksHtml +
              socialHtml +
              networkHtml +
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
      const { roots, nodes } = buildPageTree(list);
      const forceExpand = Boolean(state.search.trim());

      const visibleNodes = [];
      function collectVisible(node) {
        visibleNodes.push(node);
        const isCollapsed = !forceExpand && state.collapsedNodes.has(node.norm);
        if (!isCollapsed) {
          for (const ch of node.children) collectVisible(ch);
        }
      }
      for (const r of roots) collectVisible(r);

      document.getElementById('pageCountLabel').textContent =
        'Showing ' + visibleNodes.length + ' visible (' + list.length + ' matching of ' + REPORT.pages.length + ' total)';

      const tbody = document.getElementById('pagesBody');
      if (list.length === 0) {
        tbody.innerHTML = '<tr><td colspan="6" class="muted" style="text-align:center;padding:28px">No pages match the current filter.</td></tr>';
        return;
      }

      const rows = [];
      for (const node of visibleNodes) {
        const p = node.page;
        const pw = p.playwright;
        const sd = p.sitedr;
        const st = p.httpStatus ?? sd?.status ?? 0;
        const title = pw?.renderedTitle || sd?.title || '(untitled)';
        const snapCell = pw?.snapshotPath
          ? '<img class="thumb" loading="lazy" src="' + esc(pw.snapshotPath) + '" data-lightbox="' + esc(pw.snapshotPath) + '" data-caption="' + esc(p.finalUrl) + '" alt="Snapshot" />'
          : '<div class="thumb-placeholder">none</div>';

        const rtBadges = [];
        if (pw) {
          const peC = pageErrorCountOf(pw);
          const frC = failedReqCountOf(pw);
          if (peC > 0) rtBadges.push('<span class="badge crit">' + peC + ' pageErr</span>');
          if (pw.consoleCounts.error > 0) rtBadges.push('<span class="badge crit">' + pw.consoleCounts.error + ' err</span>');
          if (pw.consoleCounts.warning > 0) rtBadges.push('<span class="badge warn">' + pw.consoleCounts.warning + ' warn</span>');
          if (frC > 0) rtBadges.push('<span class="badge warn">' + frC + ' netFail</span>');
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

        const hasChildren = node.children.length > 0;
        const isCollapsed = !forceExpand && state.collapsedNodes.has(node.norm);
        const indentPx = Math.min(node.depth, 6) * 22;
        const toggleHtml = hasChildren
          ? '<button type="button" class="tree-toggle" data-tree-toggle="' + esc(node.norm) + '" title="' + (isCollapsed ? 'Expand' : 'Collapse') + ' ' + node.descendantCount + ' child page(s)">' + (isCollapsed ? '▸' : '▾') + '</button>'
          : '<span class="tree-leaf-dot">' + (node.depth > 0 ? '└' : '•') + '</span>';

        const subtreeBadges = hasChildren
          ? '<span class="badge accent" data-tree-toggle="' + esc(node.norm) + '" style="cursor:pointer">' +
              (isCollapsed ? '+' : '') + node.descendantCount + ' child' + (node.descendantCount === 1 ? '' : 'ren') +
            '</span>' +
            (isCollapsed && node.subtreeErrors > 0 ? '<span class="badge crit">' + node.subtreeErrors + ' subtree err</span>' : '') +
            (isCollapsed && node.subtreeWarnings > 0 ? '<span class="badge warn">' + node.subtreeWarnings + ' subtree warn</span>' : '')
          : '';

        const iconHtml = p.icon?.primaryUrl
          ? '<img class="page-favicon" loading="lazy" src="' + esc(p.icon.primaryUrl) + '" title="' + esc((p.icon.primaryFormat || 'ICON') + ' • ' + p.icon.okCount + '/' + p.icon.totalCount + ' icon variants OK') + '" alt="" onerror="this.style.display=\\'none\\'" />'
          : '<span class="page-favicon-missing" title="No icon detected">○</span>';
        const iconWarnBadge = p.icon && p.icon.brokenCount > 0
          ? '<span class="badge warn">' + p.icon.brokenCount + ' broken icon</span>'
          : '';

        rows.push(
          '<tr class="data-row' + (node.depth > 0 ? ' tree-child-row' : '') + '" data-url="' + esc(p.finalUrl) + '">' +
            '<td>' + snapCell + '</td>' +
            '<td>' +
              '<div class="tree-cell" style="padding-left:' + indentPx + 'px">' +
                toggleHtml +
                '<div style="min-width:0;flex:1"' + (node.depth > 0 ? ' class="tree-branch-guide"' : '') + '>' +
                  '<div class="page-title-row">' + iconHtml + '<span style="font-weight:600">' + esc(title.slice(0, 90)) + '</span></div>' +
                  '<div class="mono" style="font-size:11.5px;word-break:break-all"><a href="' + esc(p.finalUrl) + '" target="_blank" rel="noopener" onclick="event.stopPropagation()">' + esc(p.finalUrl) + '</a></div>' +
                  '<div style="margin-top:4px;display:flex;gap:5px;flex-wrap:wrap">' +
                    catBadge(p.siteCategory) +
                    '<span class="badge info">' + esc(p.discoveredVia) + '</span>' +
                    iconWarnBadge +
                    subtreeBadges +
                  '</div>' +
                '</div>' +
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

      tbody.querySelectorAll('[data-tree-toggle]').forEach((el) => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          const key = el.getAttribute('data-tree-toggle');
          if (state.collapsedNodes.has(key)) state.collapsedNodes.delete(key);
          else state.collapsedNodes.add(key);
          renderPages();
        });
      });

      tbody.querySelectorAll('tr.data-row').forEach((tr) => {
        tr.addEventListener('click', () => {
          const u = tr.getAttribute('data-url');
          state.expandedUrl = state.expandedUrl === u ? null : u;
          state.logFilter = 'all';
          state.socialIdx = 0;
          state.netFilter = 'all';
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

      tbody.querySelectorAll('[data-social-idx]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.socialIdx = Number(btn.getAttribute('data-social-idx')) || 0;
          renderPages();
        });
      });

      tbody.querySelectorAll('[data-net-filter]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.netFilter = btn.getAttribute('data-net-filter');
          renderPages();
        });
      });

      tbody.querySelectorAll('[data-link-tab]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          state.linkTab = btn.getAttribute('data-link-tab');
          renderPages();
        });
      });

      tbody.querySelectorAll('[data-jump-page]').forEach((el) => {
        el.addEventListener('click', (e) => {
          e.stopPropagation();
          jumpToPage(el.getAttribute('data-jump-page'));
        });
      });

      tbody.querySelectorAll('[data-open-page-graph]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const sk = btn.getAttribute('data-open-page-graph');
          switchTab('sites');
          if (typeof window.__openSitePageGraph === 'function') {
            window.__openSitePageGraph(sk);
          }
        });
      });
    }

    function jumpToPage(url) {
      switchTab('pages');
      state.search = '';
      state.category = 'all';
      state.site = 'all';
      state.status = 'all';
      state.expandedUrl = url;
      state.linkTab = 'incoming';
      state.logFilter = 'all';
      state.socialIdx = 0;
      state.netFilter = 'all';
      // Ensure ancestors of the target URL are expanded
      const norm = normTreeUrl(url);
      let idx = norm.length;
      while (idx > 8) {
        const cut = Math.max(norm.lastIndexOf('/', idx - 1), norm.lastIndexOf('?', idx - 1));
        if (cut <= 8) break;
        state.collapsedNodes.delete(norm.slice(0, cut));
        idx = cut;
      }
      syncInputs();
      renderPages();
      setTimeout(() => {
        const row = document.querySelector('tr.data-row[data-url="' + CSS.escape(url) + '"]');
        if (row) row.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }, 30);
    }
    window.__jumpToPage = jumpToPage;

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
              .map((e) => '<span class="edge-chip">' + esc(e.from.replace('https://', '').replace(/\\/$/, '')) + ' → ' + esc(e.to.replace('https://', '').replace(/\\/$/, '')) + ' (' + e.count + ')</span>')
              .join('') +
            '</div>'
          : '<div class="muted">No cross-site links recorded.</div>');
    }

    function openLightbox(src, caption) {
      document.getElementById('lightboxImg').src = src;
      document.getElementById('lightboxCaption').textContent = caption || '';
      document.getElementById('lightboxModal').classList.add('open');
    }

    function selectSiteFromMap(siteKey) {
      state.site = siteKey;
      state.category = 'all';
      state.status = 'all';
      state.collapsedNodes.delete(normTreeUrl(siteKey));
      syncInputs();
      switchTab('pages');
      renderPages();
    }
    window.__selectSiteFromMap = selectSiteFromMap;

    function switchTab(tab) {
      state.tab = tab;
      document.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tab));
      document.getElementById('pagesView').style.display = tab === 'pages' ? '' : 'none';
      document.getElementById('sitesView').style.display = tab === 'sites' ? '' : 'none';
      if (tab === 'sites' && typeof window.__initThreeSiteMap === 'function') {
        window.__initThreeSiteMap();
      }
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

    document.getElementById('expandAllBtn').addEventListener('click', () => {
      state.collapsedNodes.clear();
      renderPages();
    });

    document.getElementById('collapseAllBtn').addEventListener('click', () => {
      const { nodes } = buildPageTree(filterPages());
      for (const n of nodes) {
        if (n.children.length > 0) state.collapsedNodes.add(n.norm);
      }
      renderPages();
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
  <script type="module">
    const REPORT_DATA = JSON.parse(document.getElementById('reportData').textContent);
    let initialized = false;
    let scene, camera, renderer, controls;
    let nodeMeshes = [];
    let labelEls = [];
    let edgeLines = null;
    let secondaryEdgeLines = null;
    let animId = null;
    let hoveredIdx = -1;
    let currentNodes = [];
    let currentEdges = [];
    let graphLevel = 'site';
    let activeSiteKey = null;
    let pendingSiteKey = null;
    let enterPageGraphFn = null;
    let lastLevelSwitchMs = 0;

    window.__openSitePageGraph = (siteKey) => {
      if (enterPageGraphFn) {
        enterPageGraphFn(siteKey);
      } else {
        pendingSiteKey = siteKey;
        initThreeSiteMap();
      }
    };

    function shortHostLabel(site) {
      const u = (site.seedUrl || site.key || '').replace(/^https?:\\/\\//i, '').replace(/\\/+$/, '');
      if (u.endsWith('.cognotik.com')) return u.replace('.cognotik.com', '');
      if (u.includes('github.io/')) return u.split('github.io/')[1];
      return u;
    }

    function shortPageLabel(page) {
      try {
        const u = new URL(page.finalUrl);
        let p = (u.pathname + u.search).replace(/\\/+$/, '');
        if (!p || p === '') return '/';
        if (p.length > 32) {
          const parts = p.split('/').filter(Boolean);
          const tail = parts.slice(-2).join('/');
          return '…/' + tail.slice(0, 28);
        }
        return p;
      } catch {
        return String(page.finalUrl || '').slice(0, 28);
      }
    }

    function buildPageGraphData(siteKey) {
      const allPages = REPORT_DATA.pages || [];
      const pages = [];
      const globalToLocal = new Map();
      allPages.forEach((p, globalIdx) => {
        if (p.siteKey === siteKey) {
          globalToLocal.set(globalIdx, pages.length);
          pages.push(p);
        }
      });
      const norm = (u) => String(u || '').trim().replace(/\\/+$/, '');
      const idxByNorm = new Map(pages.map((p, i) => [norm(p.finalUrl), i]));
      const edgeMap = new Map();

      const addEdge = (a, b, kind) => {
        if (a === undefined || b === undefined || a === b) return;
        const u = Math.min(a, b);
        const v = Math.max(a, b);
        const id = u + '-' + v;
        const existing = edgeMap.get(id);
        if (existing) {
          existing.weight++;
          if (kind === 'link') existing.kind = 'link';
        } else {
          edgeMap.set(id, { u, v, weight: 1, kind });
        }
      };

      if (Array.isArray(REPORT_DATA.pageEdges) && REPORT_DATA.pageEdges.length > 0) {
        for (const [gu, gv] of REPORT_DATA.pageEdges) {
          const lu = globalToLocal.get(gu);
          const lv = globalToLocal.get(gv);
          if (lu !== undefined && lv !== undefined) addEdge(lu, lv, 'link');
        }
      } else {
        pages.forEach((p, i) => {
          for (const l of p.links?.outgoing || []) {
            if (l.inCrawl && l.sameSite) {
              addEdge(i, idxByNorm.get(norm(l.url)), 'link');
            }
          }
        });
      }

      // Also add structural prefix-parent links as secondary edges for pages without direct HTML links
      pages.forEach((p, i) => {
        const n = norm(p.finalUrl);
        let idx = n.length;
        while (idx > 8) {
          const cut = Math.max(n.lastIndexOf('/', idx - 1), n.lastIndexOf('?', idx - 1));
          if (cut <= 8) break;
          const cand = n.slice(0, cut);
          if (idxByNorm.has(cand) && idxByNorm.get(cand) !== i) {
            addEdge(i, idxByNorm.get(cand), 'tree');
            break;
          }
          idx = cut;
        }
      });

      return { pages, edges: [...edgeMap.values()] };
    }

    function buildGraphData(includeModuleParents) {
      const sites = REPORT_DATA.sites || [];
      const idxByKey = new Map(sites.map((s, i) => [s.key, i]));
      const edgeMap = new Map();

      const addEdge = (a, b, weight, kind) => {
        if (a === undefined || b === undefined || a === b) return;
        const u = Math.min(a, b);
        const v = Math.max(a, b);
        const id = u + '-' + v;
        const existing = edgeMap.get(id);
        if (existing) {
          existing.weight += weight;
          if (kind === 'crawl') existing.kind = 'crawl';
        } else {
          edgeMap.set(id, { u, v, weight, kind });
        }
      };

      for (const e of REPORT_DATA.siteEdges || []) {
        addEdge(idxByKey.get(e.from), idxByKey.get(e.to), e.count || 1, 'crawl');
      }

      if (includeModuleParents) {
        const hubByPrefix = {
          Games: idxByKey.get('https://games.cognotik.com/'),
          Math: idxByKey.get('https://math.cognotik.com/'),
          Tools: idxByKey.get('https://tools.cognotik.com/'),
          essays: idxByKey.get('https://essays.cognotik.com/'),
        };
        sites.forEach((s, i) => {
          if (s.category === 'github-pages' && s.modulePath) {
            const top = s.modulePath.split('/')[0];
            if (hubByPrefix[top] !== undefined) {
              addEdge(i, hubByPrefix[top], 1, 'module');
            }
          }
        });
      }

      return { sites, edges: [...edgeMap.values()] };
    }

    /**
     * Constraint-based 3D layout solver:
     * Maximizes pairwise Euclidean distance between nodes while enforcing
     * exact distance = 1.0 between every pair of related sites via PBD projection.
     */
    function solveUnitDistance3D(n, edges, seedOffset = 0) {
      const pos = new Float64Array(n * 3);
      const disp = new Float64Array(n * 3);
      const deg = new Uint32Array(n);
      for (const e of edges) {
        deg[e.u]++;
        deg[e.v]++;
      }

      // Deterministic Fibonacci sphere initialization
      const goldenAngle = Math.PI * (3 - Math.sqrt(5));
      for (let i = 0; i < n; i++) {
        const y = 1 - ((i + 0.5) / Math.max(1, n)) * 2;
        const r = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * (i + 1) + seedOffset;
        const rad = 1.6;
        pos[i * 3] = Math.cos(theta) * r * rad;
        pos[i * 3 + 1] = y * rad;
        pos[i * 3 + 2] = Math.sin(theta) * r * rad;
      }

      const iterations = 420;
      const projPasses = 6;
      const targetDist = 1.0;

      for (let iter = 0; iter < iterations; iter++) {
        const t = 1 - iter / iterations;
        const repStrength = 0.045 * (0.25 + 0.75 * t);
        const maxStep = 0.25 * (0.3 + 0.7 * t);
        disp.fill(0);

        // 1. Repulsion: maximize distance between all pairs
        for (let i = 0; i < n; i++) {
          const ix = pos[i * 3], iy = pos[i * 3 + 1], iz = pos[i * 3 + 2];
          for (let j = i + 1; j < n; j++) {
            let dx = ix - pos[j * 3];
            let dy = iy - pos[j * 3 + 1];
            let dz = iz - pos[j * 3 + 2];
            const distSq = dx * dx + dy * dy + dz * dz + 0.0025;
            const dist = Math.sqrt(distSq);
            const f = repStrength / (distSq * dist);
            const fx = dx * f, fy = dy * f, fz = dz * f;
            disp[i * 3] += fx;
            disp[i * 3 + 1] += fy;
            disp[i * 3 + 2] += fz;
            disp[j * 3] -= fx;
            disp[j * 3 + 1] -= fy;
            disp[j * 3 + 2] -= fz;
          }
        }

        // Apply capped repulsion + gentle gravity for disconnected nodes so they stay in frame
        for (let i = 0; i < n; i++) {
          let vx = disp[i * 3], vy = disp[i * 3 + 1], vz = disp[i * 3 + 2];
          const grav = deg[i] === 0 ? 0.035 : 0.004;
          vx -= pos[i * 3] * grav;
          vy -= pos[i * 3 + 1] * grav;
          vz -= pos[i * 3 + 2] * grav;
          const mag = Math.sqrt(vx * vx + vy * vy + vz * vz);
          if (mag > maxStep) {
            const s = maxStep / mag;
            vx *= s; vy *= s; vz *= s;
          }
          pos[i * 3] += vx;
          pos[i * 3 + 1] += vy;
          pos[i * 3 + 2] += vz;
        }

        // 2. Exact unit-distance constraint projection for all related pairs (distance = 1.0)
        for (let pass = 0; pass < projPasses; pass++) {
          for (const e of edges) {
            const iu = e.u * 3, iv = e.v * 3;
            const dx = pos[iv] - pos[iu];
            const dy = pos[iv + 1] - pos[iu + 1];
            const dz = pos[iv + 2] - pos[iu + 2];
            const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
            const diff = (dist - targetDist) / (2 * dist);
            const cx = dx * diff, cy = dy * diff, cz = dz * diff;
            pos[iu] += cx; pos[iu + 1] += cy; pos[iu + 2] += cz;
            pos[iv] -= cx; pos[iv + 1] -= cy; pos[iv + 2] -= cz;
          }
        }
      }

      // Final exact constraint polish passes
      for (let pass = 0; pass < 30; pass++) {
        for (const e of edges) {
          const iu = e.u * 3, iv = e.v * 3;
          const dx = pos[iv] - pos[iu];
          const dy = pos[iv + 1] - pos[iu + 1];
          const dz = pos[iv + 2] - pos[iu + 2];
          const dist = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
          const diff = (dist - targetDist) / (2 * dist);
          const cx = dx * diff, cy = dy * diff, cz = dz * diff;
          pos[iu] += cx; pos[iu + 1] += cy; pos[iu + 2] += cz;
          pos[iv] -= cx; pos[iv + 1] -= cy; pos[iv + 2] -= cz;
        }
      }

      // Center centroid at origin
      let mx = 0, my = 0, mz = 0;
      for (let i = 0; i < n; i++) {
        mx += pos[i * 3]; my += pos[i * 3 + 1]; mz += pos[i * 3 + 2];
      }
      if (n > 0) {
        mx /= n; my /= n; mz /= n;
        for (let i = 0; i < n; i++) {
          pos[i * 3] -= mx; pos[i * 3 + 1] -= my; pos[i * 3 + 2] -= mz;
        }
      }

      // Compute layout quality metrics
      let edgeSum = 0, maxErr = 0;
      for (const e of edges) {
        const dx = pos[e.v * 3] - pos[e.u * 3];
        const dy = pos[e.v * 3 + 1] - pos[e.u * 3 + 1];
        const dz = pos[e.v * 3 + 2] - pos[e.u * 3 + 2];
        const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
        edgeSum += d;
        maxErr = Math.max(maxErr, Math.abs(d - 1.0));
      }
      const meanEdge = edges.length ? edgeSum / edges.length : 0;

      return { pos, meanEdge, maxErr };
    }

    async function initThreeSiteMap() {
      const stage = document.getElementById('graphStage');
      const canvas = document.getElementById('graphCanvas');
      const labelsRoot = document.getElementById('graphLabels');
      const hud = document.getElementById('graphHud');
      const tooltip = document.getElementById('graphTooltip');

      if (initialized) {
        if (renderer && camera) {
          const w = stage.clientWidth || 900;
          const h = stage.clientHeight || 540;
          camera.aspect = w / h;
          camera.updateProjectionMatrix();
          renderer.setSize(w, h);
        }
        return;
      }
      initialized = true;

      let THREE, OrbitControls;
      try {
        THREE = await import('./vendor/three.module.min.js');
        const oc = await import('./vendor/OrbitControls.js');
        OrbitControls = oc.OrbitControls;
      } catch (err) {
        console.error('[SiteMap 3D] Failed to load local Three.js modules:', err);
        const msg = err && err.stack ? err.stack : String(err);
        hud.classList.add('error');
        hud.innerHTML =
          '<div style="display:flex;align-items:center;gap:8px;margin-bottom:4px">' +
            '<strong>3D Site Map Error</strong>' +
            '<button type="button" class="btn" id="copyGraphErrBtn" style="padding:2px 8px;font-size:11px">Copy Error</button>' +
          '</div>' +
          '<pre style="margin:0;white-space:pre-wrap;user-select:text;max-height:140px;overflow:auto">' +
            msg.replace(/&/g, '&amp;').replace(/</g, '&lt;') +
          '</pre>';
        const copyBtn = document.getElementById('copyGraphErrBtn');
        if (copyBtn) {
          copyBtn.addEventListener('click', () => {
            navigator.clipboard?.writeText(msg).then(() => { copyBtn.textContent = 'Copied!'; }).catch(() => {});
          });
        }
        return;
      }

      const w = stage.clientWidth || 900;
      const h = stage.clientHeight || 540;

      scene = new THREE.Scene();
      camera = new THREE.PerspectiveCamera(46, w / h, 0.05, 100);
      camera.position.set(0, 1.4, 4.4);

      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
      renderer.setSize(w, h);

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.07;
      controls.autoRotate = document.getElementById('graphAutoRotate').checked;
      controls.autoRotateSpeed = 0.7;

      scene.add(new THREE.AmbientLight(0xffffff, 0.75));
      const dirLight = new THREE.DirectionalLight(0xffffff, 0.9);
      dirLight.position.set(5, 8, 6);
      scene.add(dirLight);
      const fillLight = new THREE.DirectionalLight(0x60a5fa, 0.35);
      fillLight.position.set(-5, -4, -6);
      scene.add(fillLight);

      let solveSeed = 0;

      function updateToolbarAndLegend() {
        const backBtn = document.getElementById('graphBackBtn');
        const filterBtn = document.getElementById('graphFilterTableBtn');
        const modWrap = document.getElementById('graphModuleEdgesWrap');
        const titleEl = document.getElementById('graphTitle');
        const subEl = document.getElementById('graphSubtitle');
        const legendEl = document.getElementById('graphLegend');

        if (graphLevel === 'page' && activeSiteKey) {
          const siteObj = (REPORT_DATA.sites || []).find((s) => s.key === activeSiteKey);
          backBtn.style.display = '';
          filterBtn.style.display = '';
          modWrap.style.display = 'none';
          titleEl.textContent = '3D Page Graph: ' + (siteObj ? shortHostLabel(siteObj) : activeSiteKey);
          subEl.textContent = 'Inter-page links held at distance = 1.0 • Click any page node to inspect • Zoom far out or click Back for Site Graph';
          legendEl.innerHTML =
            '<span><span class="legend-dot" style="background:#34d399"></span>Healthy</span>' +
            '<span><span class="legend-dot" style="background:#fbbf24"></span>Warning</span>' +
            '<span><span class="legend-dot" style="background:#f87171"></span>Error</span>' +
            '<span><span class="legend-dot" style="background:#60a5fa"></span>Site Root</span>';
        } else {
          backBtn.style.display = 'none';
          filterBtn.style.display = 'none';
          modWrap.style.display = 'inline-flex';
          titleEl.textContent = '3D Site Map (Three.js)';
          subEl.textContent = 'Solved to maximize node separation while holding related sites at exact distance = 1.0 • Click or zoom into any site for its Page Graph';
          legendEl.innerHTML =
            '<span><span class="legend-dot" style="background:#60a5fa"></span>Webring</span>' +
            '<span><span class="legend-dot" style="background:#22d3ee"></span>*.cognotik.com</span>' +
            '<span><span class="legend-dot" style="background:#a78bfa"></span>GitHub Pages</span>' +
            '<span><span class="legend-dot" style="background:#f87171"></span>Has Errors</span>';
        }
      }

      function rebuildScene() {
        for (const m of nodeMeshes) scene.remove(m);
        if (edgeLines) { scene.remove(edgeLines); edgeLines = null; }
        if (secondaryEdgeLines) { scene.remove(secondaryEdgeLines); secondaryEdgeLines = null; }
        nodeMeshes = [];
        labelsRoot.innerHTML = '';
        labelEls = [];
        hoveredIdx = -1;
        tooltip.style.display = 'none';
        updateToolbarAndLegend();

        if (graphLevel === 'page' && activeSiteKey) {
          const { pages, edges } = buildPageGraphData(activeSiteKey);
          currentNodes = pages;
          currentEdges = edges;

          const solved = solveUnitDistance3D(pages.length, edges, solveSeed);
          const pos = solved.pos;

          const linkVerts = [];
          const treeVerts = [];
          for (const e of edges) {
            const arr = e.kind === 'link' ? linkVerts : treeVerts;
            arr.push(
              pos[e.u * 3], pos[e.u * 3 + 1], pos[e.u * 3 + 2],
              pos[e.v * 3], pos[e.v * 3 + 1], pos[e.v * 3 + 2]
            );
          }

          if (linkVerts.length) {
            const g = new THREE.BufferGeometry();
            g.setAttribute('position', new THREE.Float32BufferAttribute(linkVerts, 3));
            edgeLines = new THREE.LineSegments(
              g,
              new THREE.LineBasicMaterial({ color: 0x38bdf8, transparent: true, opacity: 0.55 })
            );
            scene.add(edgeLines);
          }
          if (treeVerts.length) {
            const g2 = new THREE.BufferGeometry();
            g2.setAttribute('position', new THREE.Float32BufferAttribute(treeVerts, 3));
            secondaryEdgeLines = new THREE.LineSegments(
              g2,
              new THREE.LineBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.25 })
            );
            scene.add(secondaryEdgeLines);
          }

          const rootNorm = activeSiteKey.replace(/\\/+$/, '');
          pages.forEach((p, i) => {
            const inCount = p.links?.incomingCount || 0;
            const isRoot = p.finalUrl.replace(/\\/+$/, '') === rootNorm;
            const radius = (isRoot ? 0.095 : 0.045) + Math.min(0.06, Math.log10(inCount + 1) * 0.032);
            const color =
              p.health.status === 'error'
                ? 0xf87171
                : p.health.status === 'warning'
                  ? 0xfbbf24
                  : 0x34d399;

            const mesh = new THREE.Mesh(
              new THREE.SphereGeometry(radius, 20, 20),
              new THREE.MeshStandardMaterial({
                color,
                roughness: 0.32,
                metalness: 0.12,
                emissive: color,
                emissiveIntensity: isRoot ? 0.35 : 0.2,
              })
            );
            mesh.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
            mesh.userData = { nodeIndex: i, baseRadius: radius, isRoot };

            if (isRoot) {
              const ring = new THREE.Mesh(
                new THREE.TorusGeometry(radius * 1.45, 0.009, 12, 32),
                new THREE.MeshBasicMaterial({ color: 0x60a5fa })
              );
              mesh.add(ring);
            }

            scene.add(mesh);
            nodeMeshes.push(mesh);

            const lbl = document.createElement('div');
            lbl.className = 'graph-label';
            lbl.textContent = shortPageLabel(p);
            labelsRoot.appendChild(lbl);
            labelEls.push(lbl);
          });

          const linkEdgeCount = edges.filter((e) => e.kind === 'link').length;
          hud.classList.remove('error');
          hud.textContent =
            'Pages: ' + pages.length +
            ' | Inter-page links: ' + linkEdgeCount +
            ' (total edges: ' + edges.length + ')' +
            ' | Edge length: ' + solved.meanEdge.toFixed(3) +
            ' (max Δ ' + solved.maxErr.toFixed(4) + ')';
          return;
        }

        const includeMod = document.getElementById('graphModuleEdges').checked;
        const { sites, edges } = buildGraphData(includeMod);
        currentNodes = sites;
        currentEdges = edges;

        const solved = solveUnitDistance3D(sites.length, edges, solveSeed);
        const pos = solved.pos;

        // Build primary (crawl) & secondary (repo-parent) edge segments
        const crawlVerts = [];
        const modVerts = [];
        for (const e of edges) {
          const arr = e.kind === 'crawl' ? crawlVerts : modVerts;
          arr.push(
            pos[e.u * 3], pos[e.u * 3 + 1], pos[e.u * 3 + 2],
            pos[e.v * 3], pos[e.v * 3 + 1], pos[e.v * 3 + 2]
          );
        }

        if (crawlVerts.length) {
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(crawlVerts, 3));
          edgeLines = new THREE.LineSegments(
            g,
            new THREE.LineBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.65 })
          );
          scene.add(edgeLines);
        }
        if (modVerts.length) {
          const g2 = new THREE.BufferGeometry();
          g2.setAttribute('position', new THREE.Float32BufferAttribute(modVerts, 3));
          secondaryEdgeLines = new THREE.LineSegments(
            g2,
            new THREE.LineBasicMaterial({ color: 0xa78bfa, transparent: true, opacity: 0.32 })
          );
          scene.add(secondaryEdgeLines);
        }

        // Build node spheres + error halo rings + projected labels
        sites.forEach((s, i) => {
          const radius = 0.055 + Math.min(0.085, Math.log10((s.stats?.pageCount || 1) + 1) * 0.042);
          const color =
            s.category === 'webring' || s.category === 'seed'
              ? 0x60a5fa
              : s.category === 'cognotik-linked' || s.category === 'linked'
                ? 0x22d3ee
                : 0xa78bfa;

          const mesh = new THREE.Mesh(
            new THREE.SphereGeometry(radius, 24, 24),
            new THREE.MeshStandardMaterial({
              color,
              roughness: 0.3,
              metalness: 0.15,
              emissive: color,
              emissiveIntensity: 0.22,
            })
          );
          mesh.position.set(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
          mesh.userData = { nodeIndex: i, baseRadius: radius };

          if (s.stats?.consoleErrors > 0 || s.crawlError) {
            const ring = new THREE.Mesh(
              new THREE.TorusGeometry(radius * 1.42, 0.008, 12, 32),
              new THREE.MeshBasicMaterial({ color: 0xf87171 })
            );
            mesh.add(ring);
          } else if (s.stats?.consoleWarnings > 0) {
            const ring = new THREE.Mesh(
              new THREE.TorusGeometry(radius * 1.42, 0.007, 12, 32),
              new THREE.MeshBasicMaterial({ color: 0xfbbf24 })
            );
            mesh.add(ring);
          }

          scene.add(mesh);
          nodeMeshes.push(mesh);

          const lbl = document.createElement('div');
          lbl.className = 'graph-label';
          lbl.textContent = shortHostLabel(s);
          labelsRoot.appendChild(lbl);
          labelEls.push(lbl);
        });

        hud.classList.remove('error');
        hud.textContent =
          'Sites: ' + sites.length +
          ' | Related edges: ' + edges.length +
          ' | Edge length: ' + solved.meanEdge.toFixed(3) +
          ' (max Δ ' + solved.maxErr.toFixed(4) + ')';
      }

      function enterPageGraph(siteKey) {
        graphLevel = 'page';
        activeSiteKey = siteKey;
        lastLevelSwitchMs = Date.now();
        rebuildScene();
        camera.position.set(0, 1.3, 4.2);
        controls.target.set(0, 0, 0);
        controls.update();
      }

      function exitPageGraph() {
        graphLevel = 'site';
        activeSiteKey = null;
        lastLevelSwitchMs = Date.now();
        rebuildScene();
        camera.position.set(0, 1.4, 4.4);
        controls.target.set(0, 0, 0);
        controls.update();
      }

      enterPageGraphFn = enterPageGraph;

      if (pendingSiteKey) {
        const sk = pendingSiteKey;
        pendingSiteKey = null;
        enterPageGraph(sk);
      } else {
        rebuildScene();
      }

      // Raycasting for hover tooltip + click (Site -> Page Graph, Page -> Inspect Page)
      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2(-99, -99);

      canvas.addEventListener('pointermove', (ev) => {
        const rect = canvas.getBoundingClientRect();
        pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;

        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(nodeMeshes, false);
        if (hits.length > 0) {
          const idx = hits[0].object.userData.nodeIndex;
          hoveredIdx = idx;
          canvas.style.cursor = 'pointer';
          tooltip.style.display = 'block';
          tooltip.style.left = Math.min(rect.width - 300, ev.clientX - rect.left + 14) + 'px';
          tooltip.style.top = Math.max(10, ev.clientY - rect.top - 12) + 'px';

          if (graphLevel === 'page') {
            const p = currentNodes[idx];
            const title = p.playwright?.renderedTitle || p.sitedr?.title || shortPageLabel(p);
            const inC = p.links?.incomingCount || 0;
            const outC = p.links?.outgoingCount || 0;
            tooltip.innerHTML =
              '<div style="font-weight:700;margin-bottom:3px">' + title.slice(0, 70) + '</div>' +
              '<div style="font-family:var(--mono);font-size:11px;color:#93c5fd;margin-bottom:5px;word-break:break-all">' + p.finalUrl + '</div>' +
              '<div style="font-size:11.5px;color:#cbd5e1">' +
                'Incoming: ' + inC + ' • Outgoing: ' + outC + ' • HTTP ' + (p.httpStatus ?? p.sitedr?.status ?? 0) +
              '</div>' +
              '<div style="font-size:11px;color:#94a3b8;margin-top:4px">Click node to inspect page details</div>';
          } else {
            const s = currentNodes[idx];
            tooltip.innerHTML =
              '<div style="font-weight:700;margin-bottom:3px">' + (s.label || s.host) + '</div>' +
              '<div style="font-family:var(--mono);font-size:11px;color:#93c5fd;margin-bottom:5px">' + s.seedUrl + '</div>' +
              '<div style="font-size:11.5px;color:#cbd5e1">' +
                s.stats.pageCount + ' page(s) • ' +
                s.stats.consoleErrors + ' console err • ' +
                s.stats.consoleWarnings + ' warn' +
              '</div>' +
              '<div style="font-size:11px;color:#94a3b8;margin-top:4px">Click or zoom in to open 3D Page Graph</div>';
          }
        } else {
          hoveredIdx = -1;
          canvas.style.cursor = 'grab';
          tooltip.style.display = 'none';
        }
      });

      canvas.addEventListener('click', () => {
        if (hoveredIdx < 0 || !currentNodes[hoveredIdx]) return;
        if (graphLevel === 'site') {
          enterPageGraph(currentNodes[hoveredIdx].key);
        } else {
          window.__jumpToPage(currentNodes[hoveredIdx].finalUrl);
        }
      });

      document.getElementById('graphBackBtn').addEventListener('click', exitPageGraph);
      document.getElementById('graphFilterTableBtn').addEventListener('click', () => {
        if (activeSiteKey) window.__selectSiteFromMap(activeSiteKey);
      });
      document.getElementById('graphModuleEdges').addEventListener('change', rebuildScene);
      document.getElementById('graphAutoRotate').addEventListener('change', (e) => {
        controls.autoRotate = e.target.checked;
      });
      document.getElementById('graphResolveBtn').addEventListener('click', () => {
        solveSeed += 1.37;
        rebuildScene();
      });
      document.getElementById('graphResetCamBtn').addEventListener('click', () => {
        camera.position.set(0, 1.4, 4.4);
        controls.target.set(0, 0, 0);
        controls.update();
      });

      // Zoom-in / zoom-out semantic level transition
      canvas.addEventListener('wheel', (ev) => {
        if (Date.now() - lastLevelSwitchMs < 1100) return;
        if (graphLevel === 'site' && ev.deltaY < 0) {
          // Zooming in: if camera gets close to a site node, drill into its Page Graph
          let nearestIdx = -1;
          let nearestDist = Infinity;
          for (let i = 0; i < nodeMeshes.length; i++) {
            const d = camera.position.distanceTo(nodeMeshes[i].position);
            if (d < nearestDist) { nearestDist = d; nearestIdx = i; }
          }
          if (nearestIdx >= 0 && nearestDist < 0.72) {
            enterPageGraph(currentNodes[nearestIdx].key);
          }
        } else if (graphLevel === 'page' && ev.deltaY > 0) {
          // Zooming far out: return to Site Graph
          if (camera.position.length() > 9.0) {
            exitPageGraph();
          }
        }
      }, { passive: true });

      window.addEventListener('resize', () => {
        if (stage.offsetParent === null) return;
        const nw = stage.clientWidth || 900;
        const nh = stage.clientHeight || 540;
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      });

      const projVec = new THREE.Vector3();
      function animate() {
        animId = requestAnimationFrame(animate);
        if (stage.offsetParent === null) return;
        controls.update();

        for (let i = 0; i < nodeMeshes.length; i++) {
          const m = nodeMeshes[i];
          const targetScale = i === hoveredIdx ? 1.38 : 1.0;
          m.scale.lerp(new THREE.Vector3(targetScale, targetScale, targetScale), 0.18);
          if (m.children.length > 0) m.children[0].quaternion.copy(camera.quaternion);
        }

        renderer.render(scene, camera);

        const rw = stage.clientWidth;
        const rh = stage.clientHeight;
        const hideCrowdLabels = graphLevel === 'page' && nodeMeshes.length > 35;
        for (let i = 0; i < nodeMeshes.length; i++) {
          projVec.copy(nodeMeshes[i].position).project(camera);
          const lbl = labelEls[i];
          const isImportant =
            i === hoveredIdx ||
            (graphLevel === 'site' && (currentNodes[i].category === 'webring' || currentNodes[i].category === 'seed')) ||
            (graphLevel === 'page' && (nodeMeshes[i].userData.isRoot || (currentNodes[i].links?.incomingCount || 0) >= 5));
          if (projVec.z > 1 || (hideCrowdLabels && !isImportant)) {
            lbl.style.display = 'none';
          } else {
            const x = (projVec.x * 0.5 + 0.5) * rw;
            const y = (-projVec.y * 0.5 + 0.5) * rh;
            lbl.style.display = 'block';
            lbl.style.left = x + 'px';
            lbl.style.top = y + 'px';
            lbl.style.opacity = isImportant ? '1' : '0.78';
            lbl.style.zIndex = i === hoveredIdx ? '10' : '1';
          }
        }
      }
      animate();
    }

    window.__initThreeSiteMap = initThreeSiteMap;
  </script>
</body>
</html>
`;
}
