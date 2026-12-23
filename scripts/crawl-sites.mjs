#!/usr/bin/env node
/**
 * scripts/crawl-sites.mjs
 *
 * Crawls all Cognotik Web Ring sites (games, math, tools, essays), recursively
 * discovers and crawls linked `*.cognotik.com` subdomains, and includes all
 * GitHub Pages sites listed in `reports/module-health.json`.
 *
 * Uses Site Doctor (`Tools/tools/site-doctor/target/release/sitedr`) for HTTP/TLS/SEO/
 * sitemap/robots/AI diagnostics and Playwright for rendering every discovered page,
 * capturing a screenshot snapshot, and recording all console logs, uncaught page errors,
 * and failed network requests.
 *
 * Generates:
 *   - reports/site-map.json      (raw crawl + diagnostic + Playwright payload)
 *   - reports/site-map.html      (self-contained interactive page-level map dashboard)
 *   - reports/snapshots/...      (Playwright JPEG snapshots per page)
 *
 * Usage:
 *   node scripts/crawl-sites.mjs [options]
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { createRequire } from 'node:module';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { SITES, UBERREPO_ROOT } from './sites.mjs';
import { renderCrawlHtmlReport } from './crawl-report-html.mjs';
import { createIconProber } from '../Tools/tools/site-doctor/worker/icon-probe.mjs';
import { collapseGithubPagesSites } from '../Tools/tools/site-doctor/worker/site-grouping.mjs';

const iconProber = createIconProber();

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DEFAULT_SITEDR_BIN = path.join(
  UBERREPO_ROOT,
  'Tools',
  'tools',
  'site-doctor',
  'target',
  'release',
  'sitedr'
);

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

const NON_HTML_EXT_RE =
  /\.(?:md|markdown|mdx|rst|tex|bib|log|yaml|yml|toml|png|jpe?g|gif|webp|avif|svg|ico|bmp|tiff|pdf|zip|gz|tar|tgz|7z|rar|mp3|wav|ogg|flac|mp4|webm|mov|avi|mkv|srt|vtt|woff2?|ttf|otf|eot|css|js|mjs|cjs|map|json|xml|rss|atom|txt|csv|tsv|wasm|bin|exe|dmg|apk|deb|rpm|webmanifest|tartlet|tcad|ecdc|ecar|bpe|stl|obj|glb|gltf|py|rs|ts|tsx|jsx|sh|sql)$/i;
const NON_HTML_BASENAME_RE = /\/(?:LICENSE|COPYING|NOTICE|AUTHORS|CHANGELOG|README|Makefile|Dockerfile)$/i;

/**
 * Domains excluded from active crawling (sitedr + Playwright).
 * Linked pages on these domains are still recorded as stub entries with full
 * incoming-link backreferences so dead/defunct links can be traced and removed.
 * Entries are exact lowercase hostnames (e.g. 'cognotik.com' matches ONLY the
 * bare domain, not '*.cognotik.com'), or '*.example.com' for wildcard suffixes.
 */
const DEFAULT_BLACKLISTED_DOMAINS = [
  'cognotik.com',
];

function normalizeBlacklistEntry(raw) {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '');
}

function isBlacklistedHost(hostname, blacklist) {
  if (!hostname || !blacklist || blacklist.size === 0) return false;
  const h = hostname.toLowerCase();
  if (blacklist.has(h)) return true;
  for (const pat of blacklist) {
    if (pat.startsWith('*.') && h.endsWith(pat.slice(1))) return true;
  }
  return false;
}

function printHelp() {
  console.log(`
${c.bold}Cognotik Site Doctor + Playwright Webring Crawler${c.reset}

Usage:
  node scripts/crawl-sites.mjs [options]

Options:
  -o, --output <path>         HTML report output path (default: reports/site-map.html)
  --json <path>               JSON report output path (default: reports/site-map.json)
  --snapshots-dir <path>      Directory for Playwright snapshots (default: reports/snapshots)
  --from-json <path>          Re-render HTML report from an existing JSON file (no crawl)
  --module-health <path>      Path to module-health.json (default: reports/module-health.json)
  --sitedr <path>             Path to sitedr binary (default: Tools/tools/site-doctor/target/release/sitedr)
  --max-pages <n>             Max pages per site (default: 120)
  --max-depth <n>             Max BFS crawl depth per site (default: 4)
  --max-query-variants <n>    Max distinct query-string variants per base path (default: 5)
  --max-orphans <n>           Max sitemap-only / JS-only extra pages per site (default: 40)
  --site-concurrency <n>      Concurrent sitedr site audits (default: 3)
  --pw-concurrency <n>        Concurrent Playwright page loads (default: 4)
  --pw-timeout <ms>           Playwright navigation timeout in ms (default: 20000)
  --filter <text>             Only crawl sites whose URL, host, or label matches <text>
  --blacklist <domains>       Comma-separated domain(s) to skip crawling (repeatable; adds to default: ${DEFAULT_BLACKLISTED_DOMAINS.join(', ')})
  --no-default-blacklist      Clear the built-in domain blacklist
  --no-github-pages           Exclude GitHub Pages sites from module-health.json
  --no-playwright             Skip Playwright rendering, snapshots, and console capture
  --no-sitemap-orphans        Skip inspecting sitemap-only orphan pages
  -h, --help                  Show this help text
`.trim());
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    output: path.join(UBERREPO_ROOT, 'reports', 'site-map.html'),
    json: path.join(UBERREPO_ROOT, 'reports', 'site-map.json'),
    snapshotsDir: path.join(UBERREPO_ROOT, 'reports', 'snapshots'),
    fromJson: null,
    moduleHealth: path.join(UBERREPO_ROOT, 'reports', 'module-health.json'),
    sitedrBin: process.env.SITEDR_BIN || DEFAULT_SITEDR_BIN,
    maxPages: 120,
    maxDepth: 4,
    maxQueryVariants: 5,
    maxOrphans: 40,
    siteConcurrency: 3,
    pwConcurrency: 4,
    pwTimeout: 20000,
    filter: null,
    blacklist: new Set(DEFAULT_BLACKLISTED_DOMAINS.map(normalizeBlacklistEntry).filter(Boolean)),
    includeGithubPages: true,
    usePlaywright: true,
    includeSitemapOrphans: true,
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
    } else if (a === '--snapshots-dir' && args[i + 1]) {
      opts.snapshotsDir = path.resolve(args[++i]);
    } else if (a.startsWith('--snapshots-dir=')) {
      opts.snapshotsDir = path.resolve(a.slice('--snapshots-dir='.length));
    } else if (a === '--from-json' && args[i + 1]) {
      opts.fromJson = path.resolve(args[++i]);
    } else if (a.startsWith('--from-json=')) {
      opts.fromJson = path.resolve(a.slice('--from-json='.length));
    } else if (a === '--module-health' && args[i + 1]) {
      opts.moduleHealth = path.resolve(args[++i]);
    } else if (a.startsWith('--module-health=')) {
      opts.moduleHealth = path.resolve(a.slice('--module-health='.length));
    } else if (a === '--sitedr' && args[i + 1]) {
      opts.sitedrBin = path.resolve(args[++i]);
    } else if (a.startsWith('--sitedr=')) {
      opts.sitedrBin = path.resolve(a.slice('--sitedr='.length));
    } else if (a === '--max-pages' && args[i + 1]) {
      opts.maxPages = Math.max(1, Number.parseInt(args[++i], 10) || 120);
    } else if (a.startsWith('--max-pages=')) {
      opts.maxPages = Math.max(1, Number.parseInt(a.slice('--max-pages='.length), 10) || 120);
    } else if (a === '--max-depth' && args[i + 1]) {
      const v = Number.parseInt(args[++i], 10);
      opts.maxDepth = Number.isNaN(v) ? 4 : Math.max(0, v);
    } else if (a.startsWith('--max-depth=')) {
      const v = Number.parseInt(a.slice('--max-depth='.length), 10);
      opts.maxDepth = Number.isNaN(v) ? 4 : Math.max(0, v);
    } else if (a === '--max-query-variants' && args[i + 1]) {
      const v = Number.parseInt(args[++i], 10);
      opts.maxQueryVariants = Number.isNaN(v) ? 5 : Math.max(0, v);
    } else if (a.startsWith('--max-query-variants=')) {
      const v = Number.parseInt(a.slice('--max-query-variants='.length), 10);
      opts.maxQueryVariants = Number.isNaN(v) ? 5 : Math.max(0, v);
    } else if (a === '--max-orphans' && args[i + 1]) {
      const v = Number.parseInt(args[++i], 10);
      opts.maxOrphans = Number.isNaN(v) ? 40 : Math.max(0, v);
    } else if (a.startsWith('--max-orphans=')) {
      const v = Number.parseInt(a.slice('--max-orphans='.length), 10);
      opts.maxOrphans = Number.isNaN(v) ? 40 : Math.max(0, v);
    } else if (a === '--site-concurrency' && args[i + 1]) {
      opts.siteConcurrency = Math.max(1, Number.parseInt(args[++i], 10) || 3);
    } else if (a.startsWith('--site-concurrency=')) {
      opts.siteConcurrency = Math.max(1, Number.parseInt(a.slice('--site-concurrency='.length), 10) || 3);
    } else if (a === '--pw-concurrency' && args[i + 1]) {
      opts.pwConcurrency = Math.max(1, Number.parseInt(args[++i], 10) || 4);
    } else if (a.startsWith('--pw-concurrency=')) {
      opts.pwConcurrency = Math.max(1, Number.parseInt(a.slice('--pw-concurrency='.length), 10) || 4);
    } else if (a === '--pw-timeout' && args[i + 1]) {
      opts.pwTimeout = Math.max(3000, Number.parseInt(args[++i], 10) || 20000);
    } else if (a.startsWith('--pw-timeout=')) {
      opts.pwTimeout = Math.max(3000, Number.parseInt(a.slice('--pw-timeout='.length), 10) || 20000);
    } else if (a === '--filter' && args[i + 1]) {
      opts.filter = args[++i];
    } else if (a.startsWith('--filter=')) {
      opts.filter = a.slice('--filter='.length);
    } else if (a === '--blacklist' && args[i + 1]) {
      for (const d of args[++i].split(',')) {
        const norm = normalizeBlacklistEntry(d);
        if (norm) opts.blacklist.add(norm);
      }
    } else if (a.startsWith('--blacklist=')) {
      for (const d of a.slice('--blacklist='.length).split(',')) {
        const norm = normalizeBlacklistEntry(d);
        if (norm) opts.blacklist.add(norm);
      }
    } else if (a === '--no-default-blacklist') {
      for (const d of DEFAULT_BLACKLISTED_DOMAINS) {
        opts.blacklist.delete(normalizeBlacklistEntry(d));
      }
    } else if (a === '--no-github-pages') {
      opts.includeGithubPages = false;
    } else if (a === '--no-playwright') {
      opts.usePlaywright = false;
    } else if (a === '--no-sitemap-orphans') {
      opts.includeSitemapOrphans = false;
    } else {
      throw new Error(`Unknown argument: ${a}`);
    }
  }
  return opts;
}

