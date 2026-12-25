/**
 * Execution Planner:
 *   Expands requested tasks + workspace discovery + filters (--only, --skip, --changed)
 *   into a complete topological Task DAG with cross-task and bottom-up dependencies.
 */

import { matchesFilter } from './utils.mjs';
import { resolveInstallTask } from './tasks/install.mjs';
import { resolveBuildTask } from './tasks/build.mjs';
import { resolveFixupTask } from './tasks/fixup.mjs';
import { resolveValidateTask } from './tasks/validate.mjs';
import { resolveDeployTask } from './tasks/deploy.mjs';
import { buildDemoTasks } from './tasks/demo.mjs';
import { buildCommitTasks } from './tasks/commit.mjs';
import { buildCrawlTask } from './tasks/crawl.mjs';
import { buildDistributeTasks } from './tasks/distribute.mjs';

export const VALID_TASKS = [
  'install',
  'fixup',
  'build',
  'validate',
  'deploy',
  'demo',
  'commit',
  'crawl',
  'distribute',
];

const MODULE_RESOLVERS = {
  install: resolveInstallTask,
  build: resolveBuildTask,
  fixup: resolveFixupTask,
  validate: resolveValidateTask,
  deploy: resolveDeployTask,
};

function filterModules(ws, options = {}) {
  let mods = [...ws.modules.values()];

  if (options.changed) {
    const dirtyRepos = new Set();
    for (const r of ws.repos.values()) {
      if (r.git?.dirty || (r.git?.ahead || 0) > 0) {
        dirtyRepos.add(r.id);
        // Also mark ancestor repos dirty so parent hubs rebuild
        let p = r.parentRepoId;
        while (p && ws.repos.has(p)) {
          dirtyRepos.add(p);
          p = ws.repos.get(p).parentRepoId;
        }
      }
    }
    mods = mods.filter((m) => dirtyRepos.has(m.repoId));
  }

  if (options.only?.length) {
    mods = mods.filter((m) => matchesFilter(m.id, options.only) || matchesFilter(m.name, options.only));
  }
  if (options.skip?.length) {
    mods = mods.filter((m) => !matchesFilter(m.id, options.skip) && !matchesFilter(m.name, options.skip));
  }

  // Sort deepest-first then lexicographically
  mods.sort((a, b) => b.depth - a.depth || a.id.localeCompare(b.id));
  return mods;
}

function filterRepos(ws, options = {}) {
  let repos = [...ws.repos.values()];

  if (options.only?.length) {
    repos = repos.filter((r) => matchesFilter(r.id, options.only));
  }
  if (options.skip?.length) {
    repos = repos.filter((r) => !matchesFilter(r.id, options.skip));
  }

  repos.sort((a, b) => b.depth - a.depth || a.id.localeCompare(b.id));
  return repos;
}

