const REPORT = JSON.parse(document.getElementById('reportData').textContent);

const state = {
  tab: 'pages',
  search: '',
  category: 'all',
  site: 'all',
  status: 'all',
  tableViewport: 'auto',
  expandedUrl: null,
  logFilter: 'all',
  socialIdx: 0,
  serpDevice: 'desktop',
  snapIdx: 0,
  showDom: false,
  showOverlay: false,
  domTab: 'elements',
  domViewFilter: 'all',
  selectedDomIdx: -1,
  netFilter: 'all',
  linkTab: 'incoming',
  collapsedNodes: new Set(),
  treeInitialized: false,
};

const detailCache = new Map();
const domCache = new Map();

function parseAnnotatedDomElements(htmlText) {
  try {
    const parser = new DOMParser();
    const doc = parser.parseFromString(htmlText, 'text/html');
    const nodes = doc.querySelectorAll('[data-sd-rect]');
    const elements = [];
    nodes.forEach((el, idx) => {
      const rectStr = el.getAttribute('data-sd-rect') || '';
      const parts = rectStr.split(',').map((n) => Number.parseInt(n, 10));
      if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return;
      const [x, y, w, h] = parts;
      const view = el.getAttribute('data-sd-view') || 'in-view';
      const parentPctAttr = el.getAttribute('data-sd-parent-pct');
      const parentPct = parentPctAttr != null ? Number.parseInt(parentPctAttr, 10) : null;
      const tag = el.tagName.toLowerCase();
      const idPart = el.id ? '#' + el.id : '';
      const clsList = Array.from(el.classList || [])
        .slice(0, 2)
        .join('.');
      const selector = tag + idPart + (clsList ? '.' + clsList : '');
      const text = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 70);
      elements.push({
        idx,
        tag,
        selector,
        x,
        y,
        w,
        h,
        view,
        baseView: view.split(',')[0] || 'in-view',
        isOverflow: view.includes('overflow-x'),
        parentPct: Number.isNaN(parentPct) ? null : parentPct,
        text,
      });
    });
    return elements;
  } catch {
    return [];
  }
}

function ensureDomSnapshot(domPath, pageUrl) {
  if (!domPath) return null;
  const existing = domCache.get(domPath);
  if (existing) return existing;
  const entry = { status: 'loading', text: null, elements: [], error: null };
  domCache.set(domPath, entry);
  fetch(domPath)
    .then((res) => {
      if (!res.ok) throw new Error('HTTP ' + res.status + ' loading ' + domPath);
      return res.text();
    })
    .then((text) => {
      entry.status = 'loaded';
      entry.text = text;
      entry.elements = parseAnnotatedDomElements(text);
      if (state.expandedUrl === pageUrl) renderPages();
    })
    .catch((err) => {
      entry.status = 'error';
      entry.error = String(err?.message || err);
      if (state.expandedUrl === pageUrl) renderPages();
    });
  return entry;
}

function getPageSnapshots(p) {
  return p?.playwright?.snapshots || [];
}

function getPageOverflowViewports(p) {
  return getPageSnapshots(p).filter((s) => (s.overflowPx || 0) > 1);
}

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
  return typeof pw.pageErrorCount === 'number' ? pw.pageErrorCount : pw.pageErrors?.length || 0;
}

function failedReqCountOf(pw) {
  if (!pw) return 0;
  return typeof pw.failedRequestCount === 'number'
    ? pw.failedRequestCount
    : pw.failedRequests?.length || 0;
}

function normTreeUrl(raw) {
  return String(raw || '')
    .trim()
    .replace(/\/+$/, '');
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
  const sortedByLen = [...nodes].sort(
    (a, b) => a.norm.length - b.norm.length || a.norm.localeCompare(b.norm)
  );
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
  if (cat === 'cognotik-linked' || cat === 'linked')
    return '<span class="badge cyan">Linked Domain</span>';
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
  const vpText =
    Array.isArray(m.viewports) && m.viewports.length
      ? ' • Viewports: ' + m.viewports.map((v) => v.width + '×' + v.height).join(', ')
      : '';
  const domText = m.domThresholds
    ? ' • DOM gate: >=' +
      m.domThresholds.minPx +
      'px, <=' +
      m.domThresholds.maxParentPct +
      '% parent'
    : '';
  document.getElementById('metaSubtitle').textContent =
    'Generated ' +
    new Date(m.generatedAt).toLocaleString() +
    ' • Duration ' +
    dur +
    's' +
    ' • Site Doctor + Playwright (' +
    (m.playwrightEnabled ? 'snapshots & console logs captured' : 'Playwright disabled') +
    ')' +
    vpText +
    domText;
}

function renderKpis() {
  const s = REPORT.summary;
  let totalViewportSnaps = 0;
  let maxVpPerPage = 0;
  let overflowPages = 0;
  for (const p of REPORT.pages) {
    const snaps = getPageSnapshots(p);
    totalViewportSnaps += snaps.length;
    if (snaps.length > maxVpPerPage) maxVpPerPage = snaps.length;
    if (snaps.some((v) => (v.overflowPx || 0) > 1)) overflowPages++;
  }

  const cards = [
    {
      label: 'Total Sites',
      value: s.totalSites,
      sub:
        'Webring: ' +
        s.byCategory.webring +
        ' • *.cognotik.com: ' +
        s.byCategory.cognotikLinked +
        ' • GH Pages: ' +
        s.byCategory.githubPages,
      cls: 'accent',
      onClick: () => switchTab('sites'),
    },
    {
      label: 'Total Pages',
      value: s.totalPages,
      sub:
        'Healthy: ' + s.healthyPages + ' • Warn: ' + s.warningPages + ' • Error: ' + s.errorPages,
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
      value: totalViewportSnaps > 0 ? totalViewportSnaps : s.snapshotsCaptured,
      sub:
        maxVpPerPage > 1
          ? s.snapshotsCaptured + ' page(s) × up to ' + maxVpPerPage + ' screen sizes + DOMs'
          : 'of ' + s.totalPages + ' page(s) via Playwright',
      cls: 'ok',
      onClick: () => applyQuickFilter('all'),
    },
  ];

  if (maxVpPerPage > 0) {
    cards.push({
      label: 'Responsive Overflow',
      value: overflowPages,
      sub:
        overflowPages > 0
          ? overflowPages + ' page(s) overflow X on >=1 viewport'
          : '0 pages overflow X across ' + maxVpPerPage + ' viewport(s)',
      cls: overflowPages > 0 ? 'warn' : 'ok',
      onClick: () => applyQuickFilter('responsive-overflow'),
    });
  }

  const grid = document.getElementById('kpiGrid');
  grid.innerHTML = '';
  for (const c of cards) {
    const el = document.createElement('div');
    el.className = 'kpi ' + c.cls;
    el.innerHTML =
      '<div class="kpi-label">' +
      esc(c.label) +
      '</div>' +
      '<div class="kpi-value">' +
      esc(c.value) +
      '</div>' +
      '<div class="kpi-sub">' +
      esc(c.sub) +
      '</div>';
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
      (pw &&
        (pw.consoleCounts.error > 0 ||
          pw.consoleCounts.warning > 0 ||
          pageErrorCountOf(pw) > 0 ||
          !pw.loaded))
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
      if (st === 0 || st >= 400) badges.push('<span class="badge crit">HTTP ' + st + '</span>');
      if (peCount > 0) {
        badges.push('<span class="badge crit">' + peCount + ' pageErr</span>');
      }
      if (p.playwright?.consoleCounts?.error) {
        badges.push('<span class="badge crit">' + p.playwright.consoleCounts.error + ' err</span>');
      }
      if (p.playwright?.consoleCounts?.warning) {
        badges.push(
          '<span class="badge warn">' + p.playwright.consoleCounts.warning + ' warn</span>'
        );
      }
      const firstMsg =
        p.health?.issues?.find((i) => i.severity === 'error')?.message ||
        p.health?.issues?.[0]?.message ||
        p.playwright?.loadError ||
        'HTTP ' + st;
      return (
        '<div class="alert-item" data-jump-url="' +
        esc(p.finalUrl) +
        '">' +
        '<div style="min-width:0">' +
        '<div class="alert-url">' +
        esc(p.finalUrl) +
        '</div>' +
        '<div class="alert-meta">' +
        esc(String(firstMsg).slice(0, 120)) +
        '</div>' +
        '</div>' +
        '<div style="display:flex;gap:4px;flex-wrap:wrap;justify-content:flex-end">' +
        badges.join('') +
        '</div>' +
        '</div>'
      );
    })
    .join('');

  panel.innerHTML =
    '<h2>Warnings &amp; Errors Summary <span class="badge crit">' +
    flagged.length +
    ' page(s)</span></h2>' +
    '<div class="alert-list">' +
    itemsHtml +
    '</div>';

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

