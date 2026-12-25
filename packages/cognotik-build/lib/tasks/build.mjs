/**
 * `build` task adapter:
 *   - Delegates to `cognotik-build.config.mjs` steps if present
 *   - Otherwise detects Node (`npm run build`), ThemeCAD (`theme:solve`), Rust (`cargo build --release`),
 *     or `e2e-demo-kit` TypeScript compilation.
 */

import { normalizeStep } from '../config.mjs';

export function resolveBuildTask(mod, options = {}) {
  const custom = mod.config?.tasks?.build;
  if (custom?.disabled) {
    return { noopReason: custom.reason || 'disabled in config', steps: [], locks: ['pool:cpu'] };
  }
  if (custom?.steps?.length) {
    return {
      steps: custom.steps.map(normalizeStep),
      locks: custom.locks || [mod.markers.hasCargo ? 'pool:cargo' : 'pool:cpu', `mutex:repo:${mod.repoId}`],
      mutatesFiles: true,
      networked: false,
    };
  }

  // Root uberrepo: ring parity / sync check (children already built bottom-up)
  if (mod.id === '.' && mod.markers.pkg?.scripts?.['sync-ring']) {
    if (options.syncRing) {
      return {
        steps: [{ label: 'npm run sync-ring', cmd: 'npm', args: ['run', 'sync-ring'] }],
        locks: ['mutex:global'],
        mutatesFiles: true,
        networked: false,
      };
    }
    return {
      noopReason: 'uberrepo root aggregates child hub builds (pass --sync-ring to sync web-ring assets)',
      steps: [],
      locks: ['pool:cpu'],
    };
  }

  // e2e dirs are run by `demo`, not `build` (unless they explicitly define a build script)
  if (mod.markers.isE2eDir && !mod.markers.pkg?.scripts?.build) {
    return {
      noopReason: 'e2e demo directory (use `cbuild demo`)',
      steps: [],
      locks: ['pool:cpu'],
    };
  }

  const steps = [];
  const locks = new Set([`mutex:repo:${mod.repoId}`]);

  const scripts = mod.markers.pkg?.scripts || {};
  if (scripts['theme:solve']) {
    steps.push({ label: 'npm run theme:solve', cmd: 'npm', args: ['run', 'theme:solve'] });
    locks.add('pool:cpu');
  }
  if (scripts['demo-kit:build']) {
    steps.push({ label: 'npm run demo-kit:build', cmd: 'npm', args: ['run', 'demo-kit:build'] });
    locks.add('pool:cpu');
  }
  if (scripts.build) {
    steps.push({ label: 'npm run build', cmd: 'npm', args: ['run', 'build'] });
    locks.add('pool:cpu');
  }
  if (mod.markers.hasCargo) {
    steps.push({ label: 'cargo build --release', cmd: 'cargo', args: ['build', '--release'] });
    locks.add('pool:cargo');
  }

  if (steps.length === 0) {
    return {
      noopReason: 'no build step detected',
      steps: [],
      locks: ['pool:cpu'],
    };
  }

  if (!locks.has('pool:cargo')) locks.add('pool:cpu');

  return {
    steps,
    locks: [...locks],
    mutatesFiles: true,
    networked: false,
  };
}
