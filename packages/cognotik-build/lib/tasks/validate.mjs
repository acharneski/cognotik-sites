/**
 * `validate` task adapter:
 *   - Strict non-mutating build/lint/typecheck/test verification.
 *   - Read-only; highly parallelizable across all modules.
 */

import { normalizeStep } from '../config.mjs';

export function resolveValidateTask(mod) {
  const custom = mod.config?.tasks?.validate;
  if (custom?.disabled) {
    return { noopReason: custom.reason || 'disabled in config', steps: [], locks: ['pool:cpu'] };
  }
  if (custom?.steps?.length) {
    return {
      steps: custom.steps.map(normalizeStep),
      locks: custom.locks || [mod.markers.hasCargo ? 'pool:cargo' : 'pool:cpu'],
      mutatesFiles: false,
      networked: false,
    };
  }

  if (mod.id === '.' && mod.markers.pkg?.scripts?.validate) {
    return {
      steps: [{ label: 'npm run validate', cmd: 'npm', args: ['run', 'validate'] }],
      locks: ['pool:cpu'],
      mutatesFiles: false,
      networked: false,
    };
  }

  if (mod.markers.isE2eDir) {
    return {
      noopReason: 'e2e directory validated via `cbuild demo`',
      steps: [],
      locks: ['pool:cpu'],
    };
  }

  const steps = [];
  const locks = new Set();
  const scripts = mod.markers.pkg?.scripts || {};

  if (scripts.validate) {
    steps.push({ label: 'npm run validate', cmd: 'npm', args: ['run', 'validate'] });
    locks.add('pool:cpu');
  } else {
    if (scripts.typecheck) {
      steps.push({ label: 'npm run typecheck', cmd: 'npm', args: ['run', 'typecheck'] });
      locks.add('pool:cpu');
    }
    if (scripts['lint:all']) {
      steps.push({ label: 'npm run lint:all', cmd: 'npm', args: ['run', 'lint:all'] });
      locks.add('pool:cpu');
    } else if (scripts.lint) {
      steps.push({ label: 'npm run lint', cmd: 'npm', args: ['run', 'lint'] });
      locks.add('pool:cpu');
    }
    if (scripts['format:check']) {
      steps.push({ label: 'npm run format:check', cmd: 'npm', args: ['run', 'format:check'] });
      locks.add('pool:cpu');
    }
    if (scripts['test:coverage']) {
      steps.push({ label: 'npm run test:coverage', cmd: 'npm', args: ['run', 'test:coverage'] });
      locks.add('pool:cpu');
    } else if (scripts.test && !scripts.test.includes('no test specified')) {
      steps.push({ label: 'npm test', cmd: 'npm', args: ['test'] });
      locks.add('pool:cpu');
    }
  }

  if (mod.markers.hasCargo) {
    steps.push({ label: 'cargo fmt --check', cmd: 'cargo', args: ['fmt', '--check'] });
    steps.push({ label: 'cargo test', cmd: 'cargo', args: ['test'] });
    locks.add('pool:cargo');
  }

  if (steps.length === 0 && mod.markers.hasValidateSh && mod.id !== '.') {
    steps.push({ label: './validate.sh --no-recurse', cmd: 'bash', args: ['./validate.sh', '--no-recurse'] });
    locks.add('pool:cpu');
  }

  if (steps.length === 0) {
    return {
      noopReason: 'no validation checks configured',
      steps: [],
      locks: ['pool:cpu'],
    };
  }

  if (!locks.has('pool:cargo')) locks.add('pool:cpu');

  return {
    steps,
    locks: [...locks],
    mutatesFiles: false,
    networked: false,
  };
}
