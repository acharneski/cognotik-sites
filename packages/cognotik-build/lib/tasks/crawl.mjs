/**
 * `crawl` task adapter:
 *   - Site-ring wide singleton task that wraps `scripts/crawl-sites.mjs`.
 *   - Acquires `mutex:global` and runs once at the uberrepo root.
 */

import path from 'node:path';
import { fileExists } from '../utils.mjs';

export function buildCrawlTask(ws, options = {}) {
  const crawlerPath = path.join(ws.rootDir, 'scripts', 'crawl-sites.mjs');
  if (!fileExists(crawlerPath)) {
    return {
      id: 'global:crawl',
      task: 'crawl',
      scope: 'global',
      targetId: '.',
      repoId: '.',
      cwd: ws.rootDir,
      ecosystems: ['sitedr', 'playwright'],
      steps: [],
      dependsOn: [],
      locks: ['mutex:global'],
      mutatesFiles: true,
      networked: true,
      noopReason: 'scripts/crawl-sites.mjs not found at workspace root',
    };
  }

  const args = ['scripts/crawl-sites.mjs', ...(options.crawlArgs || [])];
  return {
    id: 'global:crawl',
    task: 'crawl',
    scope: 'global',
    targetId: '.',
    repoId: '.',
    cwd: ws.rootDir,
    ecosystems: ['sitedr', 'playwright'],
    steps: [{ label: `node ${args.join(' ')}`, cmd: 'node', args }],
    dependsOn: [],
    locks: ['mutex:global'],
    mutatesFiles: true,
    networked: true,
  };
}
