/**
 * scripts/sites.mjs
 *
 * Canonical registry of the four Cognotik Web Ring sites in the uberrepo.
 * Order defines the closed web ring loop:
 *   games -> math -> tools -> essays -> games
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const UBERREPO_ROOT = path.resolve(__dirname, '..');

export const RING_SHARED_FILES = ['css/cognotik-ring.css', 'js/cognotik-ring.js'];

export const SITES = Object.freeze([
  Object.freeze({
    id: 'games',
    dir: 'Games',
    name: 'Cognotik Games',
    shortName: 'Games',
    glyph: '⚄',
    url: 'https://games.cognotik.com/',
    host: 'games.cognotik.com',
    bucket: 'games.cognotik.com',
    cloudfrontId: 'E3GDFNEREGH448',
    hubPath: 'companion/index.html',
    s3SyncSupportsDryRun: false,
    buildSteps: [
      { label: 'manifest:build', cmd: 'npm', args: ['run', 'manifest:build'] },
      { label: 'seo:apply', cmd: 'npm', args: ['run', 'seo:apply'] },
      { label: 'game-bar:apply', cmd: 'npm', args: ['run', 'game-bar:apply'] },
      { label: 'build:seo:prod', cmd: 'npm', args: ['run', 'build:seo:prod'] },
      { label: 'sitemap', cmd: 'npm', args: ['run', 'sitemap'] },
    ],
    validateSteps: [
      { label: 'manifest:build:check', cmd: 'npm', args: ['run', 'manifest:build:check'] },
      { label: 'seo:check', cmd: 'npm', args: ['run', 'seo:check'] },
      { label: 'game-bar:check', cmd: 'npm', args: ['run', 'game-bar:check'] },
      { label: 'eslint (ring+sw)', cmd: 'npx', args: ['eslint', 'js/cognotik-ring.js', 'sw.js'] },
      { label: 'stylelint (ring)', cmd: 'npx', args: ['stylelint', 'css/cognotik-ring.css'] },
      { label: 'htmlhint (index)', cmd: 'npx', args: ['htmlhint', 'index.html'] },
    ],
    fullValidateSteps: [{ label: 'npm validate', cmd: 'npm', args: ['run', 'validate'] }],
  }),
  Object.freeze({
    id: 'math',
    dir: 'Math',
    name: 'Mathematical Explorations',
    shortName: 'Math',
    glyph: '∑',
    url: 'https://math.cognotik.com/',
    host: 'math.cognotik.com',
    bucket: 'math.cognotik.com',
    cloudfrontId: 'E2V4URD2KDRZ6N',
    hubPath: 'companion/index.html',
    s3SyncSupportsDryRun: false,
    buildSteps: [
      { label: 'manifest:build', cmd: 'npm', args: ['run', 'manifest:build'] },
      { label: 'seo:apply', cmd: 'npm', args: ['run', 'seo:apply'] },
      { label: 'build:seo:prod', cmd: 'npm', args: ['run', 'build:seo:prod'] },
      { label: 'sitemap', cmd: 'npm', args: ['run', 'sitemap'] },
    ],
    validateSteps: [
      { label: 'manifest:build:check', cmd: 'npm', args: ['run', 'manifest:build:check'] },
      { label: 'seo:check', cmd: 'npm', args: ['run', 'seo:check'] },
      { label: 'eslint (ring)', cmd: 'npx', args: ['eslint', 'js/cognotik-ring.js'] },
      { label: 'stylelint (ring)', cmd: 'npx', args: ['stylelint', 'css/cognotik-ring.css'] },
      { label: 'htmlhint (index)', cmd: 'npx', args: ['htmlhint', 'index.html'] },
    ],
    fullValidateSteps: [{ label: 'npm validate', cmd: 'npm', args: ['run', 'validate'] }],
  }),
  Object.freeze({
    id: 'tools',
    dir: 'Tools',
    name: 'Cognotik Tools',
    shortName: 'Tools',
    glyph: '⬡',
    url: 'https://tools.cognotik.com/',
    host: 'tools.cognotik.com',
    bucket: 'tools.cognotik.com',
    cloudfrontId: 'E3CXB74QMM8V1J',
    hubPath: 'companion/index.html',
    s3SyncSupportsDryRun: true,
    buildSteps: [
      { label: 'manifest:build', cmd: 'npm', args: ['run', 'manifest:build'] },
      { label: 'seo:apply', cmd: 'npm', args: ['run', 'seo:apply'] },
      { label: 'build:seo:prod', cmd: 'npm', args: ['run', 'build:seo:prod'] },
      { label: 'sitemap', cmd: 'npm', args: ['run', 'sitemap'] },
    ],
    validateSteps: [
      { label: 'manifest:build:check', cmd: 'npm', args: ['run', 'manifest:build:check'] },
      { label: 'seo:check', cmd: 'npm', args: ['run', 'seo:check'] },
      { label: 'theme:check', cmd: 'npm', args: ['run', 'theme:check'] },
      {
        label: 'eslint (ring+view)',
        cmd: 'npx',
        args: ['eslint', 'js/cognotik-ring.js', 'js/project-view.js'],
      },
      { label: 'stylelint (ring)', cmd: 'npx', args: ['stylelint', 'css/cognotik-ring.css'] },
      { label: 'htmlhint (index)', cmd: 'npx', args: ['htmlhint', 'index.html'] },
    ],
    fullValidateSteps: [{ label: 'npm validate', cmd: 'npm', args: ['run', 'validate'] }],
  }),
  Object.freeze({
    id: 'essays',
    dir: 'essays',
    name: 'Cognotik Essays',
    shortName: 'Essays',
    glyph: '§',
    url: 'https://essays.cognotik.com/',
    host: 'essays.cognotik.com',
    bucket: 'essays.cognotik.com',
    cloudfrontId: null, // resolved via CLOUDFRONT_DISTRIBUTION_ID_ESSAYS / CLOUDFRONT_DISTRIBUTION_ID / terraform
    cloudfrontEnvVar: 'CLOUDFRONT_DISTRIBUTION_ID_ESSAYS',
    terraformDir: 'terraform',
    hubPath: 'articles/index.html',
    s3SyncSupportsDryRun: false,
    buildSteps: [
      { label: 'manifest:build', cmd: 'npm', args: ['run', 'manifest:build'] },
      { label: 'seo:assets', cmd: 'npm', args: ['run', 'seo:assets'] },
      { label: 'seo:pages', cmd: 'npm', args: ['run', 'seo:pages'] },
      { label: 'seo:feed', cmd: 'npm', args: ['run', 'seo:feed'] },
      { label: 'sitemap', cmd: 'npm', args: ['run', 'sitemap'] },
    ],
    validateSteps: [
      { label: 'manifest:build:check', cmd: 'npm', args: ['run', 'manifest:build:check'] },
    ],
    fullValidateSteps: [
      { label: 'manifest:build:check', cmd: 'npm', args: ['run', 'manifest:build:check'] },
    ],
  }),
]);

export function siteRoot(site) {
  return path.join(UBERREPO_ROOT, site.dir);
}

export function getRingNeighbors(siteId) {
  const idx = SITES.findIndex((s) => s.id === siteId);
  if (idx === -1) throw new Error(`Unknown site id: ${siteId}`);
  return {
    prev: SITES[(idx - 1 + SITES.length) % SITES.length],
    current: SITES[idx],
    next: SITES[(idx + 1) % SITES.length],
  };
}

export function resolveSites(filterNames) {
  if (!filterNames || filterNames.length === 0) return [...SITES];
  const resolved = [];
  const seen = new Set();
  for (const raw of filterNames) {
    const token = String(raw).trim().toLowerCase();
    if (!token) continue;
    const match = SITES.find(
      (s) => s.id === token || s.dir.toLowerCase() === token || s.shortName.toLowerCase() === token
    );
    if (!match) {
      const valid = SITES.map((s) => s.id).join(', ');
      throw new Error(`Unknown site "${raw}". Valid sites: ${valid}`);
    }
    if (!seen.has(match.id)) {
      seen.add(match.id);
      resolved.push(match);
    }
  }
  return resolved;
}
