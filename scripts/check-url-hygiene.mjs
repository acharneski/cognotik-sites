#!/usr/bin/env node
/**
 * scripts/check-url-hygiene.mjs
 *
 * CI guardrail verifying:
 *   1. All hub sitemap.xml files contain only clean, shallow, lowercase kebab-case,
 *      trailing-slash canonical URLs (no /companion/, /demo/series/, /index.html,
 *      host-echoing prefixes, uppercase, underscores, query strings, or untitled slugs).
 *   2. Every CloudFront viewer-request Function in Terraform is < 10,240 bytes,
 *      valid JS, and passes single-hop 301 redirect & rewrite assertions.
 */

import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

let failures = 0;
function fail(msg) {
  console.error(`  FAIL: ${msg}`);
  failures++;
}
function pass(msg) {
  console.log(`  PASS: ${msg}`);
}

// ---------------------------------------------------------------------------
// 1. Sitemap URL hygiene audit
// ---------------------------------------------------------------------------
const HUB_SITEMAPS = [
  {
    name: 'tools.cognotik.com',
    file: 'Tools/sitemap.xml',
    forbiddenPrefixes: ['/companion/', '/tools/'],
    maxDepth: 3,
  },
  {
    name: 'games.cognotik.com',
    file: 'Games/sitemap.xml',
    forbiddenPrefixes: ['/companion/', '/games/'],
    maxDepth: 3,
  },
  {
    name: 'math.cognotik.com',
    file: 'Math/sitemap.xml',
    forbiddenPrefixes: ['/companion/', '/experiments/', '/essays/'],
    maxDepth: 4,
  },
  {
    name: 'essays.cognotik.com',
    file: 'essays/sitemap.xml',
    forbiddenPrefixes: ['/articles/', '/untitled-essay-'],
    maxDepth: 4,
  },
];

console.log('=== 1. Sitemap URL Hygiene Audit ===');
for (const hub of HUB_SITEMAPS) {
  const xml = fs.readFileSync(path.join(ROOT, hub.file), 'utf8');
  const locs = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]);
  const hubErrors = [];

  for (const loc of locs) {
    const u = new URL(loc);
    const p = u.pathname;
    if (u.search) hubErrors.push(`query string: ${loc}`);
    if (p.endsWith('/index.html') || p === '/index.html') hubErrors.push(`explicit index.html: ${loc}`);
    if (p.includes('/demo/series/')) hubErrors.push(`legacy /demo/series/: ${loc}`);
    if (p.endsWith('/video.html')) hubErrors.push(`legacy video.html: ${loc}`);
    if (/[A-Z_]/.test(p)) hubErrors.push(`uppercase/underscore: ${loc}`);
    for (const fp of hub.forbiddenPrefixes) {
      if (p.startsWith(fp)) hubErrors.push(`forbidden prefix ${fp}: ${loc}`);
    }
    const segs = p.split('/').filter(Boolean);
    if (segs.length > hub.maxDepth) hubErrors.push(`depth ${segs.length} > ${hub.maxDepth}: ${loc}`);
  }

  if (hubErrors.length > 0) {
    fail(`${hub.name} (${locs.length} URLs): ${hubErrors.length} violation(s)\n    - ${hubErrors.slice(0, 10).join('\n    - ')}`);
  } else {
    pass(`${hub.name}: all ${locs.length} sitemap URLs clean`);
  }
}

// ---------------------------------------------------------------------------
// 2. CloudFront Function extraction, size check, and redirect assertions
// ---------------------------------------------------------------------------
function loadCloudFrontHandler(tfRelPath) {
  const tf = fs.readFileSync(path.join(ROOT, tfRelPath), 'utf8');
  const m = tf.match(/resource\s+"aws_cloudfront_function"\s+"rewrite_index"[\s\S]*?code\s*=\s*<<-EOT\n([\s\S]*?)\n\s*EOT/);
  if (!m) throw new Error(`Could not extract rewrite_index code from ${tfRelPath}`);
  const code = m[1];
  const bytes = Buffer.byteLength(code, 'utf8');
  if (bytes >= 10240) {
    fail(`${tfRelPath}: CloudFront Function is ${bytes} bytes (limit 10240)`);
  }
  const sandbox = {};
  vm.createContext(sandbox);
  vm.runInContext(code, sandbox, { filename: tfRelPath });
  if (typeof sandbox.handler !== 'function') {
    throw new Error(`No handler() function in ${tfRelPath}`);
  }
  return { handler: sandbox.handler, bytes };
}

function invokeCf(handler, uri, qs = {}) {
  const querystring = {};
  for (const [k, v] of Object.entries(qs)) {
    querystring[k] = { value: v };
  }
  return handler({ request: { uri, querystring } });
}

