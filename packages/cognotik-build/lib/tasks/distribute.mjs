/**
 * `distribute` task adapter:
 *   - Copies the self-contained zero-dependency `@cognotik/build` library into
 *     `.cognotik-build/` in every target repository (with a `version.json` SHA-256 manifest)
 *     so every repo can independently run `node .cognotik-build/bin/cbuild.mjs <task>`.
 *   - Supports `--check` mode for drift auditing without mutating files.
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { fileExists, readJsonSafe } from '../utils.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PACKAGE_ROOT = path.resolve(__dirname, '..', '..');

function collectPackageFiles(baseDir, rel = '', out = []) {
  const dir = path.join(baseDir, rel);
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (ent.name === 'node_modules' || ent.name === 'test' || ent.name === '.git') continue;
    const childRel = rel ? `${rel}/${ent.name}` : ent.name;
    if (ent.isDirectory()) {
      collectPackageFiles(baseDir, childRel, out);
    } else if (ent.isFile()) {
      out.push(childRel);
    }
  }
  return out;
}

export function computeBundleFingerprint() {
  const pkg = readJsonSafe(path.join(PACKAGE_ROOT, 'package.json')) || { version: '1.0.0' };
  const files = collectPackageFiles(PACKAGE_ROOT);
  const hash = crypto.createHash('sha256');
  for (const rel of files) {
    hash.update(rel + '\0');
    hash.update(fs.readFileSync(path.join(PACKAGE_ROOT, rel)));
    hash.update('\0');
  }
  return {
    version: pkg.version,
    sha256: hash.digest('hex').slice(0, 16),
    fileCount: files.length,
    files,
  };
}

const CBUILD_SHIM = `#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "\${BASH_SOURCE[0]}")" && pwd)"
if [[ -f "$ROOT/packages/cognotik-build/bin/cbuild.mjs" ]]; then
  exec node "$ROOT/packages/cognotik-build/bin/cbuild.mjs" "$@"
elif [[ -f "$ROOT/.cognotik-build/bin/cbuild.mjs" ]]; then
  exec node "$ROOT/.cognotik-build/bin/cbuild.mjs" "$@"
else
  exec npm --prefix "$ROOT" run cbuild -- "$@"
fi
`;

export function syncDistributeTarget(targetAbsPath, options = {}) {
  const checkOnly = Boolean(options.checkOnly || options.check);
  const force = Boolean(options.force);
  const log = options.log || ((m) => console.log(m));
  const errLog = options.errLog || ((m) => console.error(m));
  const repoLabel = options.repoId || path.basename(targetAbsPath);
  const bundle = computeBundleFingerprint();
  const targetDir = path.join(targetAbsPath, '.cognotik-build');
  const versionPath = path.join(targetDir, 'version.json');
  const existing = readJsonSafe(versionPath);

  if (checkOnly) {
    if (!existing) {
      errLog(`[distribute] MISSING .cognotik-build/version.json in ${repoLabel}`);
      return { ok: false, code: 1 };
    }
    if (existing.sha256 !== bundle.sha256) {
      errLog(
        `[distribute] DRIFT in ${repoLabel}: found ${existing.version}@${existing.sha256}, expected ${bundle.version}@${bundle.sha256}`
      );
      return { ok: false, code: 1 };
    }
    log(`[distribute] OK ${repoLabel} (${existing.version}@${existing.sha256})`);
    return { ok: true, code: 0 };
  }

  if (existing && existing.sha256 === bundle.sha256 && !force) {
    log(`[distribute] Up to date: ${repoLabel} (${bundle.version}@${bundle.sha256})`);
    return { ok: true, code: 0 };
  }

  if (fileExists(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true });
  }
  for (const rel of bundle.files) {
    const src = path.join(PACKAGE_ROOT, rel);
    const dst = path.join(targetDir, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    if (rel.endsWith('cbuild.mjs')) {
      fs.chmodSync(dst, 0o755);
    }
  }
  const manifest = {
    name: '@cognotik/build',
    version: bundle.version,
    sha256: bundle.sha256,
    fileCount: bundle.fileCount,
    distributedAt: new Date().toISOString(),
  };
  fs.writeFileSync(versionPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8');
  const shimPath = path.join(targetAbsPath, 'cbuild');
  fs.writeFileSync(shimPath, CBUILD_SHIM, 'utf8');
  fs.chmodSync(shimPath, 0o755);
  log(`[distribute] Synced ${bundle.fileCount} files + ./cbuild shim to ${repoLabel}/.cognotik-build (${bundle.version}@${bundle.sha256})`);
  return { ok: true, code: 0 };
}

export function buildDistributeTasks(ws, selectedRepos, options = {}) {
  const checkOnly = Boolean(options.check);
  const bundle = computeBundleFingerprint();
  const cbuildBin = path.join(PACKAGE_ROOT, 'bin', 'cbuild.mjs');
  const tasks = [];

  for (const repo of selectedRepos) {
    // Root uberrepo owns canonical packages/cognotik-build; only distribute to child repos
    // unless explicitly targeted
    if (repo.id === '.' && selectedRepos.length > 1) continue;

    const id = `${repo.id}:distribute`;
    if (!repo.initialized) {
      tasks.push({
        id,
        task: 'distribute',
        scope: 'repo',
        targetId: repo.id,
        repoId: repo.id,
        cwd: repo.absPath,
        ecosystems: ['cognotik-build'],
        steps: [],
        dependsOn: [],
        locks: ['pool:cpu', `mutex:repo:${repo.id}`],
        mutatesFiles: !checkOnly,
        networked: false,
        noopReason: 'uninitialized submodule',
      });
      continue;
    }

    const args = [cbuildBin, '_internal', 'distribute-sync', '--target', repo.absPath, '--repo-id', repo.id];
    if (checkOnly) args.push('--check');
    if (options.force) args.push('--force');

    tasks.push({
      id,
      task: 'distribute',
      scope: 'repo',
      targetId: repo.id,
      repoId: repo.id,
      cwd: repo.absPath,
      ecosystems: ['cognotik-build'],
      steps: [
        {
          label: checkOnly
            ? `check .cognotik-build (${bundle.version}@${bundle.sha256})`
            : `sync .cognotik-build (${bundle.version}@${bundle.sha256})`,
          cmd: process.execPath,
          args,
        },
      ],
      dependsOn: [],
      locks: ['pool:cpu', `mutex:repo:${repo.id}`],
      mutatesFiles: !checkOnly,
      networked: false,
    });
  }

  return tasks;
}
