/**
 * `commit` task adapter:
 *   - Recurses strictly per **git repository** (not build module!), bottom-up:
 *     deepest child submodules commit & push before their parent repo runs
 *     `git add . && git chat commit; git push origin`, so parent repos cleanly
 *     record updated submodule SHAs.
 *   - Skips clean repos with nothing to push.
 */

import { getGitInfo } from '../utils.mjs';

export function buildCommitTasks(ws, selectedRepos, options = {}) {
  const repoIdSet = new Set(selectedRepos.map((r) => r.id));
  const tasks = [];

  for (const repo of selectedRepos) {
    const id = `${repo.id}:commit`;
    // Parent repo depends on every selected direct child repo committing first
    const dependsOn = repo.childRepoIds
      .filter((cid) => repoIdSet.has(cid))
      .map((cid) => `${cid}:commit`);

    if (!repo.initialized) {
      tasks.push({
        id,
        task: 'commit',
        scope: 'repo',
        targetId: repo.id,
        repoId: repo.id,
        cwd: repo.absPath,
        ecosystems: ['git'],
        steps: [],
        dependsOn,
        locks: [`mutex:repo:${repo.id}`],
        mutatesFiles: true,
        networked: !options.noPush,
        noopReason: 'uninitialized submodule',
      });
      continue;
    }

    const git = repo.git || getGitInfo(repo.absPath);
    const hasChildRepos = dependsOn.length > 0;
    const isClean = !git.dirty && git.ahead === 0;

    // A leaf repo that is already clean and synced is a clean no-op.
    // A parent repo with child repos may become dirty AFTER children commit, so we check dynamically at runtime!
    if (isClean && !hasChildRepos && !options.includeClean) {
      tasks.push({
        id,
        task: 'commit',
        scope: 'repo',
        targetId: repo.id,
        repoId: repo.id,
        cwd: repo.absPath,
        ecosystems: ['git'],
        steps: [],
        dependsOn,
        locks: [`mutex:repo:${repo.id}`],
        mutatesFiles: true,
        networked: !options.noPush,
        noopReason: 'working tree clean and up to date',
      });
      continue;
    }

    const commitCmd = options.message
      ? `git commit -m ${JSON.stringify(options.message)}`
      : 'git chat commit';

    const pushCmd = options.noPush ? '' : 'git push origin';

    // Dynamic check inside bash so parent repos re-evaluate dirtiness after children finish
    const script = [
      'set -euo pipefail',
      'DIRTY="$(git status --porcelain)"',
      'AHEAD="$(git rev-list --count @{u}..HEAD 2>/dev/null || echo 0)"',
      'if [[ -z "$DIRTY" && "$AHEAD" == "0" ]]; then',
      '  echo "[commit] Clean and up to date; skipping."',
      '  exit 0',
      'fi',
      'if [[ -n "$DIRTY" ]]; then',
      '  git add .',
      `  ${commitCmd}`,
      'fi',
      pushCmd ? pushCmd : 'echo "[commit] --no-push set; skipping push."',
    ].join('\n');

    tasks.push({
      id,
      task: 'commit',
      scope: 'repo',
      targetId: repo.id,
      repoId: repo.id,
      cwd: repo.absPath,
      ecosystems: ['git'],
      steps: [
        {
          label: options.noPush
            ? `git add . && ${commitCmd}`
            : `git add . && ${commitCmd} && git push origin`,
          shell: script,
        },
      ],
      dependsOn,
      locks: ['pool:llm', `mutex:repo:${repo.id}`],
      mutatesFiles: true,
      networked: !options.noPush,
    });
  }

  return tasks;
}