console.log('\n=== 2. CloudFront Function Redirect & Rewrite Tests ===');
const CF_SUITES = [
  {
    tf: 'Tools/terraform/cloudfront.tf',
    cases: [
      { in: ['/companion/'], expectRedirect: '/directory/' },
      { in: ['/companion/observatory/'], expectRedirect: '/observatory/' },
      { in: ['/companion/datacalculator/'], expectRedirect: '/data-calculator/' },
      { in: ['/companion/pointcad/video.html'], expectRedirect: '/point-cad/video/' },
      { in: ['/companion/tartlet/', { tab: 'demo' }], expectRedirect: '/tartlet/demos/' },
      { in: ['/tools/RTS/demo/series/01-explore-timeseries/index.html'], expectRedirect: '/observatory/demos/01-explore-timeseries/' },
      { in: ['/tools/interview/demo/'], expectRedirect: '/interview/demos/' },
      { in: ['/observatory/'], expectUri: '/observatory/index.html' },
      { in: ['/observatory/demos/'], expectUri: '/observatory/demos/index.html' },
    ],
  },
  {
    tf: 'Games/terraform/cloudfront.tf',
    cases: [
      { in: ['/companion/'], expectRedirect: '/directory/' },
      { in: ['/companion/3d-checkers/'], expectRedirect: '/3d-checkers/' },
      { in: ['/companion/3d-checkers/video.html'], expectRedirect: '/3d-checkers/video/' },
      { in: ['/games/3d-checkers/'], expectRedirect: '/3d-checkers/play/' },
      { in: ['/games/aol/demo/series/01-missile-defender/'], expectRedirect: '/arcade-of-life/demos/01-missile-defender/' },
      { in: ['/3d-checkers/play/'], expectUri: '/3d-checkers/play/index.html' },
    ],
  },
  {
    tf: 'Math/terraform/cloudfront.tf',
    cases: [
      { in: ['/companion/'], expectRedirect: '/directory/' },
      { in: ['/companion/irrational-lattice/video.html'], expectRedirect: '/irrational-lattice/video/' },
      { in: ['/experiments/irrational_lattice/'], expectRedirect: '/irrational-lattice/explore/' },
      { in: ['/experiments/irrational_lattice/demo/series/01-algebraic-field-anatomy/index.html'], expectRedirect: '/irrational-lattice/demos/01-algebraic-field-anatomy/' },
      { in: ['/experiments/slingshot-field/results/research-agenda/report.html'], expectRedirect: '/slingshot-field/research/' },
      { in: ['/essays/PI_RCC/'], expectRedirect: '/pi-rcc/explore/' },
      { in: ['/irrational-lattice/demos/'], expectUri: '/irrational-lattice/demos/index.html' },
    ],
  },
  {
    tf: 'essays/terraform/cloudfront.tf',
    cases: [
      { in: ['/articles/'], expectRedirect: '/archive/' },
      { in: ['/articles/cover-our-ass/'], expectRedirect: '/cover-our-ass/' },
      { in: ['/articles/genocide-of-fathers/presentation/presentation.html'], expectRedirect: '/genocide-of-fathers/presentation/' },
      { in: ['/articles/untitled-essay-10/'], expectRedirect: '/inception-prompting/' },
      { in: ['/untitled-essay-10/argument-analysis/'], expectRedirect: '/inception-prompting/argument-analysis/' },
      { in: ['/inception-prompting/'], expectUri: '/inception-prompting/index.html' },
    ],
  },
  {
    tf: 'Tools/tools/git-tools/terraform/cloudfront.tf',
    cases: [
      { in: ['/docs/overview/'], expectRedirect: '/overview/' },
      { in: ['/docs/gitscope/'], expectRedirect: '/gitscope/' },
      { in: ['/demos/gitscope/series/01-cli-launch-and-history/'], expectRedirect: '/gitscope/demos/01-cli-launch-and-history/' },
      { in: ['/gitscope/demos/'], expectUri: '/gitscope/demos/index.html' },
    ],
  },
  {
    tf: 'Tools/tools/DataCalculator/terraform/cloudfront.tf',
    cases: [
      { in: ['/docs.html', { doc: 'cli' }], expectRedirect: '/docs/cli/' },
      { in: ['/docs/cli/'], expectUri: '/docs.html' },
    ],
  },
];

for (const suite of CF_SUITES) {
  const { handler, bytes } = loadCloudFrontHandler(suite.tf);
  let suiteOk = true;
  for (const tc of suite.cases) {
    const res = invokeCf(handler, tc.in[0], tc.in[1] || {});
    if (tc.expectRedirect) {
      const loc = res?.headers?.location?.value;
      if (res?.statusCode !== 301 || loc !== tc.expectRedirect) {
        fail(`${suite.tf} [${tc.in[0]}]: expected 301 -> ${tc.expectRedirect}, got ${res?.statusCode} -> ${loc || res?.uri}`);
        suiteOk = false;
      }
    } else if (tc.expectUri) {
      if (res?.uri !== tc.expectUri) {
        fail(`${suite.tf} [${tc.in[0]}]: expected rewrite -> ${tc.expectUri}, got ${res?.statusCode || res?.uri}`);
        suiteOk = false;
      }
    }
  }
  if (suiteOk) {
    pass(`${suite.tf} (${bytes} B): all ${suite.cases.length} cases passed`);
  }
}

console.log('');
if (failures > 0) {
  console.error(`URL hygiene check FAILED with ${failures} failure(s).`);
  process.exit(1);
}
console.log('All URL hygiene and CloudFront redirect checks PASSED.');
