/**
 * `deploy` task adapter:
 *   - Supports S3 sync + CloudFront invalidation via `cognotik-build.config.mjs` site config
 *     or `scripts/s3-sync.cjs`, with clean fallback to `./deploy.sh --no-recurse`.
 *   - Acquires `pool:aws` and `mutex:bucket:<bucket>` so distinct sites deploy concurrently
 *     while writes to the same bucket/distribution serialize.
 *   - Bottom-up ordering: leaf sub-tools deploy before parent hubs.
 */

import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileExists } from '../utils.mjs';
import { normalizeStep } from '../config.mjs';

function resolveCloudfrontId(mod) {
  const site = mod.config?.site;
  if (site?.cloudfrontEnvVar && process.env[site.cloudfrontEnvVar]) {
    return process.env[site.cloudfrontEnvVar];
  }
  if (site?.cloudfrontId) return site.cloudfrontId;
  if (site?.terraformDir || mod.markers.hasTerraform) {
    const tfDir = path.join(mod.absPath, site?.terraformDir || 'terraform');
    if (fileExists(tfDir)) {
      const res = spawnSync(
        'terraform',
        [`-chdir=${tfDir}`, 'output', '-raw', 'cloudfront_distribution_id'],
        { encoding: 'utf8', timeout: 10_000 }
      );
      if (res.status === 0 && res.stdout.trim()) {
        return res.stdout.trim();
      }
    }
  }
  return null;
}

export function resolveDeployTask(mod, options = {}) {
  const custom = mod.config?.tasks?.deploy;
  if (custom?.disabled) {
    return { noopReason: custom.reason || 'disabled in config', steps: [], locks: ['pool:aws'] };
  }

  // Root uberrepo doesn't have its own public S3 bucket; its children deploy individually
  if (mod.id === '.' && !custom?.steps?.length && !mod.config?.site?.bucket) {
    return {
      noopReason: 'uberrepo root delegates deployment to child site hubs',
      steps: [],
      locks: ['pool:aws'],
    };
  }

  const bucket = mod.config?.site?.bucket || mod.id;
  const locks = ['pool:aws', `mutex:bucket:${bucket}`, `mutex:repo:${mod.repoId}`];

  if (custom?.steps?.length) {
    return {
      steps: custom.steps.map(normalizeStep),
      locks: custom.locks || locks,
      mutatesFiles: true,
      networked: true,
    };
  }

  // Managed S3 + CloudFront site deployment
  if (mod.markers.hasS3Sync && (mod.config?.site || mod.markers.pkg?.scripts?.build)) {
    const steps = [];
    if (!options.skipBuild && mod.markers.pkg?.scripts?.build) {
      steps.push({ label: 'npm run build', cmd: 'npm', args: ['run', 'build'] });
    }
    const syncArgs = ['scripts/s3-sync.cjs'];
    if (options.prune !== false) syncArgs.push('--prune');
    steps.push({ label: `node ${syncArgs.join(' ')}`, cmd: 'node', args: syncArgs });

    if (options.invalidate !== false) {
      const distId = resolveCloudfrontId(mod);
      if (distId) {
        steps.push({
          label: `cloudfront invalidate ${distId}`,
          cmd: 'aws',
          args: [
            'cloudfront',
            'create-invalidation',
            '--no-cli-pager',
            '--distribution-id',
            distId,
            '--paths',
            '/*',
          ],
        });
      }
    }
    return {
      steps,
      locks,
      mutatesFiles: true,
      networked: true,
    };
  }

  // Standard `./deploy.sh --no-recurse` delegation for leaf repos & sub-tools
  if (mod.markers.hasDeploySh) {
    const args = ['./deploy.sh', '--no-recurse'];
    if (options.dryRun) args.push('--dry-run');
    return {
      steps: [{ label: `bash ${args.join(' ')}`, cmd: 'bash', args }],
      locks,
      mutatesFiles: true,
      networked: true,
    };
  }

  return {
    noopReason: 'no deploy target configured',
    steps: [],
    locks: ['pool:aws'],
  };
}
