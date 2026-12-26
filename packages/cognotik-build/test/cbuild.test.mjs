import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  discoverWorkspace,
  serializeWorkspace,
  createPlan,
  BuildScheduler,
  RunLogStore,
  renderHtmlReport,
  startServer,
  computeBundleFingerprint,
  compilePlanToBulkGraph,
} from '../lib/index.mjs';
import { matchesFilter, redactSecrets } from '../lib/utils.mjs';
import {
  buildProjectTree,
  createProjectSelection,
  isNodeDisabled,
  isNodeEffectivelySelected,
  setNodeChecked,
  selectAllNodes,
  deselectAllNodes,
  selectOnlySubtree,
  getSelectionSummary,
  getSubtreeCounts,
  computeTreeSkipFilters,
  computeVisibleIdsForQuery,
} from '../plugin/project-tree.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UBERREPO_ROOT = path.resolve(__dirname, '..', '..', '..');

function makeTempDir(prefix = 'cbuild-test-') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('secret redaction masks AWS keys and Bearer tokens', () => {
  const input = 'AWS_SECRET_ACCESS_KEY=supersecretvalue123 Authorization: Bearer tok_abc123 AKIA1234567890ABCDEF';
  const out = redactSecrets(input);
  assert.ok(!out.includes('supersecretvalue123'));
  assert.ok(!out.includes('tok_abc123'));
  assert.ok(!out.includes('AKIA1234567890ABCDEF'));
  assert.ok(out.includes('[REDACTED]'));
});

test('discovers cognotik-sites dual graph (repos vs non-1:1 modules)', async () => {
  const ws = await discoverWorkspace(UBERREPO_ROOT, { recurse: true, includeGitStatus: false });
  assert.ok(ws.repos.size >= 50, `expected >=50 git repos, got ${ws.repos.size}`);
  assert.ok(ws.modules.size > ws.repos.size, 'expected more build modules than git repos (non-1:1)');
  assert.ok(ws.repos.has('Tools/tools/git-tools/gitscope'), 'discovers 3-level nested submodule');
  assert.ok(ws.modules.has('Games/server'), 'discovers non-submodule Rust module inside Games');
  assert.equal(ws.modules.get('Games/server').repoId, 'Games');
});

test('planner builds bottom-up commit DAG per repo and demo DAG with render.sh after e2e', async () => {
  const ws = await discoverWorkspace(UBERREPO_ROOT, { recurse: true, includeGitStatus: false });

  const commitPlan = createPlan(ws, ['commit'], { only: ['Tools/tools/git-tools'], includeClean: true });
  const parentCommit = commitPlan.find((t) => t.id === 'Tools/tools/git-tools:commit');
  assert.ok(parentCommit, 'git-tools parent commit task exists');
  assert.ok(
    parentCommit.dependsOn.includes('Tools/tools/git-tools/gitscope:commit'),
    'parent repo commit must depend on child submodule commit'
  );

  const demoPlan = createPlan(ws, ['demo'], { only: ['Tools/tools/Rotor'] });
  const mainVid = demoPlan.find((t) => t.id === 'Tools/tools/Rotor:demo:main-video');
  assert.ok(mainVid, 'Rotor main-video task exists');
  assert.ok(
    mainVid.dependsOn.includes('Tools/tools/Rotor/e2e:demo'),
    'render.sh must depend on sibling e2e demo:series'
  );
  assert.ok(mainVid.locks.includes('pool:browser'));

  const chainPlan = createPlan(ws, ['deploy', 'crawl'], { only: ['essays'] });
  const crawl = chainPlan.find((t) => t.id === 'global:crawl');
  assert.ok(crawl);
  assert.ok(crawl.dependsOn.includes('essays:deploy'), 'crawl waits for deploy when chained');
});

