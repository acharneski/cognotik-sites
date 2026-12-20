#!/usr/bin/env node
/**
 * scripts/audit-build-scripts.mjs
 *
 * Audits every repository in the cognotik-sites nested git submodule tree
 * against the Build, Validation, and Deployment Scripts Standard
 * (docs/build-scripts.md).
 *
 * Usage:
 *   node scripts/audit-build-scripts.mjs [options]
 *
 * Options:
 *   --output-md <path>     Markdown report path (default: reports/build-scripts-audit.md)
 *   --output-json <path>   JSON report path (default: reports/build-scripts-audit.json)
 *   --output-html <path>   HTML report path (default: reports/build-scripts-audit.html)
 *   --no-md                Skip writing Markdown report
 *   --no-json              Skip writing JSON report
 *   --no-html              Skip writing HTML report
 *   --filter <text>        Only audit repos whose path contains <text> (case-insensitive)
 *   --parents-only         Only audit parent repositories (repos with child submodules)
 *   --non-compliant-only   Show only non-compliant/partial repos in terminal output
 *   --no-root              Exclude the root uberrepo itself
 *   --strict               Exit with code 1 if any audited repo is not fully compliant
 *   -h, --help             Show this help text
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UBERREPO_ROOT = path.resolve(__dirname, '..');

const CORE_SCRIPTS = ['fixup.sh', 'validate.sh', 'deploy.sh'];

const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const c = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
  gray: USE_COLOR ? '\x1b[90m' : '',
};

function printHelp() {
  console.log(`
${c.bold}Build & Deploy Scripts Compatibility Audit${c.reset}

Audits every repository in the nested submodule tree against docs/build-scripts.md.

Usage:
  node scripts/audit-build-scripts.mjs [options]

Options:
  --output-md <path>     Markdown report path (default: reports/build-scripts-audit.md)
  --output-json <path>   JSON report path (default: reports/build-scripts-audit.json)
  --output-html <path>   HTML report path (default: reports/build-scripts-audit.html)
  --no-md                Skip writing Markdown report
  --no-json              Skip writing JSON report
  --no-html              Skip writing HTML report
  --filter <text>        Filter repos by path substring (case-insensitive)
  --parents-only         Audit only parent repositories (with child submodules)
  --non-compliant-only   Only list non-compliant/partial repos in terminal output
  --no-root              Exclude the root uberrepo entry
  --strict               Exit non-zero if any audited repo is not fully compliant
  -h, --help             Show this help
`.trim());
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    outputMd: path.join(UBERREPO_ROOT, 'reports', 'build-scripts-audit.md'),
    outputJson: path.join(UBERREPO_ROOT, 'reports', 'build-scripts-audit.json'),
    outputHtml: path.join(UBERREPO_ROOT, 'reports', 'build-scripts-audit.html'),
    writeMd: true,
    writeJson: true,
    writeHtml: true,
    filter: null,
    parentsOnly: false,
    nonCompliantOnly: false,
    includeRoot: true,
    strict: false,
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if (a === '--output-md' && args[i + 1]) {
      opts.outputMd = path.resolve(args[++i]);
    } else if (a.startsWith('--output-md=')) {
      opts.outputMd = path.resolve(a.slice('--output-md='.length));
    } else if (a === '--output-json' && args[i + 1]) {
      opts.outputJson = path.resolve(args[++i]);
    } else if (a.startsWith('--output-json=')) {
      opts.outputJson = path.resolve(a.slice('--output-json='.length));
    } else if (a === '--output-html' && args[i + 1]) {
      opts.outputHtml = path.resolve(args[++i]);
    } else if (a.startsWith('--output-html=')) {
      opts.outputHtml = path.resolve(a.slice('--output-html='.length));
    } else if (a === '--no-md') {
      opts.writeMd = false;
    } else if (a === '--no-json') {
      opts.writeJson = false;
    } else if (a === '--no-html') {
      opts.writeHtml = false;
    } else if (a === '--filter' && args[i + 1]) {
      opts.filter = args[++i];
    } else if (a.startsWith('--filter=')) {
      opts.filter = a.slice('--filter='.length);
    } else if (a === '--parents-only') {
      opts.parentsOnly = true;
    } else if (a === '--non-compliant-only') {
      opts.nonCompliantOnly = true;
    } else if (a === '--no-root') {
      opts.includeRoot = false;
    } else if (a === '--strict') {
      opts.strict = true;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

async function runCmd(bin, args, { cwd = UBERREPO_ROOT, timeout = 30000 } = {}) {
  try {
    const { stdout, stderr } = await execFileAsync(bin, args, {
      cwd,
      timeout,
      maxBuffer: 16 * 1024 * 1024,
    });
    return { ok: true, stdout, stderr, code: 0 };
  } catch (err) {
    return {
      ok: false,
      stdout: err.stdout || '',
      stderr: err.stderr || err.message || '',
      code: typeof err.code === 'number' ? err.code : 1,
    };
  }
}

/**
 * Discover the full nested submodule tree using `git submodule status --recursive`.
 */
