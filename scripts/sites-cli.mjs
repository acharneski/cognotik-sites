#!/usr/bin/env node
/**
 * scripts/sites-cli.mjs
 *
 * Unified build / validate / deploy / sync-ring / status orchestrator
 * for the four Cognotik Web Ring sites (Games, Math, Tools, essays).
 *
 * Usage:
 *   node scripts/sites-cli.mjs <command> [site...] [options]
 *
 * Commands:
 *   status       Show git status, web-ring parity, and deploy config for all sites
 *   sync-ring    Copy canonical css/cognotik-ring.css and js/cognotik-ring.js to all sites
 *   build        Build manifests, SEO companion pages, feeds, and sitemaps
 *   validate     Verify web-ring integrity + per-site checks (--full for full site suites)
 *   deploy       Build, validate, sync to S3, and invalidate CloudFront
 *
 * Options:
 *   --sites a,b          Comma-separated site ids (games, math, tools, essays)
 *   --from <site>        Source site for sync-ring (default: games)
 *   --parallel, -p       Run sites concurrently (build/validate)
 *   --continue-on-error  Continue remaining sites if one fails
 *   --full               Run each site's full npm validate suite during validate
 *   --dry-run            Deploy dry-run: show S3 & CloudFront plan without touching AWS
 *   --skip-build         Skip build phase during deploy
 *   --skip-validate      Skip validate phase during deploy
 *   --no-prune           Do not pass --prune to s3-sync.cjs
 *   --no-invalidate      Skip CloudFront invalidation during deploy
 *   -h, --help           Show this help text
 */

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import {
  SITES,
  RING_SHARED_FILES,
  siteRoot,
  getRingNeighbors,
  resolveSites,
} from './sites.mjs';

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