function isCognotikHost(hostname) {
  if (!hostname) return false;
  const h = hostname.toLowerCase();
  return h === 'cognotik.com' || h.endsWith('.cognotik.com');
}

function isHtmlLikeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (NON_HTML_EXT_RE.test(u.pathname)) return false;
    if (NON_HTML_BASENAME_RE.test(u.pathname)) return false;
    return true;
  } catch {
    return false;
  }
}

function normalizePageUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
    u.hash = '';
    if (isCognotikHost(u.hostname)) {
      u.protocol = 'https:';
    }
    // Collapse /index.html to /
    if (u.pathname.endsWith('/index.html')) {
      u.pathname = u.pathname.slice(0, -'index.html'.length);
    }
    return u.toString();
  } catch {
    return null;
  }
}

function pageKey(rawUrl) {
  const norm = normalizePageUrl(rawUrl);
  if (!norm) return String(rawUrl || '').trim();
  return norm.replace(/\/+$/, '');
}

function slugifySite(siteKey) {
  return siteKey
    .replace(/^https?:\/\//i, '')
    .replace(/[^a-z0-9]+/gi, '-')
    .replace(/^-+|-+$/g, '')
    .toLowerCase()
    .slice(0, 80);
}

function hashShort(str) {
  return crypto.createHash('sha1').update(String(str)).digest('hex').slice(0, 12);
}

/**
 * Derive canonical site descriptor key & seed URL for a `*.cognotik.com` host.
 */
function cognotikSiteKey(hostname) {
  return `https://${hostname.toLowerCase()}/`;
}

/**
 * Derive canonical site key & scope prefix for a GitHub Pages URL.
 */
function githubPagesSiteDescriptor(rawUrl, mod) {
  const u = new URL(rawUrl);
  if (isCognotikHost(u.hostname)) {
    return {
      key: cognotikSiteKey(u.hostname),
      seedUrl: cognotikSiteKey(u.hostname),
      host: u.hostname.toLowerCase(),
      scopePrefix: '/',
      category: 'cognotik-linked',
      label: mod?.path || u.hostname.toLowerCase(),
      modulePath: mod?.path || null,
      repoSlug: mod?.repoSlug || null,
    };
  }
  // Ensure trailing slash on base path (e.g., /0x800/)
  let basePath = u.pathname || '/';
  if (!basePath.endsWith('/')) basePath += '/';
  const seedUrl = `https://${u.hostname.toLowerCase()}${basePath}`;
  return {
    key: seedUrl,
    seedUrl,
    host: u.hostname.toLowerCase(),
    scopePrefix: basePath,
    category: 'github-pages',
    label: mod?.path || `${u.hostname}${basePath}`,
    modulePath: mod?.path || null,
    repoSlug: mod?.repoSlug || null,
  };
}

/**
 * Check if a URL belongs within a site's crawl scope.
 */
function isInSiteScope(rawUrl, site) {
  try {
    const u = new URL(rawUrl);
    if (u.hostname.toLowerCase() !== site.host.toLowerCase()) return false;
    if (site.scopePrefix && site.scopePrefix !== '/') {
      const p = u.pathname.endsWith('/') ? u.pathname : `${u.pathname}/`;
      return p.startsWith(site.scopePrefix) || u.pathname === site.scopePrefix.slice(0, -1);
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Build initial seed site list from scripts/sites.mjs (webring) + reports/module-health.json (GitHub Pages).
 */
function loadSeedSites(opts) {
  const sitesByKey = new Map();

  // 1. Canonical Webring sites
  for (const s of SITES) {
    const key = cognotikSiteKey(s.host);
    sitesByKey.set(key, {
      key,
      seedUrl: key,
      host: s.host.toLowerCase(),
      scopePrefix: '/',
      category: 'webring',
      label: s.name,
      shortName: s.shortName,
      modulePath: s.dir,
      repoSlug: null,
      discoveredFrom: ['webring'],
    });
  }

  // 2. GitHub Pages sites (and any *.cognotik.com homepages) from module-health.json
  if (opts.includeGithubPages && fs.existsSync(opts.moduleHealth)) {
    const mh = JSON.parse(fs.readFileSync(opts.moduleHealth, 'utf8'));
    for (const mod of mh.modules || []) {
      const pagesUrl = mod.github?.pages?.enabled ? mod.github.pages.url : null;
      if (pagesUrl) {
        try {
          const desc = githubPagesSiteDescriptor(pagesUrl, mod);
          const existing = sitesByKey.get(desc.key);
          if (existing) {
            if (!existing.repoSlug && desc.repoSlug) existing.repoSlug = desc.repoSlug;
            if (!existing.discoveredFrom.includes('module-health')) {
              existing.discoveredFrom.push('module-health');
            }
          } else {
            sitesByKey.set(desc.key, {
              ...desc,
              shortName: desc.label,
              discoveredFrom: ['module-health'],
            });
          }
        } catch {
          // ignore malformed URL
        }
      }

      // Also capture any *.cognotik.com homepage declared in module-health.json
      const homepage = mod.github?.repo?.homepage;
      if (homepage && /^https?:\/\//i.test(homepage)) {
        try {
          const u = new URL(homepage);
          if (isCognotikHost(u.hostname)) {
            const key = cognotikSiteKey(u.hostname);
            if (!sitesByKey.has(key)) {
              sitesByKey.set(key, {
                key,
                seedUrl: key,
                host: u.hostname.toLowerCase(),
                scopePrefix: '/',
                category: 'cognotik-linked',
                label: mod.path || u.hostname.toLowerCase(),
                shortName: u.hostname.toLowerCase(),
                modulePath: mod.path || null,
                repoSlug: mod.repoSlug || null,
                discoveredFrom: [`module-health:${mod.path}`],
              });
            }
          }
        } catch {
          // ignore
        }
      }
    }
  }

  return [...sitesByKey.values()];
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

/**
 * Invoke `sitedr audit` for a single site and return parsed SiteAuditReport JSON.
 */
function isHtmlContentType(ct) {
  if (!ct) return true;
  const lower = String(ct).toLowerCase();
  return lower.includes('text/html') || lower.includes('application/xhtml');
}

function createQueryVariantTracker(maxVariants) {
  const byBase = new Map();
  return function allowUrl(rawUrl) {
    try {
      const u = new URL(rawUrl);
      if (!u.search || u.search === '?') return true;
      const base = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;
      let seen = byBase.get(base);
      if (!seen) {
        seen = new Set();
        byBase.set(base, seen);
      }
      if (seen.has(u.search)) return true;
      if (seen.size >= maxVariants) return false;
      seen.add(u.search);
      return true;
    } catch {
      return false;
    }
  };
}

async function runSitedrAudit(sitedrBin, seedUrl, { maxPages, maxDepth, maxQueryVariants }) {
  const tmpFile = path.join(os.tmpdir(), `sitedr-audit-${hashShort(seedUrl)}-${Date.now()}.json`);
  try {
    const { stderr } = await execFileAsync(
      sitedrBin,
      [
        'audit',
        seedUrl,
        '--max-pages',
        String(maxPages),
        '--max-depth',
        String(maxDepth),
        '--max-query-variants',
        String(maxQueryVariants),
        '--concurrency',
        '6',
        '--browser',
        'off',
        '--format',
        'json',
        '--out',
        tmpFile,
      ],
      {
        timeout: 180_000,
        maxBuffer: 32 * 1024 * 1024,
      }
    );
    const raw = fs.readFileSync(tmpFile, 'utf8');
    return { ok: true, report: JSON.parse(raw), stderr: stderr.trim() };
  } catch (err) {
    return {
      ok: false,
      report: null,
      error: (err.stderr || err.message || String(err)).trim().split('\n')[0],
    };
  } finally {
    try {
      if (fs.existsSync(tmpFile)) fs.unlinkSync(tmpFile);
    } catch {
      // ignore cleanup errors
    }
  }
}

/**
 * Invoke `sitedr preview --json <url>` for a single extra page (e.g. sitemap orphan or JS-discovered page).
 */
async function runSitedrPreview(sitedrBin, url) {
  try {
    const { stdout } = await execFileAsync(sitedrBin, ['preview', url, '--json'], {
      timeout: 35_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    return { ok: true, page: JSON.parse(stdout) };
  } catch (err) {
    return {
      ok: false,
      page: null,
      error: (err.stderr || err.message || String(err)).trim().split('\n')[0],
    };
  }
}

/**
 * Resolve Playwright module from site-doctor worker or workspace.
 */
function loadPlaywright() {
  const candidates = [
    path.join(UBERREPO_ROOT, 'Tools', 'tools', 'site-doctor', 'worker', 'node_modules', 'playwright'),
    path.join(UBERREPO_ROOT, 'Tools', 'tools', 'site-doctor', 'worker', 'node_modules', 'playwright-core'),
    path.join(UBERREPO_ROOT, 'node_modules', 'playwright'),
    'playwright',
    'playwright-core',
  ];
  for (const cand of candidates) {
    try {
      return require(cand);
    } catch {
      // try next
    }
  }
  throw new Error(
    'Playwright not found. Install dependencies in Tools/tools/site-doctor/worker (`npm install`).'
  );
}

/**
 * Find a cached Chromium executable in ~/.cache/ms-playwright as fallback if default launch fails.
 */
function findCachedChromium() {
  const cacheDir = path.join(os.homedir(), '.cache', 'ms-playwright');
  if (!fs.existsSync(cacheDir)) return null;
  const entries = fs
    .readdirSync(cacheDir)
    .filter((d) => /^chromium(?:_headless_shell)?-\d+$/.test(d))
    .sort()
    .reverse();

  const relCandidates = [
    'chrome-linux/chrome',
    'chrome-linux64/chrome',
    'chrome-headless-shell-linux64/chrome-headless-shell',
    'chrome-linux/headless_shell',
  ];

  for (const dir of entries) {
    for (const rel of relCandidates) {
      const full = path.join(cacheDir, dir, rel);
      if (fs.existsSync(full)) return full;
    }
  }
  return null;
}

async function launchBrowser() {
  const pw = loadPlaywright();
  const launchOpts = {
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  };
  try {
    return await pw.chromium.launch(launchOpts);
  } catch (err) {
    const cached = findCachedChromium();
    if (cached) {
      console.log(`${c.dim}  Using cached Chromium executable: ${cached}${c.reset}`);
      return await pw.chromium.launch({ ...launchOpts, executablePath: cached });
    }
    throw err;
  }
}

/**
 * Visit a single URL in Playwright, take a snapshot, capture all console logs,
 * uncaught page errors, failed requests, HTTP >= 400 subresources, and rendered DOM links.
 */
async function inspectWithPlaywright(browser, url, { siteSlug, snapshotsDir, reportDir, timeoutMs }) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 800 },
    ignoreHTTPSErrors: true,
    userAgent:
      'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 SiteDoctorCrawl/1.0',
  });

  const page = await context.newPage();
  const consoleLogs = [];
  const consoleCounts = { error: 0, warning: 0, log: 0, info: 0, debug: 0, other: 0, total: 0 };
  const pageErrors = [];
  const failedRequests = [];
  const httpErrors = [];
  const navStart = Date.now();
  const reqMap = new Map();
  const networkAssets = [];

  page.on('console', (msg) => {
    const rawType = msg.type();
    const type = rawType === 'warn' ? 'warning' : rawType;
    consoleCounts.total++;
    if (type in consoleCounts) consoleCounts[type]++;
    else consoleCounts.other++;

    // Keep all errors/warnings; cap verbose info/log/debug entries at 200 total
    if (type === 'error' || type === 'warning' || consoleLogs.length < 200) {
      const loc = msg.location();
      consoleLogs.push({
        type,
        text: msg.text().slice(0, 1500),
        location: loc?.url ? `${loc.url}${loc.lineNumber ? `:${loc.lineNumber}` : ''}` : null,
      });
    }
  });

  page.on('pageerror', (err) => {
    pageErrors.push({
      message: (err?.message || String(err)).slice(0, 1500),
      stack: err?.stack ? String(err.stack).slice(0, 1500) : null,
    });
  });

  page.on('request', (req) => {
    const u = req.url();
    if (!u.startsWith('http://') && !u.startsWith('https://')) return;
    if (networkAssets.length >= 250) return;
    const entry = {
      url: u.slice(0, 320),
      fullUrl: u,
      method: req.method(),
      type: req.resourceType(),
      status: null,
      startMs: Math.max(0, Date.now() - navStart),
      durationMs: null,
      size: null,
      contentType: null,
      failure: null,
    };
    reqMap.set(req, entry);
    networkAssets.push(entry);
  });

  page.on('requestfailed', (req) => {
    const failureText = req.failure()?.errorText || 'failed';
    const entry = reqMap.get(req);
    if (entry) {
      entry.status = 0;
      entry.failure = failureText;
      entry.durationMs = Math.max(0, Date.now() - navStart - entry.startMs);
    }
    // Ignore benign aborts caused by navigation redirects
    if (failureText === 'net::ERR_ABORTED') return;
    failedRequests.push({
      url: req.url().slice(0, 500),
      method: req.method(),
      resourceType: req.resourceType(),
      failure: failureText,
    });
  });

  page.on('response', (res) => {
    const status = res.status();
    const req = res.request();
    const entry = reqMap.get(req);
    if (entry) {
      entry.status = status;
      const headers = res.headers();
      const ct = headers['content-type'];
      if (ct) entry.contentType = ct.split(';')[0].trim().slice(0, 60);
      const cl = Number.parseInt(headers['content-length'] || '', 10);
      if (!Number.isNaN(cl) && cl >= 0) entry.size = cl;
      entry.durationMs = Math.max(0, Date.now() - navStart - entry.startMs);
    }
    if (status >= 400) {
      httpErrors.push({
        url: res.url().slice(0, 500),
        status,
        statusText: res.statusText() || '',
        resourceType: req.resourceType(),
      });
    }
  });

  page.on('requestfinished', (req) => {
    const entry = reqMap.get(req);
    if (!entry) return;
    const timing = req.timing();
    if (timing && typeof timing.responseEnd === 'number' && timing.responseEnd >= 0) {
      entry.durationMs = Math.round(timing.responseEnd);
    } else {
      entry.durationMs = Math.max(0, Date.now() - navStart - entry.startMs);
    }
  });

  const start = Date.now();
  let loaded = false;
  let loadError = null;
  let httpStatus = null;
  let mainContentType = null;
  let finalUrl = url;
  let renderedTitle = null;
  let renderedLinks = [];
  let snapshotRelPath = null;
  let icons = [];
  let iconSummary = { primaryUrl: null, primaryFormat: null, totalCount: 0, okCount: 0, brokenCount: 0, uniqueHashes: 0 };

  try {
    let response = null;
    try {
      response = await page.goto(url, { waitUntil: 'networkidle', timeout: timeoutMs });
    } catch {
      response = await page.goto(url, { waitUntil: 'load', timeout: timeoutMs });
    }
    // Brief settle for async JS logs/rendering
    await page.waitForTimeout(400);

    loaded = true;
    httpStatus = response ? response.status() : null;
    mainContentType = response ? (response.headers()['content-type'] || null) : null;
    finalUrl = page.url() || url;

    const domInfo = await page.evaluate(async () => {
      const links = [];
      for (const a of document.querySelectorAll('a[href]')) {
        const href = a.href;
        if (href && (href.startsWith('http://') || href.startsWith('https://'))) {
          links.push(href);
        }
      }

      const rawIcons = [];
      const absUrl = (href, base = location.href) => {
        try { return new URL(href, base).toString(); } catch { return null; }
      };
      for (const el of document.querySelectorAll('link[rel]')) {
        const rel = (el.getAttribute('rel') || '').toLowerCase().trim();
        if (/\bicon\b|apple-touch-icon|mask-icon|fluid-icon/.test(rel)) {
          const u = absUrl(el.getAttribute('href'));
          if (u) {
            rawIcons.push({
              url: u,
              rel,
              sizes: el.getAttribute('sizes') || null,
              type: el.getAttribute('type') || null,
              purpose: null,
              source: 'html',
            });
          }
        }
      }
      const msTile = document.querySelector('meta[name="msapplication-TileImage"]')?.getAttribute('content');
      if (msTile) {
        const u = absUrl(msTile);
        if (u) rawIcons.push({ url: u, rel: 'msapplication-TileImage', sizes: null, type: null, purpose: null, source: 'meta' });
      }
      const manifestHref = document.querySelector('link[rel="manifest"]')?.getAttribute('href');
      if (manifestHref) {
        const manifestUrl = absUrl(manifestHref);
        if (manifestUrl) {
          try {
            const resp = await fetch(manifestUrl);
            if (resp.ok) {
              const mj = await resp.json();
              for (const ic of mj?.icons || []) {
                const u = absUrl(ic.src, manifestUrl);
                if (u) {
                  rawIcons.push({
                    url: u,
                    rel: 'manifest-icon',
                    sizes: ic.sizes || null,
                    type: ic.type || null,
                    purpose: ic.purpose || null,
                    source: 'manifest',
                  });
                }
              }
            }
          } catch {
            // ignore manifest fetch errors
          }
        }
      }
      const fallbackIco = absUrl('/favicon.ico', location.origin);
      if (fallbackIco) {
        rawIcons.push({ url: fallbackIco, rel: 'favicon.ico', sizes: null, type: null, purpose: null, source: 'default-fallback' });
      }

      const getMeta = (sel) => document.querySelector(sel)?.getAttribute('content') || null;
      const perfEntries = (performance.getEntriesByType('resource') || []).map((e) => ({
        name: e.name,
        startTime: Math.round(e.startTime),
        duration: Math.round(e.duration),
        transferSize: typeof e.transferSize === 'number' && e.transferSize > 0 ? e.transferSize : null,
        encodedBodySize: typeof e.encodedBodySize === 'number' && e.encodedBodySize > 0 ? e.encodedBodySize : null,
      }));
      return {
        title: document.title || null,
        links: Array.from(new Set(links)).slice(0, 500),
        rawIcons,
        meta: {
          ogTitle: getMeta('meta[property="og:title"]'),
          ogDescription: getMeta('meta[property="og:description"]'),
          ogImage: getMeta('meta[property="og:image"]'),
          twitterTitle: getMeta('meta[name="twitter:title"]'),
          twitterDescription: getMeta('meta[name="twitter:description"]'),
          twitterImage: getMeta('meta[name="twitter:image"]'),
          description: getMeta('meta[name="description"]'),
        },
        perfEntries,
      };
    });

    renderedTitle = domInfo.title;
    renderedLinks = domInfo.links;
    const iconProbeRes = await iconProber.probePageIcons(domInfo.rawIcons || []);
    icons = iconProbeRes.icons;
    iconSummary = iconProbeRes.summary;

    // Enrich networkAssets with PerformanceResourceTiming sizes & high-res timings
    const perfByUrl = new Map();
    for (const pe of domInfo.perfEntries || []) {
      if (!perfByUrl.has(pe.name)) perfByUrl.set(pe.name, pe);
    }
    for (const asset of networkAssets) {
      const pe = perfByUrl.get(asset.fullUrl);
      if (pe) {
        if (asset.size == null) asset.size = pe.transferSize ?? pe.encodedBodySize ?? null;
        if (pe.startTime >= 0) asset.startMs = pe.startTime;
        if (pe.duration >= 0) asset.durationMs = pe.duration;
      }
    }

    // Save JPEG snapshot
    const siteSnapDir = path.join(snapshotsDir, siteSlug);
    fs.mkdirSync(siteSnapDir, { recursive: true });
    const snapFile = path.join(siteSnapDir, `${hashShort(url)}.jpg`);
    await page.screenshot({
      path: snapFile,
      type: 'jpeg',
      quality: 75,
      fullPage: false,
    });
    snapshotRelPath = path.relative(reportDir, snapFile).split(path.sep).join('/');
  } catch (err) {
    loadError = (err?.message || String(err)).split('\n')[0].slice(0, 400);
    // Still attempt a screenshot on partial load if possible
    try {
      const siteSnapDir = path.join(snapshotsDir, siteSlug);
      fs.mkdirSync(siteSnapDir, { recursive: true });
      const snapFile = path.join(siteSnapDir, `${hashShort(url)}.jpg`);
      await page.screenshot({ path: snapFile, type: 'jpeg', quality: 70, fullPage: false });
      snapshotRelPath = path.relative(reportDir, snapFile).split(path.sep).join('/');
    } catch {
      // ignore
    }
  } finally {
    await context.close().catch(() => { });
  }

  const cleanAssets = networkAssets
    .filter((a) => a.failure !== 'net::ERR_ABORTED')
    .slice(0, 200)
    .map(({ fullUrl, ...rest }) => rest);

  let totalBytes = 0;
  let failedCount = 0;
  let errorStatusCount = 0;
  let slowCount = 0;
  let maxEndMs = 0;
  for (const a of cleanAssets) {
    if (typeof a.size === 'number') totalBytes += a.size;
    if (a.failure) failedCount++;
    if (typeof a.status === 'number' && a.status >= 400) errorStatusCount++;
    if (typeof a.durationMs === 'number' && a.durationMs >= 1000) slowCount++;
    const endMs = (a.startMs || 0) + (a.durationMs || 0);
    if (endMs > maxEndMs) maxEndMs = endMs;
  }

  return {
    loaded,
    loadError,
    httpStatus,
    mainContentType,
    finalUrl,
    loadTimeMs: Date.now() - start,
    renderedTitle,
    snapshotPath: snapshotRelPath,
    consoleLogs,
    consoleCounts,
    pageErrors,
    failedRequests: failedRequests.slice(0, 50),
    httpErrors: httpErrors.slice(0, 50),
    networkAssets: cleanAssets,
    networkSummary: {
      totalRequests: cleanAssets.length,
      failedCount,
      errorStatusCount,
      slowCount,
      totalBytes,
      timelineMs: maxEndMs || Date.now() - start,
    },
    icons,
    iconSummary,
    renderedLinks,
  };
}

/**
 * Compact a Site Doctor PageInspectionResult into a clean, serializable page record.
 */
function summarizeSitedrPage(p) {
  const diagnostics = (p.diagnostics || []).map((d) => ({
    id: d.rule_id || d.id,
    domain: d.domain,
    severity: d.severity,
    title: d.title,
    message: d.message,
    fix: d.remediation || d.fix || null,
  }));
  const diagCounts = { error: 0, warning: 0, info: 0, pass: 0 };
  for (const d of diagnostics) {
    if (d.severity in diagCounts) diagCounts[d.severity]++;
  }

  const outboundLinks = [];
  const allResolvedLinks = new Set();
  const cognotikLinks = new Set();
  for (const link of p.extracted?.links || []) {
    const target = link.resolved_url || link.href;
    if (!target) continue;
    try {
      const u = new URL(target);
      if (u.protocol === 'http:' || u.protocol === 'https:') {
        const norm = normalizePageUrl(u.toString());
        if (norm && isHtmlLikeUrl(norm)) allResolvedLinks.add(norm);
      }
      if (isCognotikHost(u.hostname)) {
        cognotikLinks.add(u.hostname.toLowerCase());
      }
      if (!link.is_internal && (u.protocol === 'http:' || u.protocol === 'https:')) {
        outboundLinks.push(target);
      }
    } catch {
      // ignore
    }
  }

  const socialCards = (p.social?.cards || []).map((card) => ({
    platform: card.platform,
    cardType: card.card_type,
    title: card.title || '',
    description: card.description || '',
    imageUrl: card.image_url || null,
    displayUrl: card.display_url || '',
    accentColor: card.accent_color || null,
    titleSource: card.title_source || null,
    descriptionSource: card.description_source || null,
    imageSource: card.image_source || null,
    titleTruncated: Boolean(card.title_truncated),
    descriptionTruncated: Boolean(card.description_truncated),
    imageProbe: card.image_probe
      ? {
        status: card.image_probe.status,
        contentType: card.image_probe.content_type || null,
        byteSize: card.image_probe.byte_size ?? null,
        width: card.image_probe.width ?? null,
        height: card.image_probe.height ?? null,
        error: card.image_probe.error || null,
      }
      : null,
    warnings: card.warnings || [],
  }));

  return {
    url: p.url,
    finalUrl: p.final_url || p.url,
    status: p.status ?? 0,
    title: p.extracted?.title || null,
    metaDescription: p.extracted?.meta_description || null,
    canonical: p.extracted?.canonical || null,
    wordCount: p.extracted?.word_count ?? null,
    linkCount: (p.extracted?.links || []).length,
    redirectCount: Math.max(0, (p.redirect_chain || []).length - 1),
    social: {
      cards: socialCards,
      missingTags: p.social?.missing_tags || [],
    },
    diagnostics,
    diagCounts,
    observers: (p.observers || []).map((o) => ({
      persona: o.persona,
      label: o.label,
      verdict: o.verdict,
    })),
    cognotikHostsLinked: [...cognotikLinks].sort(),
    outboundLinkCount: outboundLinks.length,
    _rawLinks: [...allResolvedLinks],
  };
}

/**
 * Resolve incoming and outgoing inter-page links across all crawled pages.
 */
function buildInterPageLinks(allPages) {
  const byKey = new Map();
  for (const p of allPages) {
    byKey.set(pageKey(p.finalUrl), p);
    p.links = {
      outgoing: [],
      incoming: [],
      outgoingCount: 0,
      incomingCount: 0,
      inCrawlOutCount: 0,
      externalOutCount: 0,
    };
  }

  for (const p of allPages) {
    const srcKey = pageKey(p.finalUrl);
    const rawSet = new Set();
    for (const u of p.sitedr?._rawLinks || []) rawSet.add(u);
    for (const u of p._pwLinks || []) rawSet.add(u);

    const seenTargetKeys = new Set();
    const inCrawlOut = [];
    const extOut = [];

    for (const rawUrl of rawSet) {
      const norm = normalizePageUrl(rawUrl);
      if (!norm || !isHtmlLikeUrl(norm)) continue;
      const tKey = pageKey(norm);
      if (tKey === srcKey || seenTargetKeys.has(tKey)) continue;
      seenTargetKeys.add(tKey);

      const targetPage = byKey.get(tKey);
      if (targetPage) {
        const sameSite = targetPage.siteKey === p.siteKey;
        inCrawlOut.push({
          url: targetPage.finalUrl,
          title: targetPage.playwright?.renderedTitle || targetPage.sitedr?.title || null,
          siteKey: targetPage.siteKey,
          sameSite,
          inCrawl: true,
        });
        targetPage.links.incoming.push({
          url: p.finalUrl,
          title: p.playwright?.renderedTitle || p.sitedr?.title || null,
          siteKey: p.siteKey,
          sameSite,
        });
      } else {
        let sameSite = false;
        try {
          sameSite = new URL(norm).hostname.toLowerCase() === p.siteHost.toLowerCase();
        } catch {
          // ignore
        }
        extOut.push({
          url: norm,
          title: null,
          siteKey: null,
          sameSite,
          inCrawl: false,
        });
      }
    }

    p.links.inCrawlOutCount = inCrawlOut.length;
    p.links.externalOutCount = extOut.length;
    p.links.outgoingCount = inCrawlOut.length + extOut.length;
    // Keep all in-crawl links (lossless for page graph) + up to 60 external links
    p.links.outgoing = [...inCrawlOut, ...extOut.slice(0, 60)];

    if (p.sitedr) delete p.sitedr._rawLinks;
    delete p._pwLinks;
  }

  for (const p of allPages) {
    p.links.incomingCount = p.links.incoming.length;
  }
}

/**
 * Compute page-level health status and human-readable issues list.
 */
function evaluatePageHealth(page) {
  if (page.blacklisted) {
    const incoming = page.links?.incoming || [];
    const sample = incoming.length > 0 ? ` (e.g. ${incoming[0].url})` : '';
    return {
      status: 'warning',
      issues: [
        {
          severity: 'warning',
          source: 'blacklist',
          message:
            incoming.length > 0
              ? `Blacklisted domain (not crawled); linked from ${incoming.length} page(s)${sample}`
              : 'Blacklisted domain (not crawled)',
        },
      ],
    };
  }

  const issues = [];
  const status = page.httpStatus ?? page.sitedr?.status ?? 0;

  if (status === 0 || status >= 400) {
    issues.push({
      severity: 'error',
      source: 'http',
      message: status === 0 ? 'HTTP fetch failed / unreachable' : `HTTP ${status} response`,
    });
  }

  if (page.playwright) {
    const pw = page.playwright;
    if (!pw.loaded && pw.loadError) {
      issues.push({ severity: 'error', source: 'playwright', message: `Playwright load error: ${pw.loadError}` });
    }
    if (pw.pageErrors.length > 0) {
      issues.push({
        severity: 'error',
        source: 'pageerror',
        message: `${pw.pageErrors.length} uncaught page error(s): ${pw.pageErrors[0].message.slice(0, 140)}`,
      });
    }
    if (pw.consoleCounts.error > 0) {
      const firstErr = pw.consoleLogs.find((l) => l.type === 'error');
      issues.push({
        severity: 'error',
        source: 'console.error',
        message: `${pw.consoleCounts.error} console error(s)${firstErr ? `: ${firstErr.text.slice(0, 140)}` : ''}`,
      });
    }
    if (pw.consoleCounts.warning > 0) {
      const firstWarn = pw.consoleLogs.find((l) => l.type === 'warning');
      issues.push({
        severity: 'warning',
        source: 'console.warn',
        message: `${pw.consoleCounts.warning} console warning(s)${firstWarn ? `: ${firstWarn.text.slice(0, 140)}` : ''}`,
      });
    }
    if (pw.failedRequests.length > 0) {
      issues.push({
        severity: 'warning',
        source: 'network',
        message: `${pw.failedRequests.length} failed network request(s) (e.g. ${pw.failedRequests[0].url.slice(0, 90)})`,
      });
    }
    if (pw.httpErrors.length > 0) {
      const nonMain = pw.httpErrors.filter((e) => pageKey(e.url) !== pageKey(page.finalUrl));
      if (nonMain.length > 0) {
        issues.push({
          severity: 'warning',
          source: 'subresource',
          message: `${nonMain.length} subresource HTTP error(s) (e.g. HTTP ${nonMain[0].status} ${nonMain[0].url.slice(0, 90)})`,
        });
      }
    }
  }

  if (page.sitedr) {
    if (page.sitedr.diagCounts.error > 0) {
      const first = page.sitedr.diagnostics.find((d) => d.severity === 'error');
      issues.push({
        severity: 'error',
        source: 'sitedr',
        message: `${page.sitedr.diagCounts.error} Site Doctor error(s)${first ? `: ${first.title}` : ''}`,
      });
    }
    if (page.sitedr.diagCounts.warning > 0) {
      const first = page.sitedr.diagnostics.find((d) => d.severity === 'warning');
      issues.push({
        severity: 'warning',
        source: 'sitedr',
        message: `${page.sitedr.diagCounts.warning} Site Doctor warning(s)${first ? `: ${first.title}` : ''}`,
      });
    }
  }

  let healthStatus = 'healthy';
  if (issues.some((i) => i.severity === 'error')) healthStatus = 'error';
  else if (issues.some((i) => i.severity === 'warning')) healthStatus = 'warning';

  return { status: healthStatus, issues };
}

/**
 * Compute aggregate summary across all sites and pages.
 */
function computeSummary(sites, pages) {
  let healthyPages = 0;
  let warningPages = 0;
  let errorPages = 0;
  let httpErrorPages = 0;
  let pagesWithConsoleErrors = 0;
  let pagesWithConsoleWarnings = 0;
  let pagesWithPageErrors = 0;
  let totalConsoleErrors = 0;
  let totalConsoleWarnings = 0;
  let totalPageErrors = 0;
  let totalFailedRequests = 0;
  let totalSitedrErrors = 0;
  let totalSitedrWarnings = 0;
  let snapshotsCaptured = 0;
  let blacklistedPages = 0;

  for (const p of pages) {
    if (p.health.status === 'healthy') healthyPages++;
    else if (p.health.status === 'warning') warningPages++;
    else if (p.health.status === 'error') errorPages++;

    if (p.blacklisted) {
      blacklistedPages++;
      continue;
    }

    const st = p.httpStatus ?? p.sitedr?.status ?? 0;
    if (st === 0 || st >= 400) httpErrorPages++;

    if (p.playwright) {
      if (p.playwright.snapshotPath) snapshotsCaptured++;
      if (p.playwright.consoleCounts.error > 0) pagesWithConsoleErrors++;
      if (p.playwright.consoleCounts.warning > 0) pagesWithConsoleWarnings++;
      if (p.playwright.pageErrors.length > 0) pagesWithPageErrors++;
      totalConsoleErrors += p.playwright.consoleCounts.error;
      totalConsoleWarnings += p.playwright.consoleCounts.warning;
      totalPageErrors += p.playwright.pageErrors.length;
      totalFailedRequests += p.playwright.failedRequests.length;
    }

    if (p.sitedr) {
      totalSitedrErrors += p.sitedr.diagCounts.error;
      totalSitedrWarnings += p.sitedr.diagCounts.warning;
    }
  }

  const byCategory = {
    webring: sites.filter((s) => s.category === 'webring').length,
    cognotikLinked: sites.filter((s) => s.category === 'cognotik-linked').length,
    githubPages: sites.filter((s) => s.category === 'github-pages').length,
  };

  return {
    totalSites: sites.length,
    blacklistedSites: sites.filter((s) => s.blacklisted).length,
    byCategory,
    totalPages: pages.length,
    blacklistedPages,
    healthyPages,
    warningPages,
    errorPages,
    httpErrorPages,
    snapshotsCaptured,
    pagesWithConsoleErrors,
    pagesWithConsoleWarnings,
    pagesWithPageErrors,
    totalConsoleErrors,
    totalConsoleWarnings,
    totalPageErrors,
    totalFailedRequests,
    totalSitedrErrors,
    totalSitedrWarnings,
  };
}

function printConsoleSummary(report) {
  const s = report.summary;
  console.log(`\n${c.bold}Site Map Crawl Summary${c.reset}`);
  console.log(
    `  Sites: ${c.bold}${s.totalSites}${c.reset} ` +
    `(Webring: ${s.byCategory.webring}, Discovered *.cognotik.com: ${s.byCategory.cognotikLinked}, GitHub Pages: ${s.byCategory.githubPages})`
  );
  console.log(
    `  Pages: ${c.bold}${s.totalPages}${c.reset}  ` +
    `${c.green}Healthy: ${s.healthyPages}${c.reset}  ` +
    `${c.yellow}Warning: ${s.warningPages}${c.reset}  ` +
    `${c.red}Error: ${s.errorPages}${c.reset}  ` +
    `Snapshots: ${s.snapshotsCaptured}`
  );
  console.log(
    `  Playwright Runtime: ` +
    `${c.red}Console Errors: ${s.totalConsoleErrors} (${s.pagesWithConsoleErrors} pages)${c.reset}  ` +
    `${c.red}Page Errors: ${s.totalPageErrors} (${s.pagesWithPageErrors} pages)${c.reset}  ` +
    `${c.yellow}Console Warnings: ${s.totalConsoleWarnings} (${s.pagesWithConsoleWarnings} pages)${c.reset}  ` +
    `Failed Reqs: ${s.totalFailedRequests}`
  );
  console.log(
    `  Site Doctor: ` +
    `${c.red}Errors: ${s.totalSitedrErrors}${c.reset}  ` +
    `${c.yellow}Warnings: ${s.totalSitedrWarnings}${c.reset}  ` +
    `HTTP >=400/Err Pages: ${s.httpErrorPages}`
  );

  // List pages with runtime console errors / page errors / HTTP errors
  const runtimeBad = report.pages.filter(
    (p) =>
      !p.blacklisted &&
      ((p.httpStatus ?? p.sitedr?.status ?? 0) >= 400 ||
        (p.httpStatus ?? p.sitedr?.status ?? 0) === 0 ||
        (p.playwright?.consoleCounts?.error || 0) > 0 ||
        (p.playwright?.pageErrors?.length || 0) > 0)
  );
  if (runtimeBad.length > 0) {
    console.log(`\n${c.red}${c.bold}Pages with HTTP / Console / Page Errors (${runtimeBad.length}):${c.reset}`);
    for (const p of runtimeBad.slice(0, 35)) {
      const tags = [];
      const st = p.httpStatus ?? p.sitedr?.status ?? 0;
      if (st === 0 || st >= 400) tags.push(`HTTP ${st}`);
      if (p.playwright?.consoleCounts?.error) tags.push(`${p.playwright.consoleCounts.error} console.error`);
      if (p.playwright?.pageErrors?.length) tags.push(`${p.playwright.pageErrors.length} pageerror`);
      if (p.playwright?.consoleCounts?.warning) tags.push(`${p.playwright.consoleCounts.warning} console.warn`);
      console.log(`  - ${p.finalUrl}  ${c.dim}[${tags.join(', ')}]${c.reset}`);
    }
    if (runtimeBad.length > 35) {
      console.log(`  ${c.dim}... and ${runtimeBad.length - 35} more (see HTML report)${c.reset}`);
    }
  }

  // List linked pages on blacklisted domains with backreferences
  const blacklistedLinked = report.pages.filter((p) => p.blacklisted);
  if (blacklistedLinked.length > 0) {
    console.log(
      `\n${c.yellow}${c.bold}Blacklisted Domain Links Not Crawled (${blacklistedLinked.length} target page(s)):${c.reset}`
    );
    for (const p of blacklistedLinked.slice(0, 35)) {
      const refs = p.linkedFrom || [];
      const refPreview =
        refs.length > 0
          ? ` <- ${refs.slice(0, 3).join(', ')}${refs.length > 3 ? ` (+${refs.length - 3} more)` : ''}`
          : '';
      console.log(`  - ${p.finalUrl}  ${c.dim}[${p.links?.incomingCount || refs.length} inbound]${refPreview}${c.reset}`);
    }
    if (blacklistedLinked.length > 35) {
      console.log(`  ${c.dim}... and ${blacklistedLinked.length - 35} more (see HTML report)${c.reset}`);
    }
  }
}

function copyVendorAssets(outputHtmlPath) {
  const vendorSrc = path.join(UBERREPO_ROOT, 'Tools', 'tools', 'site-doctor', 'worker', 'vendor');
  if (!fs.existsSync(vendorSrc)) return;
  const vendorDst = path.join(path.dirname(outputHtmlPath), 'vendor');
  fs.cpSync(vendorSrc, vendorDst, { recursive: true, force: true });
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help) {
    printHelp();
    return;
  }

  // Re-render mode from existing JSON
  if (opts.fromJson) {
    const raw = fs.readFileSync(opts.fromJson, 'utf8');
    const report = collapseGithubPagesSites(JSON.parse(raw));
    const html = renderCrawlHtmlReport(report);
    fs.mkdirSync(path.dirname(opts.output), { recursive: true });
    fs.writeFileSync(opts.output, html, 'utf8');
    copyVendorAssets(opts.output);
    console.log(`${c.green}✓${c.reset} Re-rendered HTML report from ${opts.fromJson} -> ${opts.output}`);
    printConsoleSummary(report);
    return;
  }

  if (!fs.existsSync(opts.sitedrBin)) {
    throw new Error(
      `Site Doctor binary not found at ${opts.sitedrBin}. Build it with \`cargo build --release\` in Tools/tools/site-doctor.`
    );
  }

  const startedAt = Date.now();
  const reportDir = path.dirname(opts.output);
  fs.mkdirSync(reportDir, { recursive: true });
  if (opts.usePlaywright) {
    fs.mkdirSync(opts.snapshotsDir, { recursive: true });
  }

  const blacklistedSites = new Map(); // siteKey -> { ...site, linkedUrls: Map<pageKey, url> }

  function ensureBlacklistedSite(hostname, fromSource, seedMeta = null) {
    const host = hostname.toLowerCase();
    const key = cognotikSiteKey(host);
    let entry = blacklistedSites.get(key);
    if (!entry) {
      entry = {
        key,
        seedUrl: key,
        host,
        scopePrefix: '/',
        category: seedMeta?.category || (isCognotikHost(host) ? 'cognotik-linked' : 'blacklisted'),
        label: seedMeta?.label || host,
        shortName: seedMeta?.shortName || host,
        modulePath: seedMeta?.modulePath || null,
        repoSlug: seedMeta?.repoSlug || null,
        discoveredFrom: fromSource ? [fromSource] : [],
        linkedUrls: new Map(),
      };
      blacklistedSites.set(key, entry);
      console.log(
        `  ${c.yellow}⊘ blacklisted domain (will not crawl):${c.reset} ${key}` +
        `${fromSource ? ` ${c.dim}(from ${fromSource})${c.reset}` : ''}`
      );
    } else if (fromSource && !entry.discoveredFrom.includes(fromSource)) {
      entry.discoveredFrom.push(fromSource);
    }
    return entry;
  }

  function recordBlacklistedLinks(rawUrls, fromSiteKey) {
    if (!rawUrls || opts.blacklist.size === 0) return;
    for (const rawUrl of rawUrls) {
      try {
        const u = new URL(rawUrl);
        if (!isBlacklistedHost(u.hostname, opts.blacklist)) continue;
        const norm = normalizePageUrl(u.toString());
        if (!norm || !isHtmlLikeUrl(norm)) continue;
        const entry = ensureBlacklistedSite(u.hostname, fromSiteKey);
        recordSiteEdge(fromSiteKey, entry.key);
        const k = pageKey(norm);
        if (!entry.linkedUrls.has(k)) {
          entry.linkedUrls.set(k, norm);
        }
      } catch {
        // ignore malformed URL
      }
    }
  }

  let seedSites = loadSeedSites(opts);
  if (opts.blacklist.size > 0) {
    const activeSeeds = [];
    for (const s of seedSites) {
      if (isBlacklistedHost(s.host, opts.blacklist)) {
        const entry = ensureBlacklistedSite(s.host, s.discoveredFrom?.[0] || 'seed', s);
        for (const src of s.discoveredFrom || []) {
          if (!entry.discoveredFrom.includes(src)) entry.discoveredFrom.push(src);
        }
        entry.linkedUrls.set(pageKey(s.seedUrl), s.seedUrl);
      } else {
        activeSeeds.push(s);
      }
    }
    seedSites = activeSeeds;
  }
  if (opts.filter) {
    const needle = opts.filter.toLowerCase();
    seedSites = seedSites.filter(
      (s) =>
        s.seedUrl.toLowerCase().includes(needle) ||
        s.host.toLowerCase().includes(needle) ||
        (s.label || '').toLowerCase().includes(needle)
    );
  }

  console.log(
    `${c.cyan}▸${c.reset} Starting Site Doctor crawl with ${c.bold}${seedSites.length}${c.reset} seed site(s) ` +
    `(Playwright: ${opts.usePlaywright ? 'enabled' : 'disabled'}, max-pages/site: ${opts.maxPages}` +
    `${opts.blacklist.size > 0 ? `, blacklisted: ${[...opts.blacklist].join(', ')}` : ''})`
  );

  let browser = null;
  if (opts.usePlaywright) {
    browser = await launchBrowser();
  }

  const queue = [...seedSites];
  const knownSites = new Map(seedSites.map((s) => [s.key, s]));
  const siteResults = [];
  const allPages = [];
  const siteEdges = new Map(); // "fromKey -> toKey" => { from, to, count }

  function recordSiteEdge(fromKey, toKey) {
    if (fromKey === toKey) return;
    const edgeId = `${fromKey} -> ${toKey}`;
    const existing = siteEdges.get(edgeId);
    if (existing) existing.count++;
    else siteEdges.set(edgeId, { from: fromKey, to: toKey, count: 1 });
  }

  function enqueueCognotikHost(hostname, fromSiteKey) {
    if (!isCognotikHost(hostname)) return;
    const key = cognotikSiteKey(hostname);
    recordSiteEdge(fromSiteKey, key);
    if (isBlacklistedHost(hostname, opts.blacklist)) {
      ensureBlacklistedSite(hostname, fromSiteKey);
      return;
    }
    if (opts.filter) return; // Don't expand outside filter when user explicitly filtered
    const existing = knownSites.get(key);
    if (existing) {
      if (!existing.discoveredFrom.includes(fromSiteKey)) {
        existing.discoveredFrom.push(fromSiteKey);
      }
      return;
    }
    const newSite = {
      key,
      seedUrl: key,
      host: hostname.toLowerCase(),
      scopePrefix: '/',
      category: 'cognotik-linked',
      label: hostname.toLowerCase(),
      shortName: hostname.toLowerCase(),
      modulePath: null,
      repoSlug: null,
      discoveredFrom: [fromSiteKey],
    };
    knownSites.set(key, newSite);
    queue.push(newSite);
    console.log(`  ${c.cyan}+ discovered *.cognotik.com site:${c.reset} ${key} ${c.dim}(from ${fromSiteKey})${c.reset}`);
  }

  try {
    let siteIndex = 0;
    while (siteIndex < queue.length) {
      // Process a wave of sites concurrently with sitedr, then run Playwright on their pages
      const wave = queue.slice(siteIndex, siteIndex + opts.siteConcurrency);
      siteIndex += wave.length;

      const waveAudits = await mapPool(wave, opts.siteConcurrency, async (site) => {
        console.log(`${c.cyan}▸${c.reset} [${site.category}] Crawling ${c.bold}${site.seedUrl}${c.reset} with sitedr...`);
        const audit = await runSitedrAudit(opts.sitedrBin, site.seedUrl, {
          maxPages: opts.maxPages,
          maxDepth: opts.maxDepth,
          maxQueryVariants: opts.maxQueryVariants,
        });
        return { site, audit };
      });

      for (const { site, audit } of waveAudits) {
        const siteSlug = slugifySite(site.key);
        const sitePagesByKey = new Map();
        const allowQuery = createQueryVariantTracker(opts.maxQueryVariants);

        let sitedrSiteSummary = null;
        let robotsStatus = null;
        let hasLlmsTxt = false;
        let sitemapUrlCount = 0;
        let findingGroups = [];
        let crawlError = null;

        if (audit.ok && audit.report) {
          const r = audit.report;
          sitedrSiteSummary = r.summary || null;
          robotsStatus = r.robots?.status ?? null;
          hasLlmsTxt = Boolean(r.ai_agents?.llms_txt?.present);
          sitemapUrlCount = r.sitemap_diff?.sitemap_url_count ?? 0;
          findingGroups = (r.finding_groups || []).slice(0, 40).map((g) => ({
            id: g.id,
            domain: g.domain,
            severity: g.severity,
            scope: g.scope,
            title: g.title,
            affectedCount: g.affected_count ?? (g.affected_urls || []).length,
            fix: g.fix || null,
          }));

          for (const rawPage of r.pages || []) {
            const pUrl = normalizePageUrl(rawPage.final_url || rawPage.url);
            if (!pUrl || !isHtmlLikeUrl(pUrl)) continue;
            if (!isInSiteScope(pUrl, site)) continue;
            if (!allowQuery(pUrl)) continue;
            const k = pageKey(pUrl);
            if (!sitePagesByKey.has(k)) {
              const sd = summarizeSitedrPage(rawPage);
              recordBlacklistedLinks(sd._rawLinks, site.key);
              for (const h of sd.cognotikHostsLinked) {
                enqueueCognotikHost(h, site.key);
              }
              sitePagesByKey.set(k, {
                siteKey: site.key,
                siteHost: site.host,
                siteCategory: site.category,
                siteLabel: site.label,
                url: rawPage.url,
                finalUrl: pUrl,
                httpStatus: rawPage.status ?? 0,
                discoveredVia: 'sitedr-bfs',
                sitedr: sd,
                playwright: null,
              });
            }
          }

          // Inspect sitemap-only orphan pages (up to maxOrphans & maxPages budget)
          if (opts.includeSitemapOrphans && opts.maxOrphans > 0) {
            const orphanCandidates = (r.sitemap_diff?.orphans_in_sitemap_only || [])
              .map((u) => normalizePageUrl(u))
              .filter((u) => u && isHtmlLikeUrl(u) && isInSiteScope(u, site) && !sitePagesByKey.has(pageKey(u)) && allowQuery(u))
              .slice(0, Math.min(opts.maxOrphans, Math.max(0, opts.maxPages - sitePagesByKey.size)));

            if (orphanCandidates.length > 0) {
              console.log(
                `  ${c.dim}Inspecting ${orphanCandidates.length} sitemap-only page(s) on ${site.host}...${c.reset}`
              );
              const orphanResults = await mapPool(orphanCandidates, 4, async (u) => ({
                url: u,
                res: await runSitedrPreview(opts.sitedrBin, u),
              }));
              for (const { url, res } of orphanResults) {
                if (res.ok && res.page) {
                  const pUrl = normalizePageUrl(res.page.final_url || url) || url;
                  const k = pageKey(pUrl);
                  if (!sitePagesByKey.has(k)) {
                    const sd = summarizeSitedrPage(res.page);
                    recordBlacklistedLinks(sd._rawLinks, site.key);
                    for (const h of sd.cognotikHostsLinked) {
                      enqueueCognotikHost(h, site.key);
                    }
                    sitePagesByKey.set(k, {
                      siteKey: site.key,
                      siteHost: site.host,
                      siteCategory: site.category,
                      siteLabel: site.label,
                      url,
                      finalUrl: pUrl,
                      httpStatus: res.page.status ?? 0,
                      discoveredVia: 'sitemap-orphan',
                      sitedr: sd,
                      playwright: null,
                    });
                  }
                }
              }
            }
          }
        } else {
          crawlError = audit.error || 'sitedr audit failed';
          console.log(`  ${c.red}✗ sitedr failed for ${site.seedUrl}: ${crawlError}${c.reset}`);
        }

        // If sitedr returned 0 pages (e.g. connection failure or non-200 seed), still attempt seedUrl in Playwright
        if (sitePagesByKey.size === 0) {
          sitePagesByKey.set(pageKey(site.seedUrl), {
            siteKey: site.key,
            siteHost: site.host,
            siteCategory: site.category,
            siteLabel: site.label,
            url: site.seedUrl,
            finalUrl: site.seedUrl,
            httpStatus: 0,
            discoveredVia: 'seed-fallback',
            sitedr: null,
            playwright: null,
          });
        }

        // Playwright pass on all discovered pages for this site
        let sitePages = [...sitePagesByKey.values()];
        if (opts.usePlaywright && browser && sitePages.length > 0) {
          console.log(
            `  ${c.dim}Running Playwright snapshot + console capture on ${sitePages.length} page(s) of ${site.label}...${c.reset}`
          );
          const jsExtraUrls = new Set();

          await mapPool(sitePages, opts.pwConcurrency, async (p) => {
            const pwRes = await inspectWithPlaywright(browser, p.finalUrl, {
              siteSlug,
              snapshotsDir: opts.snapshotsDir,
              reportDir,
              timeoutMs: opts.pwTimeout,
            });
            // Extract any newly discovered *.cognotik.com hosts and same-site JS links
            recordBlacklistedLinks(pwRes.renderedLinks, site.key);
            const pwCognotikHosts = new Set();
            for (const link of pwRes.renderedLinks || []) {
              try {
                const u = new URL(link);
                if (isCognotikHost(u.hostname)) {
                  pwCognotikHosts.add(u.hostname.toLowerCase());
                  enqueueCognotikHost(u.hostname, site.key);
                }
                const norm = normalizePageUrl(link);
                if (norm && isHtmlLikeUrl(norm) && isInSiteScope(norm, site) && !sitePagesByKey.has(pageKey(norm)) && allowQuery(norm)) {
                  jsExtraUrls.add(norm);
                }
              } catch {
                // ignore
              }
            }
            p.playwright = {
              loaded: pwRes.loaded,
              loadError: pwRes.loadError,
              httpStatus: pwRes.httpStatus,
              finalUrl: pwRes.finalUrl,
              loadTimeMs: pwRes.loadTimeMs,
              renderedTitle: pwRes.renderedTitle,
              snapshotPath: pwRes.snapshotPath,
              consoleLogs: pwRes.consoleLogs,
              consoleCounts: pwRes.consoleCounts,
              pageErrors: pwRes.pageErrors,
              failedRequests: pwRes.failedRequests,
              httpErrors: pwRes.httpErrors,
              networkAssets: pwRes.networkAssets,
              networkSummary: pwRes.networkSummary,
              icons: pwRes.icons,
              iconSummary: pwRes.iconSummary,
              discoveredCognotikHosts: [...pwCognotikHosts].sort(),
            };
            if (!p.httpStatus && pwRes.httpStatus) {
              p.httpStatus = pwRes.httpStatus;
            }
            if (pwRes.httpStatus && pwRes.httpStatus < 400 && pwRes.mainContentType && !isHtmlContentType(pwRes.mainContentType)) {
              p._nonHtmlAsset = true;
            }
            p._pwLinks = (pwRes.renderedLinks || []).filter((u) => isHtmlLikeUrl(u));
          });
          // Drop any discovered URL that returned a non-HTML Content-Type (e.g. text/markdown)
          for (const [k, v] of sitePagesByKey.entries()) {
            if (v._nonHtmlAsset && k !== pageKey(site.seedUrl)) {
              sitePagesByKey.delete(k);
            }
          }
          sitePages = [...sitePagesByKey.values()];

          // Also inspect JS-rendered same-site pages (e.g. manifest-driven hubs like tools/games/math/essays)
          const remainingBudget = Math.min(opts.maxOrphans, Math.max(0, opts.maxPages - sitePagesByKey.size));
          const extraList = [...jsExtraUrls].slice(0, remainingBudget);
          if (extraList.length > 0) {
            console.log(
              `  ${c.dim}Found ${extraList.length} JS-rendered same-site page(s) on ${site.host}; inspecting...${c.reset}`
            );
            await mapPool(extraList, opts.pwConcurrency, async (u) => {
              const k = pageKey(u);
              if (sitePagesByKey.has(k)) return;
              const [sdRes, pwRes] = await Promise.all([
                runSitedrPreview(opts.sitedrBin, u),
                inspectWithPlaywright(browser, u, {
                  siteSlug,
                  snapshotsDir: opts.snapshotsDir,
                  reportDir,
                  timeoutMs: opts.pwTimeout,
                }),
              ]);
              if (pwRes.httpStatus && pwRes.httpStatus < 400 && pwRes.mainContentType && !isHtmlContentType(pwRes.mainContentType)) {
                return;
              }
              const sd = sdRes.ok && sdRes.page ? summarizeSitedrPage(sdRes.page) : null;
              if (sd) {
                recordBlacklistedLinks(sd._rawLinks, site.key);
                for (const h of sd.cognotikHostsLinked) enqueueCognotikHost(h, site.key);
              }
              recordBlacklistedLinks(pwRes.renderedLinks, site.key);
              const pwCognotikHosts = new Set();
              for (const link of pwRes.renderedLinks || []) {
                try {
                  const lu = new URL(link);
                  if (isCognotikHost(lu.hostname)) {
                    pwCognotikHosts.add(lu.hostname.toLowerCase());
                    enqueueCognotikHost(lu.hostname, site.key);
                  }
                } catch {
                  // ignore
                }
              }
              const finalUrl = normalizePageUrl(sd?.finalUrl || pwRes.finalUrl || u) || u;
              const rec = {
                siteKey: site.key,
                siteHost: site.host,
                siteCategory: site.category,
                siteLabel: site.label,
                url: u,
                finalUrl,
                httpStatus: sd?.status ?? pwRes.httpStatus ?? 0,
                discoveredVia: 'playwright-js',
                sitedr: sd,
                playwright: {
                  loaded: pwRes.loaded,
                  loadError: pwRes.loadError,
                  httpStatus: pwRes.httpStatus,
                  finalUrl: pwRes.finalUrl,
                  loadTimeMs: pwRes.loadTimeMs,
                  renderedTitle: pwRes.renderedTitle,
                  snapshotPath: pwRes.snapshotPath,
                  consoleLogs: pwRes.consoleLogs,
                  consoleCounts: pwRes.consoleCounts,
                  pageErrors: pwRes.pageErrors,
                  failedRequests: pwRes.failedRequests,
                  httpErrors: pwRes.httpErrors,
                  networkAssets: pwRes.networkAssets,
                  networkSummary: pwRes.networkSummary,
                  icons: pwRes.icons,
                  iconSummary: pwRes.iconSummary,
                  discoveredCognotikHosts: [...pwCognotikHosts].sort(),
                },
                _pwLinks: (pwRes.renderedLinks || []).filter((u) => isHtmlLikeUrl(u)),
              };
              sitePagesByKey.set(k, rec);
            });
            sitePages = [...sitePagesByKey.values()];
          }
        }

        // Evaluate health for every page of this site
        let siteHealthy = 0;
        let siteWarn = 0;
        let siteErr = 0;
        let siteConsoleErr = 0;
        let siteConsoleWarn = 0;
        let sitePageErr = 0;

        for (const p of sitePages) {
          p.health = evaluatePageHealth(p);
          if (p.health.status === 'healthy') siteHealthy++;
          else if (p.health.status === 'warning') siteWarn++;
          else siteErr++;
          if (p.playwright) {
            siteConsoleErr += p.playwright.consoleCounts.error;
            siteConsoleWarn += p.playwright.consoleCounts.warning;
            sitePageErr += p.playwright.pageErrors.length;
          }
          allPages.push(p);
        }

        const siteStatus =
          crawlError || siteErr > 0 ? 'error' : siteWarn > 0 ? 'warning' : 'healthy';

        siteResults.push({
          key: site.key,
          seedUrl: site.seedUrl,
          host: site.host,
          scopePrefix: site.scopePrefix,
          category: site.category,
          label: site.label,
          modulePath: site.modulePath,
          repoSlug: site.repoSlug,
          discoveredFrom: site.discoveredFrom,
          crawlError,
          robotsStatus,
          hasLlmsTxt,
          sitemapUrlCount,
          sitedrSummary: sitedrSiteSummary,
          findingGroups,
          stats: {
            pageCount: sitePages.length,
            healthy: siteHealthy,
            warning: siteWarn,
            error: siteErr,
            consoleErrors: siteConsoleErr,
            consoleWarnings: siteConsoleWarn,
            pageErrors: sitePageErr,
          },
          status: siteStatus,
        });

        const badge =
          siteStatus === 'healthy'
            ? `${c.green}OK${c.reset}`
            : siteStatus === 'warning'
              ? `${c.yellow}WARN${c.reset}`
              : `${c.red}ERR${c.reset}`;
        console.log(
          `  ${badge} ${site.seedUrl}: ${sitePages.length} page(s) ` +
          `(console err=${siteConsoleErr}, warn=${siteConsoleWarn}, pageErr=${sitePageErr})`
        );
      }
    }
  } finally {
    if (browser) {
      await browser.close().catch(() => { });
    }
  }

  // Emit stub site + page entries for any linked URLs on blacklisted domains so
  // buildInterPageLinks wires up full incoming backreferences without crawling them.
  for (const bSite of blacklistedSites.values()) {
    const urls = [...bSite.linkedUrls.values()];
    if (urls.length === 0) urls.push(bSite.seedUrl);
    for (const targetUrl of urls) {
      allPages.push({
        siteKey: bSite.key,
        siteHost: bSite.host,
        siteCategory: bSite.category,
        siteLabel: bSite.label,
        url: targetUrl,
        finalUrl: targetUrl,
        httpStatus: null,
        discoveredVia: 'blacklisted-link',
        blacklisted: true,
        sitedr: null,
        playwright: null,
        health: null,
      });
    }
    siteResults.push({
      key: bSite.key,
      seedUrl: bSite.seedUrl,
      host: bSite.host,
      scopePrefix: bSite.scopePrefix,
      category: bSite.category,
      label: bSite.label,
      modulePath: bSite.modulePath,
      repoSlug: bSite.repoSlug,
      discoveredFrom: bSite.discoveredFrom,
      blacklisted: true,
      crawlSkipped: true,
      crawlError: null,
      robotsStatus: null,
      hasLlmsTxt: false,
      sitemapUrlCount: 0,
      sitedrSummary: null,
      findingGroups: [],
      stats: {
        pageCount: urls.length,
        healthy: 0,
        warning: urls.length,
        error: 0,
        consoleErrors: 0,
        consoleWarnings: 0,
        pageErrors: 0,
      },
      status: 'warning',
    });
  }

  // Sort sites (webring first, then cognotik-linked, then github-pages)
  const catOrder = { webring: 0, 'cognotik-linked': 1, 'github-pages': 2, blacklisted: 3 };
  siteResults.sort((a, b) => {
    const ca = catOrder[a.category] ?? 9;
    const cb = catOrder[b.category] ?? 9;
    if (ca !== cb) return ca - cb;
    return a.seedUrl.localeCompare(b.seedUrl);
  });

  // Sort pages by site order then URL
  const siteOrder = new Map(siteResults.map((s, idx) => [s.key, idx]));
  allPages.sort((a, b) => {
    const sa = siteOrder.get(a.siteKey) ?? 9999;
    const sb = siteOrder.get(b.siteKey) ?? 9999;
    if (sa !== sb) return sa - sb;
    return a.finalUrl.localeCompare(b.finalUrl);
  });

  // Resolve incoming and outgoing inter-page links across all crawled pages
  buildInterPageLinks(allPages);

  // Evaluate health on blacklisted stub pages now that incoming links are populated
  for (const p of allPages) {
    if (p.blacklisted) {
      p.health = evaluatePageHealth(p);
    }
  }

  // Build compact same-site inter-page edge index pairs for the 3D Page Graph
  const idxByKey = new Map(allPages.map((p, i) => [pageKey(p.finalUrl), i]));
  const pageEdgeSet = new Set();
  const pageEdges = [];
  allPages.forEach((p, i) => {
    for (const l of p.links?.outgoing || []) {
      if (l.inCrawl && l.sameSite) {
        const j = idxByKey.get(pageKey(l.url));
        if (j !== undefined && j !== i) {
          const u = Math.min(i, j);
          const v = Math.max(i, j);
          const id = `${u}-${v}`;
          if (!pageEdgeSet.has(id)) {
            pageEdgeSet.add(id);
            pageEdges.push([u, v]);
          }
        }
      }
    }
  });

  const summary = computeSummary(siteResults, allPages);
  summary.totalAssets = allPages.reduce((acc, p) => acc + (p.playwright?.networkAssets?.length || 0), 0);

  // Write per-page fine-grained detail JSON sidecars right alongside snapshots and compact main pages[]
  const compactPages = allPages.map((p) => {
    const siteSlug = slugifySite(p.siteKey);
    const siteSnapDir = path.join(opts.snapshotsDir, siteSlug);
    fs.mkdirSync(siteSnapDir, { recursive: true });
    const detailFile = path.join(siteSnapDir, `${hashShort(p.finalUrl)}.detail.json`);
    const detailRelPath = path.relative(reportDir, detailFile).split(path.sep).join('/');

    const detailPayload = {
      url: p.url,
      finalUrl: p.finalUrl,
      httpStatus: p.httpStatus,
      blacklisted: Boolean(p.blacklisted),
      canonical: p.sitedr?.canonical || null,
      discoveredVia: p.discoveredVia,
      loadTimeMs: p.playwright?.loadTimeMs ?? null,
      icons: p.playwright?.icons || [],
      iconSummary: p.playwright?.iconSummary || null,
      links: p.links || null,
      social: p.sitedr?.social || null,
      consoleLogs: p.playwright?.consoleLogs || [],
      consoleCounts: p.playwright?.consoleCounts || null,
      pageErrors: p.playwright?.pageErrors || [],
      failedRequests: p.playwright?.failedRequests || [],
      httpErrors: p.playwright?.httpErrors || [],
      networkAssets: p.playwright?.networkAssets || [],
      networkSummary: p.playwright?.networkSummary || null,
      diagnostics: p.sitedr?.diagnostics || [],
      observers: p.sitedr?.observers || [],
    };
    fs.writeFileSync(detailFile, JSON.stringify(detailPayload), 'utf8');

    return {
      siteKey: p.siteKey,
      siteHost: p.siteHost,
      siteCategory: p.siteCategory,
      siteLabel: p.siteLabel,
      url: p.url,
      finalUrl: p.finalUrl,
      httpStatus: p.httpStatus,
      discoveredVia: p.discoveredVia,
      ...(p.blacklisted
        ? {
          blacklisted: true,
          linkedFrom: (p.links?.incoming || []).map((l) => l.url),
        }
        : {}),
      title: p.playwright?.renderedTitle || p.sitedr?.title || null,
      snapshotPath: p.playwright?.snapshotPath || null,
      detailPath: detailRelPath,
      icon: p.playwright?.iconSummary || null,
      health: p.health,
      playwright: p.playwright
        ? {
          loaded: p.playwright.loaded,
          loadError: p.playwright.loadError,
          loadTimeMs: p.playwright.loadTimeMs,
          renderedTitle: p.playwright.renderedTitle,
          snapshotPath: p.playwright.snapshotPath,
          consoleCounts: p.playwright.consoleCounts,
          pageErrorCount: p.playwright.pageErrors.length,
          failedRequestCount: p.playwright.failedRequests.length,
          httpErrorCount: p.playwright.httpErrors.length,
          networkSummary: p.playwright.networkSummary,
        }
        : null,
      sitedr: p.sitedr
        ? {
          status: p.sitedr.status,
          title: p.sitedr.title,
          canonical: p.sitedr.canonical,
          diagCounts: p.sitedr.diagCounts,
        }
        : null,
      links: {
        incomingCount: p.links?.incomingCount || 0,
        outgoingCount: p.links?.outgoingCount || 0,
        inCrawlOutCount: p.links?.inCrawlOutCount || 0,
        externalOutCount: p.links?.externalOutCount || 0,
      },
    };
  });

  const rawReport = {
    meta: {
      generatedAt: new Date().toISOString(),
      durationMs: Date.now() - startedAt,
      sitedrBin: opts.sitedrBin,
      playwrightEnabled: opts.usePlaywright,
      sidecarDetails: true,
      maxPagesPerSite: opts.maxPages,
      maxDepth: opts.maxDepth,
      filter: opts.filter,
      blacklistedDomains: [...opts.blacklist].sort(),
    },
    summary,
    sites: siteResults,
    siteEdges: [...siteEdges.values()],
    pageEdges,
    pages: compactPages,
  };

  const report = collapseGithubPagesSites(rawReport);

  fs.mkdirSync(path.dirname(opts.json), { recursive: true });
  fs.writeFileSync(opts.json, JSON.stringify(report, null, 2), 'utf8');

  const html = renderCrawlHtmlReport(report);
  fs.mkdirSync(path.dirname(opts.output), { recursive: true });
  fs.writeFileSync(opts.output, html, 'utf8');
  copyVendorAssets(opts.output);

  console.log(`\n${c.green}✓${c.reset} Wrote JSON report -> ${opts.json}`);
  console.log(`${c.green}✓${c.reset} Wrote HTML report -> ${opts.output}`);
  printConsoleSummary(report);
}

main().catch((err) => {
  console.error(`${c.red}Fatal error:${c.reset}`, err);
  process.exit(1);
});
