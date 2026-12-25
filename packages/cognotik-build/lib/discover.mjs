/**
 * Dual-graph workspace discovery:
 *   1. RepoTree   — Git repositories (root + recursive .gitmodules)
 *   2. ModuleGraph — Buildable modules (package.json, Cargo.toml, install.sh,
 *                    e2e/package.json, demo/main-video/render.sh, s3-sync, config)
 *
 * Explicitly decouples repositories from build modules because they are not 1:1.
 */

import fs from 'node:fs';
import path from 'node:path';
import {
  fileExists,
  getGitInfo,
  isExecutable,
  readJsonSafe,
  toPosixRel,
} from './utils.mjs';
import { loadDirConfig } from './config.mjs';

const PRUNE_DIRS = new Set([
  '.git',
  'node_modules',
  'target',
  'dist',
  'dist-server',
  'dist-site',
  'build',
  'logs',
  'reports',
  '.vite',
  '.next',
  '.turbo',
  '.cache',
  '.cognotik-build',
  'coverage',
  'playwright-report',
  'test-results',
  'snapshots',
  'companion',
  '.terraform',
  '.tts-cache',
]);

function parseGitmodules(repoPath) {
  const gmPath = path.join(repoPath, '.gitmodules');
  if (!fileExists(gmPath)) return [];
  const text = fs.readFileSync(gmPath, 'utf8');
  const paths = [];
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^\s*path\s*=\s*(.+?)\s*$/);
    if (m && m[1]) {
      paths.push(m[1].trim());
    }
  }
  return paths;
}

function discoverReposRecursive(rootDir, repoPath, parentRepoId, depth, repos, includeGitStatus) {
  const relPath = toPosixRel(rootDir, repoPath);
  const id = relPath;
  const gitMarker = path.join(repoPath, '.git');
  const initialized = fileExists(gitMarker);

  const distVersion = readJsonSafe(path.join(repoPath, '.cognotik-build', 'version.json'));

  const node = {
    id,
    relPath,
    absPath: repoPath,
    parentRepoId,
    childRepoIds: [],
    depth,
    initialized,
    moduleIds: [],
    git: initialized && includeGitStatus ? getGitInfo(repoPath) : null,
    buildToolVersion: distVersion?.version || null,
    buildToolSha: distVersion?.sha256 || null,
  };

  repos.set(id, node);

  if (parentRepoId && repos.has(parentRepoId)) {
    repos.get(parentRepoId).childRepoIds.push(id);
  }

  if (!initialized) return;

  const submodules = parseGitmodules(repoPath);
  for (const subRel of submodules) {
    const subAbs = path.resolve(repoPath, subRel);
    if (!fileExists(subAbs)) continue;
    discoverReposRecursive(rootDir, subAbs, id, depth + 1, repos, includeGitStatus);
  }
}

function findEnclosingRepo(absPath, rootDir, repos) {
  let cur = path.resolve(absPath);
  const rootResolved = path.resolve(rootDir);
  while (true) {
    const rel = toPosixRel(rootResolved, cur);
    if (repos.has(rel)) return rel;
    const parent = path.dirname(cur);
    if (parent === cur || !cur.startsWith(rootResolved)) break;
    cur = parent;
  }
  return '.';
}

