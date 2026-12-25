/**
 * `demo` task adapter (`build demo videos`):
 *   - Discovers `e2e/package.json` with `demo:series` -> runs `npm run demo:series`
 *   - Discovers sibling `demo/main-video/render.sh` -> runs `bash demo/main-video/render.sh`
 *     AFTER its sibling `e2e` task completes.
 *   - Uses `pool:browser` (which also allocates a unique ephemeral port via COGNOTIK_DEMO_PORT).
 */

import path from 'node:path';
import { fileExists } from '../utils.mjs';

export function buildDemoTasks(ws, selectedModules, options = {}) {
  const tasks = [];
  const e2eTaskByParentDir = new Map();

  // Pass 1: e2e demo:series tasks
  if (!options.mainVideoOnly) {
    for (const mod of selectedModules) {
      if (!mod.markers.isE2eDir || !mod.markers.hasDemoSeries) continue;
      const parentDir = path.dirname(mod.absPath);
      const id = `${mod.id}:demo`;
      const steps = [];
      if (!fileExists(path.join(mod.absPath, 'node_modules'))) {
        steps.push({ label: 'npm install', cmd: 'npm', args: ['install'] });
      }
      steps.push({ label: 'npm run demo:series', cmd: 'npm', args: ['run', 'demo:series'] });
      tasks.push({
        id,
        task: 'demo',
        scope: 'module',
        targetId: mod.id,
        repoId: mod.repoId,
        cwd: mod.absPath,
        ecosystems: mod.ecosystems,
        steps,
        dependsOn: [],
        locks: ['pool:browser', `mutex:repo:${mod.repoId}`],
        mutatesFiles: true,
        networked: true,
      });
      e2eTaskByParentDir.set(parentDir, id);
    }
  }

  // Pass 2: HyperFrames demo/main-video/render.sh tasks
  if (!options.skipMainVideo) {
    for (const mod of selectedModules) {
      if (!mod.markers.hasRenderSh) continue;
      const renderScript = path.join(mod.absPath, 'demo', 'main-video', 'render.sh');
      if (!fileExists(renderScript)) continue;
      const id = `${mod.id}:demo:main-video`;
      const siblingE2eId = e2eTaskByParentDir.get(mod.absPath);
      tasks.push({
        id,
        task: 'demo',
        scope: 'module',
        targetId: mod.id,
        repoId: mod.repoId,
        cwd: path.join(mod.absPath, 'demo', 'main-video'),
        ecosystems: ['hyperframes'],
        steps: [{ label: 'bash ./render.sh', cmd: 'bash', args: ['./render.sh'] }],
        dependsOn: siblingE2eId ? [siblingE2eId] : [],
        locks: ['pool:browser', `mutex:repo:${mod.repoId}`],
        mutatesFiles: true,
        networked: false,
      });
    }
  }

  return tasks;
}