function populateViewportSelect() {
  const sel = document.getElementById('viewportFilter');
  if (!sel) return;
  const vpMap = new Map();
  for (const v of REPORT.meta?.viewports || []) {
    if (v && v.id && !vpMap.has(v.id)) vpMap.set(v.id, v.label || v.width + '×' + v.height);
  }
  for (const p of REPORT.pages) {
    for (const v of getPageSnapshots(p)) {
      if (v && v.id && !vpMap.has(v.id)) vpMap.set(v.id, v.label || v.width + '×' + v.height);
    }
  }
  if (vpMap.size <= 1) {
    sel.style.display = 'none';
    return;
  }
  sel.innerHTML = '<option value="auto">Thumb: Default</option>';
  for (const [id, label] of vpMap.entries()) {
    const opt = document.createElement('option');
    opt.value = id;
    opt.textContent = 'Thumb: ' + label;
    sel.appendChild(opt);
  }
  sel.style.display = '';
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
    if (
      state.status === 'console-error' &&
      !(pw && (pw.consoleCounts.error > 0 || pageErrorCountOf(pw) > 0))
    )
      return false;
    if (state.status === 'console-warn' && !(pw && pw.consoleCounts.warning > 0)) return false;
    if (state.status === 'page-error' && !(pw && pageErrorCountOf(pw) > 0)) return false;
    if (
      state.status === 'http-error' &&
      !(st === 0 || st >= 400 || (pw && failedReqCountOf(pw) > 0))
    )
      return false;
    if (
      state.status === 'sitedr-issue' &&
      !(sd && (sd.diagCounts.error > 0 || sd.diagCounts.warning > 0))
    )
      return false;
    if (state.status === 'responsive-overflow' && getPageOverflowViewports(p).length === 0)
      return false;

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

  const snapList = d?.snapshots?.length ? d.snapshots : pw?.snapshots?.length ? pw.snapshots : [];
  const activeSnapIdx = snapList.length ? Math.min(state.snapIdx, snapList.length - 1) : 0;
  const activeSnap = snapList.length ? snapList[activeSnapIdx] : null;
  const snapPath = activeSnap?.imagePath || p.snapshotPath || pw?.snapshotPath || null;

  // Ensure annotated DOM is fetched whenever either DOM inspector or visual overlay is active
  const domEntry =
    (state.showDom || state.showOverlay) && activeSnap?.domPath
      ? ensureDomSnapshot(activeSnap.domPath, p.finalUrl)
      : null;

  const snapTabsHtml =
    snapList.length > 1
      ? '<div class="snap-tabs">' +
        snapList
          .map(
            (s, idx) =>
              '<button type="button" class="btn ' +
              (idx === activeSnapIdx ? 'active' : '') +
              '" data-snap-idx="' +
              idx +
              '">' +
              esc(s.label || s.width + '×' + s.height) +
              (s.overflowPx > 1 ? ' <span class="badge crit">+' + s.overflowPx + 'px</span>' : '') +
              '</button>'
          )
          .join('') +
        '</div>'
      : '';

  const snapCaption = activeSnap
    ? p.finalUrl + ' — ' + (activeSnap.label || activeSnap.width + '×' + activeSnap.height)
    : p.finalUrl;

  let overlayLayerHtml = '';
  if (
    state.showOverlay &&
    activeSnap &&
    domEntry?.status === 'loaded' &&
    domEntry.elements.length > 0
  ) {
    const vpW = Math.max(1, activeSnap.width || 1);
    const vpH = Math.max(1, activeSnap.height || 1);
    const boxes = domEntry.elements
      .filter((el) => {
        if (el.tag === 'body') return false;
        if (el.y + el.h <= 0 || el.y >= vpH) return false;
        if (el.w <= 0 || el.h <= 0) return false;
        return true;
      })
      .slice(0, 120)
      .map((el) => {
        const leftPct = Math.max(0, Math.min(100, (el.x / vpW) * 100));
        const topPct = Math.max(0, Math.min(100, (el.y / vpH) * 100));
        const rightPct = Math.max(leftPct, Math.min(100, ((el.x + el.w) / vpW) * 100));
        const bottomPct = Math.max(topPct, Math.min(100, ((el.y + el.h) / vpH) * 100));
        const widthPct = Math.max(0.4, rightPct - leftPct);
        const heightPct = Math.max(0.4, bottomPct - topPct);
        const cls =
          'snap-box' +
          (el.isOverflow ? ' overflow-x' : el.baseView === 'partial' ? ' partial' : '') +
          (state.selectedDomIdx === el.idx ? ' selected' : '');
        const tip =
          el.selector +
          ' • (' +
          el.x +
          ',' +
          el.y +
          ') ' +
          el.w +
          '×' +
          el.h +
          (el.parentPct != null ? ' • ' + el.parentPct + '% parent' : '') +
          ' • ' +
          el.view;
        return (
          '<div class="' +
          cls +
          '" data-dom-select="' +
          el.idx +
          '" title="' +
          esc(tip) +
          '" ' +
          'style="left:' +
          leftPct.toFixed(2) +
          '%;top:' +
          topPct.toFixed(2) +
          '%;width:' +
          widthPct.toFixed(2) +
          '%;height:' +
          heightPct.toFixed(2) +
          '%">' +
          '<span class="snap-box-tag">' +
          esc(el.selector) +
          '</span>' +
          '</div>'
        );
      })
      .join('');
    overlayLayerHtml = '<div class="snap-overlay-layer">' + boxes + '</div>';
  }

  const snapImgHtml = snapPath
    ? '<div class="snap-stage">' +
      '<img class="detail-snap" loading="lazy" decoding="async" src="' +
      esc(snapPath) +
      '" data-lightbox="' +
      esc(snapPath) +
      '" data-caption="' +
      esc(snapCaption) +
      '" alt="Snapshot" />' +
      overlayLayerHtml +
      '</div>'
    : '<div class="thumb-placeholder" style="width:100%;height:180px">No snapshot captured</div>';

  let snapMetaHtml = '';
  if (activeSnap) {
    const overflowBadge =
      activeSnap.overflowPx > 1
        ? '<span class="badge crit">overflow-x: +' + activeSnap.overflowPx + 'px</span>'
        : '<span class="badge ok">no x-overflow</span>';
    const domControls = activeSnap.domPath
      ? '<button type="button" class="btn ' +
        (state.showOverlay ? 'active' : '') +
        '" data-toggle-overlay="1" style="padding:3px 8px;font-size:11px">' +
        (state.showOverlay ? 'Hide' : 'Overlay') +
        ' Layout Boxes' +
        '</button>' +
        '<button type="button" class="btn ' +
        (state.showDom ? 'active' : '') +
        '" data-toggle-dom="1" style="padding:3px 8px;font-size:11px">' +
        (state.showDom ? 'Hide' : 'Inspect') +
        ' DOM (' +
        (activeSnap.annotatedElementCount ?? 0) +
        '/' +
        (activeSnap.totalElementCount ?? 0) +
        ')' +
        '</button>' +
        '<a class="btn" href="' +
        esc(activeSnap.domPath) +
        '" target="_blank" rel="noopener" style="padding:3px 8px;font-size:11px">Raw DOM ↗</a>'
      : '';
    snapMetaHtml =
      '<div class="snap-meta">' +
      '<span class="badge info">' +
      activeSnap.width +
      '×' +
      activeSnap.height +
      '</span>' +
      '<span class="badge info">scroll ' +
      activeSnap.scrollWidth +
      '×' +
      activeSnap.scrollHeight +
      '</span>' +
      overflowBadge +
      domControls +
      '</div>';
  }

  // Responsive multi-viewport gallery strip (shown prominently in the detail panel)
  const vpGalleryHtml =
    snapList.length > 1
      ? '<div class="detail-section">' +
        '<h3>Responsive Snapshots (' +
        snapList.length +
        ' Screen Sizes)</h3>' +
        '<div class="vp-gallery">' +
        snapList
          .map((s, idx) => {
            const isAct = idx === activeSnapIdx;
            const ovBadge =
              s.overflowPx > 1
                ? '<span class="badge crit">+' + s.overflowPx + 'px</span>'
                : '<span class="badge ok">ok</span>';
            return (
              '<div class="vp-card' +
              (isAct ? ' active' : '') +
              '" data-snap-idx="' +
              idx +
              '">' +
              '<img class="vp-card-thumb" loading="lazy" decoding="async" src="' +
              esc(s.imagePath) +
              '" alt="' +
              esc(s.label || s.id) +
              '" />' +
              '<div class="vp-card-head">' +
              '<span>' +
              esc(s.label || s.width + '×' + s.height) +
              '</span>' +
              ovBadge +
              '</div>' +
              '<div class="vp-card-sub">' +
              '<span>scroll ' +
              s.scrollWidth +
              '×' +
              s.scrollHeight +
              '</span>' +
              '<span>DOM ' +
              (s.annotatedElementCount ?? 0) +
              '/' +
              (s.totalElementCount ?? 0) +
              '</span>' +
              '</div>' +
              '</div>'
            );
          })
          .join('') +
        '</div>' +
        '</div>'
      : '';

  let domViewerHtml = '';
  if ((state.showDom || state.showOverlay) && activeSnap?.domPath) {
    if (domEntry?.status === 'loaded') {
      const allEls = domEntry.elements || [];
      const inViewCount = allEls.filter((e) => e.baseView === 'in-view').length;
      const partialCount = allEls.filter((e) => e.baseView === 'partial').length;
      const belowCount = allEls.filter((e) => e.baseView === 'below-fold').length;
      const overflowCount = allEls.filter((e) => e.isOverflow).length;

      const filteredEls = allEls.filter((e) => {
        if (state.domViewFilter === 'all') return true;
        if (state.domViewFilter === 'overflow-x') return e.isOverflow;
        return e.baseView === state.domViewFilter;
      });

      const tabBtns =
        '<div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center">' +
        '<button type="button" class="btn ' +
        (state.domTab === 'elements' ? 'active' : '') +
        '" data-dom-tab="elements" style="padding:3px 8px;font-size:11px">Placed Elements (' +
        allEls.length +
        ')</button>' +
        '<button type="button" class="btn ' +
        (state.domTab === 'raw' ? 'active' : '') +
        '" data-dom-tab="raw" style="padding:3px 8px;font-size:11px">Raw Annotated HTML</button>' +
        '<button type="button" class="btn" data-copy-dom="' +
        esc(activeSnap.domPath) +
        '" style="padding:3px 8px;font-size:11px">Copy DOM</button>' +
        '</div>';

      let bodyHtml = '';
      if (state.domTab === 'elements') {
        const filterRow =
          '<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:8px">' +
          [
            ['all', 'All (' + allEls.length + ')'],
            ['in-view', 'In-View (' + inViewCount + ')'],
            ['partial', 'Partial (' + partialCount + ')'],
            ['below-fold', 'Below Fold (' + belowCount + ')'],
            ['overflow-x', 'Overflow-X (' + overflowCount + ')'],
          ]
            .map(
              ([val, lbl]) =>
                '<button type="button" class="btn ' +
                (state.domViewFilter === val ? 'active' : '') +
                '" data-dom-view="' +
                val +
                '" style="padding:3px 8px;font-size:11px">' +
                lbl +
                '</button>'
            )
            .join('') +
          '</div>';

        const elRows = filteredEls.length
          ? filteredEls
              .slice(0, 200)
              .map((el) => {
                const viewCls = el.isOverflow
                  ? 'crit'
                  : el.baseView === 'in-view'
                    ? 'ok'
                    : el.baseView === 'partial'
                      ? 'warn'
                      : 'info';
                return (
                  '<tr class="dom-el-row' +
                  (state.selectedDomIdx === el.idx ? ' selected' : '') +
                  '" data-dom-select="' +
                  el.idx +
                  '">' +
                  '<td><strong>' +
                  esc(el.selector) +
                  '</strong></td>' +
                  '<td>' +
                  el.x +
                  ', ' +
                  el.y +
                  '</td>' +
                  '<td>' +
                  el.w +
                  '×' +
                  el.h +
                  '</td>' +
                  '<td>' +
                  (el.parentPct != null ? el.parentPct + '%' : 'root') +
                  '</td>' +
                  '<td><span class="badge ' +
                  viewCls +
                  '">' +
                  esc(el.view) +
                  '</span></td>' +
                  '<td class="muted" style="font-family:var(--sans);max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                  esc(el.text || '—') +
                  '</td>' +
                  '</tr>'
                );
              })
              .join('')
          : '<tr><td colspan="6" class="dim" style="text-align:center;padding:12px">No annotated elements match this placement filter.</td></tr>';

        bodyHtml =
          filterRow +
          '<div class="dom-table-wrap"><table class="dom-table">' +
          '<thead><tr><th>Element</th><th>Pos (x,y)</th><th>Size</th><th>% Parent</th><th>Placement</th><th>Text</th></tr></thead>' +
          '<tbody>' +
          elRows +
          '</tbody>' +
          '</table></div>';
      } else {
        const previewText =
          domEntry.text.length > 60000
            ? domEntry.text.slice(0, 60000) +
              '\n\n<!-- truncated at 60,000 chars in preview; open Raw DOM for full file -->'
            : domEntry.text;
        bodyHtml = '<pre class="dom-box">' + esc(previewText) + '</pre>';
      }

      domViewerHtml =
        '<div class="detail-section">' +
        '<div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap">' +
        '<h3 style="margin:0">Layout-Annotated DOM — ' +
        esc(activeSnap.label || activeSnap.id) +
        '</h3>' +
        tabBtns +
        '</div>' +
        bodyHtml +
        '</div>';
    } else if (domEntry?.status === 'error') {
      domViewerHtml =
        '<div class="finding-item" style="margin-bottom:12px;border-color:var(--crit)">Failed to load annotated DOM (<span class="mono">' +
        esc(activeSnap.domPath) +
        '</span>): ' +
        esc(domEntry.error) +
        '</div>';
    } else {
      domViewerHtml =
        '<div class="finding-item muted" style="margin-bottom:12px">Loading annotated DOM from <span class="mono">' +
        esc(activeSnap.domPath) +
        '</span>...</div>';
    }
  }

  const snapHtml = snapTabsHtml + snapImgHtml + snapMetaHtml;

  const issuesHtml = p.health.issues.length
    ? p.health.issues
        .map(
          (i) =>
            '<div class="finding-item">' +
            '<span class="badge ' +
            (i.severity === 'error' ? 'crit' : 'warn') +
            '">' +
            esc(i.source) +
            '</span> ' +
            esc(i.message) +
            '</div>'
        )
        .join('')
    : '<div class="muted">No warnings or errors detected on this page.</div>';

  if (p.detailPath && sidecar && sidecar.status !== 'loaded') {
    const statusBody =
      sidecar.status === 'loading'
        ? '<div class="finding-item muted">Loading fine-grained console, network, icon, and link details from <span class="mono">' +
          esc(p.detailPath) +
          '</span>...</div>'
        : '<div class="finding-item" style="border-color:var(--crit)"><strong>Could not fetch sidecar detail file</strong> (<span class="mono">' +
          esc(p.detailPath) +
          '</span>): ' +
          esc(sidecar.error) +
          '<div class="muted" style="margin-top:4px">If viewing locally via file://, serve this folder over HTTP (e.g. <span class="mono">npx serve</span> or <span class="mono">python3 -m http.server</span>).</div></div>';
    return (
      '<tr class="detail-row"><td colspan="6">' +
      '<div class="detail-grid">' +
      '<div>' +
      snapHtml +
      '</div>' +
      '<div style="min-width:0"><div class="detail-section"><h3>Issues Summary</h3>' +
      issuesHtml +
      '</div>' +
      statusBody +
      '</div>' +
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
  const linksObj = d?.links ??
    p.links ?? { incoming: [], outgoing: [], incomingCount: 0, outgoingCount: 0 };
  const socialObj = d?.social ?? sd?.social ?? null;
  const diagnostics = d?.diagnostics ?? sd?.diagnostics ?? [];
  const observers = d?.observers ?? sd?.observers ?? [];

  let iconsHtml = '';
  if (icons.length > 0 || iconSummary) {
    const uniqMsg =
      iconSummary && iconSummary.okCount > 1
        ? iconSummary.uniqueHashes === 1
          ? '<span class="badge ok">All ' +
            iconSummary.okCount +
            ' OK variants byte-identical</span>'
          : '<span class="badge info">' +
            iconSummary.uniqueHashes +
            ' distinct hashes across ' +
            iconSummary.okCount +
            ' OK variants</span>'
        : '';
    const cardsHtml = icons.length
      ? '<div class="icon-grid">' +
        icons
          .map((ic) => {
            const dimText = ic.width && ic.height ? ic.width + '×' + ic.height : ic.sizes || 'n/a';
            const preview = ic.ok
              ? '<img class="icon-preview-img" loading="lazy" decoding="async" src="' +
                esc(ic.url) +
                '" data-lightbox="' +
                esc(ic.url) +
                '" data-caption="Icon (' +
                esc(ic.rel) +
                ' • ' +
                esc(ic.format) +
                '): ' +
                esc(ic.url) +
                '" alt="Icon variant" />'
              : '<span class="log-error" style="font-size:11px;padding:4px;text-align:center">' +
                esc(ic.error || 'HTTP ' + ic.status) +
                '</span>';
            return (
              '<div class="icon-card' +
              (ic.ok ? '' : ' broken') +
              '">' +
              '<div class="icon-preview-box">' +
              preview +
              '</div>' +
              '<div style="display:flex;gap:4px;flex-wrap:wrap">' +
              '<span class="badge ' +
              (ic.ok ? 'accent' : 'crit') +
              '">' +
              esc(ic.format || 'ICON') +
              '</span>' +
              httpBadge(ic.status) +
              (ic.sizes ? '<span class="badge info">' + esc(ic.sizes) + '</span>' : '') +
              '</div>' +
              '<div style="font-weight:600">' +
              esc(ic.rel || ic.source || 'icon') +
              '</div>' +
              '<div class="muted" style="font-family:var(--mono);font-size:10.5px">' +
              'actual: ' +
              esc(dimText) +
              ' • ' +
              formatBytes(ic.byteSize) +
              (ic.hash ? '<br/>sha256: ' + esc(ic.hash) : '') +
              '</div>' +
              '<div class="mono" style="font-size:10.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap" title="' +
              esc(ic.url) +
              '">' +
              '<a href="' +
              esc(ic.url) +
              '" target="_blank" rel="noopener">' +
              esc(shortAssetLabel(ic.url)) +
              '</a>' +
              '</div>' +
              '</div>'
            );
          })
          .join('') +
        '</div>'
      : '<div class="muted">No icon declarations or /favicon.ico found on this page.</div>';
    iconsHtml =
      '<div class="detail-section"><h3>Site &amp; Page Icons (' +
      icons.length +
      ' variant' +
      (icons.length === 1 ? '' : 's') +
      ') ' +
      uniqMsg +
      '</h3>' +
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
                  : 'Log/Info (' +
                    (logs.length - consoleCounts.error - consoleCounts.warning) +
                    ')';
          return (
            '<button class="btn ' +
            (state.logFilter === f ? 'active' : '') +
            '" data-log-filter="' +
            f +
            '">' +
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
              '<div class="log-line log-' +
              esc(l.type) +
              '">' +
              '<strong>[' +
              esc(l.type.toUpperCase()) +
              ']</strong> ' +
              esc(l.text) +
              (l.location ? ' <span class="dim">(' + esc(l.location) + ')</span>' : '') +
              '</div>'
          )
          .join('')
      : '<div class="dim">(no matching console messages)</div>';

    consoleHtml = filterBtns + '<div class="console-box">' + lines + '</div>';
  }

  const pageErrorsHtml = pageErrors.length
    ? '<div class="detail-section"><h3>Uncaught Page Errors (' +
      pageErrors.length +
      ')</h3><div class="console-box">' +
      pageErrors
        .map(
          (e) =>
            '<div class="log-line log-error"><strong>[PAGEERROR]</strong> ' +
            esc(e.message) +
            (e.stack
              ? '<pre style="margin:4px 0 0;white-space:pre-wrap;opacity:0.8">' +
                esc(e.stack) +
                '</pre>'
              : '') +
            '</div>'
        )
        .join('') +
      '</div></div>'
    : '';

  const netIssues = [...failedRequests, ...httpErrors];
  const netHtml = netIssues.length
    ? '<div class="detail-section"><h3>Failed Requests &amp; HTTP &gt;= 400 Subresources (' +
      netIssues.length +
      ')</h3><div class="console-box">' +
      failedRequests
        .map(
          (r) =>
            '<div class="log-line log-error">[FAILED ' +
            esc(r.method) +
            ' ' +
            esc(r.resourceType) +
            '] ' +
            esc(r.url) +
            ' — ' +
            esc(r.failure) +
            '</div>'
        )
        .join('') +
      httpErrors
        .map(
          (r) =>
            '<div class="log-line log-warning">[HTTP ' +
            esc(r.status) +
            ' ' +
            esc(r.resourceType) +
            '] ' +
            esc(r.url) +
            '</div>'
        )
        .join('') +
      '</div></div>'
    : '';

  const allPreviewCards = socialObj?.cards || [];
  const googleCard =
    allPreviewCards.find((c) => c.platform === 'Google Search' || c.cardType === 'serp_snippet') ||
    null;
  const socialCards = allPreviewCards.filter((c) => c !== googleCard);
  const missingTags = socialObj?.missingTags || [];
  let socialHtml = '';
  if (googleCard || socialCards.length > 0 || missingTags.length > 0) {
    let googleColHtml = '';
    if (googleCard) {
      const favUrl = iconSummary?.primaryUrl || null;
      const favHtml = favUrl
        ? '<img loading="lazy" decoding="async" src="' + esc(favUrl) + '" alt="" data-hide-on-error="1" />'
        : '🌐';
      const titleLen = (googleCard.title || '').length;
      const descLen = (googleCard.description || '').length;
      const isMobileSerp = state.serpDevice === 'mobile';
      const gWarnBadges = (googleCard.warnings || [])
        .map((w) => '<span class="badge warn">' + esc(w) + '</span>')
        .join('');
      const serpThumbHtml =
        isMobileSerp && googleCard.imageUrl
          ? '<img class="serp-thumb" loading="lazy" decoding="async" src="' +
            esc(googleCard.imageUrl) +
            '" data-lightbox="' +
            esc(googleCard.imageUrl) +
            '" data-caption="SERP Thumbnail: ' +
            esc(googleCard.imageUrl) +
            '" alt="" data-hide-on-error="1" />'
          : '';

      googleColHtml =
        '<div>' +
        '<div class="preview-col-title">' +
        '<span>Google Search Result Preview</span>' +
        '<span style="display:inline-flex;gap:4px">' +
        '<button type="button" class="btn ' +
        (!isMobileSerp ? 'active' : '') +
        '" data-serp-device="desktop" style="padding:2px 7px;font-size:11px">Desktop</button>' +
        '<button type="button" class="btn ' +
        (isMobileSerp ? 'active' : '') +
        '" data-serp-device="mobile" style="padding:2px 7px;font-size:11px">Mobile</button>' +
        '</span>' +
        '</div>' +
        '<div class="serp-card' +
        (isMobileSerp ? ' mobile' : '') +
        '">' +
        '<div class="serp-header">' +
        '<div class="serp-favicon">' +
        favHtml +
        '</div>' +
        '<div style="min-width:0;flex:1">' +
        '<div class="serp-site">' +
        esc(p.siteHost || p.siteLabel || '') +
        '</div>' +
        '<div class="serp-crumb">' +
        esc(googleCard.displayUrl || p.finalUrl) +
        '</div>' +
        '</div>' +
        '</div>' +
        '<div class="serp-body-row">' +
        '<div style="min-width:0;flex:1">' +
        '<div class="serp-title">' +
        esc(googleCard.title || '(no title)') +
        (googleCard.titleTruncated ? ' <span class="badge warn">truncated</span>' : '') +
        '</div>' +
        '<div class="serp-desc">' +
        esc(
          googleCard.description ||
            '(No meta description — Google will generate a snippet from page text.)'
        ) +
        (googleCard.descriptionTruncated ? ' <span class="badge warn">truncated</span>' : '') +
        '</div>' +
        '</div>' +
        serpThumbHtml +
        '</div>' +
        '<div class="social-card-meta">' +
        '<span>title: <span class="mono">' +
        esc(googleCard.titleSource || 'none') +
        '</span> (' +
        titleLen +
        '/60)</span>' +
        '<span>desc: <span class="mono">' +
        esc(googleCard.descriptionSource || 'none') +
        '</span> (' +
        descLen +
        '/160)</span>' +
        '</div>' +
        (gWarnBadges
          ? '<div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap">' +
            gWarnBadges +
            '</div>'
          : '') +
        '</div>' +
        '</div>';
    }

    let socialColHtml = '';
    if (socialCards.length > 0) {
      const activeIdx = Math.min(state.socialIdx, Math.max(0, socialCards.length - 1));
      const card = socialCards[activeIdx];
      const platformBtns =
        socialCards.length > 1
          ? '<div style="display:flex;gap:5px;margin-bottom:8px;flex-wrap:wrap">' +
            socialCards
              .map(
                (c, idx) =>
                  '<button type="button" class="btn ' +
                  (idx === activeIdx ? 'active' : '') +
                  '" data-social-idx="' +
                  idx +
                  '" style="padding:3px 8px;font-size:11px">' +
                  esc(c.platform) +
                  '</button>'
              )
              .join('') +
            '</div>'
          : '';

      let cardBody = '';
      if (card) {
        const warnBadges = (card.warnings || [])
          .map((w) => '<span class="badge warn">' + esc(w) + '</span>')
          .join('');
        const probe = card.imageProbe;
        const probeBadge = probe
          ? '<span class="social-card-img-badge">' +
            (probe.width && probe.height ? probe.width + '×' + probe.height + ' • ' : '') +
            'HTTP ' +
            probe.status +
            (probe.byteSize ? ' • ' + formatBytes(probe.byteSize) : '') +
            '</span>'
          : '';
        const imgSection = card.imageUrl
          ? '<div class="social-card-img-wrap">' +
            '<img class="social-card-img" loading="lazy" decoding="async" src="' +
            esc(card.imageUrl) +
            '" data-lightbox="' +
            esc(card.imageUrl) +
            '" data-caption="Social Image (' +
            esc(card.platform) +
            '): ' +
            esc(card.imageUrl) +
            '" alt="Social preview image" data-fallback-next="1" />' +
            '<div style="display:none;color:var(--crit);font-size:12px;padding:12px;text-align:center">Failed to load social image: ' +
            esc(card.imageUrl) +
            '</div>' +
            probeBadge +
            '</div>'
          : '<div class="social-card-img-wrap" style="aspect-ratio:4/1"><span class="dim" style="font-size:12px">No social preview image (og:image / twitter:image missing)</span></div>';

        cardBody =
          '<div class="social-card"' +
          (card.accentColor ? ' style="border-left:4px solid ' + esc(card.accentColor) + '"' : '') +
          '>' +
          imgSection +
          '<div class="social-card-body">' +
          '<div class="social-card-domain">' +
          esc(card.displayUrl || p.siteHost) +
          ' • ' +
          esc(card.cardType || card.platform) +
          '</div>' +
          '<div class="social-card-title">' +
          esc(card.title || '(no title)') +
          (card.titleTruncated ? ' <span class="badge warn">truncated</span>' : '') +
          '</div>' +
          '<div class="social-card-desc">' +
          esc(card.description || '(no description)') +
          (card.descriptionTruncated ? ' <span class="badge warn">truncated</span>' : '') +
          '</div>' +
          '<div class="social-card-meta">' +
          (card.titleSource
            ? '<span>title: <span class="mono">' + esc(card.titleSource) + '</span></span>'
            : '') +
          (card.descriptionSource
            ? '<span>desc: <span class="mono">' + esc(card.descriptionSource) + '</span></span>'
            : '') +
          (card.imageSource
            ? '<span>img: <span class="mono">' + esc(card.imageSource) + '</span></span>'
            : '') +
          '</div>' +
          (warnBadges
            ? '<div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap">' +
              warnBadges +
              '</div>'
            : '') +
          '</div>' +
          '</div>';
      }

      socialColHtml =
        '<div>' +
        '<div class="preview-col-title"><span>Social Link Previews</span></div>' +
        platformBtns +
        cardBody +
        '</div>';
    }

    const missingHtml = missingTags.length
      ? '<div style="margin-top:8px;display:flex;gap:5px;flex-wrap:wrap;align-items:center"><span class="dim" style="font-size:11.5px">Missing tags:</span>' +
        missingTags.map((t) => '<span class="badge warn">' + esc(t) + '</span>').join('') +
        '</div>'
      : '';

    socialHtml =
      '<div class="detail-section"><h3>Search &amp; Social Previews</h3>' +
      '<div class="previews-grid">' +
      googleColHtml +
      socialColHtml +
      '</div>' +
      missingHtml +
      '</div>';
  }

  const assets = networkAssets;
  const netSum = networkSummary;
  let networkHtml = '';
  if (assets.length > 0) {
    const filteredAssets = assets.filter((a) => {
      if (state.netFilter === 'all') return true;
      if (state.netFilter === 'error')
        return Boolean(a.failure) || (a.status != null && a.status >= 400);
      if (state.netFilter === 'slow') return (a.durationMs || 0) >= 500;
      if (state.netFilter === 'code')
        return a.type === 'script' || a.type === 'stylesheet' || a.type === 'document';
      if (state.netFilter === 'media')
        return a.type === 'image' || a.type === 'media' || a.type === 'font';
      if (state.netFilter === 'data') return a.type === 'fetch' || a.type === 'xhr';
      return true;
    });

    const totalTimeline = Math.max(1, netSum?.timelineMs || pw?.loadTimeMs || 1000);
    const netBtns =
      '<div style="display:flex;gap:6px;margin-bottom:8px;flex-wrap:wrap;align-items:center">' +
      [
        ['all', 'All (' + assets.length + ')'],
        [
          'error',
          'Errors (' + ((netSum?.failedCount || 0) + (netSum?.errorStatusCount || 0)) + ')',
        ],
        ['slow', 'Slow >500ms'],
        ['code', 'Doc/JS/CSS'],
        ['media', 'Img/Font/Media'],
        ['data', 'Fetch/XHR'],
      ]
        .map(
          ([val, lbl]) =>
            '<button class="btn ' +
            (state.netFilter === val ? 'active' : '') +
            '" data-net-filter="' +
            val +
            '">' +
            lbl +
            '</button>'
        )
        .join('') +
      (netSum
        ? '<span class="muted" style="font-size:11.5px;margin-left:auto">' +
          netSum.totalRequests +
          ' reqs • ' +
          formatBytes(netSum.totalBytes) +
          ' • ' +
          netSum.timelineMs +
          ' ms</span>'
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
            const widthPct = Math.min(
              100 - leftPct,
              Math.max(1.5, ((a.durationMs || 1) / totalTimeline) * 100)
            );
            return (
              '<tr>' +
              '<td>' +
              stBadge +
              '</td>' +
              '<td><span class="badge info">' +
              esc(a.type) +
              '</span></td>' +
              '<td class="net-url-cell" title="' +
              esc(a.url) +
              '"><a href="' +
              esc(a.url) +
              '" target="_blank" rel="noopener">' +
              esc(shortAssetLabel(a.url)) +
              '</a>' +
              (a.failure ? ' <span class="log-error">(' + esc(a.failure) + ')</span>' : '') +
              '</td>' +
              '<td>' +
              formatBytes(a.size) +
              '</td>' +
              '<td>' +
              '<span class="wf-track" title="start: ' +
              (a.startMs ?? 0) +
              'ms, dur: ' +
              (a.durationMs ?? 0) +
              'ms">' +
              '<span class="wf-bar ' +
              (isErr ? 'err' : isSlow ? 'slow' : '') +
              '" style="left:' +
              leftPct.toFixed(1) +
              '%;width:' +
              widthPct.toFixed(1) +
              '%"></span>' +
              '</span>' +
              (a.durationMs != null ? a.durationMs + ' ms' : '—') +
              '</td>' +
              '</tr>'
            );
          })
          .join('')
      : '<tr><td colspan="5" class="dim" style="text-align:center;padding:12px">No assets match filter.</td></tr>';

    networkHtml =
      '<div class="detail-section"><h3>Network &amp; Assets Loading (' +
      assets.length +
      ')</h3>' +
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
          '<button class="btn ' +
          (state.linkTab === val ? 'active' : '') +
          '" data-link-tab="' +
          val +
          '">' +
          lbl +
          '</button>'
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
            (l.title
              ? '<div style="font-weight:600;font-size:12px">' +
                esc(l.title.slice(0, 75)) +
                '</div>'
              : '') +
            (canJump
              ? '<span class="link-row-url link-jump" data-jump-page="' +
                esc(l.url) +
                '">' +
                esc(l.url) +
                '</span>'
              : '<a class="link-row-url" href="' +
                esc(l.url) +
                '" target="_blank" rel="noopener">' +
                esc(l.url) +
                '</a>') +
            '</div>' +
            '<div style="display:flex;gap:6px;align-items:center;flex-shrink:0">' +
            scopeBadge +
            '<a href="' +
            esc(l.url) +
            '" target="_blank" rel="noopener" title="Open live URL">↗</a>' +
            '</div>' +
            '</div>'
          );
        })
        .join('')
    : '<div class="dim" style="padding:8px 0">(no links in this category)</div>';

  const interPageLinksHtml =
    '<div class="detail-section"><h3>Inter-Page Links (Incoming &amp; Outgoing)</h3>' +
    linkTabBtns +
    '<div class="links-box">' +
    linkRowsHtml +
    '</div></div>';

  const sdDiags = diagnostics.filter((d) => d.severity === 'error' || d.severity === 'warning');
  const sdHtml = sdDiags.length
    ? '<div class="detail-section"><h3>Site Doctor Diagnostics (' +
      sdDiags.length +
      ' warnings/errors)</h3>' +
      sdDiags
        .slice(0, 20)
        .map(
          (d) =>
            '<div class="finding-item">' +
            '<span class="badge ' +
            (d.severity === 'error' ? 'crit' : 'warn') +
            '">' +
            esc(d.domain) +
            '</span> ' +
            '<strong>' +
            esc(d.title) +
            '</strong> — ' +
            esc(d.message) +
            (d.fix
              ? '<div class="muted" style="margin-top:3px">Fix: ' + esc(d.fix) + '</div>'
              : '') +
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
            '<div class="observer-card"><strong>' +
            esc(o.label) +
            '</strong><div class="muted" style="margin-top:3px">' +
            esc(o.verdict) +
            '</div></div>'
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
    '<div><strong>URL:</strong> <a href="' +
    esc(p.finalUrl) +
    '" target="_blank" rel="noopener">' +
    esc(p.finalUrl) +
    '</a></div>' +
    (sd?.canonical
      ? '<div><strong>Canonical:</strong> <span class="mono">' + esc(sd.canonical) + '</span></div>'
      : '') +
    (pw ? '<div><strong>Playwright Load:</strong> ' + pw.loadTimeMs + ' ms</div>' : '') +
    '<div><strong>Discovered via:</strong> ' +
    esc(p.discoveredVia) +
    '</div>' +
    '<div style="margin-top:8px"><button type="button" class="btn" data-open-page-graph="' +
    esc(p.siteKey) +
    '">View Site in 3D Page Graph</button></div>' +
    '</div>' +
    '</div>' +
    '<div style="min-width:0">' +
    vpGalleryHtml +
    domViewerHtml +
    socialHtml +
    '<div class="detail-section"><h3>Issues Summary</h3>' +
    issuesHtml +
    '</div>' +
    iconsHtml +
    interPageLinksHtml +
    networkHtml +
    '<div class="detail-section"><h3>Captured Console Logs</h3>' +
    consoleHtml +
    '</div>' +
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
    'Showing ' +
    visibleNodes.length +
    ' visible (' +
    list.length +
    ' matching of ' +
    REPORT.pages.length +
    ' total)';

  const tbody = document.getElementById('pagesBody');
  if (list.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="muted" style="text-align:center;padding:28px">No pages match the current filter.</td></tr>';
    return;
  }

  const rows = [];
  for (const node of visibleNodes) {
    const p = node.page;
    const pw = p.playwright;
    const sd = p.sitedr;
    const st = p.httpStatus ?? sd?.status ?? 0;
    const title = pw?.renderedTitle || sd?.title || '(untitled)';
    const snaps = getPageSnapshots(p);
    const chosenSnap =
      state.tableViewport !== 'auto'
        ? snaps.find((s) => s.id === state.tableViewport) || snaps[0] || null
        : null;
    const rowThumbPath = chosenSnap?.imagePath || pw?.snapshotPath || null;
    const rowThumbCaption = chosenSnap
      ? p.finalUrl + ' — ' + (chosenSnap.label || chosenSnap.width + '×' + chosenSnap.height)
      : p.finalUrl;
    const overflowVps = getPageOverflowViewports(p);
    const thumbPill =
      overflowVps.length > 0
        ? '<span class="thumb-pill overflow">' +
          esc(overflowVps[0].id) +
          ' +' +
          overflowVps[0].overflowPx +
          'px</span>'
        : snaps.length > 1
          ? '<span class="thumb-pill">' + snaps.length + ' sizes</span>'
          : '';
    const snapCell = rowThumbPath
      ? '<div class="thumb-wrap"><img class="thumb" loading="lazy" decoding="async" src="' +
        esc(rowThumbPath) +
        '" data-lightbox="' +
        esc(rowThumbPath) +
        '" data-caption="' +
        esc(rowThumbCaption) +
        '" alt="Snapshot" />' +
        thumbPill +
        '</div>'
      : '<div class="thumb-placeholder">none</div>';

    const rtBadges = [];
    if (pw) {
      const peC = pageErrorCountOf(pw);
      const frC = failedReqCountOf(pw);
      if (peC > 0) rtBadges.push('<span class="badge crit">' + peC + ' pageErr</span>');
      if (pw.consoleCounts.error > 0)
        rtBadges.push('<span class="badge crit">' + pw.consoleCounts.error + ' err</span>');
      if (pw.consoleCounts.warning > 0)
        rtBadges.push('<span class="badge warn">' + pw.consoleCounts.warning + ' warn</span>');
      if (frC > 0) rtBadges.push('<span class="badge warn">' + frC + ' netFail</span>');
      for (const ov of overflowVps.slice(0, 2)) {
        rtBadges.push(
          '<span class="badge warn">' + esc(ov.id) + ' +' + ov.overflowPx + 'px X</span>'
        );
      }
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
      if (sd.diagCounts.error > 0)
        sdBadges.push('<span class="badge crit">' + sd.diagCounts.error + ' err</span>');
      if (sd.diagCounts.warning > 0)
        sdBadges.push('<span class="badge warn">' + sd.diagCounts.warning + ' warn</span>');
      if (sdBadges.length === 0) sdBadges.push('<span class="badge ok">ok</span>');
    } else {
      sdBadges.push('<span class="badge info">n/a</span>');
    }

    const hasChildren = node.children.length > 0;
    const isCollapsed = !forceExpand && state.collapsedNodes.has(node.norm);
    const indentPx = Math.min(node.depth, 6) * 22;
    const toggleHtml = hasChildren
      ? '<button type="button" class="tree-toggle" data-tree-toggle="' +
        esc(node.norm) +
        '" title="' +
        (isCollapsed ? 'Expand' : 'Collapse') +
        ' ' +
        node.descendantCount +
        ' child page(s)">' +
        (isCollapsed ? '▸' : '▾') +
        '</button>'
      : '<span class="tree-leaf-dot">' + (node.depth > 0 ? '└' : '•') + '</span>';

    const subtreeBadges = hasChildren
      ? '<span class="badge accent" data-tree-toggle="' +
        esc(node.norm) +
        '" style="cursor:pointer">' +
        (isCollapsed ? '+' : '') +
        node.descendantCount +
        ' child' +
        (node.descendantCount === 1 ? '' : 'ren') +
        '</span>' +
        (isCollapsed && node.subtreeErrors > 0
          ? '<span class="badge crit">' + node.subtreeErrors + ' subtree err</span>'
          : '') +
        (isCollapsed && node.subtreeWarnings > 0
          ? '<span class="badge warn">' + node.subtreeWarnings + ' subtree warn</span>'
          : '')
      : '';

    const iconHtml = p.icon?.primaryUrl
      ? '<img class="page-favicon" loading="lazy" decoding="async" src="' +
        esc(p.icon.primaryUrl) +
        '" title="' +
        esc(
          (p.icon.primaryFormat || 'ICON') +
            ' • ' +
            p.icon.okCount +
            '/' +
            p.icon.totalCount +
            ' icon variants OK'
        ) +
        '" alt="" data-hide-on-error="1" />'
      : '<span class="page-favicon-missing" title="No icon detected">○</span>';
    const iconWarnBadge =
      p.icon && p.icon.brokenCount > 0
        ? '<span class="badge warn">' + p.icon.brokenCount + ' broken icon</span>'
        : '';

    rows.push(
      '<tr class="data-row' +
        (node.depth > 0 ? ' tree-child-row' : '') +
        '" data-url="' +
        esc(p.finalUrl) +
        '">' +
        '<td>' +
        snapCell +
        '</td>' +
        '<td>' +
        '<div class="tree-cell" style="padding-left:' +
        indentPx +
        'px">' +
        toggleHtml +
        '<div style="min-width:0;flex:1"' +
        (node.depth > 0 ? ' class="tree-branch-guide"' : '') +
        '>' +
        '<div class="page-title-row">' +
        iconHtml +
        '<span style="font-weight:600">' +
        esc(title.slice(0, 90)) +
        '</span></div>' +
        '<div class="mono" style="font-size:11.5px;word-break:break-all"><a href="' +
        esc(p.finalUrl) +
        '" target="_blank" rel="noopener">' +
        esc(p.finalUrl) +
        '</a></div>' +
        '<div style="margin-top:4px;display:flex;gap:5px;flex-wrap:wrap">' +
        catBadge(p.siteCategory) +
        '<span class="badge info">' +
        esc(p.discoveredVia) +
        '</span>' +
        iconWarnBadge +
        subtreeBadges +
        '</div>' +
        '</div>' +
        '</div>' +
        '</td>' +
        '<td>' +
        httpBadge(st) +
        (pw
          ? '<div class="dim" style="font-size:11px;margin-top:3px">' + pw.loadTimeMs + ' ms</div>'
          : '') +
        '</td>' +
        '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' +
        rtBadges.join('') +
        '</div></td>' +
        '<td><div style="display:flex;gap:4px;flex-wrap:wrap">' +
        sdBadges.join('') +
        '</div></td>' +
        '<td>' +
        healthBadge(p.health.status) +
        '</td>' +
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
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
      const u = tr.getAttribute('data-url');
      state.expandedUrl = state.expandedUrl === u ? null : u;
      state.logFilter = 'all';
      state.socialIdx = 0;
      state.snapIdx = 0;
      state.showDom = false;
      state.showOverlay = false;
      state.selectedDomIdx = -1;
      state.domViewFilter = 'all';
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

  tbody.querySelectorAll('[data-serp-device]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.serpDevice = btn.getAttribute('data-serp-device') === 'mobile' ? 'mobile' : 'desktop';
      renderPages();
    });
  });

  tbody.querySelectorAll('[data-snap-idx]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.snapIdx = Number(btn.getAttribute('data-snap-idx')) || 0;
      state.selectedDomIdx = -1;
      renderPages();
    });
  });

  tbody.querySelectorAll('[data-toggle-overlay]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.showOverlay = !state.showOverlay;
      if (state.showOverlay) state.domTab = 'elements';
      renderPages();
    });
  });

  tbody.querySelectorAll('[data-toggle-dom]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.showDom = !state.showDom;
      renderPages();
    });
  });

  tbody.querySelectorAll('[data-dom-tab]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.domTab = btn.getAttribute('data-dom-tab') === 'raw' ? 'raw' : 'elements';
      renderPages();
    });
  });

  tbody.querySelectorAll('[data-dom-view]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      state.domViewFilter = btn.getAttribute('data-dom-view') || 'all';
      renderPages();
    });
  });

  tbody.querySelectorAll('[data-dom-select]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = Number(el.getAttribute('data-dom-select'));
      state.selectedDomIdx = state.selectedDomIdx === idx ? -1 : idx;
      if (state.selectedDomIdx >= 0) {
        state.showDom = true;
        state.showOverlay = true;
        state.domTab = 'elements';
      }
      renderPages();
    });
  });

  tbody.querySelectorAll('[data-copy-dom]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const domPath = btn.getAttribute('data-copy-dom');
      const entry = domCache.get(domPath);
      if (entry?.text && navigator.clipboard) {
        navigator.clipboard.writeText(entry.text).then(() => {
          btn.textContent = 'Copied!';
          setTimeout(() => {
            btn.textContent = 'Copy DOM';
          }, 1400);
        });
      }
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
  state.snapIdx = 0;
  state.showDom = false;
  state.showOverlay = false;
  state.selectedDomIdx = -1;
  state.domViewFilter = 'all';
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
        '<tr class="data-row" data-site-key="' +
        esc(s.key) +
        '">' +
        '<td>' +
        '<div style="font-weight:600">' +
        esc(s.label) +
        '</div>' +
        '<div class="mono" style="font-size:11.5px"><a href="' +
        esc(s.seedUrl) +
        '" target="_blank" rel="noopener">' +
        esc(s.seedUrl) +
        '</a></div>' +
        (s.repoSlug
          ? '<div class="dim" style="font-size:11px">' + esc(s.repoSlug) + '</div>'
          : Array.isArray(s.repoSlugs) && s.repoSlugs.length > 0
            ? '<div class="dim" style="font-size:11px">' +
              esc(
                s.repoSlugs.length + ' GitHub Pages repo' + (s.repoSlugs.length === 1 ? '' : 's')
              ) +
              '</div>'
            : Array.isArray(s.seedUrls) && s.seedUrls.length > 1
              ? '<div class="dim" style="font-size:11px">' +
                esc(s.seedUrls.length + ' project paths') +
                '</div>'
              : '') +
        '</td>' +
        '<td>' +
        catBadge(s.category) +
        '</td>' +
        '<td class="mono">' +
        s.stats.pageCount +
        '</td>' +
        '<td>' +
        '<span class="badge ok">' +
        s.stats.healthy +
        ' ok</span> ' +
        (s.stats.warning ? '<span class="badge warn">' + s.stats.warning + ' warn</span> ' : '') +
        (s.stats.error ? '<span class="badge crit">' + s.stats.error + ' err</span>' : '') +
        '</td>' +
        '<td>' +
        '<span class="badge ' +
        (s.stats.consoleErrors ? 'crit' : 'ok') +
        '">' +
        s.stats.consoleErrors +
        ' err</span> ' +
        '<span class="badge ' +
        (s.stats.consoleWarnings ? 'warn' : 'info') +
        '">' +
        s.stats.consoleWarnings +
        ' warn</span> ' +
        (s.stats.pageErrors
          ? '<span class="badge crit">' + s.stats.pageErrors + ' pageErr</span>'
          : '') +
        '</td>' +
        '<td>' +
        (s.crawlError
          ? '<span class="badge crit">crawl err</span>'
          : '<span class="badge ' +
            (sdErr ? 'crit' : 'ok') +
            '">' +
            sdErr +
            'E</span> <span class="badge ' +
            (sdWarn ? 'warn' : 'info') +
            '">' +
            sdWarn +
            'W</span>') +
        '</td>' +
        '<td style="font-size:11.5px" class="muted">' +
        'robots: ' +
        (s.robotsStatus ?? 'n/a') +
        ' • sitemap: ' +
        s.sitemapUrlCount +
        ' • llms.txt: ' +
        (s.hasLlmsTxt ? 'yes' : 'no') +
        '<div class="dim">via: ' +
        esc((s.discoveredFrom || []).join(', ')) +
        '</div>' +
        '</td>' +
        '</tr>'
      );
    })
    .join('');

  tbody.querySelectorAll('tr[data-site-key]').forEach((tr) => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a')) return;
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
    '<h2>Discovered Cross-Site Links within *.cognotik.com (' +
    edges.length +
    ' edges)</h2>' +
    (edges.length
      ? '<div class="edge-chips">' +
        edges
          .map(
            (e) =>
              '<span class="edge-chip">' +
              esc(e.from.replace('https://', '').replace(/\/$/, '')) +
              ' → ' +
              esc(e.to.replace('https://', '').replace(/\/$/, '')) +
              ' (' +
              e.count +
              ')</span>'
          )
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
  document
    .querySelectorAll('[data-tab]')
    .forEach((b) => b.classList.toggle('active', b.getAttribute('data-tab') === tab));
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
const vpSel = document.getElementById('viewportFilter');
if (vpSel) {
  vpSel.addEventListener('change', (e) => {
    state.tableViewport = e.target.value;
    renderPages();
  });
}

document.addEventListener(
  'error',
  (e) => {
    const img = e.target;
    if (!(img instanceof HTMLImageElement)) return;
    if (img.dataset.hideOnError === '1') {
      img.style.display = 'none';
    } else if (img.dataset.fallbackNext === '1') {
      img.style.display = 'none';
      if (img.nextElementSibling) img.nextElementSibling.style.display = 'flex';
    }
  },
  true
);

initMeta();
renderKpis();
renderWarningsErrorsSummary();
populateSiteSelect();
populateViewportSelect();
renderSites();
renderPages();