function detectMarkers(dirPath, rootDir, repos) {
  const pkgPath = path.join(dirPath, 'package.json');
  const pkg = fileExists(pkgPath) ? readJsonSafe(pkgPath) : null;
  const cargoPath = path.join(dirPath, 'Cargo.toml');
  const hasCargo = fileExists(cargoPath);
  const installSh = path.join(dirPath, 'install.sh');
  const hasInstallSh = fileExists(installSh);
  const s3Sync = path.join(dirPath, 'scripts', 's3-sync.cjs');
  const hasS3Sync = fileExists(s3Sync);
  const deploySh = path.join(dirPath, 'deploy.sh');
  const hasDeploySh = fileExists(deploySh) && isExecutable(deploySh);
  const fixupSh = path.join(dirPath, 'fixup.sh');
  const hasFixupSh = fileExists(fixupSh) && isExecutable(fixupSh);
  const validateSh = path.join(dirPath, 'validate.sh');
  const hasValidateSh = fileExists(validateSh) && isExecutable(validateSh);
  const renderSh = path.join(dirPath, 'demo', 'main-video', 'render.sh');
  const hasRenderSh = fileExists(renderSh);
  const hasThemeCad = fileExists(path.join(dirPath, 'theme.themecad.js'));
  const hasTerraform = fileExists(path.join(dirPath, 'terraform'));
  const hasCrawl = fileExists(path.join(dirPath, 'scripts', 'crawl-sites.mjs'));
  const hasConfig = fileExists(path.join(dirPath, 'cognotik-build.config.mjs'));

  const rel = toPosixRel(rootDir, dirPath);
  const isE2eDir = path.basename(dirPath) === 'e2e' && Boolean(pkg);
  const hasDemoSeries = Boolean(pkg?.scripts?.['demo:series']);
  const isRepoRoot = repos.has(rel);

  const ecosystems = [];
  if (pkg) ecosystems.push('node');
  if (hasCargo) ecosystems.push('rust');
  if (isE2eDir && hasDemoSeries) ecosystems.push('e2e-demo');
  if (hasRenderSh) ecosystems.push('hyperframes');
  if (hasS3Sync) ecosystems.push('s3-site');
  if (hasThemeCad) ecosystems.push('themecad');
  if (ecosystems.length === 0 && (hasDeploySh || hasFixupSh || hasValidateSh || isRepoRoot)) {
    ecosystems.push('static');
  }

  const isModule =
    Boolean(pkg) ||
    hasCargo ||
    hasInstallSh ||
    hasS3Sync ||
    hasRenderSh ||
    hasConfig ||
    isRepoRoot;

  return {
    isModule,
    pkg,
    hasCargo,
    hasInstallSh,
    hasS3Sync,
    hasDeploySh,
    hasFixupSh,
    hasValidateSh,
    hasRenderSh,
    hasThemeCad,
    hasTerraform,
    hasCrawl,
    hasConfig,
    isE2eDir,
    hasDemoSeries,
    isRepoRoot,
    ecosystems,
  };
}

function isCargoWorkspaceRoot(dirPath) {
  const cargoPath = path.join(dirPath, 'Cargo.toml');
  if (!fileExists(cargoPath)) return false;
  try {
    return /^\s*\[workspace\]/m.test(fs.readFileSync(cargoPath, 'utf8'));
  } catch {
    return false;
  }
}

function isJsWorkspaceRoot(dirPath, pkg) {
  if (pkg && (Array.isArray(pkg.workspaces) || (pkg.workspaces && typeof pkg.workspaces === 'object'))) {
    return true;
  }
  return fileExists(path.join(dirPath, 'pnpm-workspace.yaml'));
}

function scanDirectories(dirPath, maxDepth, depth, out) {
  if (depth > maxDepth) return;
  out.push(dirPath);
  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return;
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    if (PRUNE_DIRS.has(ent.name)) continue;
    // Skip hidden dirs except well-known ones
    if (ent.name.startsWith('.')) continue;
    scanDirectories(path.join(dirPath, ent.name), maxDepth, depth + 1, out);
  }
}

