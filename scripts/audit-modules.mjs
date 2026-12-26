#!/usr/bin/env node
/**
 * scripts/audit-modules.mjs
 *
 * Recursively discovers all modules in the uberrepo's nested git submodule tree,
 * audits each project via the GitHub CLI (`gh`) and live HTTP Pages checks,
 * writes a structured JSON audit report, and ensures a static interactive HTML
 * viewer is available to render that JSON file.
 *
 * Usage:
 *   node scripts/audit-modules.mjs [options]
 *
 * Options:
 *   -o, --output <path>       HTML viewer output path (default: reports/module-health.html)
 *   --json <path>             JSON audit data output path (default: sibling .json of --output, e.g. reports/module-health.json)
 *   --json-only, --no-html    Write only the JSON audit file (do not write/update the HTML viewer)
 *   --embed                   Embed JSON inline into the HTML file instead of loading externally
 *   --from-json <path>        Render HTML viewer for an existing JSON file (no API calls)
 *   --filter <text>           Only audit modules whose path or repo contains <text> (case-insensitive)
 *   --concurrency <n>         Max concurrent GitHub repo audits (default: 6)
 *   --list-only               Print the discovered nested submodule tree and exit
 *   --offline                 Skip `gh` API and HTTP checks (local git audit only)
 *   --no-http                 Skip live HTTP validity probes for Pages/homepage URLs
 *   --no-root                 Exclude the root uberrepo itself from the report
 *   -h, --help                Show this help text
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { renderHtmlReport } from './audit-report-html.mjs';

const execFileAsync = promisify(execFile);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const UBERREPO_ROOT = path.resolve(__dirname, '..');

const USE_COLOR = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const c = {
  reset: USE_COLOR ? '\x1b[0m' : '',
  bold: USE_COLOR ? '\x1b[1m' : '',
  dim: USE_COLOR ? '\x1b[2m' : '',
  green: USE_COLOR ? '\x1b[32m' : '',
  red: USE_COLOR ? '\x1b[31m' : '',
  yellow: USE_COLOR ? '\x1b[33m' : '',
  cyan: USE_COLOR ? '\x1b[36m' : '',
};

function printHelp() {
  console.log(`
${c.bold}Uberrepo Module Health Audit${c.reset}

Usage:
  node scripts/audit-modules.mjs [options]

Options:
  -o, --output <path>     HTML viewer path (default: reports/module-health.html)
  --json <path>           JSON audit data path (default: sibling .json of --output)
  --json-only, --no-html  Only write JSON audit data (skip HTML viewer)
  --embed                 Embed JSON inline into HTML (legacy single-file mode)
  --from-json <path>      Render HTML viewer for an existing JSON snapshot (skip API calls)
  --filter <text>         Filter modules by path or repo substring
  --concurrency <n>       Parallel GitHub API workers (default: 6)
  --list-only             Print nested submodule tree and exit
  --offline               Local git inspection only (skip gh & HTTP)
  --no-http               Skip live HTTP Pages/homepage validity probes
  --no-root               Exclude the root uberrepo entry
  -h, --help              Show this help
`.trim());
}

function deriveDefaultJsonPath(htmlPath) {
  if (/\.html?$/i.test(htmlPath)) {
    return htmlPath.replace(/\.html?$/i, '.json');
  }
  return `${htmlPath}.json`;
}

function toPosixRelative(fromDir, toFile) {
  const rel = path.relative(fromDir, toFile);
  return (rel || path.basename(toFile)).split(path.sep).join('/');
}

function writeIfChanged(filePath, content) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  if (fs.existsSync(filePath)) {
    const existing = fs.readFileSync(filePath, 'utf8');
    if (existing === content) return false;
  }
  fs.writeFileSync(filePath, content, 'utf8');
  return true;
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    output: path.join(UBERREPO_ROOT, 'reports', 'module-health.html'),
    json: null,
    jsonOnly: false,
    embed: false,
    fromJson: null,
    filter: null,
    concurrency: 6,
    listOnly: false,
    offline: false,
    http: true,
    includeRoot: true,
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if ((a === '-o' || a === '--output') && args[i + 1]) {
      opts.output = path.resolve(args[++i]);
    } else if (a.startsWith('--output=')) {
      opts.output = path.resolve(a.slice('--output='.length));
    } else if (a === '--json' && args[i + 1]) {
      opts.json = path.resolve(args[++i]);
    } else if (a.startsWith('--json=')) {
      opts.json = path.resolve(a.slice('--json='.length));
    } else if (a === '--json-only' || a === '--no-html') {
      opts.jsonOnly = true;
    } else if (a === '--embed') {
      opts.embed = true;
    } else if (a === '--from-json' && args[i + 1]) {
      opts.fromJson = path.resolve(args[++i]);
    } else if (a.startsWith('--from-json=')) {
      opts.fromJson = path.resolve(a.slice('--from-json='.length));
    } else if (a === '--filter' && args[i + 1]) {
      opts.filter = args[++i];
    } else if (a.startsWith('--filter=')) {
      opts.filter = a.slice('--filter='.length);
    } else if (a === '--concurrency' && args[i + 1]) {
      opts.concurrency = Math.max(1, Number.parseInt(args[++i], 10) || 6);
    } else if (a.startsWith('--concurrency=')) {
      opts.concurrency = Math.max(1, Number.parseInt(a.slice('--concurrency='.length), 10) || 6);
    } else if (a === '--list-only') {
      opts.listOnly = true;
    } else if (a === '--offline') {
      opts.offline = true;
    } else if (a === '--no-http') {
      opts.http = false;
    } else if (a === '--no-root') {
      opts.includeRoot = false;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }

  if (!opts.json) {
    opts.json = deriveDefaultJsonPath(opts.output);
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
 * Parse a GitHub remote URL into { owner, repo, slug, url } or null if non-GitHub.
 */
