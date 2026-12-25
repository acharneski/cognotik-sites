/**
 * Per-directory config loader for `cognotik-build.config.mjs`.
 */

import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileExists } from './utils.mjs';

export const CONFIG_FILENAME = 'cognotik-build.config.mjs';

export async function loadDirConfig(dirPath) {
  const cfgPath = path.join(dirPath, CONFIG_FILENAME);
  if (!fileExists(cfgPath)) return null;
  try {
    const url = `${pathToFileURL(cfgPath).href}?t=${Date.now()}`;
    const mod = await import(url);
    return {
      path: cfgPath,
      data: mod.default ?? mod,
    };
  } catch (err) {
    throw new Error(`Failed to load ${cfgPath}: ${err.message}`);
  }
}

export function normalizeStep(step) {
  if (typeof step === 'string') {
    return { label: step, shell: step };
  }
  if (step && typeof step === 'object') {
    return {
      label: step.label || step.shell || [step.cmd, ...(step.args || [])].join(' '),
      cmd: step.cmd,
      args: step.args || [],
      shell: step.shell,
      cwd: step.cwd,
      env: step.env,
      timeoutMs: step.timeoutMs,
      ignoreFailure: Boolean(step.ignoreFailure),
    };
  }
  throw new Error(`Invalid command step: ${JSON.stringify(step)}`);
}