export function createPlan(ws, requestedTasks, options = {}) {
  const tasks = [];
  const taskMap = new Map();
  const selectedModules = filterModules(ws, options);
  const selectedModuleIds = new Set(selectedModules.map((m) => m.id));
  const selectedRepos = filterRepos(ws, options);

  const addTask = (t) => {
    tasks.push(t);
    taskMap.set(t.id, t);
  };

  const taskSet = new Set(requestedTasks);

  for (const taskName of requestedTasks) {
    if (!VALID_TASKS.includes(taskName)) {
      throw new Error(`Unknown task "${taskName}". Valid tasks: ${VALID_TASKS.join(', ')}`);
    }

    if (MODULE_RESOLVERS[taskName]) {
      const resolver = MODULE_RESOLVERS[taskName];
      for (const mod of selectedModules) {
        // e2e demo directories belong to `demo` (and `install`), never `build`/`fixup`/`validate`/`deploy`
        if (mod.role === 'demo' && taskName !== 'install') continue;
        const spec = resolver(mod, options);
        const id = `${mod.id}:${taskName}`;
        const dependsOn = [];

        // Bottom-up module ordering for build, fixup, deploy
        if (taskName === 'build' || taskName === 'deploy') {
          for (const childId of mod.childModuleIds) {
            if (selectedModuleIds.has(childId)) {
              dependsOn.push(`${childId}:${taskName}`);
            }
          }
        } else if (taskName === 'fixup') {
          // If root runs sync-ring, hubs should run after root sync-ring
          if (mod.id !== '.' && selectedModuleIds.has('.')) {
            dependsOn.push('.:fixup');
          }
        }

        addTask({
          id,
          task: taskName,
          scope: 'module',
          targetId: mod.id,
          repoId: mod.repoId,
          cwd: mod.absPath,
          ecosystems: mod.ecosystems,
          steps: spec.steps || [],
          dependsOn,
          locks: spec.locks || ['pool:cpu'],
          mutatesFiles: Boolean(spec.mutatesFiles),
          networked: Boolean(spec.networked),
          noopReason: spec.noopReason || null,
        });
      }
    } else if (taskName === 'demo') {
      for (const t of buildDemoTasks(ws, selectedModules, options)) {
        addTask(t);
      }
    } else if (taskName === 'commit') {
      for (const t of buildCommitTasks(ws, selectedRepos, options)) {
        addTask(t);
      }
    } else if (taskName === 'crawl') {
      addTask(buildCrawlTask(ws, options));
    } else if (taskName === 'distribute') {
      for (const t of buildDistributeTasks(ws, selectedRepos, options)) {
        addTask(t);
      }
    }
  }

  // Wire cross-task pipeline edges when multiple tasks are chained
  // e.g. install -> fixup -> build -> validate -> deploy -> crawl
  const chainOrder = ['install', 'fixup', 'build', 'validate', 'deploy'];
  for (let i = 1; i < chainOrder.length; i++) {
    const cur = chainOrder[i];
    if (!taskSet.has(cur)) continue;
    for (let j = i - 1; j >= 0; j--) {
      const prev = chainOrder[j];
      if (!taskSet.has(prev)) continue;
      for (const t of tasks) {
        if (t.task !== cur) continue;
        const prevId = `${t.targetId}:${prev}`;
        if (taskMap.has(prevId) && !t.dependsOn.includes(prevId)) {
          t.dependsOn.push(prevId);
        }
      }
      break;
    }
  }

  // If `crawl` is chained with `deploy`, wait for all deploy tasks to complete
  if (taskSet.has('crawl') && taskSet.has('deploy')) {
    const crawlTask = taskMap.get('global:crawl');
    if (crawlTask) {
      for (const t of tasks) {
        if (t.task === 'deploy' && !t.noopReason) {
          crawlTask.dependsOn.push(t.id);
        }
      }
    }
  }

  // If `commit` is chained with mutating tasks (`fixup`, `build`, `distribute`), wait for them in the same repo
  if (taskSet.has('commit')) {
    for (const t of tasks) {
      if (t.task !== 'commit') continue;
      for (const other of tasks) {
        if (other.repoId === t.repoId && ['fixup', 'build', 'distribute'].includes(other.task)) {
          if (!t.dependsOn.includes(other.id)) t.dependsOn.push(other.id);
        }
      }
    }
  }

  // Prune any dangling dependsOn references
  for (const t of tasks) {
    t.dependsOn = [...new Set(t.dependsOn.filter((d) => taskMap.has(d) && d !== t.id))];
  }

  // Omit no-op tasks by default (transitively preserving dependencies across omitted nodes)
  if (!options.includeNoops) {
    const activeIds = new Set(tasks.filter((t) => !t.noopReason).map((t) => t.id));
    const resolveActiveDeps = (depId, visited = new Set()) => {
      if (visited.has(depId)) return [];
      visited.add(depId);
      if (activeIds.has(depId)) return [depId];
      const node = taskMap.get(depId);
      if (!node) return [];
      const out = [];
      for (const sub of node.dependsOn || []) {
        out.push(...resolveActiveDeps(sub, visited));
      }
      return out;
    };

    const filtered = [];
    for (const t of tasks) {
      if (t.noopReason) continue;
      const rewired = [];
      for (const d of t.dependsOn) {
        rewired.push(...resolveActiveDeps(d));
      }
      t.dependsOn = [...new Set(rewired.filter((d) => d !== t.id))];
      filtered.push(t);
    }
    return filtered;
  }

  return tasks;
}