async function discoverModules({ includeRoot }) {
  const res = await runCmd('git', ['submodule', 'status', '--recursive'], { cwd: UBERREPO_ROOT });
  if (!res.ok) {
    throw new Error(`Failed to list git submodules: ${res.stderr.trim()}`);
  }

  const rawNodes = [];
  if (includeRoot) {
    rawNodes.push({
      path: '.',
      absPath: UBERREPO_ROOT,
      submoduleState: 'clean',
    });
  }

  const stateMap = {
    ' ': 'clean',
    '+': 'modified',
    '-': 'uninitialized',
    U: 'conflict',
  };

  for (const line of res.stdout.split('\n')) {
    if (!line.trim()) continue;
    const m = line.match(/^([ +-U])([0-9a-f]{40})\s+(.+?)(?:\s+\((.+)\))?$/);
    if (!m) continue;
    const [, prefix, , modPath] = m;
    rawNodes.push({
      path: modPath,
      absPath: path.join(UBERREPO_ROOT, modPath),
      submoduleState: stateMap[prefix] || 'clean',
    });
  }

  const nodeByPath = new Map(
    rawNodes.map((n) => [n.path, { ...n, parent: null, depth: 0, children: [] }])
  );
  const allPaths = rawNodes.map((n) => n.path).filter((p) => p !== '.');

  for (const p of allPaths) {
    const node = nodeByPath.get(p);
    let bestParent = includeRoot ? '.' : null;
    let bestLen = 0;
    for (const cand of allPaths) {
      if (cand === p) continue;
      if (p.startsWith(`${cand}/`) && cand.length > bestLen) {
        bestParent = cand;
        bestLen = cand.length;
      }
    }
    node.parent = bestParent;
    if (bestParent && nodeByPath.has(bestParent)) {
      nodeByPath.get(bestParent).children.push(node);
    }
  }

  const ordered = [];
  function visit(node, depth) {
    node.depth = depth;
    node.group = node.path === '.' ? 'root' : node.path.split('/')[0];
    ordered.push(node);
    node.children.sort((a, b) => a.path.localeCompare(b.path));
    for (const child of node.children) {
      visit(child, depth + 1);
    }
  }

  const roots = [...nodeByPath.values()]
    .filter((n) => !n.parent || !nodeByPath.has(n.parent))
    .sort((a, b) => (a.path === '.' ? -1 : b.path === '.' ? 1 : a.path.localeCompare(b.path)));

  for (const r of roots) {
    visit(r, includeRoot ? 0 : 1);
  }

  return ordered;
}

/**
 * Strip full-line shell comments (preserving line 1 shebang) so commented-out
 * commands like `#npm run build` do not produce false positives.
 */
function stripShellComments(content) {
  return content
    .split(/\r?\n/)
    .filter((line, idx) => {
      if (idx === 0 && line.startsWith('#!')) return false;
      return !/^\s*#/.test(line);
    })
    .join('\n');
}

/**
 * Detect native build files and available npm scripts for a repository.
 */