export async function discoverWorkspace(rootDir, options = {}) {
  const absRoot = path.resolve(rootDir);
  const maxDepth = options.maxDepth ?? 6;
  const includeGitStatus = options.includeGitStatus !== false;
  const recurse = options.recurse !== false;

  // 1. Discover RepoTree
  const repos = new Map();
  if (recurse) {
    discoverReposRecursive(absRoot, absRoot, null, 0, repos, includeGitStatus);
  } else {
    const initialized = fileExists(path.join(absRoot, '.git'));
    const distVersion = readJsonSafe(path.join(absRoot, '.cognotik-build', 'version.json'));
    repos.set('.', {
      id: '.',
      relPath: '.',
      absPath: absRoot,
      parentRepoId: null,
      childRepoIds: [],
      depth: 0,
      initialized,
      moduleIds: [],
      git: initialized && includeGitStatus ? getGitInfo(absRoot) : null,
      buildToolVersion: distVersion?.version || null,
      buildToolSha: distVersion?.sha256 || null,
    });
  }

  // 2. Discover directories and build ModuleGraph
  const dirs = recurse ? [] : [absRoot];
  if (recurse) {
    scanDirectories(absRoot, maxDepth, 0, dirs);
  }

  const modules = new Map();

  // Track Cargo/JS workspace roots and leaf-repo roots that already own their internal subpackages
  const owningBuildRoots = new Map(); // repoId -> Set<absPath>

  for (const dirPath of dirs) {
    const markers = detectMarkers(dirPath, absRoot, repos);
    if (!markers.isModule) continue;

    // Skip internal build tool itself
    const relPath = toPosixRel(absRoot, dirPath);
    if (relPath.startsWith('packages/cognotik-build')) continue;

    const repoId = findEnclosingRepo(dirPath, absRoot, repos);
    const repo = repos.get(repoId);
    const isRepoRoot = relPath === repoId;
    const isLeafRepo = Boolean(repo && repo.childRepoIds.length === 0);

    // Check if this directory is an internal subpackage of an owning build root in the SAME repo
    // (e.g. crates/* inside a Cargo [workspace], packages/* or apps/* inside a JS monorepo/leaf repo).
    // Always keep `e2e` demo dirs (tagged role='demo') and dirs with explicit cognotik-build.config.mjs.
    if (!isRepoRoot && !markers.isE2eDir && !markers.hasConfig) {
      const owners = owningBuildRoots.get(repoId);
      const underOwner = owners && [...owners].some((o) => dirPath.startsWith(o + path.sep));
      if (underOwner) {
        continue;
      }
      // Also skip hub-internal `packages/e2e-demo-kit` if the hub root already builds it via `demo-kit:build`
      const repoRootMod = modules.get(repoId);
      if (
        path.basename(dirPath) === 'e2e-demo-kit' &&
        repoRootMod?.markers?.pkg?.scripts?.['demo-kit:build']
      ) {
        continue;
      }
    }

    const cfg = markers.hasConfig ? await loadDirConfig(dirPath) : null;
    const role = markers.isE2eDir ? 'demo' : 'module';

    const mod = {
      id: relPath,
      relPath,
      absPath: dirPath,
      name: cfg?.data?.id || markers.pkg?.name || path.basename(dirPath),
      role,
      repoId,
      parentModuleId: null,
      childModuleIds: [],
      depth: relPath === '.' ? 0 : relPath.split('/').length,
      ecosystems: markers.ecosystems,
      markers,
      config: cfg?.data || null,
      configPath: cfg?.path || null,
    };

    modules.set(mod.id, mod);
    if (repos.has(repoId)) {
      repos.get(repoId).moduleIds.push(mod.id);
    }

    // Record workspace / leaf-repo build roots so their internal crates/packages/apps aren't double-built
    const ownsInternalSubpackages =
      isCargoWorkspaceRoot(dirPath) ||
      isJsWorkspaceRoot(dirPath, markers.pkg) ||
      (isRepoRoot && isLeafRepo && (Boolean(markers.pkg?.scripts?.build) || markers.hasCargo));

    if (ownsInternalSubpackages) {
      if (!owningBuildRoots.has(repoId)) owningBuildRoots.set(repoId, new Set());
      owningBuildRoots.get(repoId).add(dirPath);
    }
  }

  // 3. Link parentModuleId / childModuleIds by nearest ancestor module
  for (const mod of modules.values()) {
    if (mod.id === '.') continue;
    let cur = path.dirname(mod.absPath);
    while (cur.startsWith(absRoot)) {
      const parentRel = toPosixRel(absRoot, cur);
      if (parentRel !== mod.id && modules.has(parentRel)) {
        mod.parentModuleId = parentRel;
        modules.get(parentRel).childModuleIds.push(mod.id);
        break;
      }
      const next = path.dirname(cur);
      if (next === cur) break;
      cur = next;
    }
  }

  return {
    rootDir: absRoot,
    discoveredAt: new Date().toISOString(),
    repos,
    modules,
  };
}

export function serializeWorkspace(ws) {
  return {
    rootDir: ws.rootDir,
    discoveredAt: ws.discoveredAt,
    repos: [...ws.repos.values()],
    modules: [...ws.modules.values()].map((m) => ({
      id: m.id,
      relPath: m.relPath,
      name: m.name,
      repoId: m.repoId,
      parentModuleId: m.parentModuleId,
      childModuleIds: m.childModuleIds,
      depth: m.depth,
      ecosystems: m.ecosystems,
      hasConfig: Boolean(m.config),
      hasScripts: Object.keys(m.markers.pkg?.scripts || {}),
      hasCargo: m.markers.hasCargo,
      hasInstallSh: m.markers.hasInstallSh,
      hasS3Sync: m.markers.hasS3Sync,
      hasDeploySh: m.markers.hasDeploySh,
      hasRenderSh: m.markers.hasRenderSh,
      hasDemoSeries: m.markers.hasDemoSeries,
    })),
  };
}
