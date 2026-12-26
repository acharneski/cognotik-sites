/**
 * cbuild Control Plane — Deep Screen UI Plugin
 * Communicates directly with the same-origin Deep Screen daemon (`/api/v1/*`)
 * using the root human session cookie (`dscr_human_session`) and `X-DSCR-Plugin: cbuild`.
 */

import {
  buildProjectTree,
  createProjectSelection,
  isNodeDisabled,
  isNodeEffectivelySelected,
  setNodeChecked,
  selectAllNodes,
  deselectAllNodes,
  selectOnlySubtree,
  expandAllNodes,
  collapseAllNodes,
  getSelectionSummary,
  getSubtreeCounts,
  computeTreeSkipFilters,
  computeVisibleIdsForQuery,
} from './project-tree.js';

const VALID_TASKS = ['install', 'fixup', 'build', 'validate', 'deploy', 'demo', 'commit', 'crawl', 'distribute'];

const state = {
  health: null,
  workspace: '',
  cbuildBin: 'packages/cognotik-build/bin/cbuild.mjs',
  selectedTasks: new Set(['build']),
  lastPlan: null,
  activeGraphId: null,
  activeGraph: null,
  selectedOpId: null,
  workspaceData: null,
  projectTree: null,
  projectSelection: null,
  projectPanelOpen: true,
  sse: null,
  pollTimer: null,
};

const $ = (id) => document.getElementById(id);

async function api(method, url, body) {
  const res = await fetch(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      'X-DSCR-Plugin': 'cbuild',
    },
    credentials: 'same-origin',
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = { raw: text };
  }
  if (!res.ok) {
    throw new Error(data?.error || `HTTP ${res.status} on ${method} ${url}`);
  }
  return data;
}

/**
 * Run a fast `cbuild` CLI query through Deep Screen (`cbuild:meta`) and return parsed JSON stdout.
 */