function parseGitHubRemote(remoteUrl) {
  if (!remoteUrl) return null;
  const trimmed = remoteUrl.trim();
  // Match https://github.com/owner/repo(.git), git@github.com:owner/repo(.git), ssh://git@github.com/owner/repo(.git)
  const m = trimmed.match(/github\.com[:/]([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  if (!m) return null;
  const owner = m[1];
  const repo = m[2];
  return {
    owner,
    repo,
    slug: `${owner}/${repo}`,
    url: `https://github.com/${owner}/${repo}`,
  };
}

/**
 * Fallback: read submodule URL from parent's .gitmodules when submodule is uninitialized.
 */
async function lookupGitmodulesUrl(parentAbsDir, relSubPath) {
  const gmPath = path.join(parentAbsDir, '.gitmodules');
  if (!fs.existsSync(gmPath)) return null;
  const res = await runCmd('git', ['config', '-f', gmPath, '--get-regexp', '^submodule\\..*\\.(path|url)$'], {
    cwd: parentAbsDir,
  });
  if (!res.ok) return null;

  const byName = new Map();
  for (const line of res.stdout.split('\n')) {
    const match = line.match(/^submodule\.(.+)\.(path|url)\s+(.+)$/);
    if (!match) continue;
    const [, name, key, val] = match;
    if (!byName.has(name)) byName.set(name, {});
    byName.get(name)[key] = val.trim();
  }
  for (const entry of byName.values()) {
    if (entry.path === relSubPath && entry.url) return entry.url;
  }
  return null;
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
    const headRes = await runCmd('git', ['rev-parse', 'HEAD'], { cwd: UBERREPO_ROOT });
    rawNodes.push({
      path: '.',
      absPath: UBERREPO_ROOT,
      sha: headRes.ok ? headRes.stdout.trim() : '',
      submoduleState: 'clean',
      describe: '',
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
    const [, prefix, sha, modPath, describe = ''] = m;
    rawNodes.push({
      path: modPath,
      absPath: path.join(UBERREPO_ROOT, modPath),
      sha,
      submoduleState: stateMap[prefix] || 'clean',
      describe,
    });
  }

  // Build parent-child relationships using longest directory prefix
  const nodeByPath = new Map(rawNodes.map((n) => [n.path, { ...n, parent: null, depth: 0, children: [] }]));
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

  // DFS pre-order traversal so nested children always immediately follow their parent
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
 * Inspect local git state for a single module.
 */
async function inspectLocalModule(node) {
  const initialized = node.submoduleState !== 'uninitialized' && fs.existsSync(node.absPath);
  let remoteUrl = null;
  let branch = null;
  let dirtyCount = 0;
  let hasWorkflows = false;

  if (initialized) {
    const [urlRes, brRes, stRes] = await Promise.all([
      runCmd('git', ['remote', 'get-url', 'origin'], { cwd: node.absPath }),
      runCmd('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: node.absPath }),
      runCmd('git', ['status', '--porcelain'], { cwd: node.absPath }),
    ]);

    if (urlRes.ok) remoteUrl = urlRes.stdout.trim();
    if (brRes.ok) {
      const b = brRes.stdout.trim();
      branch = b === 'HEAD' ? null : b;
    }
    if (stRes.ok) {
      dirtyCount = stRes.stdout.split('\n').filter((l) => l.trim().length > 0).length;
    }

    const wfDir = path.join(node.absPath, '.github', 'workflows');
    if (fs.existsSync(wfDir)) {
      try {
        const files = fs.readdirSync(wfDir);
        hasWorkflows = files.some((f) => /\.ya?ml$/i.test(f));
      } catch {
        hasWorkflows = false;
      }
    }
  } else if (node.parent) {
    const parentAbs = node.parent === '.' ? UBERREPO_ROOT : path.join(UBERREPO_ROOT, node.parent);
    const relFromParent = node.parent === '.' ? node.path : path.relative(parentAbs, node.absPath);
    remoteUrl = await lookupGitmodulesUrl(parentAbs, relFromParent);
  }

  const gh = parseGitHubRemote(remoteUrl);
  return {
    path: node.path,
    parent: node.parent,
    depth: node.depth,
    group: node.group,
    remoteUrl,
    repoSlug: gh?.slug || null,
    repoUrl: gh?.url || remoteUrl || null,
    owner: gh?.owner || null,
    repoName: gh?.repo || null,
    local: {
      initialized,
      submoduleState: node.submoduleState,
      sha: node.sha,
      branch,
      describe: node.describe,
      dirtyCount,
      hasWorkflows,
    },
  };
}

/**
 * Invoke `gh api` and return structured status + parsed JSON.
 */
async function ghApi(endpoint) {
  const res = await runCmd('gh', ['api', '-H', 'Accept: application/vnd.github+json', endpoint], {
    timeout: 25000,
  });
  if (res.ok) {
    try {
      return { ok: true, status: 200, data: JSON.parse(res.stdout) };
    } catch {
      return { ok: true, status: 200, data: res.stdout };
    }
  }
  const combined = `${res.stderr}\n${res.stdout}`;
  const statusMatch = combined.match(/HTTP\s+(\d{3})/) || combined.match(/"status"\s*:\s*"?(\d{3})"?/);
  const status = statusMatch ? Number.parseInt(statusMatch[1], 10) : null;
  return {
    ok: false,
    status,
    error: (res.stderr || res.stdout || 'gh api failed').trim().split('\n')[0],
  };
}

/**
 * Audit a unique GitHub repository (`owner/repo`) via `gh api`.
 */
async function auditGitHubRepo(owner, repo) {
  const base = `repos/${owner}/${repo}`;
  const repoRes = await ghApi(base);
  if (!repoRes.ok) {
    return {
      error: repoRes.error,
      status: repoRes.status,
      repo: null,
      latestRelease: null,
      latestTag: null,
      unreleased: null,
      actions: null,
      pages: null,
      openPrCount: null,
      defaultBranchSha: null,
    };
  }

  const r = repoRes.data;
  const defaultBranch = r.default_branch || 'main';

  // Parallel fetch: default branch HEAD, latest release, actions runs, pages, open PRs
  const [branchRes, latestRelRes, runsRes, pagesRes, prsRes] = await Promise.all([
    ghApi(`${base}/branches/${encodeURIComponent(defaultBranch)}`),
    ghApi(`${base}/releases/latest`),
    ghApi(`${base}/actions/runs?per_page=10`),
    ghApi(`${base}/pages`),
    ghApi(`${base}/pulls?state=open&per_page=100`),
  ]);

  const defaultBranchSha = branchRes.ok ? branchRes.data?.commit?.sha || null : null;

  // Release & Tag resolution
  let latestRelease = null;
  let latestTag = null;
  if (latestRelRes.ok && latestRelRes.data?.tag_name) {
    const rel = latestRelRes.data;
    latestRelease = {
      tag: rel.tag_name,
      name: rel.name || rel.tag_name,
      publishedAt: rel.published_at || rel.created_at,
      prerelease: Boolean(rel.prerelease),
      draft: Boolean(rel.draft),
      url: rel.html_url,
    };
  } else if (latestRelRes.status === 404) {
    // Check if there's a prerelease or at least a git tag
    const [allRelRes, tagsRes] = await Promise.all([
      ghApi(`${base}/releases?per_page=1`),
      ghApi(`${base}/tags?per_page=1`),
    ]);
    if (allRelRes.ok && Array.isArray(allRelRes.data) && allRelRes.data.length > 0) {
      const rel = allRelRes.data[0];
      latestRelease = {
        tag: rel.tag_name,
        name: rel.name || rel.tag_name,
        publishedAt: rel.published_at || rel.created_at,
        prerelease: Boolean(rel.prerelease),
        draft: Boolean(rel.draft),
        url: rel.html_url,
      };
    }
    if (tagsRes.ok && Array.isArray(tagsRes.data) && tagsRes.data.length > 0) {
      latestTag = {
        name: tagsRes.data[0].name,
        sha: tagsRes.data[0].commit?.sha || null,
      };
    }
  }

  // Unreleased commits compare
  let unreleased = { aheadBy: null, baseRef: null, compareUrl: null, commits: [], note: 'No releases or tags' };
  const compareBase = latestRelease?.tag || latestTag?.name || null;
  if (compareBase) {
    const cmpRes = await ghApi(
      `${base}/compare/${encodeURIComponent(compareBase)}...${encodeURIComponent(defaultBranch)}`
    );
    if (cmpRes.ok && cmpRes.data) {
      const d = cmpRes.data;
      const commits = (d.commits || [])
        .slice(-10)
        .reverse()
        .map((cm) => ({
          sha: (cm.sha || '').slice(0, 7),
          message: (cm.commit?.message || '').split('\n')[0],
          author: cm.commit?.author?.name || cm.author?.login || '',
          date: cm.commit?.author?.date || null,
          url: cm.html_url,
        }));
      unreleased = {
        aheadBy: typeof d.ahead_by === 'number' ? d.ahead_by : 0,
        behindBy: typeof d.behind_by === 'number' ? d.behind_by : 0,
        status: d.status,
        baseRef: compareBase,
        baseKind: latestRelease ? 'release' : 'tag',
        compareUrl: d.html_url || null,
        commits,
        note: d.ahead_by === 0 ? `Up to date with ${compareBase}` : `${d.ahead_by} commits since ${compareBase}`,
      };
    } else {
      unreleased = { aheadBy: null, baseRef: compareBase, compareUrl: null, commits: [], note: `Compare failed (${cmpRes.status || 'err'})` };
    }
  }

  // Actions runs summary
  let actions = { summary: 'none', totalRuns: 0, runs: [] };
  if (runsRes.ok && Array.isArray(runsRes.data?.workflow_runs)) {
    const rawRuns = runsRes.data.workflow_runs;
    const runs = rawRuns.slice(0, 8).map((run) => ({
      id: run.id,
      workflowId: run.workflow_id,
      name: run.name || run.display_title || 'Workflow',
      status: run.status,
      conclusion: run.conclusion,
      branch: run.head_branch,
      event: run.event,
      updatedAt: run.updated_at || run.created_at,
      url: run.html_url,
    }));

    // Evaluate health using latest run per distinct workflow
    const latestByWf = new Map();
    for (const run of runs) {
      if (!latestByWf.has(run.workflowId)) latestByWf.set(run.workflowId, run);
    }
    const latestList = [...latestByWf.values()];
    let summary = 'none';
    if (latestList.length > 0) {
      if (latestList.some((x) => ['failure', 'timed_out', 'action_required', 'startup_failure'].includes(x.conclusion))) {
        summary = 'failing';
      } else if (latestList.some((x) => ['in_progress', 'queued', 'waiting', 'requested'].includes(x.status))) {
        summary = 'in_progress';
      } else if (latestList.some((x) => x.conclusion === 'success')) {
        summary = 'passing';
      } else {
        summary = 'cancelled';
      }
    }
    actions = { summary, totalRuns: runsRes.data.total_count ?? rawRuns.length, runs };
  }

  // GitHub Pages status
  let pages = { enabled: false };
  if (pagesRes.ok && pagesRes.data) {
    const p = pagesRes.data;
    pages = {
      enabled: true,
      status: p.status || 'unknown',
      url: p.html_url || null,
      cname: p.cname || null,
      httpsEnforced: Boolean(p.https_enforced),
      httpsCertState: p.https_certificate?.state || null,
      buildType: p.build_type || null,
      sourceBranch: p.source?.branch || null,
      sourcePath: p.source?.path || null,
      buildError: null,
    };
    if (pages.buildType === 'legacy') {
      const buildRes = await ghApi(`${base}/pages/builds/latest`);
      if (buildRes.ok && buildRes.data?.error?.message) {
        pages.buildError = buildRes.data.error.message;
      }
    }
  }

  const openPrCount = prsRes.ok && Array.isArray(prsRes.data) ? prsRes.data.length : null;

  return {
    error: null,
    repo: {
      fullName: r.full_name,
      description: r.description || '',
      defaultBranch,
      archived: Boolean(r.archived),
      disabled: Boolean(r.disabled),
      private: Boolean(r.private),
      visibility: r.visibility || (r.private ? 'private' : 'public'),
      pushedAt: r.pushed_at,
      updatedAt: r.updated_at,
      stars: r.stargazers_count ?? 0,
      openIssues: r.open_issues_count ?? 0,
      homepage: r.homepage || null,
      hasPages: Boolean(r.has_pages),
      license: r.license?.spdx_id && r.license.spdx_id !== 'NOASSERTION' ? r.license.spdx_id : null,
      htmlUrl: r.html_url,
    },
    defaultBranchSha,
    latestRelease,
    latestTag,
    unreleased,
    actions,
    pages,
    openPrCount,
  };
}

/**
 * Live HTTP validity probe for a Pages or homepage URL.
 */
async function probeLiveUrl(url) {
  if (!url || !/^https?:\/\//i.test(url)) {
    return { url: url || null, checked: false };
  }
  try {
    const parsed = new URL(url);
    if (parsed.hostname === 'doi.org' || parsed.hostname.endsWith('.doi.org')) {
      return { url, checked: false, skippedReason: 'DOI citation link ignored' };
    }
  } catch {
    return { url, checked: false };
  }
  const start = Date.now();
  try {
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
      headers: {
        'User-Agent': 'cognotik-sites-module-audit/1.0',
        Accept: 'text/html,application/xhtml+xml,*/*;q=0.8',
      },
    });
    const latencyMs = Date.now() - start;
    const contentType = res.headers.get('content-type') || '';
    let title = null;
    let bodyError = null;

    if (contentType.includes('text/html')) {
      const text = (await res.text()).slice(0, 32768);
      const tm = text.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
      if (tm) title = tm[1].replace(/\s+/g, ' ').trim().slice(0, 120);
      if (/There isn't a GitHub Pages site here|Site not found\s*&middot;\s*GitHub Pages/i.test(text)) {
        bodyError = 'GitHub Pages 404 placeholder detected';
      } else if (text.trim().length < 20) {
        bodyError = 'Empty HTML response body';
      }
    }

    const ok = res.ok && !bodyError;
    return {
      url,
      finalUrl: res.url,
      checked: true,
      ok,
      status: res.status,
      latencyMs,
      contentType: contentType.split(';')[0].trim(),
      title,
      error: bodyError || (res.ok ? null : `HTTP ${res.status} ${res.statusText}`),
    };
  } catch (err) {
    return {
      url,
      checked: true,
      ok: false,
      status: null,
      latencyMs: Date.now() - start,
      error: err?.cause?.code || err?.name || err?.message || 'Request failed',
    };
  }
}

/**
 * Compute transparent health score (0-100), status, and human-readable findings.
 */
function evaluateHealth(mod) {
  const findings = [];
  let score = 100;

  const gh = mod.github;
  const repo = gh?.repo;
  const local = mod.local;

  const add = (severity, penalty, message) => {
    findings.push({ severity, message });
    score = Math.max(0, score - penalty);
  };

  if (local.submoduleState === 'conflict') {
    add('critical', 35, 'Submodule is in a git merge conflict state (U)');
  } else if (local.submoduleState === 'uninitialized') {
    add('warning', 10, 'Submodule is not initialized locally');
  } else if (local.submoduleState === 'modified') {
    add('warning', 5, 'Checked-out commit differs from parent gitlink (+); commit parent or reset');
  }

  if (local.dirtyCount > 0) {
    add('warning', 10, `Working tree has ${local.dirtyCount} uncommitted change(s)`);
  }

  if (gh?.error) {
    add('critical', 40, `GitHub API error: ${gh.error}`);
  } else if (repo) {
    if (repo.archived) {
      add('info', 0, 'Repository is archived on GitHub');
    }
    if (repo.disabled) {
      add('critical', 40, 'Repository is disabled on GitHub');
    }

    if (gh.localBehindBy > 0) {
      add('warning', 10, `Local HEAD is ${gh.localBehindBy} commit(s) behind origin/${repo.defaultBranch}`);
    }

    if (gh.actions?.summary === 'failing') {
      const failed = (gh.actions.runs || []).find((r) =>
        ['failure', 'timed_out', 'action_required', 'startup_failure'].includes(r.conclusion)
      );
      add('critical', 30, `GitHub Actions failing${failed ? ` (${failed.name})` : ''}`);
    } else if (gh.actions?.summary === 'cancelled') {
      add('warning', 5, 'Latest GitHub Actions run was cancelled');
    }

    if (gh.pages?.enabled) {
      if (gh.pages.status === 'errored' || gh.pages.buildError) {
        add('critical', 30, `GitHub Pages build errored${gh.pages.buildError ? `: ${gh.pages.buildError}` : ''}`);
      }
      if (!gh.pages.httpsEnforced) {
        add('warning', 5, 'GitHub Pages does not enforce HTTPS');
      }
    }

    if (mod.liveCheck?.checked && !mod.liveCheck.ok) {
      add('critical', 25, `Live site check failed (${mod.liveCheck.url}): ${mod.liveCheck.error}`);
    }

    if (typeof gh.unreleased?.aheadBy === 'number' && gh.unreleased.aheadBy > 0) {
      const n = gh.unreleased.aheadBy;
      add(
        n >= 10 ? 'warning' : 'info',
        n >= 10 ? 10 : 3,
        `${n} unreleased commit(s) on ${repo.defaultBranch} since ${gh.unreleased.baseRef}`
      );
    }
  }

  let status = 'healthy';
  if (repo?.archived && !findings.some((f) => f.severity === 'critical')) {
    status = 'archived';
  } else if (findings.some((f) => f.severity === 'critical')) {
    status = 'critical';
  } else if (findings.some((f) => f.severity === 'warning')) {
    status = 'warning';
  }

  return { status, score, findings };
}

/**
 * Simple concurrency-limited async map.
 */
async function mapPool(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIdx = 0;

  async function runWorker() {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  }

  const count = Math.min(concurrency, Math.max(1, items.length));
  await Promise.all(Array.from({ length: count }, () => runWorker()));
  return results;
}

function printTree(modules) {
  console.log(`${c.bold}Discovered ${modules.length} module(s) in nested submodule tree:${c.reset}\n`);
  for (const m of modules) {
    const indent = m.depth === 0 ? '' : '  '.repeat(m.depth - 1) + '└─ ';
    const stateTag =
      m.local.submoduleState === 'clean'
        ? `${c.green}clean${c.reset}`
        : m.local.submoduleState === 'modified'
          ? `${c.yellow}+gitlink${c.reset}`
          : m.local.submoduleState === 'uninitialized'
            ? `${c.yellow}uninit${c.reset}`
            : `${c.red}conflict${c.reset}`;
    const dirty = m.local.dirtyCount > 0 ? ` ${c.yellow}(${m.local.dirtyCount} dirty)${c.reset}` : '';
    const slug = m.repoSlug ? `${c.dim}[${m.repoSlug}]${c.reset}` : `${c.dim}[no github remote]${c.reset}`;
    console.log(`${c.dim}${indent}${c.reset}${c.bold}${m.path}${c.reset} ${slug} ${stateTag}${dirty}`);
  }
}

function computeSummary(modules) {
  const uniqueRepos = new Set(modules.map((m) => m.repoSlug).filter(Boolean)).size;
  let healthy = 0;
  let warning = 0;
  let critical = 0;
  let archived = 0;
  let failingActions = 0;
  let passingActions = 0;
  let withUnreleased = 0;
  let totalUnreleasedCommits = 0;
  let pagesEnabled = 0;
  let pagesHealthy = 0;
  let pagesBroken = 0;
  let localDrift = 0;
  let dirtyModules = 0;
  let behindRemote = 0;

  for (const m of modules) {
    if (m.health.status === 'healthy') healthy++;
    else if (m.health.status === 'warning') warning++;
    else if (m.health.status === 'critical') critical++;
    else if (m.health.status === 'archived') archived++;

    if (m.github?.actions?.summary === 'failing') failingActions++;
    if (m.github?.actions?.summary === 'passing') passingActions++;

    if (m.github?.unreleased?.aheadBy > 0) {
      withUnreleased++;
      totalUnreleasedCommits += m.github.unreleased.aheadBy;
    }

    if (m.github?.pages?.enabled) pagesEnabled++;
    const badPages = m.github?.pages?.enabled && (m.github.pages.status === 'errored' || m.github.pages.buildError);
    const badLive = m.liveCheck?.checked && !m.liveCheck.ok;
    if (badPages || badLive) pagesBroken++;
    else if (m.liveCheck?.checked && m.liveCheck.ok) pagesHealthy++;

    const isDirty = m.local.dirtyCount > 0;
    const isBehind = m.github?.localBehindBy > 0;
    if (isDirty) dirtyModules++;
    if (isBehind) behindRemote++;
    if (isDirty || isBehind || m.local.submoduleState !== 'clean') localDrift++;
  }

  return {
    totalModules: modules.length,
    uniqueRepos,
    healthy,
    warning,
    critical,
    archived,
    failingActions,
    passingActions,
    withUnreleased,
    totalUnreleasedCommits,
    pagesEnabled,
    pagesHealthy,
    pagesBroken,
    localDrift,
    dirtyModules,
    behindRemote,
  };
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }

  // Fast path: render HTML viewer from an existing JSON snapshot
  if (opts.fromJson) {
    const raw = JSON.parse(fs.readFileSync(opts.fromJson, 'utf8'));
    const dataUrl = toPosixRelative(path.dirname(opts.output), opts.fromJson);
    const html = renderHtmlReport({
      dataUrl,
      embedReport: opts.embed ? raw : null,
    });
    const changed = writeIfChanged(opts.output, html);
    const modeNote = opts.embed ? 'embedded JSON' : `data -> ${dataUrl}`;
    console.log(
      `${c.green}Rendered HTML viewer (${modeNote})${changed ? '' : ' [unchanged]'}:${c.reset} ${opts.output}`
    );
    return;
  }

  const startedAt = Date.now();
  console.log(`${c.cyan}Discovering nested submodule tree...${c.reset}`);
  const rawNodes = await discoverModules({ includeRoot: opts.includeRoot });

  // Inspect local git state for all nodes in parallel
  let modules = await mapPool(rawNodes, 12, (node) => inspectLocalModule(node));

  if (opts.filter) {
    const q = opts.filter.toLowerCase();
    modules = modules.filter(
      (m) => m.path.toLowerCase().includes(q) || (m.repoSlug && m.repoSlug.toLowerCase().includes(q))
    );
  }

  if (opts.listOnly) {
    printTree(modules);
    return;
  }

  // Track duplicate repos (e.g., QQN/qqn-jax and QQN/qqn-llm/qqn-jax)
  const firstSeenPathBySlug = new Map();
  const uniqueRepos = [];
  for (const m of modules) {
    if (!m.repoSlug) continue;
    if (!firstSeenPathBySlug.has(m.repoSlug)) {
      firstSeenPathBySlug.set(m.repoSlug, m.path);
      uniqueRepos.push({ slug: m.repoSlug, owner: m.owner, repo: m.repoName });
    } else {
      m.duplicateOf = firstSeenPathBySlug.get(m.repoSlug);
    }
  }

  let rateLimit = null;
  const ghCache = new Map();
  const liveCache = new Map();

  if (!opts.offline) {
    // Verify `gh` is authenticated before making hundreds of API calls
    const authRes = await runCmd('gh', ['auth', 'status']);
    if (!authRes.ok) {
      throw new Error(
        `GitHub CLI (\`gh\`) is not authenticated. Run \`gh auth login\` first, or pass \`--offline\` for a local-only report.\n${authRes.stderr.trim()}`
      );
    }

    console.log(
      `${c.cyan}Auditing ${uniqueRepos.length} unique GitHub repo(s) across ${modules.length} module(s) (concurrency=${opts.concurrency})...${c.reset}`
    );

    let doneCount = 0;
    await mapPool(uniqueRepos, opts.concurrency, async ({ slug, owner, repo }) => {
      const ghData = await auditGitHubRepo(owner, repo);
      ghCache.set(slug, ghData);

      // Probe live Pages or homepage URL once per unique repo
      const targetUrl = ghData.pages?.url || (ghData.repo?.homepage && /^https?:\/\//i.test(ghData.repo.homepage) ? ghData.repo.homepage : null);
      if (opts.http && targetUrl) {
        liveCache.set(slug, await probeLiveUrl(targetUrl));
      } else {
        liveCache.set(slug, { url: targetUrl, checked: false });
      }

      doneCount++;
      const statusMark = ghData.error
        ? `${c.red}ERR${c.reset}`
        : ghData.actions?.summary === 'failing'
          ? `${c.red}CI!${c.reset}`
          : `${c.green}OK${c.reset}`;
      if (process.stdout.isTTY) {
        process.stdout.write(`\r  [${doneCount}/${uniqueRepos.length}] ${slug.padEnd(42)} ${statusMark}   `);
      } else if (doneCount % 10 === 0 || doneCount === uniqueRepos.length) {
        console.log(`  [${doneCount}/${uniqueRepos.length}] ${slug} (${ghData.error ? 'ERR' : 'OK'})`);
      }
    });
    if (process.stdout.isTTY) process.stdout.write('\n');

    // Compare each module's local HEAD SHA against remote default branch HEAD when different
    const behindChecks = modules.filter((m) => {
      const gh = m.repoSlug ? ghCache.get(m.repoSlug) : null;
      return (
        gh &&
        !gh.error &&
        gh.defaultBranchSha &&
        m.local.sha &&
        m.local.sha !== gh.defaultBranchSha
      );
    });
    const behindCache = new Map();
    if (behindChecks.length > 0) {
      await mapPool(behindChecks, opts.concurrency, async (m) => {
        const gh = ghCache.get(m.repoSlug);
        const key = `${m.repoSlug}@${m.local.sha}`;
        if (behindCache.has(key)) return;
        const cmp = await ghApi(`repos/${m.owner}/${m.repoName}/compare/${m.local.sha}...${gh.defaultBranchSha}`);
        behindCache.set(key, cmp.ok && typeof cmp.data?.ahead_by === 'number' ? cmp.data.ahead_by : null);
      });
    }

    for (const m of modules) {
      const ghBase = m.repoSlug ? ghCache.get(m.repoSlug) : null;
      if (ghBase) {
        const key = `${m.repoSlug}@${m.local.sha}`;
        m.github = {
          ...ghBase,
          localBehindBy: behindCache.has(key) ? behindCache.get(key) : 0,
        };
      } else {
        m.github = null;
      }
      m.liveCheck = m.repoSlug ? liveCache.get(m.repoSlug) || { url: null, checked: false } : { url: null, checked: false };
      m.health = evaluateHealth(m);
    }

    // Check remaining API quota
    const rl = await ghApi('rate_limit');
    if (rl.ok && rl.data?.resources?.core) {
      rateLimit = {
        limit: rl.data.resources.core.limit,
        remaining: rl.data.resources.core.remaining,
        resetAt: new Date(rl.data.resources.core.reset * 1000).toISOString(),
      };
    }
  } else {
    console.log(`${c.yellow}Offline mode: skipping GitHub API & live HTTP checks.${c.reset}`);
    for (const m of modules) {
      m.github = null;
      m.liveCheck = { url: null, checked: false };
      m.health = evaluateHealth(m);
    }
  }

  const report = {
    meta: {
      rootName: path.basename(UBERREPO_ROOT),
      rootPath: UBERREPO_ROOT,
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      offline: opts.offline,
      httpChecked: !opts.offline && opts.http,
      filter: opts.filter,
      rateLimit,
    },
    summary: computeSummary(modules),
    modules,
  };

  fs.mkdirSync(path.dirname(opts.json), { recursive: true });
  fs.writeFileSync(opts.json, JSON.stringify(report, null, 2), 'utf8');

  let htmlChanged = false;
  let dataUrl = null;
  if (!opts.jsonOnly) {
    dataUrl = toPosixRelative(path.dirname(opts.output), opts.json);
    const html = renderHtmlReport({
      dataUrl,
      embedReport: opts.embed ? report : null,
    });
    htmlChanged = writeIfChanged(opts.output, html);
  }

  const s = report.summary;
  console.log('');
  console.log(`${c.bold}Audit Complete${c.reset} (${((Date.now() - startedAt) / 1000).toFixed(1)}s)`);
  console.log(
    `  Modules: ${c.bold}${s.totalModules}${c.reset} (${s.uniqueRepos} unique repos) · ` +
      `${c.green}${s.healthy} healthy${c.reset} · ` +
      `${c.yellow}${s.warning} warning${c.reset} · ` +
      `${c.red}${s.critical} critical${c.reset}` +
      (s.archived ? ` · ${c.dim}${s.archived} archived${c.reset}` : '')
  );
  if (!opts.offline) {
    console.log(
      `  Actions: ${s.passingActions} passing, ${s.failingActions > 0 ? c.red : c.green}${s.failingActions} failing${c.reset} · ` +
        `Unreleased: ${s.withUnreleased} repo(s) (${s.totalUnreleasedCommits} commits) · ` +
        `Pages/Live: ${s.pagesHealthy} OK, ${s.pagesBroken > 0 ? c.red : c.green}${s.pagesBroken} broken${c.reset}`
    );
  }
  console.log(`  JSON Data:   ${c.cyan}${opts.json}${c.reset}`);
  if (!opts.jsonOnly) {
    const modeLabel = opts.embed
      ? 'embedded'
      : htmlChanged
        ? `static viewer -> ${dataUrl}`
        : `static viewer -> ${dataUrl}, unchanged`;
    console.log(`  HTML Viewer: ${c.cyan}${opts.output}${c.reset} ${c.dim}(${modeLabel})${c.reset}`);
  }
}

main().catch((err) => {
  console.error(`${c.red}Error:${c.reset} ${err.message}`);
  process.exit(1);
});