test('scheduler enforces mutexes, runs independent branches in parallel, fails at end, and writes HTML report', async () => {
  const tmp = makeTempDir();
  const logStore = new RunLogStore(tmp, 'test-run-001', { logDir: path.join(tmp, 'logs') });

  const order = [];
  const tasks = [
    {
      id: 'a:build',
      task: 'build',
      scope: 'module',
      targetId: 'a',
      repoId: 'repoA',
      cwd: tmp,
      ecosystems: ['node'],
      steps: [
        {
          label: 'pass a',
          fn: async ({ log }) => {
            order.push('start:a');
            await new Promise((r) => setTimeout(r, 40));
            log('built a ok');
            order.push('end:a');
            return { ok: true };
          },
        },
      ],
      dependsOn: [],
      locks: ['pool:cpu', 'mutex:repo:repoA'],
    },
    {
      id: 'b:build',
      task: 'build',
      scope: 'module',
      targetId: 'b',
      repoId: 'repoB',
      cwd: tmp,
      ecosystems: ['node'],
      steps: [
        {
          label: 'fail b',
          fn: async ({ errLog }) => {
            order.push('start:b');
            errLog('boom in b');
            return { ok: false, code: 2 };
          },
        },
      ],
      dependsOn: [],
      locks: ['pool:cpu', 'mutex:repo:repoB'],
    },
    {
      id: 'b-parent:build',
      task: 'build',
      scope: 'module',
      targetId: 'b-parent',
      repoId: 'repoB',
      cwd: tmp,
      ecosystems: ['node'],
      steps: [{ label: 'should be blocked', fn: async () => ({ ok: true }) }],
      dependsOn: ['b:build'],
      locks: ['pool:cpu', 'mutex:repo:repoB'],
    },
    {
      id: 'c:build',
      task: 'build',
      scope: 'module',
      targetId: 'c',
      repoId: 'repoA',
      cwd: tmp,
      ecosystems: ['node'],
      steps: [
        {
          label: 'pass c (shares repoA mutex)',
          fn: async () => {
            order.push('start:c');
            order.push('end:c');
            return { ok: true };
          },
        },
      ],
      dependsOn: [],
      locks: ['pool:cpu', 'mutex:repo:repoA'],
    },
  ];

  const scheduler = new BuildScheduler(tasks, logStore, {
    rootDir: tmp,
    requestedTasks: ['build'],
    pools: { cpu: 4 },
  });

  const snap = await scheduler.run();
  assert.equal(snap.status, 'failed');
  assert.equal(snap.counts.passed, 2);
  assert.equal(snap.counts.failed, 1);
  assert.equal(snap.counts.blocked, 1);
  assert.equal(snap.tasks.find((t) => t.id === 'b-parent:build').blockedBy, 'b:build');

  // Verify mutex:repo:repoA serialized a and c
  const idxEndA = order.indexOf('end:a');
  const idxStartC = order.indexOf('start:c');
  const idxEndC = order.indexOf('end:c');
  const idxStartA = order.indexOf('start:a');
  assert.ok(idxEndA < idxStartC || idxEndC < idxStartA, `mutex:repo:repoA must serialize a and c: ${order}`);

  assert.ok(fs.existsSync(snap.failedLogPath), 'failed.log written');
  assert.ok(fs.existsSync(snap.failureHandoffPath), 'failure-handoff.md written');
  const handoffMd = fs.readFileSync(snap.failureHandoffPath, 'utf8');
  assert.ok(handoffMd.includes('## FAILED: `b:build`'));
  assert.ok(handoffMd.includes('boom in b'));
  assert.ok(handoffMd.includes('Blocked Downstream Tasks'));
  const html = renderHtmlReport(snap, logStore);
  const reportPath = logStore.writeHtmlReport(html);
  assert.ok(fs.existsSync(reportPath));
  assert.ok(html.includes('cbuild Run Report'));
  assert.ok(html.includes('boom in b'));

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('distribute syncs .cognotik-build/ and passes --check verification', async () => {
  const tmp = makeTempDir();
  fs.mkdirSync(path.join(tmp, '.git'));
  const ws = await discoverWorkspace(tmp, { recurse: false, includeGitStatus: false });

  // Sync
  const distPlan = createPlan(ws, ['distribute'], {});
  const store1 = new RunLogStore(tmp, 'dist-1', { logDir: path.join(tmp, 'logs') });
  const sched1 = new BuildScheduler(distPlan, store1, { rootDir: tmp, requestedTasks: ['distribute'] });
  const snap1 = await sched1.run();
  assert.equal(snap1.status, 'passed');
  assert.ok(fs.existsSync(path.join(tmp, '.cognotik-build', 'bin', 'cbuild.mjs')));
  assert.ok(fs.existsSync(path.join(tmp, '.cognotik-build', 'version.json')));
  assert.ok(fs.existsSync(path.join(tmp, 'cbuild')));

  // Check
  const checkPlan = createPlan(ws, ['distribute'], { check: true });
  const store2 = new RunLogStore(tmp, 'dist-2', { logDir: path.join(tmp, 'logs') });
  const sched2 = new BuildScheduler(checkPlan, store2, { rootDir: tmp, requestedTasks: ['distribute'] });
  const snap2 = await sched2.run();
  assert.equal(snap2.status, 'passed');

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('hosted realtime server serves UI, enforces token auth, plans, and runs dry-run', async () => {
  const tmp = makeTempDir();
  fs.mkdirSync(path.join(tmp, '.git'));
  fs.writeFileSync(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'fixture-pkg', scripts: { build: 'echo built' } })
  );

  const srv = await startServer(tmp, { port: 0, logDir: path.join(tmp, 'logs') });
  try {
    const home = await fetch(srv.url + '/');
    assert.equal(home.status, 200);
    const homeHtml = await home.text();
    assert.ok(homeHtml.includes(srv.token));

    const graphRes = await fetch(srv.url + '/api/graph');
    assert.equal(graphRes.status, 200);
    const graphJson = await graphRes.json();
    assert.equal(graphJson.workspace.modules.length, 1);

    // Reject POST without token
    const unauth = await fetch(srv.url + '/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ tasks: ['build'] }),
    });
    assert.equal(unauth.status, 403);

    // Plan with token
    const planRes = await fetch(srv.url + '/api/plan', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cbuild-Token': srv.token },
      body: JSON.stringify({ tasks: ['build'] }),
    });
    assert.equal(planRes.status, 200);
    const planJson = await planRes.json();
    assert.equal(planJson.tasks.length, 1);

    // Launch dry-run
    const runRes = await fetch(srv.url + '/api/runs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Cbuild-Token': srv.token },
      body: JSON.stringify({ tasks: ['build'], dryRun: true }),
    });
    assert.equal(runRes.status, 201);
    const { runId } = await runRes.json();

    // Poll until complete
    let snap;
    for (let i = 0; i < 30; i++) {
      const r = await fetch(srv.url + '/api/runs/' + encodeURIComponent(runId));
      snap = await r.json();
      if (snap.status === 'passed' || snap.status === 'failed') break;
      await new Promise((res) => setTimeout(res, 50));
    }
    assert.equal(snap.status, 'passed');

    const repRes = await fetch(srv.url + '/api/runs/' + encodeURIComponent(runId) + '/report');
    assert.equal(repRes.status, 200);
    assert.ok((await repRes.text()).includes('cbuild Run Report'));

    const handoffRes = await fetch(srv.url + '/api/runs/' + encodeURIComponent(runId) + '/failure-handoff');
    assert.equal(handoffRes.status, 200);
    const handoffJson = await handoffRes.json();
    assert.equal(handoffJson.failedCount, 0);
    assert.ok(handoffJson.markdown.includes('No Failures'));
  } finally {
    await srv.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('Deep Screen plugin assets are bundled and compilePlanToBulkGraph maps DAG + locks', async () => {
  const bundle = computeBundleFingerprint();
  assert.ok(bundle.files.includes('plugin/dscr-plugin.json'));
  assert.ok(bundle.files.includes('plugin/index.html'));
  assert.ok(bundle.files.includes('plugin/app.js'));
  assert.ok(bundle.files.includes('plugin/project-tree.js'));

  const tmp = makeTempDir();
  fs.mkdirSync(path.join(tmp, '.git'));
  fs.writeFileSync(
    path.join(tmp, 'package.json'),
    JSON.stringify({ name: 'root-pkg', scripts: { build: 'echo root-build' } })
  );
  const ws = await discoverWorkspace(tmp, { recurse: true, includeGitStatus: false });
  const distPlan = createPlan(ws, ['distribute'], {});
  // Verify distribute emits an OS command (no in-process fn)
  assert.equal(distPlan.length, 1);
  assert.equal(typeof distPlan[0].steps[0].fn, 'undefined');
  assert.ok(distPlan[0].steps[0].cmd);
  assert.ok(distPlan[0].steps[0].args.includes('_internal'));

  const buildPlan = createPlan(ws, ['build'], {});
  const bulk = compilePlanToBulkGraph(buildPlan, {
    graphId: 'cbuild_unit_test',
    workspace: tmp,
    dryRun: true,
  });
  assert.equal(bulk.graph_id, 'cbuild_unit_test');
  assert.equal(bulk.nodes.length, 1);
  assert.ok(bulk.nodes[0].operation.locks.includes('pool:cpu'));
  assert.ok(bulk.nodes[0].operation.intent.tags.includes('cbuild'));

  fs.rmSync(tmp, { recursive: true, force: true });
});

test('matchesFilter supports exact =target tokens alongside substring and glob', () => {
  assert.equal(matchesFilter('Tools', ['=Tools']), true);
  assert.equal(matchesFilter('Tools/tools/Rotor', ['=Tools']), false);
  assert.equal(matchesFilter('other-tools', ['=Tools']), false);
  assert.equal(matchesFilter('Tools/tools/Rotor', ['Tools/*']), true);
  assert.equal(matchesFilter('other/Tools/x', ['Tools/*']), false);
  assert.equal(matchesFilter('Tools/tools/Rotor', ['rotor']), true);
});

test('project tree defaults to all checked, unchecking parent disables children, and computes exact skip filters', async () => {
  const fixture = {
    repos: [
      { id: '.', git: { dirty: false } },
      { id: 'Tools', git: { dirty: true } },
      { id: 'Tools/tools/Rotor', git: { dirty: false } },
      { id: 'Games', git: { dirty: false } },
    ],
    modules: [
      { id: '.', name: 'root', parentModuleId: null, repoId: '.', ecosystems: ['node'] },
      { id: 'Tools', name: 'tools', parentModuleId: '.', repoId: 'Tools', ecosystems: ['node'] },
      { id: 'Tools/tools/Rotor', name: 'rotor', parentModuleId: 'Tools', repoId: 'Tools/tools/Rotor', ecosystems: ['node'] },
      { id: 'Tools/tools/Rotor/e2e', name: 'rotor-e2e', parentModuleId: 'Tools/tools/Rotor', repoId: 'Tools/tools/Rotor', ecosystems: ['e2e-demo'] },
      { id: 'Games', name: 'games', parentModuleId: '.', repoId: 'Games', ecosystems: ['node'] },
      { id: 'Games/server', name: 'games-server', parentModuleId: 'Games', repoId: 'Games', ecosystems: ['rust'] },
    ],
  };

  const tree = buildProjectTree(fixture);
  const sel = createProjectSelection(tree);

  // Defaults to all checked, depth-0 expanded
  assert.equal(tree.roots.length, 1);
  assert.equal(tree.roots[0].id, '.');
  assert.equal(sel.expanded.has('.'), true);
  assert.equal(sel.expanded.has('Tools'), false);
  assert.deepEqual(getSelectionSummary(tree, sel), {
    total: 6,
    selected: 6,
    excluded: 0,
    allSelected: true,
    noneSelected: false,
  });
  assert.deepEqual(computeTreeSkipFilters(tree, sel), { noneSelected: false, skipFilters: [] });

  // Unchecking a child individually disables its own descendants
  assert.equal(setNodeChecked(tree, sel, 'Tools/tools/Rotor', false), true);
  assert.equal(isNodeDisabled(tree, sel, 'Tools/tools/Rotor'), false);
  assert.equal(isNodeEffectivelySelected(tree, sel, 'Tools/tools/Rotor'), false);
  assert.equal(isNodeDisabled(tree, sel, 'Tools/tools/Rotor/e2e'), true);
  assert.equal(isNodeEffectivelySelected(tree, sel, 'Tools/tools/Rotor/e2e'), false);
  // Toggling a disabled child is ignored
  assert.equal(setNodeChecked(tree, sel, 'Tools/tools/Rotor/e2e', false), false);

  // Unchecking parent `Tools` disables all its descendants
  assert.equal(setNodeChecked(tree, sel, 'Tools', false), true);
  assert.equal(isNodeDisabled(tree, sel, 'Tools/tools/Rotor'), true);
  assert.equal(isNodeDisabled(tree, sel, 'Tools/tools/Rotor/e2e'), true);
  assert.deepEqual(getSubtreeCounts(tree, sel, 'Tools'), { total: 2, selected: 0 });
  assert.deepEqual(computeTreeSkipFilters(tree, sel), {
    noneSelected: false,
    skipFilters: ['=Tools', 'Tools/*'],
  });

  // Re-checking `Tools` re-enables `Rotor`, which remains unchecked and keeps `Rotor/e2e` disabled
  assert.equal(setNodeChecked(tree, sel, 'Tools', true), true);
  assert.equal(isNodeDisabled(tree, sel, 'Tools/tools/Rotor'), false);
  assert.equal(isNodeEffectivelySelected(tree, sel, 'Tools/tools/Rotor'), false);
  assert.equal(isNodeDisabled(tree, sel, 'Tools/tools/Rotor/e2e'), true);
  assert.deepEqual(computeTreeSkipFilters(tree, sel), {
    noneSelected: false,
    skipFilters: ['=Tools/tools/Rotor', 'Tools/tools/Rotor/*'],
  });

  // Unchecking root disables everything -> noneSelected
  assert.equal(setNodeChecked(tree, sel, '.', false), true);
  assert.equal(isNodeDisabled(tree, sel, 'Games'), true);
  assert.equal(isNodeDisabled(tree, sel, 'Games/server'), true);
  assert.deepEqual(computeTreeSkipFilters(tree, sel), { noneSelected: true, skipFilters: [] });

  // selectOnlySubtree selects ancestor chain + target + descendants
  selectOnlySubtree(tree, sel, 'Games');
  assert.equal(isNodeEffectivelySelected(tree, sel, '.'), true);
  assert.equal(isNodeEffectivelySelected(tree, sel, 'Games'), true);
  assert.equal(isNodeEffectivelySelected(tree, sel, 'Games/server'), true);
  assert.equal(isNodeEffectivelySelected(tree, sel, 'Tools'), false);
  assert.equal(isNodeDisabled(tree, sel, 'Tools/tools/Rotor'), true);

  // Search query includes matching nodes and their ancestors
  const visible = computeVisibleIdsForQuery(tree, 'rust');
  assert.deepEqual([...visible].sort(), ['.', 'Games', 'Games/server']);

  // Select all / deselect all
  deselectAllNodes(tree, sel);
  assert.equal(getSelectionSummary(tree, sel).noneSelected, true);
  selectAllNodes(tree, sel);
  assert.equal(getSelectionSummary(tree, sel).allSelected, true);

  // Integration with discoverWorkspace + createPlan: unchecking Games excludes Games/* from plan
  const ws = await discoverWorkspace(UBERREPO_ROOT, { recurse: true, includeGitStatus: false });
  const wsTree = buildProjectTree(serializeWorkspace(ws));
  const wsSel = createProjectSelection(wsTree);
  setNodeChecked(wsTree, wsSel, 'Games', false);
  const { noneSelected, skipFilters } = computeTreeSkipFilters(wsTree, wsSel);
  assert.equal(noneSelected, false);
  assert.ok(skipFilters.includes('=Games'));
  assert.ok(skipFilters.includes('Games/*'));

  const plan = createPlan(ws, ['build'], { skip: skipFilters });
  assert.ok(plan.length > 0, 'non-Games build tasks remain');
  assert.equal(
    plan.some((t) => t.targetId === 'Games' || t.targetId.startsWith('Games/')),
    false,
    'Games and all child projects must be excluded from plan'
  );
  assert.ok(
    plan.some((t) => t.targetId === 'Tools' || t.targetId.startsWith('Tools/')),
    'Tools projects remain in plan'
  );
});