async function runCbuildMetaCommand(args, summary) {
  const command = ['node', state.cbuildBin, ...args];
  const sub = await api('POST', '/api/v1/operations', {
    command,
    cwd: state.workspace || '.',
    workspace: state.workspace || '.',
    interactive: false,
    timeout_ms: 60_000,
    intent: {
      summary: summary || command.join(' '),
      tags: ['cbuild:meta'],
    },
  });
  const opId = sub.operation.id;
  for (let i = 0; i < 300; i++) {
    const snap = await api('GET', `/api/v1/operations/${encodeURIComponent(opId)}`);
    const st = snap.operation.state;
    if (st === 'succeeded' || st === 'failed' || st === 'cancelled' || st === 'denied') {
      const exec = snap.executions[snap.executions.length - 1];
      const out = exec ? await api('GET', `/api/v1/executions/${encodeURIComponent(exec.id)}/logs?stream=stdout&offset=0&limit=4194304`) : { text: '' };
      if (st !== 'succeeded') {
        const err = exec ? await api('GET', `/api/v1/executions/${encodeURIComponent(exec.id)}/logs?stream=stderr&offset=0&limit=65536`) : { text: '' };
        throw new Error(err.text || `cbuild meta command failed (${st})`);
      }
      return JSON.parse(out.text);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error('Timed out waiting for cbuild metadata command');
}

function buildPlanCliArgs() {
  const tasks = [...state.selectedTasks];
  if (tasks.length === 0) tasks.push('build');
  const args = [...tasks, '--plan', '--json'];
  const only = $('opt-only').value.trim();
  const manualSkip = $('opt-skip')
    .value.split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  let treeSkip = [];
  if (state.projectTree && state.projectSelection) {
    const res = computeTreeSkipFilters(state.projectTree, state.projectSelection);
    if (res.noneSelected) {
      return null;
    }
    treeSkip = res.skipFilters;
  }

  const combinedSkip = [...manualSkip, ...treeSkip];
  if (only) args.push('--only', only);
  if (combinedSkip.length > 0) args.push('--skip', combinedSkip.join(','));
  if ($('opt-changed').checked) args.push('--changed');
  if ($('opt-dry-run').checked) args.push('--dry-run');
  if ($('opt-no-recurse').checked) args.push('--no-recurse');
  return args;
}

function compilePlanToBulkGraph(planned, graphId, dryRun) {
  const nodes = [];
  const edges = [];
  const taskStart = new Map();
  const taskEnd = new Map();

  for (const t of planned) {
    if (t.noopReason || !t.steps || t.steps.length === 0) continue;
    const stepIds = [];
    for (let i = 0; i < t.steps.length; i++) {
      const step = t.steps[i];
      const cid = t.steps.length === 1 ? t.id : `${t.id}#${i + 1}`;
      stepIds.push(cid);
      const cmdStr = step.shell || [step.cmd, ...(step.args || [])].join(' ');
      const command = dryRun
        ? ['echo', `[dry-run] (cd ${step.cwd || t.cwd} && ${cmdStr})`]
        : step.shell
          ? ['bash', '-lc', step.shell]
          : [step.cmd, ...(step.args || [])];
      const allocatePortEnvs = (t.locks || []).includes('pool:browser') ? ['COGNOTIK_DEMO_PORT', 'PORT'] : [];
      nodes.push({
        client_id: cid,
        operation: {
          command,
          cwd: step.cwd || t.cwd,
          workspace: state.workspace || t.cwd,
          env_overrides: { AWS_PAGER: '', ...(t.env || {}), ...(step.env || {}) },
          interactive: false,
          timeout_ms: step.timeoutMs ?? (t.task === 'demo' || t.task === 'crawl' ? 1_800_000 : 600_000),
          max_retries: 0,
          locks: t.locks || ['pool:cpu'],
          allocate_port_envs: allocatePortEnvs,
          intent: {
            summary: `${t.id}: ${step.label || cmdStr}`,
            tags: ['cbuild', `task:${t.task}`, `repo:${t.repoId || t.targetId}`, `target:${t.id}`],
          },
        },
      });
      if (i > 0) {
        edges.push({ from_client_id: stepIds[i - 1], to_client_id: cid, condition: 'on_success' });
      }
    }
    taskStart.set(t.id, stepIds[0]);
    taskEnd.set(t.id, stepIds[stepIds.length - 1]);
  }

  for (const t of planned) {
    const toId = taskStart.get(t.id);
    if (!toId) continue;
    for (const dep of t.dependsOn || []) {
      const fromId = taskEnd.get(dep);
      if (fromId) {
        edges.push({ from_client_id: fromId, to_client_id: toId, condition: 'on_success' });
      }
    }
  }
  return { graph_id: graphId, workspace: state.workspace || '.', nodes, edges };
}

function renderTaskChips() {
  const el = $('task-chips');
  el.innerHTML = '';
  for (const t of VALID_TASKS) {
    const btn = document.createElement('button');
    btn.className = `chip ${state.selectedTasks.has(t) ? 'on' : ''}`;
    btn.textContent = t;
    btn.onclick = () => {
      if (state.selectedTasks.has(t)) state.selectedTasks.delete(t);
      else state.selectedTasks.add(t);
      renderTaskChips();
    };
    el.appendChild(btn);
  }
}

async function refreshPools() {
  try {
    const data = await api('GET', '/api/v1/pools');
    const el = $('pool-gauges');
    el.innerHTML = '';
    for (const [name, u] of Object.entries(data.pools || {})) {
      const div = document.createElement('div');
      div.className = `pool ${u.active > 0 ? 'busy' : ''}`;
      div.textContent = `${name} ${u.active}/${u.limit}`;
      el.appendChild(div);
    }
    const m = document.createElement('div');
    m.className = `pool ${data.mutex_count > 0 ? 'busy' : ''}`;
    m.textContent = `mutexes ${data.mutex_count || 0}`;
    el.appendChild(m);
  } catch {}
}

async function loadGraph(graphId) {
  state.activeGraphId = graphId;
  try {
    state.activeGraph = await api('GET', `/api/v1/graphs/${encodeURIComponent(graphId)}`);
    renderActiveGraph();
    if (state.selectedOpId) {
      await loadSelectedOpLog();
    }
  } catch (err) {
    $('run-title').textContent = `Error loading ${graphId}: ${err.message}`;
  }
}

function renderActiveGraph() {
  const g = state.activeGraph;
  if (!g) return;
  const ops = g.operations || [];
  const execByOp = new Map();
  for (const ex of g.executions || []) {
    execByOp.set(ex.op_id, ex);
  }
  const counts = {};
  for (const op of ops) counts[op.state] = (counts[op.state] || 0) + 1;
  const hasActive = (counts.running || 0) + (counts.ready || 0) + (counts.pending || 0) > 0;
  const hasFailed = (counts.failed || 0) + (counts.cancelled || 0) > 0;

  $('run-title').textContent = g.graph_id;
  $('run-counts').textContent = Object.entries(counts)
    .map(([k, v]) => `${k}: ${v}`)
    .join(' · ');

  $('btn-pause').disabled = !hasActive;
  $('btn-resume').disabled = !hasActive;
  $('btn-cancel').disabled = !hasActive;
  $('btn-retry').disabled = !hasFailed;
  if ((counts.failed || 0) > 0) {
    $('btn-handoff').classList.remove('hidden');
  } else {
    $('btn-handoff').classList.add('hidden');
  }

  const filter = $('task-search').value.trim().toLowerCase();
  const list = $('task-list');
  list.innerHTML = '';
  for (const op of ops) {
    const label = op.intent?.summary || op.spec?.command?.join(' ') || op.id;
    if (filter && !label.toLowerCase().includes(filter) && !op.state.includes(filter)) continue;
    const ex = execByOp.get(op.id);
    const dur = ex && ex.started_at_ms ? `${(((ex.ended_at_ms || Date.now()) - ex.started_at_ms) / 1000).toFixed(1)}s` : '';
    const row = document.createElement('div');
    row.className = `task-item ${state.selectedOpId === op.id ? 'sel' : ''}`;
    row.innerHTML = `<span class="badge ${op.state}">${op.state}</span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(label)}">${escapeHtml(label)}</span><span class="muted">${dur}</span>`;
    row.onclick = () => {
      state.selectedOpId = op.id;
      renderActiveGraph();
      loadSelectedOpLog();
    };
    list.appendChild(row);
  }
}

async function loadSelectedOpLog() {
  if (!state.selectedOpId || !state.activeGraph) return;
  const op = (state.activeGraph.operations || []).find((o) => o.id === state.selectedOpId);
  if (!op) return;
  $('log-title').textContent = op.intent?.summary || op.id;
  $('btn-refresh-log').disabled = false;
  $('btn-cancel-op').disabled = op.state === 'succeeded' || op.state === 'failed' || op.state === 'cancelled';
  $('btn-retry-op').disabled = op.state === 'running' || op.state === 'ready';

  const execs = (state.activeGraph.executions || []).filter((e) => e.op_id === op.id);
  const ex = execs[execs.length - 1];
  if (!ex) {
    $('log-terminal').textContent = `Operation ${op.id} is ${op.state} (no execution started yet).\nCommand: ${(op.spec?.command || []).join(' ')}\nLocks: ${(op.spec?.locks || []).join(', ') || 'none'}`;
    return;
  }
  try {
    const [out, err] = await Promise.all([
      api('GET', `/api/v1/executions/${encodeURIComponent(ex.id)}/logs?stream=stdout&offset=0&limit=524288`).catch(() => ({ text: '' })),
      api('GET', `/api/v1/executions/${encodeURIComponent(ex.id)}/logs?stream=stderr&offset=0&limit=524288`).catch(() => ({ text: '' })),
    ]);
    const combined = [
      `$ ${(op.spec?.command || []).join(' ')}`,
      `# cwd: ${op.spec?.cwd || ''} | exec: ${ex.id} | state: ${ex.state} | exit: ${ex.exit_code ?? 'n/a'}`,
      '',
      out.text || '',
      err.text ? `\n--- stderr ---\n${err.text}` : '',
    ].join('\n');
    const term = $('log-terminal');
    term.textContent = combined;
    term.scrollTop = term.scrollHeight;
  } catch (e) {
    $('log-terminal').textContent = `Failed to load log: ${e.message}`;
  }
}

function renderProjectTree() {
  const body = $('project-tree-body');
  const summaryEl = $('project-tree-summary');
  const panel = $('project-tree-panel');
  const toggleBtn = $('btn-tree-toggle-panel');
  const caret = $('project-panel-caret');

  panel.classList.toggle('collapsed', !state.projectPanelOpen);
  toggleBtn.setAttribute('aria-expanded', String(state.projectPanelOpen));
  caret.textContent = state.projectPanelOpen ? '▾' : '▸';

  const tree = state.projectTree;
  const sel = state.projectSelection;
  if (!tree || !sel) {
    summaryEl.textContent = 'Loading...';
    summaryEl.className = 'tree-summary-pill';
    return;
  }

  const summary = getSelectionSummary(tree, sel);
  summaryEl.textContent = `${summary.selected} / ${summary.total} selected`;
  summaryEl.className = `tree-summary-pill${summary.noneSelected ? ' empty' : !summary.allSelected ? ' filtered' : ''}`;

  const query = $('project-tree-search').value.trim();
  const visibleIds = computeVisibleIdsForQuery(tree, query);
  const searchActive = visibleIds !== null;

  body.innerHTML = '';
  if (tree.roots.length === 0) {
    body.innerHTML = '<div class="muted" style="padding:8px 10px;">No projects discovered in workspace.</div>';
    return;
  }

  const renderNode = (node) => {
    if (visibleIds && !visibleIds.has(node.id)) return null;

    const wrap = document.createElement('div');
    wrap.className = 'tree-node';

    const visibleChildren = visibleIds
      ? node.children.filter((c) => visibleIds.has(c.id))
      : node.children;
    const hasChildren = node.children.length > 0;
    const isExpanded = searchActive ? visibleChildren.length > 0 : sel.expanded.has(node.id);
    const disabled = isNodeDisabled(tree, sel, node.id);
    const effective = isNodeEffectivelySelected(tree, sel, node.id);

    const row = document.createElement('div');
    row.className = `tree-row${disabled ? ' disabled' : ''}`;
    row.dataset.projectId = node.id;

    if (hasChildren) {
      const caretBtn = document.createElement('button');
      caretBtn.type = 'button';
      caretBtn.className = 'tree-caret-btn';
      caretBtn.textContent = isExpanded ? '▾' : '▸';
      caretBtn.setAttribute('aria-label', `${isExpanded ? 'Collapse' : 'Expand'} ${node.id}`);
      caretBtn.onclick = () => {
        if (sel.expanded.has(node.id)) sel.expanded.delete(node.id);
        else sel.expanded.add(node.id);
        renderProjectTree();
      };
      row.appendChild(caretBtn);
    } else {
      const spacer = document.createElement('span');
      spacer.className = 'tree-caret-spacer';
      row.appendChild(spacer);
    }

    const labelWrap = document.createElement('label');
    labelWrap.className = 'tree-label-wrap';
    labelWrap.title = node.id;

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = effective;
    cb.disabled = disabled;
    cb.onchange = () => {
      setNodeChecked(tree, sel, node.id, cb.checked);
      renderProjectTree();
    };
    labelWrap.appendChild(cb);

    const labelSpan = document.createElement('span');
    labelSpan.className = 'tree-label mono';
    labelSpan.textContent = node.label;
    labelWrap.appendChild(labelSpan);

    if (node.dirty) {
      const dot = document.createElement('span');
      dot.className = 'tree-dirty-dot';
      dot.title = 'Uncommitted git changes';
      labelWrap.appendChild(dot);
    }

    row.appendChild(labelWrap);

    const meta = document.createElement('span');
    meta.className = 'tree-meta';

    if (node.ecosystems.length > 0) {
      const eco = document.createElement('span');
      eco.className = 'tree-eco';
      eco.textContent = node.ecosystems.join(', ');
      meta.appendChild(eco);
    }

    if (hasChildren) {
      const sub = getSubtreeCounts(tree, sel, node.id);
      const count = document.createElement('span');
      count.className = 'tree-count';
      count.textContent = sub.selected === sub.total ? `${sub.total}` : `${sub.selected}/${sub.total}`;
      count.title = `${sub.selected} of ${sub.total} child projects selected`;
      meta.appendChild(count);
    }

    const onlyBtn = document.createElement('button');
    onlyBtn.type = 'button';
    onlyBtn.className = 'tree-only-btn';
    onlyBtn.textContent = 'Only';
    onlyBtn.title = `Select only ${node.id}${hasChildren ? ' and its children' : ''}`;
    onlyBtn.onclick = (e) => {
      e.stopPropagation();
      selectOnlySubtree(tree, sel, node.id);
      renderProjectTree();
    };
    meta.appendChild(onlyBtn);

    row.appendChild(meta);
    wrap.appendChild(row);

    if (hasChildren && isExpanded && visibleChildren.length > 0) {
      const childrenEl = document.createElement('div');
      childrenEl.className = 'tree-children';
      for (const child of visibleChildren) {
        const childEl = renderNode(child);
        if (childEl) childrenEl.appendChild(childEl);
      }
      wrap.appendChild(childrenEl);
    }

    return wrap;
  };

  let renderedCount = 0;
  for (const root of tree.roots) {
    const el = renderNode(root);
    if (el) {
      body.appendChild(el);
      renderedCount++;
    }
  }
  if (renderedCount === 0) {
    body.innerHTML = `<div class="muted" style="padding:8px 10px;">No projects matching "${escapeHtml(query)}".</div>`;
  }
}

async function previewPlan() {
  const args = buildPlanCliArgs();
  if (!args) {
    $('plan-preview').textContent = 'No projects selected in the project tree.';
    return;
  }
  $('plan-preview').textContent = 'Planning via `cbuild --plan --json` on Deep Screen...';
  try {
    const plan = await runCbuildMetaCommand(args, 'cbuild plan preview');
    state.lastPlan = plan;
    const runnable = plan.filter((t) => !t.noopReason && t.steps?.length > 0);
    const skipped = plan.length - runnable.length;
    $('plan-preview').innerHTML = `<strong>Planned ${runnable.length} executable task(s)</strong> (${skipped} no-op skipped) across ${new Set(runnable.map((t) => t.repoId)).size} repo(s). Ready to submit atomically to Deep Screen.`;
  } catch (err) {
    $('plan-preview').textContent = `Plan failed: ${err.message}`;
  }
}

async function launchRun() {
  const args = buildPlanCliArgs();
  if (!args) {
    $('plan-preview').textContent = 'No projects selected in the project tree.';
    return;
  }
  $('plan-preview').textContent = 'Planning & submitting DAG to Deep Screen...';
  try {
    const plan = await runCbuildMetaCommand(args, 'cbuild plan for run');
    const dryRun = $('opt-dry-run').checked;
    const stamp = new Date().toISOString().replace(/[-:T]/g, '').slice(0, 14);
    const graphId = `cbuild_${stamp}_${[...state.selectedTasks].join('-') || 'build'}`;
    const payload = compilePlanToBulkGraph(plan, graphId, dryRun);
    if (payload.nodes.length === 0) {
      $('plan-preview').textContent = 'No executable operations matched the current filters.';
      return;
    }
    const res = await api('POST', '/api/v1/graphs/submit', payload);
    $('plan-preview').textContent = `Submitted graph ${res.graph_id} (${res.created_count} operations) to Deep Screen.`;
    await loadGraph(res.graph_id);
    await refreshHistory();
  } catch (err) {
    $('plan-preview').textContent = `Launch failed: ${err.message}`;
  }
}

async function refreshWorkspace() {
  $('ws-summary').textContent = 'Discovering workspace...';
  if (!state.projectTree) {
    $('project-tree-body').innerHTML = '<div class="muted" style="padding:8px 10px;">Discovering workspace projects...</div>';
  }
  try {
    const data = await runCbuildMetaCommand(['graph', '--json'], 'cbuild workspace discovery');
    state.workspaceData = data;
    state.projectTree = buildProjectTree(data);
    state.projectSelection = createProjectSelection(state.projectTree, state.projectSelection);
    const dirty = (data.repos || []).filter((r) => r.git?.dirty).length;
    $('ws-summary').textContent = `${data.repos?.length || 0} repos (${dirty} dirty) · ${data.modules?.length || 0} modules`;
    renderProjectTree();
    renderExplorer();
  } catch (err) {
    $('ws-summary').textContent = `Discovery failed: ${err.message}`;
    if (!state.projectTree) {
      $('project-tree-summary').textContent = 'Discovery failed';
      $('project-tree-summary').className = 'tree-summary-pill empty';
      $('project-tree-body').innerHTML = `<div class="muted" style="padding:8px 10px;color:var(--fail);">Failed to discover projects: ${escapeHtml(err.message)}</div>`;
    }
  }
}

function renderExplorer() {
  const data = state.workspaceData;
  if (!data) return;
  const q = $('explorer-search').value.trim().toLowerCase();
  const rBody = $('repos-tbody');
  rBody.innerHTML = '';
  for (const r of data.repos || []) {
    if (q && !r.id.toLowerCase().includes(q)) continue;
    const tr = document.createElement('tr');
    const status = !r.initialized
      ? '<span class="muted">uninitialized</span>'
      : r.git?.dirty
        ? `<span class="dirty">${r.git.dirtyCount} dirty</span>`
        : '<span class="clean">clean</span>';
    tr.innerHTML = `<td class="mono">${escapeHtml(r.id)}</td><td class="mono">${escapeHtml(r.git?.branch || '')}</td><td>${status}</td><td>${r.moduleIds?.length || 0}</td><td><button class="btn" data-only="${escapeHtml(r.id)}">Target</button></td>`;
    tr.querySelector('button').onclick = () => {
      $('opt-only').value = r.id;
      switchView('mission');
    };
    rBody.appendChild(tr);
  }

  const mBody = $('modules-tbody');
  mBody.innerHTML = '';
  for (const m of data.modules || []) {
    if (q && !m.id.toLowerCase().includes(q) && !(m.ecosystems || []).join(',').includes(q)) continue;
    const tr = document.createElement('tr');
    tr.innerHTML = `<td class="mono">${escapeHtml(m.id)}</td><td class="mono muted">${escapeHtml(m.repoId)}</td><td class="mono">${escapeHtml((m.ecosystems || []).join(', '))}</td><td>${escapeHtml(m.role || 'module')}</td><td><button class="btn" data-only="${escapeHtml(m.id)}">Target</button></td>`;
    tr.querySelector('button').onclick = () => {
      $('opt-only').value = m.id;
      switchView('mission');
    };
    mBody.appendChild(tr);
  }
}

async function refreshEnvironment() {
  try {
    const qs = new URLSearchParams({ workspace: state.workspace || '.', include_external: 'true' });
    const env = await api('GET', `/api/v1/environment?${qs}`);
    const aBody = $('env-active-tbody');
    aBody.innerHTML = '';
    if (!env.active_executions?.length) {
      aBody.innerHTML = '<tr><td colspan="5" class="muted">No active supervised executions.</td></tr>';
    } else {
      for (const a of env.active_executions) {
        const ports = (a.ports || []).map((p) => `${p.protocol}:${p.port}`).join(', ') || '—';
        const tr = document.createElement('tr');
        tr.innerHTML = `<td class="mono">${escapeHtml(a.execution.id)}</td><td class="mono">${a.execution.pid ?? '—'}</td><td class="mono">${escapeHtml((a.operation.spec?.command || []).join(' '))}</td><td class="mono">${escapeHtml(ports)}</td><td>${escapeHtml(a.operation.intent?.summary || '')}</td>`;
        aBody.appendChild(tr);
      }
    }
    const eBody = $('env-ext-tbody');
    eBody.innerHTML = '';
    if (!env.external_observed?.length) {
      eBody.innerHTML = '<tr><td colspan="4" class="muted">No external workspace processes detected.</td></tr>';
    } else {
      for (const p of env.external_observed) {
        const ports = (p.ports || []).map((x) => `${x.protocol}:${x.port}`).join(', ') || '—';
        const tr = document.createElement('tr');
        tr.innerHTML = `<td class="mono">${p.pid}</td><td class="mono">${escapeHtml(p.name)}</td><td class="mono">${escapeHtml(ports)}</td><td class="mono muted">${escapeHtml((p.cmd || []).join(' '))}</td>`;
        eBody.appendChild(tr);
      }
    }
  } catch (err) {
    $('env-active-tbody').innerHTML = `<tr><td colspan="5" style="color:var(--fail)">${escapeHtml(err.message)}</td></tr>`;
  }
}

async function refreshHistory() {
  try {
    const data = await api('GET', '/api/v1/graphs?tag=cbuild&limit=40');
    const tbody = $('history-tbody');
    tbody.innerHTML = '';
    if (!data.graphs?.length) {
      tbody.innerHTML = '<tr><td colspan="5" class="muted">No cbuild runs recorded in Deep Screen yet.</td></tr>';
      return;
    }
    for (const g of data.graphs) {
      const breakdown = Object.entries(g.counts || {})
        .map(([k, v]) => `<span class="badge ${k}">${k}:${v}</span>`)
        .join(' ');
      const hasFailedRow = (g.counts?.failed || 0) > 0;
      const tr = document.createElement('tr');
      tr.innerHTML = `<td class="mono">${escapeHtml(g.graph_id)}</td><td class="muted">${new Date(g.updated_at_ms).toLocaleString()}</td><td>${g.total}</td><td>${breakdown}</td><td class="row"><button class="btn" data-inspect>Inspect</button>${hasFailedRow ? '<button class="btn danger" data-handoff>Copy Handoff</button>' : ''}</td>`;
      tr.querySelector('[data-inspect]').onclick = async () => {
        switchView('mission');
        await loadGraph(g.graph_id);
      };
      const handoffBtn = tr.querySelector('[data-handoff]');
      if (handoffBtn) {
        handoffBtn.onclick = () => copyFailureHandoff(g.graph_id, handoffBtn);
      }
      tbody.appendChild(tr);
    }
  } catch {}
}

function connectSse() {
  if (state.sse) state.sse.close();
  const qs = new URLSearchParams({ workspace: state.workspace || '.' });
  const sse = new EventSource(`/api/v1/events/stream?${qs}`);
  sse.onmessage = () => {
    refreshPools();
    if (state.activeGraphId) loadGraph(state.activeGraphId);
  };
  state.sse = sse;
}

function switchView(name) {
  document.querySelectorAll('.tab[data-view]').forEach((t) => t.classList.toggle('active', t.dataset.view === name));
  document.querySelectorAll('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
  if (name === 'environment') refreshEnvironment();
  if (name === 'history') refreshHistory();
  if (name === 'explorer' && !state.workspaceData) refreshWorkspace();
}

const ANSI_RE = /\x1B\[[0-?]*[ -/]*[@-~]/g;
const ERROR_LINE_RE =
  /(?:\berror\b|\bERR!\b|\bFAIL(?:ED)?\b|\bpanic(?:ked)?\b|\bException\b|\b(?:Type|Syntax|Reference|Assertion)Error\b|\bENOENT\b|\bCannot find module\b|\berror\[E\d+\]|\bTS\d{4}:|\b✖|\b×\s)/i;

function stripAnsi(s) {
  return String(s || '').replace(ANSI_RE, '');
}

function fmtMs(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '0ms';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  const s = ms / 1000;
  return s < 60 ? `${s.toFixed(1)}s` : `${Math.floor(s / 60)}m ${(s % 60).toFixed(0)}s`;
}

function extractErrorLines(plainLog, maxLines = 12) {
  if (!plainLog) return [];
  const hits = [];
  const seen = new Set();
  for (const raw of plainLog.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (ERROR_LINE_RE.test(trimmed) && !seen.has(trimmed)) {
      seen.add(trimmed);
      hits.push(raw.trimEnd());
      if (hits.length >= maxLines) break;
    }
  }
  return hits;
}

function shellQuote(arg) {
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(arg) ? arg : JSON.stringify(arg);
}

async function buildFailureHandoffMarkdown(graphId, tailLines = 25) {
  const g = await api('GET', `/api/v1/graphs/${encodeURIComponent(graphId)}`);
  const ops = g.operations || [];
  const execs = g.executions || [];
  const edges = g.edges || [];
  const execByOp = new Map();
  for (const ex of execs) execByOp.set(ex.op_id, ex);

  const failed = ops.filter((o) => o.state === 'failed' || o.state === 'denied');
  const blocked = ops.filter((o) => o.state === 'cancelled');
  const passed = ops.filter((o) => o.state === 'succeeded').length;

  if (failed.length === 0) {
    return `# cbuild Run \`${graphId}\`: No Failures\n\nAll operations completed without failure.\n`;
  }

  const out = [];
  out.push(`# cbuild Failure Handoff — \`${graphId}\``);
  out.push('');
  out.push(
    `- **Workspace:** \`${ops[0]?.workspace || state.workspace || '.'}\` | ` +
      `**Failed:** ${failed.length} | **Blocked/Cancelled:** ${blocked.length} | **Passed:** ${passed}`
  );
  out.push('');

  for (const op of failed) {
    const ex = execByOp.get(op.id);
    const cmdArr = op.spec?.command || [];
    const cmdStr = cmdArr.map(shellQuote).join(' ');
    const reproCmd = `cd ${JSON.stringify(op.spec?.cwd || op.workspace || '.')} && ${cmdStr}`;
    const durMs = ex?.started_at_ms ? (ex.ended_at_ms || Date.now()) - ex.started_at_ms : 0;
    const label = op.intent?.summary || op.id;

    let combinedRaw = '';
    if (ex) {
      const [stdoutRes, stderrRes] = await Promise.all([
        api('GET', `/api/v1/executions/${encodeURIComponent(ex.id)}/logs?stream=stdout&offset=0&limit=524288`).catch(() => ({ text: '' })),
        api('GET', `/api/v1/executions/${encodeURIComponent(ex.id)}/logs?stream=stderr&offset=0&limit=524288`).catch(() => ({ text: '' })),
      ]);
      combinedRaw = [stdoutRes.text || '', stderrRes.text || ''].filter(Boolean).join('\n');
    }
    const plain = stripAnsi(combinedRaw).trimEnd();
    const extracted = extractErrorLines(plain, 12);
    const tail = plain ? plain.split(/\r?\n/).slice(-tailLines).join('\n') : '';

    out.push(`## FAILED: \`${label}\` (exit ${ex?.exit_code ?? '?'}, ${fmtMs(durMs)})`);
    out.push(`- **Operation / Exec:** \`${op.id}\`${ex ? ` / \`${ex.id}\`` : ''}`);
    out.push(`- **Command:** \`${reproCmd}\``);
    if (extracted.length > 0) {
      out.push('- **Extracted Errors:**');
      out.push('```text');
      out.push(extracted.join('\n'));
      out.push('```');
    }
    if (tail) {
      out.push(`- **Log Tail (last ${tailLines} lines):**`);
      out.push('```text');
      out.push(tail);
      out.push('```');
    }
    out.push('');
  }

  if (blocked.length > 0) {
    const opById = new Map(ops.map((o) => [o.id, o]));
    out.push('## Blocked / Cancelled Downstream Operations');
    for (const b of blocked) {
      const upstreamEdge = edges.find((e) => e.to_op_id === b.id);
      const upOp = upstreamEdge ? opById.get(upstreamEdge.from_op_id) : null;
      const upLabel = upOp?.intent?.summary || upstreamEdge?.from_op_id || 'upstream failure';
      out.push(`- \`${b.intent?.summary || b.id}\` (blocked by \`${upLabel}\`)`);
    }
    out.push('');
  }

  return out.join('\n');
}

async function copyFailureHandoff(graphId, btnEl) {
  const prev = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Building Handoff...';
  }
  try {
    const markdown = await buildFailureHandoffMarkdown(graphId, 25);
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(markdown);
      if (btnEl) {
        btnEl.textContent = 'Copied Handoff!';
        setTimeout(() => {
          btnEl.textContent = prev;
          btnEl.disabled = false;
        }, 1600);
        return;
      }
    } else {
      window.prompt('Copy failure handoff report for your coding agent:', markdown);
    }
  } catch (err) {
    alert(`Failed to build failure handoff: ${err.message}`);
  }
  if (btnEl) {
    btnEl.textContent = prev;
    btnEl.disabled = false;
  }
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

async function init() {
  renderTaskChips();
  document.querySelectorAll('.tab[data-view]').forEach((t) => {
    t.onclick = () => switchView(t.dataset.view);
  });

  $('btn-auth-login').onclick = async () => {
    const val = $('auth-input').value.trim();
    const payload = val.startsWith('dscr_otp_') ? { otp: val } : { token: val };
    try {
      await api('POST', '/api/v1/auth/login', payload);
      location.reload();
    } catch (err) {
      $('auth-error').textContent = err.message;
    }
  };

  $('btn-plan').onclick = previewPlan;
  $('btn-run').onclick = launchRun;
  $('btn-refresh-ws').onclick = refreshWorkspace;
  $('btn-refresh-env').onclick = refreshEnvironment;
  $('btn-refresh-history').onclick = refreshHistory;
  $('btn-refresh-log').onclick = loadSelectedOpLog;
  $('task-search').oninput = renderActiveGraph;
  $('explorer-search').oninput = renderExplorer;

  $('btn-tree-toggle-panel').onclick = () => {
    state.projectPanelOpen = !state.projectPanelOpen;
    renderProjectTree();
  };
  $('project-tree-search').oninput = renderProjectTree;
  $('btn-tree-all').onclick = () => {
    if (!state.projectTree || !state.projectSelection) return;
    selectAllNodes(state.projectTree, state.projectSelection);
    renderProjectTree();
  };
  $('btn-tree-none').onclick = () => {
    if (!state.projectTree || !state.projectSelection) return;
    deselectAllNodes(state.projectTree, state.projectSelection);
    renderProjectTree();
  };
  $('btn-tree-expand').onclick = () => {
    if (!state.projectTree || !state.projectSelection) return;
    expandAllNodes(state.projectTree, state.projectSelection);
    renderProjectTree();
  };
  $('btn-tree-collapse').onclick = () => {
    if (!state.projectTree || !state.projectSelection) return;
    collapseAllNodes(state.projectTree, state.projectSelection, { keepRootExpanded: true });
    renderProjectTree();
  };
  $('btn-tree-refresh').onclick = refreshWorkspace;

  $('preset-fix-build').onclick = () => {
    state.selectedTasks = new Set(['fixup', 'build']);
    $('opt-dry-run').checked = false;
    renderTaskChips();
    previewPlan();
  };
  $('preset-dry-deploy').onclick = () => {
    state.selectedTasks = new Set(['deploy']);
    $('opt-dry-run').checked = true;
    renderTaskChips();
    previewPlan();
  };
  $('preset-validate').onclick = () => {
    state.selectedTasks = new Set(['validate']);
    $('opt-dry-run').checked = false;
    renderTaskChips();
    previewPlan();
  };

  $('btn-pause').onclick = async () => {
    if (!state.activeGraphId) return;
    await api('POST', `/api/v1/graphs/${encodeURIComponent(state.activeGraphId)}/pause`);
    await loadGraph(state.activeGraphId);
  };
  $('btn-resume').onclick = async () => {
    if (!state.activeGraphId) return;
    await api('POST', `/api/v1/graphs/${encodeURIComponent(state.activeGraphId)}/resume`);
    await loadGraph(state.activeGraphId);
  };
  $('btn-cancel').onclick = async () => {
    if (!state.activeGraphId) return;
    await api('POST', `/api/v1/graphs/${encodeURIComponent(state.activeGraphId)}/cancel`);
    await loadGraph(state.activeGraphId);
  };
  $('btn-retry').onclick = async () => {
    if (!state.activeGraphId) return;
    await api('POST', `/api/v1/graphs/${encodeURIComponent(state.activeGraphId)}/retry-failed`);
    await loadGraph(state.activeGraphId);
  };
  $('btn-cancel-op').onclick = async () => {
    if (!state.selectedOpId) return;
    await api('DELETE', `/api/v1/operations/${encodeURIComponent(state.selectedOpId)}`);
    if (state.activeGraphId) await loadGraph(state.activeGraphId);
  };
  $('btn-retry-op').onclick = async () => {
    if (!state.selectedOpId) return;
    await api('POST', `/api/v1/operations/${encodeURIComponent(state.selectedOpId)}/retry`);
    if (state.activeGraphId) await loadGraph(state.activeGraphId);
  };
  $('btn-handoff').onclick = (e) => {
    if (state.activeGraphId) copyFailureHandoff(state.activeGraphId, e.currentTarget);
  };

  try {
    const h = await api('GET', '/api/v1/health');
    state.health = h;
    if (!h.authenticated) {
      $('auth-gate').classList.remove('hidden');
      $('app-shell').classList.add('hidden');
      $('ws-summary').textContent = 'Sign in required';
      return;
    }
    state.workspace = h.default_workspace || '.';
    $('ws-summary').textContent = `Connected to Deep Screen v${h.version} (${state.workspace})`;
    await refreshPools();
    await refreshHistory();
    connectSse();
    refreshWorkspace();
    state.pollTimer = setInterval(() => {
      refreshPools();
      if (state.activeGraphId) loadGraph(state.activeGraphId);
    }, 2000);
  } catch (err) {
    $('ws-summary').textContent = `Deep Screen unreachable: ${err.message}`;
  }
}

init();
