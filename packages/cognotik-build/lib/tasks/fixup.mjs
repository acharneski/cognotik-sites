/**
 * `fixup` task adapter:
 *   - Idempotent automated formatting & lint-fix per module.
 *   - Serializes writes within the same git repository via `mutex:repo:<repoId>`.
 */

import { normalizeStep } from '../config.mjs';

export function resolveFixupTask(mod) {
  const custom = mod.config?.tasks?.fixup;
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

  if (mod.id === '.' && mod.markers.pkg?.scripts?.['sync-ring']) {
    return {
      steps: [{ label: 'npm run sync-ring', cmd: 'npm', args: ['run', 'sync-ring'] }],
      locks: ['mutex:global'],
      mutatesFiles: true,
      networked: false,
    };
  }

  const steps = [];
  const locks = new Set([`mutex:repo:${mod.repoId}`]);
  const scripts = mod.markers.pkg?.scripts || {};

  if (scripts.fixup) {
    steps.push({ label: 'npm run fixup', cmd: 'npm', args: ['run', 'fixup'] });
    locks.add('pool:cpu');
  } else {
    if (scripts['lint:all:fix']) {
      steps.push({ label: 'npm run lint:all:fix', cmd: 'npm', args: ['run', 'lint:all:fix'] });
      locks.add('pool:cpu');
    } else if (scripts['lint:fix']) {
      steps.push({ label: 'npm run lint:fix', cmd: 'npm', args: ['run', 'lint:fix'] });
      locks.add('pool:cpu');
    }
    if (scripts.format) {
      steps.push({ label: 'npm run format', cmd: 'npm', args: ['run', 'format'] });
      locks.add('pool:cpu');
    }
  }

  if (mod.markers.hasCargo) {
    steps.push({ label: 'cargo fmt', cmd: 'cargo', args: ['fmt'] });
    locks.add('pool:cargo');
  }

  // Fallback to existing root fixup.sh (--no-recurse) if no native scripts were matched
  if (steps.length === 0 && mod.markers.hasFixupSh && mod.id !== '.') {
    steps.push({ label: './fixup.sh --no-recurse', cmd: 'bash', args: ['./fixup.sh', '--no-recurse'] });
    locks.add('pool:cpu');
  }

  if (steps.length === 0) {
    return {
      noopReason: 'no formatter/linter configured',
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
