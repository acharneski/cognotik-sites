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
  const u = (site.seedUrl || site.key || '').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
  if (u.endsWith('.cognotik.com')) return u.replace('.cognotik.com', '');
  if (u.includes('github.io/')) return u.split('github.io/')[1];
  return u;
}

function shortPageLabel(page) {
  try {
    const u = new URL(page.finalUrl);
    let p = (u.pathname + u.search).replace(/\/+$/, '');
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
  const norm = (u) => String(u || '').trim().replace(/\/+$/, '');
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
      if (s.category === 'github-pages') {
        const paths =
          Array.isArray(s.modulePaths) && s.modulePaths.length > 0
            ? s.modulePaths
            : s.modulePath
              ? [s.modulePath]
              : [];
        for (const mp of paths) {
          const top = mp.split('/')[0];
          if (hubByPrefix[top] !== undefined) {
            addEdge(i, hubByPrefix[top], 1, 'module');
          }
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
    THREE = await import('./three.module.min.js');
    const oc = await import('./OrbitControls.js');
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

      const rootNorm = activeSiteKey.replace(/\/+$/, '');
      pages.forEach((p, i) => {
        const inCount = p.links?.incomingCount || 0;
        const isRoot = p.finalUrl.replace(/\/+$/, '') === rootNorm;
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
