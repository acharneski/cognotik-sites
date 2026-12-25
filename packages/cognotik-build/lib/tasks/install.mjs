/**
 * `install` task adapter:
 *   - Node/JS modules: `npm ci` (if package-lock.json exists) or `npm install`
 *   - Rust CLI tools with `install.sh`: `./install.sh` (or `cargo build --release` with --no-global-install)
 *   - Rust-only crates without `install.sh`: `cargo fetch`
 */

import path from 'node:path';
import { fileExists } from '../utils.mjs';
import { normalizeStep } from '../config.mjs';

export function resolveInstallTask(mod, options = {}) {
  const custom = mod.config?.tasks?.install;
  if (custom?.disabled) {
    return { noopReason: custom.reason || 'disabled in config', steps: [], locks: ['pool:pkg-install'] };
  }
  if (custom?.steps?.length) {
    return {
      steps: custom.steps.map(normalizeStep),
      locks: custom.locks || ['pool:pkg-install', `mutex:repo:${mod.repoId}`],
      mutatesFiles: false,
      networked: true,
    };
  }

  const steps = [];
  const locks = new Set([`mutex:repo:${mod.repoId}`]);

  if (mod.markers.pkg) {
    const hasDeps =
      Object.keys(mod.markers.pkg.dependencies || {}).length > 0 ||
      Object.keys(mod.markers.pkg.devDependencies || {}).length > 0;
    if (hasDeps) {
      const hasLock = fileExists(path.join(mod.absPath, 'package-lock.json'));
      const nodeModulesExists = fileExists(path.join(mod.absPath, 'node_modules'));
      if (options.forceInstall || !nodeModulesExists) {
        steps.push(
          hasLock
            ? { label: 'npm ci', cmd: 'npm', args: ['ci'] }
            : { label: 'npm install', cmd: 'npm', args: ['install'] }
        );
        locks.add('pool:pkg-install');
      }
    }
  }

  if (mod.markers.hasInstallSh) {
    if (options.noGlobalInstall && mod.markers.hasCargo) {
      steps.push({ label: 'cargo build --release', cmd: 'cargo', args: ['build', '--release'] });
    } else {
      steps.push({ label: 'bash ./install.sh', cmd: 'bash', args: ['./install.sh'] });
    }
    locks.add('pool:cargo');
  } else if (mod.markers.hasCargo) {
    steps.push({ label: 'cargo fetch', cmd: 'cargo', args: ['fetch'] });
    locks.add('pool:cargo');
  }

  if (steps.length === 0) {
    return {
      noopReason: mod.markers.pkg ? 'dependencies already installed or none declared' : 'no installable toolchain',
      steps: [],
      locks: ['pool:pkg-install'],
    };
  }

  if (!locks.has('pool:cargo') && !locks.has('pool:pkg-install')) {
    locks.add('pool:pkg-install');
  }

  return {
    steps,
    locks: [...locks],
    mutatesFiles: false,
    networked: true,
  };
}