function detectBuildSystem(absPath) {
  const buildFiles = [];
  const ecosystems = new Set();
  let npmScripts = [];

  const checks = [
    { file: 'package.json', eco: 'node' },
    { file: 'pnpm-lock.yaml', eco: 'pnpm' },
    { file: 'Cargo.toml', eco: 'rust' },
    { file: 'pyproject.toml', eco: 'python' },
    { file: 'setup.py', eco: 'python' },
    { file: 'requirements.txt', eco: 'python' },
    { file: 'Makefile', eco: 'make' },
    { file: 'hugo.toml', eco: 'hugo' },
    { file: 'config.toml', eco: 'hugo' },
    { file: 'go.mod', eco: 'go' },
    { file: 'pom.xml', eco: 'java' },
    { file: 'build.gradle', eco: 'gradle' },
    { file: 'build.gradle.kts', eco: 'gradle' },
    { file: 'CMakeLists.txt', eco: 'cmake' },
    { file: 'index.html', eco: 'static-web' },
  ];

  for (const { file, eco } of checks) {
    if (fs.existsSync(path.join(absPath, file))) {
      buildFiles.push(file);
      ecosystems.add(eco);
    }
  }

  const pkgPath = path.join(absPath, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      if (pkg && pkg.scripts && typeof pkg.scripts === 'object') {
        npmScripts = Object.keys(pkg.scripts);
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  return {
    ecosystems: [...ecosystems],
    buildFiles,
    npmScripts,
  };
}

/**
 * Detect legacy or misplaced build/deploy/validate scripts that should be
 * migrated or wrapped by root fixup.sh / validate.sh / deploy.sh.
 */
function detectLegacyScripts(absPath) {
  const candidates = [
    'build.sh',
    'deploy-all.sh',
    'build-all.sh',
    'validate-all.sh',
    'fixup-all.sh',
    'scripts/deploy.sh',
    'scripts/validate.sh',
    'scripts/fixup.sh',
    'scripts/build.sh',
    'scripts/deploy-all.sh',
    'scripts/build-all.sh',
    'scripts/validate-all.sh',
  ];

  return candidates.filter((rel) => fs.existsSync(path.join(absPath, rel)));
}

/**
 * Audit a single core script (fixup.sh, validate.sh, or deploy.sh) at repo root.
 */
function auditScript(absPath, scriptName, { isParent, buildSystem }) {
  const fullPath = path.join(absPath, scriptName);
  const exists = fs.existsSync(fullPath);

  const result = {
    name: scriptName,
    exists,
    executable: false,
    hasShebang: false,
    strictMode: false,
    cwdSafe: false,
    delegatesToBuild: false,
    supportsNoRecurse: false,
    recursesToChildren: false,
    checks: {},
    errors: [],
    warnings: [],
    infos: [],
  };

  if (!exists) {
    result.errors.push(`Missing root ${scriptName}`);
    return result;
  }

  let stat;
  try {
    stat = fs.statSync(fullPath);
  } catch (err) {
    result.errors.push(`Cannot stat ${scriptName}: ${err.message}`);
    return result;
  }

  if (!stat.isFile()) {
    result.errors.push(`${scriptName} is not a regular file`);
    return result;
  }

  result.executable = Boolean(stat.mode & 0o111);
  if (!result.executable) {
    result.errors.push(`${scriptName} is not executable (missing chmod +x)`);
  }

  const raw = fs.readFileSync(fullPath, 'utf8');
  const firstLine = raw.split(/\r?\n/, 1)[0] || '';
  const active = stripShellComments(raw);

  // Shebang
  result.hasShebang = /^#!\s*\/\S+/.test(firstLine);
  if (!result.hasShebang) {
    result.errors.push(`${scriptName} is missing a shebang (e.g. #!/usr/bin/env bash)`);
  }

  // Strict mode
  result.strictMode = /\bset\s+-[a-zA-Z]*e[a-zA-Z]*/.test(active);
  if (!result.strictMode) {
    result.errors.push(`${scriptName} does not enable fail-fast strict mode (set -euo pipefail)`);
  }

  // Working-directory safety
  result.cwdSafe =
    /\bdirname\b/.test(active) &&
    (/\bBASH_SOURCE\b|\$0/.test(active) || /\bpushd\b/.test(active));
  if (!result.cwdSafe) {
    result.warnings.push(`${scriptName} does not resolve its own script directory (CWD-sensitive)`);
  }

  // Explicit no-op recognition (only for genuine stub scripts, e.g. static/library/profile repos)
  const hasRealDeployOrBuild =
    /\b(aws\s+s3|aws\s+cloudfront|s3-sync|cargo\s+build|wasm-pack|npm\s+run\s+build|pnpm\s+(run\s+)?build|vite\s+build|next\s+build|hugo\b|pytest\b|vitest\b|jest\b)\b/.test(
      active
    );
  const isExplicitNoop =
    !hasRealDeployOrBuild &&
    /\bno-?op\b|\bnothing to (fix|validate|deploy|build)\b|\bno public site\b|\bnot deployable\b|\bno (formatters?|linters?|tests?) configured\b/i.test(
      raw
    );

  // Delegation to native build files / tooling
  const hasNativeDelegation =
    /\b(npm|pnpm|yarn|npx|cargo|pytest|ruff|pyright|uv|poetry|python3?|pip|make|hugo|go|mvn|gradle|\.\/gradlew|node|tsc|eslint|prettier|stylelint|htmlhint|vitest|jest|playwright)\b/.test(
      active
    ) ||
    /\.\/scripts\//.test(active) ||
    isExplicitNoop;

  result.delegatesToBuild = hasNativeDelegation;
  if (!result.delegatesToBuild && buildSystem.buildFiles.length > 0) {
    result.warnings.push(
      `${scriptName} does not appear to delegate to native build tools (${buildSystem.buildFiles.join(', ')})`
    );
  }

  // --no-recurse support
  result.supportsNoRecurse = /--no-recurse/.test(active);
  if (isParent) {
    if (!result.supportsNoRecurse) {
      result.errors.push(`Parent ${scriptName} does not handle --no-recurse`);
    }
    result.recursesToChildren =
      /\.gitmodules|\bsubmodule\b|\bsites-cli\.mjs\b|\bdeploy-all\.sh\b|\bvalidate-all\.sh\b|\bbuild-all\.sh\b/.test(
        active
      ) || new RegExp(`["']?\\$[^\\s"']+/${scriptName.replace('.', '\\.')}`).test(active);
    if (!result.recursesToChildren) {
      result.errors.push(`Parent ${scriptName} does not appear to recurse to child repositories`);
    }

    // Fail-at-end with file-stored failed logs, success log cleanup, and tail job summary
    const tracksFailuresForEnd =
      /\b(FAILURES|FAILED_INDICES|FAILED_TARGETS|FAILED_CHILDREN|FAILED_JOBS)\b/.test(active) &&
      /\b(FAILED_LOG|LOG_DIR)\b/.test(active);
    result.checks.failsAtEndWithLogs = tracksFailuresForEnd;
    if (!tracksFailuresForEnd) {
      result.errors.push(
        `Parent ${scriptName} does not defer failure to end with file-stored failed logs`
      );
    }

    const cleansSuccessLogs =
      /\brm\s+(-[a-zA-Z]*\s+)?["']?\$\{?[A-Za-z_][A-Za-z0-9_]*log/i.test(active) ||
      /\bKEEP_LOGS\b/.test(active);
    result.checks.cleansSuccessLogs = cleansSuccessLogs;
    if (!cleansSuccessLogs) {
      result.errors.push(
        `Parent ${scriptName} does not clean up success logs by default`
      );
    }

    const summarizesWithTail =
      /\btail\s+-n\b/.test(active) && /Summary/i.test(active);
    result.checks.summarizesWithTail = summarizesWithTail;
    if (!summarizesWithTail) {
      result.errors.push(
        `Parent ${scriptName} does not print a tail-summarized job status summary at the end`
      );
    }
  } else if (!result.supportsNoRecurse) {
    result.infos.push(`Leaf ${scriptName} does not accept --no-recurse as a no-op`);
  }

  // Script-specific checks
  if (scriptName === 'fixup.sh') {
    const hasFixIntent =
      /--fix\b|--write\b|\bfixup\b|\bformat\b|\bfmt\b|\blint:fix\b|\bprettier\b|\bruff\b|\bcargo\s+fmt\b|\btheme:solve\b|\bmanifest:build\b|\bseo:apply\b/.test(
        active
      ) || isExplicitNoop;
    result.checks.hasFixIntent = hasFixIntent;
    if (!hasFixIntent) {
      result.warnings.push(`fixup.sh does not clearly invoke formatters/linters in fix mode`);
    }
  }

  if (scriptName === 'validate.sh') {
    // Must not mutate code
    const mutatingMatches = [];
    if (/(^|\s)--fix\b/.test(active)) mutatingMatches.push('--fix');
    if (/(^|\s)--write\b/.test(active)) mutatingMatches.push('--write');
    if (/\bcargo\s+fmt\b(?![^\n]*--check)/.test(active)) mutatingMatches.push('cargo fmt (without --check)');
    if (/\bruff\s+format\b(?![^\n]*--check)/.test(active)) mutatingMatches.push('ruff format (without --check)');

    result.checks.nonMutating = mutatingMatches.length === 0;
    if (!result.checks.nonMutating) {
      result.errors.push(
        `validate.sh appears to mutate files (${mutatingMatches.join(', ')})`
      );
    }

    const hasValidateIntent =
      /\bvalidate\b|\blint\b|\bcheck\b|\btest\b|\bpytest\b|\bvitest\b|\bjest\b|\bcargo\s+(test|clippy|check|llvm-cov)\b|\bbuild\b|\bhugo\b/.test(
        active
      ) || isExplicitNoop;
    result.checks.hasValidateIntent = hasValidateIntent;
    if (!hasValidateIntent) {
      result.warnings.push(`validate.sh does not clearly run build, lint, or tests`);
    }

    const checksCoverage =
      /\bcoverage\b|--cov\b|\bllvm-cov\b|\btarpaulin\b|\bc8\b|\bnyc\b|\btest:cov/.test(active) ||
      isExplicitNoop;
    result.checks.checksCoverage = checksCoverage;
    if (!checksCoverage) {
      result.warnings.push(`validate.sh does not explicitly run tests with coverage`);
    }
  }

  if (scriptName === 'deploy.sh') {
    const runsFixup = /\bfixup\.sh\b|\bnpm\s+run\s+fixup\b|\bpnpm\s+(run\s+)?fixup\b/.test(active);
    result.checks.runsFixup = runsFixup;
    if (!runsFixup && !isExplicitNoop) {
      result.errors.push(`deploy.sh does not run fixup.sh before building/deploying`);
    }

    const hasBuildStep =
      /\bbuild\b|\bmanifest:build\b|\bcargo\s+build\b|\bwasm-pack\b|\bhugo\b|\bvite\s+build\b|\bnext\s+build\b|\bnpm\s+run\s+deploy\b|\bsites-cli\.mjs\s+deploy\b/.test(
        active
      ) || isExplicitNoop;
    result.checks.hasBuildStep = hasBuildStep;
    if (!hasBuildStep) {
      result.warnings.push(`deploy.sh does not appear to run a build step before deploying`);
    }

    const usesAws = /\baws\s+/.test(active);
    if (usesAws) {
      const awsPagerSafe = /\bAWS_PAGER\b|--no-cli-pager\b/.test(active);
      result.checks.awsPagerSafe = awsPagerSafe;
      if (!awsPagerSafe) {
        result.warnings.push(
          `deploy.sh invokes aws CLI without AWS_PAGER="" or --no-cli-pager`
        );
      }
    }
  }

  return result;
}

/**
 * Compute a 0-100 compliance score for a repository.
 */
function computeScore(scripts, isParent) {
  // 3 scripts, ~33.3 pts each
  let total = 0;
  let earned = 0;

  for (const name of CORE_SCRIPTS) {
    const s = scripts[name];
    const items = [
      { weight: 10, ok: s.exists },
      { weight: 4, ok: s.executable },
      { weight: 3, ok: s.hasShebang },
      { weight: 3, ok: s.strictMode },
      { weight: 2, ok: s.cwdSafe },
      { weight: 3, ok: s.delegatesToBuild },
    ];

    if (isParent) {
      items.push({ weight: 5, ok: s.supportsNoRecurse });
      items.push({ weight: 5, ok: s.recursesToChildren });
      items.push({ weight: 4, ok: Boolean(s.checks.failsAtEndWithLogs) });
      items.push({ weight: 3, ok: Boolean(s.checks.cleansSuccessLogs) });
      items.push({ weight: 3, ok: Boolean(s.checks.summarizesWithTail) });
    }

    if (name === 'validate.sh') {
      items.push({ weight: 5, ok: s.exists && s.checks.nonMutating !== false });
      items.push({ weight: 3, ok: Boolean(s.checks.checksCoverage) });
    }
    if (name === 'deploy.sh') {
      items.push({ weight: 5, ok: Boolean(s.checks.runsFixup) });
      items.push({ weight: 3, ok: Boolean(s.checks.hasBuildStep) });
    }

    for (const item of items) {
      total += item.weight;
      if (item.ok) earned += item.weight;
    }
  }

  return total === 0 ? 0 : Math.round((earned / total) * 100);
}

/**
 * Audit a single repository node.
 */
function auditModule(node) {
  const initialized = node.submoduleState !== 'uninitialized' && fs.existsSync(node.absPath);
  const gitmodulesPath = path.join(node.absPath, '.gitmodules');
  const hasNonEmptyGitmodules =
    initialized &&
    fs.existsSync(gitmodulesPath) &&
    /\[submodule\s+"/.test(fs.readFileSync(gitmodulesPath, 'utf8'));
  const isParent = node.children.length > 0 || hasNonEmptyGitmodules;

  if (!initialized) {
    return {
      path: node.path,
      group: node.group,
      depth: node.depth,
      parent: node.parent,
      childCount: node.children.length,
      isParent,
      initialized: false,
      status: 'uninitialized',
      score: 0,
      buildSystem: { ecosystems: [], buildFiles: [], npmScripts: [] },
      legacyScripts: [],
      scripts: {},
      errorCount: 0,
      warningCount: 0,
      errors: ['Submodule is uninitialized'],
      warnings: [],
    };
  }

  const buildSystem = detectBuildSystem(node.absPath);
  const legacyScripts = detectLegacyScripts(node.absPath);
  const scripts = {};

  for (const name of CORE_SCRIPTS) {
    scripts[name] = auditScript(node.absPath, name, { isParent, buildSystem });
  }

  const errors = [];
  const warnings = [];
  for (const name of CORE_SCRIPTS) {
    for (const e of scripts[name].errors) errors.push(e);
    for (const w of scripts[name].warnings) warnings.push(w);
  }

  const existingCoreCount = CORE_SCRIPTS.filter((n) => scripts[n].exists).length;
  let status;
  if (existingCoreCount === 0) {
    status = 'non-compliant';
  } else if (errors.length === 0) {
    status = 'compliant';
  } else {
    status = 'partial';
  }

  const score = computeScore(scripts, isParent);

  return {
    path: node.path,
    group: node.group,
    depth: node.depth,
    parent: node.parent,
    childCount: node.children.length,
    isParent,
    initialized: true,
    status,
    score,
    buildSystem,
    legacyScripts,
    scripts,
    errorCount: errors.length,
    warningCount: warnings.length,
    errors,
    warnings,
  };
}

/**
 * Build aggregate summary metrics from audited modules.
 */
function summarize(results) {
  const counts = {
    total: results.length,
    compliant: 0,
    partial: 0,
    nonCompliant: 0,
    uninitialized: 0,
    parents: 0,
    parentsCompliant: 0,
    withLegacyScripts: 0,
    scriptPresence: {
      'fixup.sh': 0,
      'validate.sh': 0,
      'deploy.sh': 0,
    },
  };

  const issueFrequency = new Map();
  const byGroup = new Map();
  let scoreSum = 0;

  for (const r of results) {
    if (r.status === 'compliant') counts.compliant++;
    else if (r.status === 'partial') counts.partial++;
    else if (r.status === 'non-compliant') counts.nonCompliant++;
    else counts.uninitialized++;

    if (r.isParent) {
      counts.parents++;
      if (r.status === 'compliant') counts.parentsCompliant++;
    }
    if (r.legacyScripts.length > 0) counts.withLegacyScripts++;

    for (const name of CORE_SCRIPTS) {
      if (r.scripts[name]?.exists) counts.scriptPresence[name]++;
    }

    scoreSum += r.score;

    for (const e of r.errors) {
      issueFrequency.set(e, (issueFrequency.get(e) || 0) + 1);
    }

    if (!byGroup.has(r.group)) {
      byGroup.set(r.group, { group: r.group, total: 0, compliant: 0, partial: 0, nonCompliant: 0, scoreSum: 0 });
    }
    const g = byGroup.get(r.group);
    g.total++;
    g.scoreSum += r.score;
    if (r.status === 'compliant') g.compliant++;
    else if (r.status === 'partial') g.partial++;
    else if (r.status === 'non-compliant') g.nonCompliant++;
  }

  const averageScore = results.length ? Math.round(scoreSum / results.length) : 0;
  const topIssues = [...issueFrequency.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([issue, count]) => ({ issue, count }));

  const groups = [...byGroup.values()]
    .map((g) => ({
      ...g,
      averageScore: g.total ? Math.round(g.scoreSum / g.total) : 0,
    }))
    .sort((a, b) => a.group.localeCompare(b.group));

  return {
    generatedAt: new Date().toISOString(),
    specPath: 'docs/build-scripts.md',
    averageScore,
    counts,
    topIssues,
    groups,
  };
}

function scriptCell(scriptObj, isParent) {
  if (!scriptObj || !scriptObj.exists) return '❌';
  if (scriptObj.errors.length === 0) {
    if (scriptObj.warnings.length === 0) return '✅';
    return '⚠️';
  }
  if (isParent && !scriptObj.supportsNoRecurse) return '🟠 (no `--no-recurse`)';
  return `🟠 (${scriptObj.errors.length} err)`;
}

/**
 * Render Markdown report.
 */
function renderMarkdown(payload) {
  const { summary, results } = payload;
  const { counts } = summary;
  const lines = [];

  lines.push('# Build & Deploy Scripts Compatibility Audit');
  lines.push('');
  lines.push(`- **Generated:** ${summary.generatedAt}`);
  lines.push(`- **Specification:** [docs/build-scripts.md](../docs/build-scripts.md)`);
  lines.push(`- **Repositories Audited:** ${counts.total} (${counts.parents} parent repos, ${counts.total - counts.parents} leaf repos)`);
  lines.push(`- **Average Compliance Score:** **${summary.averageScore}%**`);
  lines.push('');

  lines.push('## Summary');
  lines.push('');
  lines.push('| Metric | Count | Share |');
  lines.push('| :--- | ---: | ---: |');
  const pct = (n) => (counts.total ? `${Math.round((n / counts.total) * 100)}%` : '0%');
  lines.push(`| ✅ Compliant | ${counts.compliant} | ${pct(counts.compliant)} |`);
  lines.push(`| 🟠 Partial | ${counts.partial} | ${pct(counts.partial)} |`);
  lines.push(`| ❌ Non-Compliant | ${counts.nonCompliant} | ${pct(counts.nonCompliant)} |`);
  lines.push(`| ⚪ Uninitialized | ${counts.uninitialized} | ${pct(counts.uninitialized)} |`);
  lines.push(`| Root \`fixup.sh\` present | ${counts.scriptPresence['fixup.sh']} | ${pct(counts.scriptPresence['fixup.sh'])} |`);
  lines.push(`| Root \`validate.sh\` present | ${counts.scriptPresence['validate.sh']} | ${pct(counts.scriptPresence['validate.sh'])} |`);
  lines.push(`| Root \`deploy.sh\` present | ${counts.scriptPresence['deploy.sh']} | ${pct(counts.scriptPresence['deploy.sh'])} |`);
  lines.push(`| Repos with legacy/misplaced scripts | ${counts.withLegacyScripts} | ${pct(counts.withLegacyScripts)} |`);
  lines.push('');

  lines.push('## Compliance by Group');
  lines.push('');
  lines.push('| Group | Repos | Compliant | Partial | Non-Compliant | Avg Score |');
  lines.push('| :--- | ---: | ---: | ---: | ---: | ---: |');
  for (const g of summary.groups) {
    lines.push(`| \`${g.group}\` | ${g.total} | ${g.compliant} | ${g.partial} | ${g.nonCompliant} | ${g.averageScore}% |`);
  }
  lines.push('');

  if (summary.topIssues.length > 0) {
    lines.push('## Most Common Compatibility Gaps');
    lines.push('');
    lines.push('| Issue | Affected Repos |');
    lines.push('| :--- | ---: |');
    for (const item of summary.topIssues) {
      lines.push(`| ${item.issue} | ${item.count} |`);
    }
    lines.push('');
  }

  const parents = results.filter((r) => r.isParent);
  if (parents.length > 0) {
    lines.push('## Parent Projects (Recursion & `--no-recurse` Required)');
    lines.push('');
    lines.push('| Repository | Children | Status | Score | `fixup.sh` | `validate.sh` | `deploy.sh` | Legacy Scripts |');
    lines.push('| :--- | ---: | :--- | ---: | :---: | :---: | :---: | :--- |');
    for (const r of parents) {
      const legacy = r.legacyScripts.length ? r.legacyScripts.map((s) => `\`${s}\``).join(', ') : '—';
      lines.push(
        `| \`${r.path}\` | ${r.childCount} | ${r.status} | ${r.score}% | ${scriptCell(r.scripts['fixup.sh'], true)} | ${scriptCell(r.scripts['validate.sh'], true)} | ${scriptCell(r.scripts['deploy.sh'], true)} | ${legacy} |`
      );
    }
    lines.push('');
  }

  lines.push('## All Repositories Matrix');
  lines.push('');
  lines.push('| Repository | Role | Ecosystem | Status | Score | `fixup.sh` | `validate.sh` | `deploy.sh` | Legacy Scripts |');
  lines.push('| :--- | :---: | :--- | :--- | ---: | :---: | :---: | :---: | :--- |');
  for (const r of results) {
    const role = r.isParent ? `parent (${r.childCount})` : 'leaf';
    const eco = r.buildSystem.ecosystems.length ? r.buildSystem.ecosystems.join(', ') : '—';
    const legacy = r.legacyScripts.length ? r.legacyScripts.map((s) => `\`${s}\``).join(', ') : '—';
    lines.push(
      `| \`${r.path}\` | ${role} | ${eco} | ${r.status} | ${r.score}% | ${scriptCell(r.scripts['fixup.sh'], r.isParent)} | ${scriptCell(r.scripts['validate.sh'], r.isParent)} | ${scriptCell(r.scripts['deploy.sh'], r.isParent)} | ${legacy} |`
    );
  }
  lines.push('');

  const withDetails = results.filter((r) => r.status === 'partial' || (r.isParent && r.status !== 'compliant'));
  if (withDetails.length > 0) {
    lines.push('## Detailed Findings (Parent & Partial Repositories)');
    lines.push('');
    for (const r of withDetails) {
      lines.push(`### \`${r.path}\` (${r.status}, ${r.score}%)`);
      lines.push('');
      if (r.buildSystem.buildFiles.length) {
        lines.push(`- **Build files:** ${r.buildSystem.buildFiles.map((f) => `\`${f}\``).join(', ')}`);
      }
      if (r.legacyScripts.length) {
        lines.push(`- **Legacy scripts:** ${r.legacyScripts.map((s) => `\`${s}\``).join(', ')}`);
      }
      if (r.errors.length) {
        lines.push('- **Errors:**');
        for (const e of r.errors) lines.push(`  - ${e}`);
      }
      if (r.warnings.length) {
        lines.push('- **Warnings:**');
        for (const w of r.warnings) lines.push(`  - ${w}`);
      }
      lines.push('');
    }
  }

  return `${lines.join('\n')}\n`;
}

function escapeHtml(str) {
  return String(str)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/**
 * Render self-contained interactive HTML audit report.
 */
function renderHtml(payload) {
  const { summary } = payload;
  const jsonData = JSON.stringify(payload).replaceAll('</script>', '<\\/script>');

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Build &amp; Deploy Scripts Compatibility Audit — cognotik-sites</title>
<style>
  :root {
    --bg: #0d1117;
    --surface: #161b22;
    --surface2: #1f2630;
    --border: #30363d;
    --text: #e6edf3;
    --muted: #8b949e;
    --green: #3fb950;
    --yellow: #d29922;
    --red: #f85149;
    --blue: #58a6ff;
    --purple: #bc8cff;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.5;
  }
  .wrap { max-width: 1400px; margin: 0 auto; padding: 24px; }
  h1 { margin: 0 0 6px; font-size: 1.6rem; }
  .subtitle { color: var(--muted); font-size: 0.9rem; margin-bottom: 20px; }
  .cards {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(170px, 1fr));
    gap: 12px;
    margin-bottom: 20px;
  }
  .card {
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 14px 16px;
  }
  .card .label { color: var(--muted); font-size: 0.8rem; text-transform: uppercase; letter-spacing: 0.04em; }
  .card .val { font-size: 1.6rem; font-weight: 700; margin-top: 4px; }
  .val.green { color: var(--green); }
  .val.yellow { color: var(--yellow); }
  .val.red { color: var(--red); }
  .val.blue { color: var(--blue); }
  .controls {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    align-items: center;
    margin-bottom: 16px;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    padding: 12px;
  }
  input[type="search"], select {
    background: var(--bg);
    color: var(--text);
    border: 1px solid var(--border);
    border-radius: 6px;
    padding: 7px 10px;
    font-size: 0.9rem;
  }
  input[type="search"] { min-width: 240px; flex: 1; }
  label.chk { display: flex; align-items: center; gap: 6px; font-size: 0.88rem; cursor: pointer; }
  table {
    width: 100%;
    border-collapse: collapse;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 8px;
    overflow: hidden;
    font-size: 0.88rem;
  }
  th, td {
    padding: 9px 10px;
    border-bottom: 1px solid var(--border);
    text-align: left;
    vertical-align: top;
  }
  th {
    background: var(--surface2);
    color: var(--muted);
    font-weight: 600;
    font-size: 0.78rem;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  tr:hover td { background: rgba(88, 166, 255, 0.04); }
  .badge {
    display: inline-block;
    padding: 2px 8px;
    border-radius: 999px;
    font-size: 0.75rem;
    font-weight: 600;
    white-space: nowrap;
  }
  .b-compliant { background: rgba(63,185,80,0.16); color: var(--green); }
  .b-partial { background: rgba(210,153,34,0.18); color: var(--yellow); }
  .b-non-compliant { background: rgba(248,81,73,0.16); color: var(--red); }
  .b-uninitialized { background: rgba(139,148,158,0.2); color: var(--muted); }
  .b-parent { background: rgba(188,140,255,0.16); color: var(--purple); }
  .b-legacy { background: rgba(88,166,255,0.14); color: var(--blue); margin: 1px 3px 1px 0; }
  code { font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 0.84rem; }
  .issues { margin: 4px 0 0; padding-left: 16px; color: var(--muted); font-size: 0.8rem; }
  .issues li.err { color: #ffa198; }
  .issues li.warn { color: #e3b341; }
  .count-note { color: var(--muted); font-size: 0.85rem; margin-left: auto; }
</style>
</head>
<body>
<div class="wrap">
  <h1>Build &amp; Deploy Scripts Compatibility Audit</h1>
  <div class="subtitle">
    Spec: <code>docs/build-scripts.md</code> &bull; Generated: ${escapeHtml(summary.generatedAt)}
  </div>

  <div class="cards">
    <div class="card"><div class="label">Repositories</div><div class="val blue">${summary.counts.total}</div></div>
    <div class="card"><div class="label">Avg Score</div><div class="val">${summary.averageScore}%</div></div>
    <div class="card"><div class="label">Compliant</div><div class="val green">${summary.counts.compliant}</div></div>
    <div class="card"><div class="label">Partial</div><div class="val yellow">${summary.counts.partial}</div></div>
    <div class="card"><div class="label">Non-Compliant</div><div class="val red">${summary.counts.nonCompliant}</div></div>
    <div class="card"><div class="label">Parent Repos</div><div class="val">${summary.counts.parentsCompliant}/${summary.counts.parents}</div></div>
    <div class="card"><div class="label">Legacy Scripts</div><div class="val blue">${summary.counts.withLegacyScripts}</div></div>
  </div>

  <div class="controls">
    <input id="q" type="search" placeholder="Filter by repository path, ecosystem, or issue...">
    <select id="status">
      <option value="all">All statuses</option>
      <option value="compliant">Compliant</option>
      <option value="partial">Partial</option>
      <option value="non-compliant">Non-compliant</option>
      <option value="uninitialized">Uninitialized</option>
    </select>
    <select id="group"><option value="all">All groups</option></select>
    <label class="chk"><input id="parentsOnly" type="checkbox"> Parents only</label>
    <label class="chk"><input id="legacyOnly" type="checkbox"> Has legacy scripts</label>
    <span class="count-note" id="shown"></span>
  </div>

  <table>
    <thead>
      <tr>
        <th>Repository</th>
        <th>Status</th>
        <th>Score</th>
        <th>fixup.sh</th>
        <th>validate.sh</th>
        <th>deploy.sh</th>
        <th>Ecosystem &amp; Legacy</th>
        <th>Findings</th>
      </tr>
    </thead>
    <tbody id="rows"></tbody>
  </table>
</div>

<script>
const DATA = ${jsonData};
const qEl = document.getElementById('q');
const statusEl = document.getElementById('status');
const groupEl = document.getElementById('group');
const parentsOnlyEl = document.getElementById('parentsOnly');
const legacyOnlyEl = document.getElementById('legacyOnly');
const rowsEl = document.getElementById('rows');
const shownEl = document.getElementById('shown');

for (const g of DATA.summary.groups) {
  const opt = document.createElement('option');
  opt.value = g.group;
  opt.textContent = g.group + ' (' + g.total + ')';
  groupEl.appendChild(opt);
}

function esc(s) {
  return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

function cell(sc) {
  if (!sc || !sc.exists) return '<span class="badge b-non-compliant">missing</span>';
  if (sc.errors.length === 0 && sc.warnings.length === 0) return '<span class="badge b-compliant">ok</span>';
  if (sc.errors.length === 0) return '<span class="badge b-partial">' + sc.warnings.length + ' warn</span>';
  return '<span class="badge b-partial">' + sc.errors.length + ' err</span>';
}

function render() {
  const q = qEl.value.trim().toLowerCase();
  const st = statusEl.value;
  const grp = groupEl.value;
  const po = parentsOnlyEl.checked;
  const lo = legacyOnlyEl.checked;

  const filtered = DATA.results.filter(r => {
    if (st !== 'all' && r.status !== st) return false;
    if (grp !== 'all' && r.group !== grp) return false;
    if (po && !r.isParent) return false;
    if (lo && r.legacyScripts.length === 0) return false;
    if (q) {
      const hay = (r.path + ' ' + r.buildSystem.ecosystems.join(' ') + ' ' + r.legacyScripts.join(' ') + ' ' + r.errors.join(' ') + ' ' + r.warnings.join(' ')).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  shownEl.textContent = 'Showing ' + filtered.length + ' of ' + DATA.results.length + ' repos';

  rowsEl.innerHTML = filtered.map(r => {
    const roleBadge = r.isParent ? ' <span class="badge b-parent">parent (' + r.childCount + ')</span>' : '';
    const legacyBadges = r.legacyScripts.map(s => '<span class="badge b-legacy">' + esc(s) + '</span>').join('');
    const eco = r.buildSystem.ecosystems.length ? '<div><code>' + esc(r.buildSystem.ecosystems.join(', ')) + '</code></div>' : '';
    const issues = [
      ...r.errors.map(e => '<li class="err">' + esc(e) + '</li>'),
      ...r.warnings.map(w => '<li class="warn">' + esc(w) + '</li>'),
    ].join('');
    return '<tr>' +
      '<td><code>' + esc(r.path) + '</code>' + roleBadge + '</td>' +
      '<td><span class="badge b-' + esc(r.status) + '">' + esc(r.status) + '</span></td>' +
      '<td><strong>' + r.score + '%</strong></td>' +
      '<td>' + cell(r.scripts['fixup.sh']) + '</td>' +
      '<td>' + cell(r.scripts['validate.sh']) + '</td>' +
      '<td>' + cell(r.scripts['deploy.sh']) + '</td>' +
      '<td>' + eco + legacyBadges + '</td>' +
      '<td>' + (issues ? '<ul class="issues">' + issues + '</ul>' : '<span style="color:var(--muted)">—</span>') + '</td>' +
    '</tr>';
  }).join('');
}

[qEl, statusEl, groupEl, parentsOnlyEl, legacyOnlyEl].forEach(el => el.addEventListener('input', render));
render();
</script>
</body>
</html>
`;
}

function printTerminalSummary(payload, opts) {
  const { summary, results } = payload;
  const { counts } = summary;

  console.log(`\n${c.bold}Build & Deploy Scripts Compatibility Audit${c.reset}`);
  console.log(`${c.dim}Spec: docs/build-scripts.md | Repos: ${counts.total} | Avg Score: ${summary.averageScore}%${c.reset}\n`);

  console.log(
    `  ${c.green}Compliant:${c.reset} ${counts.compliant}   ` +
      `${c.yellow}Partial:${c.reset} ${counts.partial}   ` +
      `${c.red}Non-Compliant:${c.reset} ${counts.nonCompliant}   ` +
      `${c.gray}Uninitialized:${c.reset} ${counts.uninitialized}`
  );
  console.log(
    `  ${c.cyan}Root scripts:${c.reset} fixup.sh=${counts.scriptPresence['fixup.sh']}/${counts.total}, ` +
      `validate.sh=${counts.scriptPresence['validate.sh']}/${counts.total}, ` +
      `deploy.sh=${counts.scriptPresence['deploy.sh']}/${counts.total}`
  );
  console.log(
    `  ${c.cyan}Parent repos:${c.reset} ${counts.parentsCompliant}/${counts.parents} compliant   ` +
      `${c.cyan}Legacy scripts detected:${c.reset} ${counts.withLegacyScripts} repos`
  );

  console.log(`\n${c.bold}By Group:${c.reset}`);
  for (const g of summary.groups) {
    console.log(
      `  ${g.group.padEnd(22)} total=${String(g.total).padStart(2)}  ` +
        `${c.green}ok=${String(g.compliant).padStart(2)}${c.reset}  ` +
        `${c.yellow}part=${String(g.partial).padStart(2)}${c.reset}  ` +
        `${c.red}none=${String(g.nonCompliant).padStart(2)}${c.reset}  ` +
        `avg=${String(g.averageScore).padStart(3)}%`
    );
  }

  const displayRepos = results.filter((r) => {
    if (opts.nonCompliantOnly && r.status === 'compliant') return false;
    return r.isParent || r.status === 'partial' || opts.filter || opts.parentsOnly;
  });

  if (displayRepos.length > 0) {
    console.log(`\n${c.bold}Highlighted Repositories (Parents / Partial / Filtered):${c.reset}`);
    for (const r of displayRepos) {
      const statusColor =
        r.status === 'compliant' ? c.green : r.status === 'partial' ? c.yellow : c.red;
      const role = r.isParent ? `${c.cyan}[parent:${r.childCount}]${c.reset} ` : '';
      const legacy = r.legacyScripts.length ? ` ${c.dim}legacy: ${r.legacyScripts.join(', ')}${c.reset}` : '';
      console.log(
        `  ${statusColor}${r.status.padEnd(13)}${c.reset} ${String(r.score).padStart(3)}%  ${role}${r.path}${legacy}`
      );
    }
  }
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }

  let nodes = await discoverModules({ includeRoot: opts.includeRoot });

  if (opts.filter) {
    const f = opts.filter.toLowerCase();
    nodes = nodes.filter((n) => n.path.toLowerCase().includes(f));
  }

  let results = nodes.map(auditModule);

  if (opts.parentsOnly) {
    results = results.filter((r) => r.isParent);
  }

  const summary = summarize(results);
  const payload = { summary, results };

  printTerminalSummary(payload, opts);

  const written = [];
  if (opts.writeJson) {
    fs.mkdirSync(path.dirname(opts.outputJson), { recursive: true });
    fs.writeFileSync(opts.outputJson, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    written.push(path.relative(UBERREPO_ROOT, opts.outputJson));
  }
  if (opts.writeMd) {
    fs.mkdirSync(path.dirname(opts.outputMd), { recursive: true });
    fs.writeFileSync(opts.outputMd, renderMarkdown(payload), 'utf8');
    written.push(path.relative(UBERREPO_ROOT, opts.outputMd));
  }
  if (opts.writeHtml) {
    fs.mkdirSync(path.dirname(opts.outputHtml), { recursive: true });
    fs.writeFileSync(opts.outputHtml, renderHtml(payload), 'utf8');
    written.push(path.relative(UBERREPO_ROOT, opts.outputHtml));
  }

  if (written.length > 0) {
    console.log(`\n${c.bold}Reports written:${c.reset}`);
    for (const p of written) console.log(`  - ${p}`);
  }
  console.log('');

  if (opts.strict && summary.counts.compliant < summary.counts.total) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(`${c.red}ERROR:${c.reset} ${err.message}`);
  process.exit(1);
});