function fmtMs(ms) {
  if (ms < 1000) return `${ms}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function sha256Short(filePath) {
  if (!fs.existsSync(filePath)) return null;
  return crypto.createHash('sha256').update(fs.readFileSync(filePath)).digest('hex').slice(0, 12);
}

function parseArgs(argv) {
  const args = argv.slice(2);
  const opts = {
    command: null,
    sites: [],
    from: 'games',
    parallel: false,
    continueOnError: false,
    full: false,
    dryRun: false,
    skipBuild: false,
    skipValidate: false,
    prune: true,
    invalidate: true,
    help: false,
  };

  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '-h' || a === '--help') {
      opts.help = true;
    } else if (a === '-p' || a === '--parallel') {
      opts.parallel = true;
    } else if (a === '--continue-on-error') {
      opts.continueOnError = true;
    } else if (a === '--full') {
      opts.full = true;
    } else if (a === '--dry-run') {
      opts.dryRun = true;
    } else if (a === '--skip-build') {
      opts.skipBuild = true;
    } else if (a === '--skip-validate') {
      opts.skipValidate = true;
    } else if (a === '--no-prune') {
      opts.prune = false;
    } else if (a === '--no-invalidate') {
      opts.invalidate = false;
    } else if (a === '--sites' && args[i + 1]) {
      opts.sites.push(...args[++i].split(','));
    } else if (a.startsWith('--sites=')) {
      opts.sites.push(...a.slice('--sites='.length).split(','));
    } else if (a === '--from' && args[i + 1]) {
      opts.from = args[++i];
    } else if (a.startsWith('--from=')) {
      opts.from = a.slice('--from='.length);
    } else if (a.startsWith('-')) {
      throw new Error(`Unknown option: ${a}`);
    } else if (!opts.command) {
      opts.command = a;
    } else {
      opts.sites.push(a);
    }
  }
  return opts;
}

function printHelp() {
  console.log(`
${c.bold}Cognotik Uberrepo CLI${c.reset} — Unified build / validate / deploy for the 4 web-ring sites

${c.bold}Usage:${c.reset}
  node scripts/sites-cli.mjs <command> [site...] [options]

${c.bold}Commands:${c.reset}
  ${c.cyan}status${c.reset}       Show git state, web-ring parity, and deploy targets for all sites
  ${c.cyan}sync-ring${c.reset}    Sync css/cognotik-ring.css and js/cognotik-ring.js across all 4 sites
  ${c.cyan}build${c.reset}        Build manifests, SEO companion pages, feeds, and sitemaps
  ${c.cyan}validate${c.reset}     Check web-ring integrity and run per-site validation checks
  ${c.cyan}deploy${c.reset}       Build, validate, sync to S3, and invalidate CloudFront

${c.bold}Sites:${c.reset}
  games (Games), math (Math), tools (Tools), essays (essays)

${c.bold}Options:${c.reset}
  --sites a,b          Filter to specific sites (or pass as positional args)
  --from <site>        Source site for sync-ring (default: games)
  -p, --parallel       Run selected sites in parallel (build/validate)
  --continue-on-error  Run all selected sites even if one fails
  --full               Include full per-site npm validate suites
  --dry-run            For deploy: print S3 & CloudFront plan without touching AWS
  --skip-build         For deploy: skip build step
  --skip-validate      For deploy: skip validate step
  --no-prune           For deploy: omit --prune when running s3-sync.cjs
  --no-invalidate      For deploy: skip CloudFront invalidation
  -h, --help           Show this help message
`);
}

function runCommand(cmd, args, { cwd, prefix = '', capture = false } = {}) {
  return new Promise((resolve) => {
    const start = Date.now();
    const child = spawn(cmd, args, {
      cwd,
      stdio: capture || prefix ? ['ignore', 'pipe', 'pipe'] : 'inherit',
      env: process.env,
    });

    let stdout = '';
    let stderr = '';

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        const text = chunk.toString();
        if (capture) stdout += text;
        if (prefix && !capture) {
          for (const line of text.split(/\r?\n/)) {
            if (line.length > 0) process.stdout.write(`${prefix}${line}\n`);
          }
        }
      });
    }
    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        const text = chunk.toString();
        if (capture) stderr += text;
        if (prefix && !capture) {
          for (const line of text.split(/\r?\n/)) {
            if (line.length > 0) process.stderr.write(`${prefix}${line}\n`);
          }
        }
      });
    }

    child.on('close', (code) => {
      resolve({
        ok: code === 0,
        code: code ?? 1,
        ms: Date.now() - start,
        stdout,
        stderr,
      });
    });

    child.on('error', (err) => {
      resolve({
        ok: false,
        code: 1,
        ms: Date.now() - start,
        stdout,
        stderr: err.message,
      });
    });
  });
}

function resolveCloudfrontId(site) {
  if (site.cloudfrontEnvVar && process.env[site.cloudfrontEnvVar]) {
    return process.env[site.cloudfrontEnvVar];
  }
  if (site.cloudfrontId) return site.cloudfrontId;
  if (process.env.CLOUDFRONT_DISTRIBUTION_ID && site.id === 'essays') {
    return process.env.CLOUDFRONT_DISTRIBUTION_ID;
  }
  if (site.terraformDir) {
    const tfPath = path.join(siteRoot(site), site.terraformDir);
    if (fs.existsSync(tfPath)) {
      const res = spawnSync('terraform', ['-chdir=' + tfPath, 'output', '-raw', 'cloudfront_distribution_id'], {
        encoding: 'utf8',
      });
      if (res.status === 0 && res.stdout.trim()) {
        return res.stdout.trim();
      }
    }
  }
  return null;
}

/* ── Web Ring Integrity Checks ──────────────────────────────── */

function checkRingIntegrity(sitesToCheck) {
  const errors = [];

  // 1. Byte-for-byte parity of shared ring assets across ALL 4 ring sites
  for (const rel of RING_SHARED_FILES) {
    const hashes = new Map();
    for (const s of SITES) {
      const full = path.join(siteRoot(s), rel);
      const h = sha256Short(full);
      if (!h) {
        errors.push(`[${s.id}] Missing shared web-ring file: ${rel}`);
      } else {
        hashes.set(s.id, h);
      }
    }
    const unique = new Set(hashes.values());
    if (unique.size > 1) {
      const detail = [...hashes.entries()].map(([id, h]) => `${id}=${h}`).join(', ');
      errors.push(`Shared file drift in ${rel}: ${detail} (run "npm run sync-ring")`);
    }
  }

  // 2. Per-site mount, JSON-LD, and footer ring checks
  const allUrls = SITES.map((s) => s.url);
  for (const s of sitesToCheck) {
    const root = siteRoot(s);
    const { prev, next } = getRingNeighbors(s.id);

    const indexPath = path.join(root, 'index.html');
    if (!fs.existsSync(indexPath)) {
      errors.push(`[${s.id}] Missing index.html`);
    } else {
      const html = fs.readFileSync(indexPath, 'utf8');
      if (!/id="(settingsToggle|settings-toggle)"/.test(html)) {
        errors.push(`[${s.id}] index.html missing standardized Settings popout toggle`);
      }
      if (!/id="(aboutToggle|about-toggle)"/.test(html)) {
        errors.push(`[${s.id}] index.html missing About popout toggle`);
      }
      if (html.includes('data-cognotik-ring="nav"')) {
        errors.push(`[${s.id}] index.html still has redundant header Ring button`);
      }
      for (const u of allUrls) {
        if (!html.includes(u)) {
          errors.push(`[${s.id}] index.html missing web-ring URL ${u}`);
        }
      }
    }

    const hubPath = path.join(root, s.hubPath);
    if (!fs.existsSync(hubPath)) {
      errors.push(`[${s.id}] Missing static hub page ${s.hubPath} (run build first)`);
    } else {
      const hubHtml = fs.readFileSync(hubPath, 'utf8');
      if (!hubHtml.includes('cognotik-ring-footer')) {
        errors.push(`[${s.id}] ${s.hubPath} missing cognotik-ring-footer`);
      }
      if (!hubHtml.includes(`href="${prev.url}"`)) {
        errors.push(`[${s.id}] ${s.hubPath} missing prev ring link (${prev.url})`);
      }
      if (!hubHtml.includes(`href="${next.url}"`)) {
        errors.push(`[${s.id}] ${s.hubPath} missing next ring link (${next.url})`);
      }
    }

    // Check required generated artifacts
    const manifestPath = path.join(root, 'manifest.json');
    if (!fs.existsSync(manifestPath)) {
      errors.push(`[${s.id}] Missing manifest.json`);
    } else {
      try {
        JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
      } catch (err) {
        errors.push(`[${s.id}] Invalid JSON in manifest.json: ${err.message}`);
      }
    }

    const sitemapPath = path.join(root, 'sitemap.xml');
    if (!fs.existsSync(sitemapPath)) {
      errors.push(`[${s.id}] Missing sitemap.xml`);
    }
  }

  return errors;
}

/* ── Subcommand Implementations ─────────────────────────────── */

async function cmdStatus(sites) {
  console.log(`\n${c.bold}Cognotik Web Ring — Site Status${c.reset}\n`);
  const cssHashes = new Set();
  const jsHashes = new Set();

  for (const s of sites) {
    const root = siteRoot(s);
    const branchRes = spawnSync('git', ['-C', root, 'rev-parse', '--abbrev-ref', 'HEAD'], {
      encoding: 'utf8',
    });
    const statusRes = spawnSync('git', ['-C', root, 'status', '--porcelain'], {
      encoding: 'utf8',
    });
    const branch = branchRes.status === 0 ? branchRes.stdout.trim() : '?';
    const dirtyCount = statusRes.status === 0 ? statusRes.stdout.split('\n').filter(Boolean).length : 0;
    const cssHash = sha256Short(path.join(root, 'css/cognotik-ring.css')) || 'MISSING';
    const jsHash = sha256Short(path.join(root, 'js/cognotik-ring.js')) || 'MISSING';
    cssHashes.add(cssHash);
    jsHashes.add(jsHash);
    const cfId = s.cloudfrontId || (s.terraformDir ? 'terraform' : 'none');

    const dirtyBadge =
      dirtyCount === 0
        ? `${c.green}clean${c.reset}`
        : `${c.yellow}${dirtyCount} modified${c.reset}`;

    console.log(
      `  ${c.cyan}${s.glyph}${c.reset} ${c.bold}${s.id.padEnd(7)}${c.reset} ` +
        `${s.host.padEnd(20)} ` +
        `branch=${branch.padEnd(8)} ` +
        `git=${dirtyBadge.padEnd(USE_COLOR ? 22 : 13)} ` +
        `cf=${cfId.padEnd(15)} ` +
        `ring=${cssHash.slice(0, 8)}/${jsHash.slice(0, 8)}`
    );
  }

  const ringErrors = checkRingIntegrity(sites);
  console.log('');
  if (ringErrors.length === 0) {
    console.log(`${c.green}✔ Web ring integrity OK${c.reset} (shared CSS/JS hashes match across all 4 sites)\n`);
  } else {
    console.log(`${c.red}✖ Web ring integrity issues (${ringErrors.length}):${c.reset}`);
    for (const err of ringErrors) console.log(`  - ${err}`);
    console.log('');
    return 1;
  }
  return 0;
}

async function cmdSyncRing(opts) {
  const [source] = resolveSites([opts.from]);
  const srcRoot = siteRoot(source);
  console.log(`${c.bold}Syncing shared web-ring assets from ${source.dir} (${source.id})...${c.reset}`);

  for (const rel of RING_SHARED_FILES) {
    const srcPath = path.join(srcRoot, rel);
    if (!fs.existsSync(srcPath)) {
      throw new Error(`Source file not found: ${srcPath}`);
    }
    const content = fs.readFileSync(srcPath);
    for (const target of SITES) {
      if (target.id === source.id) continue;
      const dstPath = path.join(siteRoot(target), rel);
      fs.mkdirSync(path.dirname(dstPath), { recursive: true });
      fs.writeFileSync(dstPath, content);
      console.log(`  ${c.green}→${c.reset} ${target.dir}/${rel}`);
    }
  }
  console.log(`${c.green}✔ Synced ${RING_SHARED_FILES.length} files to all 4 sites.${c.reset}`);
  return 0;
}

async function runSiteSteps(site, steps, { parallel = false } = {}) {
  const root = siteRoot(site);
  const start = Date.now();
  const prefix = parallel ? `${c.cyan}[${site.id}]${c.reset} ` : '';

  if (!parallel) {
    console.log(`\n${c.bold}${c.cyan}${site.glyph} ${site.name}${c.reset} ${c.dim}(${site.dir})${c.reset}`);
  }

  for (const step of steps) {
    if (!parallel) {
      process.stdout.write(`  ${c.dim}▸${c.reset} ${step.label} ... `);
    }
    const res = await runCommand(step.cmd, step.args, {
      cwd: root,
      prefix,
      capture: !parallel,
    });
    if (!res.ok) {
      if (!parallel) {
        console.log(`${c.red}FAILED${c.reset} ${c.dim}(${fmtMs(res.ms)})${c.reset}`);
        if (res.stdout.trim()) console.log(res.stdout.trim());
        if (res.stderr.trim()) console.error(res.stderr.trim());
      }
      return { site, ok: false, failedStep: step.label, ms: Date.now() - start };
    }
    if (!parallel) {
      console.log(`${c.green}ok${c.reset} ${c.dim}(${fmtMs(res.ms)})${c.reset}`);
    }
  }

  return { site, ok: true, ms: Date.now() - start };
}

function printSummary(title, results) {
  console.log(`\n${c.bold}${title} Summary${c.reset}`);
  for (const r of results) {
    const status = r.ok
      ? `${c.green}PASS${c.reset}`
      : `${c.red}FAIL${c.reset}${r.failedStep ? ` (${r.failedStep})` : ''}`;
    console.log(
      `  ${r.site.glyph} ${r.site.id.padEnd(7)} ${status.padEnd(USE_COLOR ? 24 : 15)} ${c.dim}${fmtMs(r.ms)}${c.reset}`
    );
  }
  console.log('');
}

async function cmdBuild(sites, opts) {
  console.log(`${c.bold}Building ${sites.length} site(s):${c.reset} ${sites.map((s) => s.id).join(', ')}`);
  let results;
  if (opts.parallel) {
    results = await Promise.all(
      sites.map((s) => runSiteSteps(s, s.buildSteps, { parallel: true }))
    );
  } else {
    results = [];
    for (const s of sites) {
      const r = await runSiteSteps(s, s.buildSteps, { parallel: false });
      results.push(r);
      if (!r.ok && !opts.continueOnError) break;
    }
  }
  printSummary('Build', results);
  return results.every((r) => r.ok) ? 0 : 1;
}

async function cmdValidate(sites, opts) {
  console.log(
    `${c.bold}Validating ${sites.length} site(s)${opts.full ? ' (full)' : ''}:${c.reset} ${sites.map((s) => s.id).join(', ')}`
  );

  const ringErrors = checkRingIntegrity(sites);
  if (ringErrors.length > 0) {
    console.log(`\n${c.red}✖ Web Ring Integrity Failed:${c.reset}`);
    for (const err of ringErrors) console.log(`  - ${err}`);
    if (!opts.continueOnError) return 1;
  } else {
    console.log(`${c.green}✔ Web Ring Integrity OK${c.reset}`);
  }

  const mapStep = (step) => {
    if (opts.autobuildManifest && step.label === 'manifest:build:check') {
      return { label: 'manifest:build', cmd: 'npm', args: ['run', 'manifest:build'] };
    }
    return step;
  };
  const getSteps = (s) => (opts.full ? s.fullValidateSteps : s.validateSteps).map(mapStep);

  let results;
  if (opts.parallel) {
    results = await Promise.all(
      sites.map((s) => runSiteSteps(s, getSteps(s), { parallel: true }))
    );
  } else {
    results = [];
    for (const s of sites) {
      const r = await runSiteSteps(s, getSteps(s), { parallel: false });
      results.push(r);
      if (!r.ok && !opts.continueOnError) break;
    }
  }

  printSummary('Validate', results);
  return ringErrors.length === 0 && results.every((r) => r.ok) ? 0 : 1;
}

async function cmdDeploy(sites, opts) {
  console.log(
    `${c.bold}Deploying ${sites.length} site(s)${opts.dryRun ? ' [DRY RUN]' : ''}:${c.reset} ${sites.map((s) => s.id).join(', ')}`
  );

  if (!opts.skipBuild) {
    const buildCode = await cmdBuild(sites, opts);
    if (buildCode !== 0) {
      console.error(`${c.red}Aborting deploy: build failed.${c.reset}`);
      return buildCode;
    }
  } else {
    console.log(`${c.bold}Auto-building manifests for ${sites.length} site(s):${c.reset} ${sites.map((s) => s.id).join(', ')}`);
    const manifestStep = [{ label: 'manifest:build', cmd: 'npm', args: ['run', 'manifest:build'] }];
    for (const s of sites) {
      const r = await runSiteSteps(s, manifestStep, { parallel: false });
      if (!r.ok) {
        console.error(`${c.red}Aborting deploy: manifest build failed for ${s.id}.${c.reset}`);
        return 1;
      }
    }
  }

  if (!opts.skipValidate) {
    const valCode = await cmdValidate(sites, { ...opts, autobuildManifest: true });
    if (valCode !== 0) {
      console.error(`${c.red}Aborting deploy: validation failed.${c.reset}`);
      return valCode;
    }
  }

  const results = [];
  for (const s of sites) {
    const start = Date.now();
    const root = siteRoot(s);
    const cfId = resolveCloudfrontId(s);
    console.log(`\n${c.bold}${c.cyan}${s.glyph} Deploy ${s.name}${c.reset} → s3://${s.bucket}/`);

    const syncArgs = ['scripts/s3-sync.cjs'];
    if (opts.prune) syncArgs.push('--prune');

    if (opts.dryRun) {
      console.log(`  ${c.yellow}[dry-run]${c.reset} would run: (cd ${s.dir} && node ${syncArgs.join(' ')})`);
      if (opts.invalidate) {
        if (cfId) {
          console.log(
            `  ${c.yellow}[dry-run]${c.reset} would invalidate CloudFront distribution ${cfId} (/*)`
          );
        } else {
          console.log(
            `  ${c.yellow}[dry-run]${c.reset} CloudFront distribution ID not set for ${s.id} (would skip invalidation)`
          );
        }
      }
      results.push({ site: s, ok: true, ms: Date.now() - start });
      continue;
    }

    const syncRes = await runCommand('node', syncArgs, { cwd: root });
    if (!syncRes.ok) {
      results.push({ site: s, ok: false, failedStep: 's3-sync', ms: Date.now() - start });
      if (!opts.continueOnError) break;
      continue;
    }

    if (opts.invalidate) {
      if (cfId) {
        console.log(`  ${c.dim}▸${c.reset} Invalidating CloudFront ${cfId} ...`);
        const cfRes = await runCommand(
          'aws',
          ['cloudfront', 'create-invalidation', '--distribution-id', cfId, '--paths', '/*'],
          { cwd: root }
        );
        if (!cfRes.ok) {
          results.push({ site: s, ok: false, failedStep: 'cloudfront', ms: Date.now() - start });
          if (!opts.continueOnError) break;
          continue;
        }
      } else {
        console.log(
          `  ${c.yellow}⚠${c.reset} Skipping CloudFront invalidation for ${s.id} (set ${s.cloudfrontEnvVar || 'CLOUDFRONT_DISTRIBUTION_ID'} or configure terraform/)`
        );
      }
    }

    results.push({ site: s, ok: true, ms: Date.now() - start });
  }

  printSummary(opts.dryRun ? 'Deploy (Dry Run)' : 'Deploy', results);
  return results.every((r) => r.ok) ? 0 : 1;
}

async function main() {
  const opts = parseArgs(process.argv);
  if (opts.help || !opts.command) {
    printHelp();
    process.exit(opts.help ? 0 : 1);
  }

  const sites = resolveSites(opts.sites);
  let code = 0;

  switch (opts.command) {
    case 'status':
      code = await cmdStatus(sites);
      break;
    case 'sync-ring':
      code = await cmdSyncRing(opts);
      break;
    case 'build':
      code = await cmdBuild(sites, opts);
      break;
    case 'validate':
      code = await cmdValidate(sites, opts);
      break;
    case 'deploy':
      code = await cmdDeploy(sites, opts);
      break;
    default:
      console.error(`Unknown command: "${opts.command}"`);
      printHelp();
      code = 1;
  }

  process.exit(code);
}

main().catch((err) => {
  console.error(`${c.red}Error:${c.reset} ${err.message}`);
  process.exit(1);
});
