# Existing Build Processes Inventory & Pending Cleanups

**Status:** Living Audit / Cleanup Tracker  
**Scope:** `cognotik-sites` uberrepo and all child repositories  
**Related:** [unified-build-design.md](./unified-build-design.md) (replacement architecture), [build-scripts.md](./build-scripts.md) (current normative shell standard)

---

## 1. Purpose

Before replacing the existing build, deployment, demo, crawling, and auditing processes with `cognotik-build` (`cbuild`), this document catalogs **every overlapping build mechanism currently present in the workspace**, highlights known inconsistencies and technical debt, and tracks the phased cleanup checklist.

> [!NOTE]
> Nothing is deleted yet. Existing scripts remain functional during the transition so day-to-day workflows are uninterrupted until `cbuild` reaches feature parity and is distributed across all repositories.

---

## 2. Inventory of Existing Build Processes

There are currently **seven distinct, partially overlapping orchestration layers** in `cognotik-sites`:

### 2.1 Root Web-Ring Node CLI (`scripts/sites-cli.mjs`)
- **Files**:
  - `scripts/sites.mjs` — Hardcoded registry of the 4 web-ring sites (`Games`, `Math`, `Tools`, `essays`) with S3 buckets, CloudFront IDs, and step lists.
  - `scripts/sites-cli.mjs` — Node CLI supporting `status`, `sync-ring`, `build`, `validate`, `deploy`.
  - `scripts/build-all.sh` — Thin Bash wrapper calling `sites-cli.mjs build`.
  - `scripts/validate-all.sh` — Thin Bash wrapper calling `sites-cli.mjs validate`.
  - `package.json` (root) — Exposes `npm run status`, `sync-ring`, `build*`, `validate*`, `deploy*`.
- **Limitations / Overlap**:
  - Only knows about the 4 web-ring hub sites; completely unaware of `simiacrypt.us`, `acharneski`, `simiacryptus.github`, or any of the ~65 nested leaf submodules (`Games/games/*`, `Math/experiments/*`, `Tools/tools/*`, `Tools/tools/git-tools/*`).
  - Hardcodes per-site `buildSteps` and `validateSteps` that duplicate and drift from each hub's `package.json` (`build`, `validate`).
  - Naive `--parallel` flag runs sites concurrently without resource locking, structured log files, or HTML reporting.

### 2.2 Root Recursive Deploy Discovery (`scripts/deploy-all.sh`)
- **Files**:
  - `scripts/deploy-all.sh` — Uses `git ls-files -z --recurse-submodules` to find every git-tracked `deploy.sh`, sorts deepest-first, and runs each with `--no-recurse`, capturing logs under `logs/deploy-<timestamp>/`.
- **Limitations / Overlap**:
  - Duplicates the recursion and log-capture logic already implemented inside root `./deploy.sh` and hub `./deploy.sh` scripts.
  - Strictly sequential (no parallelism across independent sites/buckets).
  - Covers only `deploy.sh` (no `install`, `build`, `fixup`, `validate`, `demo`, or `commit`).
  - Because `deploy.sh` also exists in legacy `scripts/deploy.sh` subdirectories, path-matching `*/deploy.sh` can discover both `<hub>/deploy.sh` and `<hub>/scripts/deploy.sh` unless carefully excluded.

### 2.3 Three-Script Shell Standard (`fixup.sh`, `validate.sh`, `deploy.sh`)
- **Specification**: [docs/build-scripts.md](./build-scripts.md)
- **Files**:
  - Root: `./fixup.sh`, `./deploy.sh` (**Note:** root `./validate.sh` is currently **missing** on disk even though `reports/build-scripts-audit.md` previously audited it!).
  - Parent hubs: `Games/{fixup,validate,deploy}.sh`, `Math/{fixup,validate,deploy}.sh`, `Tools/{fixup,validate,deploy}.sh`, `Tools/tools/git-tools/{fixup,validate,deploy}.sh`.
  - Leaf repos: ~65+ repositories under `Games/games/*`, `Math/experiments/*`, `Math/essays/*`, `Tools/tools/*`, `essays/`, `simiacrypt.us/`, `acharneski/`, `simiacryptus.github/`.
- **Limitations / Overlap**:
  - Every parent script copy-pastes ~150 lines of identical Bash boilerplate (`record_job`, `run_job`, `JOB_NAMES`/`JOB_STATUSES` arrays, log cleanup, tail reporting).
  - Strictly sequential execution; no parallel scheduling, no DAG awareness, no interactive mode, no HTML report.
  - Blind to non-submodule internal build modules (`Games/server`, `Games/e2e`, `Games/packages/e2e-demo-kit`, `Games/games/chromatic-fishes`, `Games/games/pent-crawler`, `Math/glossary`, `Tools/packages/e2e-demo-kit`, `Tools/tools/antlua`).

### 2.4 Legacy & Hub-Specific Deploy Scripts
- **Files**:
  - `Tools/deploy-all.sh` (430 lines) — Custom hardcoded list of 13 tool sites + ThemeCAD solve + per-step log curating. Overlaps with `Tools/deploy.sh` and `scripts/deploy-all.sh`.
  - `Games/scripts/deploy.sh`, `Math/scripts/deploy.sh`, `Tools/scripts/deploy.sh`, `essays/scripts/deploy.sh`, `simiacrypt.us/scripts/deploy.sh` — Legacy deploy targets still invoked by root hub `deploy.sh` or `package.json`.
  - `Games/scripts/deploy-mp-server.sh` — Separate multiplayer server deploy script for `Games/server` (Rust).
  - `Games/scripts/s3-sync.cjs`, `Math/scripts/s3-sync.cjs`, `Tools/scripts/s3-sync.cjs`, `essays/scripts/s3-sync.cjs` — Four separate copies of S3 sync tooling with slight flag drift (note `s3SyncSupportsDryRun: true` only on `Tools` in `scripts/sites.mjs`!).

### 2.5 Demo Video Pipelines (`run-demo-series.sh` & `e2e-demo-kit`)
- **Files**:
  - `Games/run-demo-series.sh`, `Math/run-demo-series.sh`, `Tools/run-demo-series.sh` — Three near-identical copies of a 158-line Bash script that finds `*/e2e/package.json` (`npm run demo:series`) and `*/demo/main-video/render.sh` (HyperFrames).
  - ~50 `*/e2e/package.json` suites across `Games`, `Math`, and `Tools`.
  - ~45 `*/demo/main-video/render.sh` HyperFrames pipelines across `Games`, `Math`, and `Tools`.
  - `Games/packages/e2e-demo-kit/` and `Tools/packages/e2e-demo-kit/` — Duplicated shared demo-kit package across two hubs.
- **Limitations / Overlap**:
  - No root-level orchestrator to run demos across all hubs.
  - Runs sequentially; no port-pool isolation for parallel Playwright runs; no structured log capture or HTML summary.
  - Slight drift between copies (e.g., `Games/run-demo-series.sh` filters `e2e/package.json` with `grep -l '"demo:series"'`, whereas `Math` and `Tools` do not).

### 2.6 Per-Tool Install Scripts (`install.sh`)
- **Files**:
  - `Tools/tools/site-doctor/install.sh`
  - `Tools/tools/git-tools/install.sh` (+ child `install.sh` in `git-untangle`, `gitscope`, `pgit`, `git-fs-watcher`)
  - `Tools/tools/entropy-codec/install.sh`
  - `Tools/tools/img-pgp/install.sh`
  - `Tools/tools/Temple8/install.sh` (plus generated copies in `dist/` and `dist-server/`)
  - `Tools/tools/antlua/install.sh` (plus generated copies in `dist/` and `dist-server/`)
- **Limitations / Overlap**:
  - No unified `install` command at the uberrepo or hub level to install both Node `node_modules` and Rust CLI binaries (`~/.local/bin`).

### 2.7 Auditing, Hygiene & Crawling Scripts
- **Files**:
  - `scripts/crawl-sites.mjs` + `scripts/crawl-report-html.mjs` — Site-ring wide crawler (`sitedr` + Playwright) writing `reports/site-map.{json,html}` and `reports/snapshots/`.
  - `scripts/audit-build-scripts.mjs` + `scripts/distill-build-scripts-audit.mjs` — Audits compliance against `docs/build-scripts.md`.
  - `scripts/audit-modules.mjs` + `scripts/audit-report-html.mjs` — Audits module health across repos (`reports/module-health.{json,html}`).
  - `scripts/check-url-hygiene.mjs` — URL hygiene checker.
- **Special Note**:
  - `crawl-sites.mjs` is mature and valuable — `cbuild crawl` should wrap/integrate it rather than rewrite it.
  - `audit-build-scripts.mjs` will eventually be superseded by `cbuild distribute --check` once all repos adopt `.cognotik-build/`.

### 2.8 Ad-Hoc / Miscellaneous Repo Scripts
- `Math/hydrate-repo.sh`, `Math/rescue-worktrees.sh` — Maintenance/recovery utilities (keep as standalone ops scripts, not part of build).
- `Games/games/aol/init.sh` — Game-specific initialization script.
- `Math/experiments/mesh/run_report.sh`, `Math/experiments/pentagon/run_analysis.sh` — Experiment-specific analysis runners.

---

## 3. Known Inconsistencies & Debt to Resolve

1. **Missing Root `validate.sh`**: Root has `./fixup.sh` and `./deploy.sh`, but `./validate.sh` is absent.
2. **Stale `README.md` & `reports/build-scripts-audit.md` References**: Both still reference `blog.simiacryptus.com/` and `QQN/`, which are no longer in `.gitmodules`.
3. **Copy-Pasted `package.json` Metadata**: `Games/package.json` has `"name": "mathematical-explorations"` (copied from `Math/package.json`).
4. **Divergent `s3-sync.cjs`**: Four copies across `Games`, `Math`, `Tools`, `essays` with inconsistent `--dry-run` support.
5. **Duplicated `e2e-demo-kit`**: Maintained separately in `Games/packages/e2e-demo-kit` and `Tools/packages/e2e-demo-kit`.
6. **Non-Submodule Modules Invisible to `.gitmodules` Recursion**:
   - `Games/server` (Rust)
   - `Games/e2e`, `Games/packages/e2e-demo-kit`
   - `Games/games/chromatic-fishes`, `Games/games/pent-crawler`
   - `Math/glossary`
   - `Tools/packages/e2e-demo-kit`, `Tools/tools/antlua` (Rust/Node)
7. **No Unified Multi-Repo `commit` Tool**: Committing changes across 3-level nested submodules currently requires manual bottom-up `git add . && git chat commit && git push` or ad-hoc shell loops, which frequently leaves dirty parent gitlinks or out-of-order pushes.
8. **Legacy Log & Report Proliferation**: Logs are scattered across root `logs/`, `Games/logs/`, `Tools/tools/git-tools/logs/`, etc., with inconsistent directory naming (`deploy-<ts>` vs `fixup-<ts>-<pid>`).

---

## 4. Pending Cleanup Roadmap

Execute cleanups **only after** the corresponding `cbuild` phase is implemented and verified.

### Phase A — Coexistence (Zero Deletions)
- [ ] Keep all existing `fixup.sh`, `validate.sh`, `deploy.sh`, `sites-cli.mjs`, `deploy-all.sh`, and `run-demo-series.sh` intact.
- [ ] Add `packages/cognotik-build/` and wire root `package.json` scripts (`cbuild`, `cbuild:serve`, etc.) alongside existing scripts.
- [ ] Fix minor metadata bugs discovered during audit (`Games/package.json` `"name"`, stale `blog.simiacryptus.com`/`QQN` mentions in `README.md`).

### Phase B — Consolidate Shared Internals
- [ ] Unify the 4 copies of `scripts/s3-sync.cjs` into `packages/cognotik-build/lib/tasks/deploy.mjs` (consistent `--dry-run`, `--no-prune`, `--no-invalidate`, `AWS_PAGER=""`).
- [ ] Replace the 3 copies of `run-demo-series.sh` with thin shims delegating to `cbuild demo` (or retire them after verifying `cbuild demo` across `Games`, `Math`, and `Tools`).
- [ ] Evaluate consolidating `Games/packages/e2e-demo-kit` and `Tools/packages/e2e-demo-kit` into a single canonical source (distributed similarly to `.cognotik-build/` or via a dedicated package).

### Phase C — Distribute `.cognotik-build/` & Slim Down Shell Wrappers
- [ ] Run `cbuild distribute` across all initialized repositories and verify `cbuild distribute --check` passes 100%.
- [ ] Convert parent repo `fixup.sh`, `validate.sh`, and `deploy.sh` from ~150-line Bash orchestrators into thin 3-line compatibility shims:
  ```bash
  #!/usr/bin/env bash
  set -euo pipefail
  exec node "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/.cognotik-build/cbuild.mjs" deploy "$@"
  ```
- [ ] Update `docs/build-scripts.md` to mark the 3-script shell contract as a thin compatibility facade over `cbuild` (or deprecate it in favor of `cbuild`).

### Phase D — Retire Legacy Orchestrators
- [ ] Retire `scripts/build-all.sh`, `scripts/validate-all.sh`, and `scripts/deploy-all.sh` (replaced by `cbuild build`, `cbuild validate`, `cbuild deploy`).
- [ ] Retire `scripts/sites-cli.mjs` and `scripts/sites.mjs` once `status`, `sync-ring`, `build`, `validate`, and `deploy` are fully served by `cbuild`.
- [ ] Retire `Tools/deploy-all.sh` (replaced by `cbuild deploy` inside `Tools/`).
- [ ] Retire legacy hub `scripts/deploy.sh` files (`Games/`, `Math/`, `Tools/`, `essays/`, `simiacrypt.us/`) once deploy logic lives in `cognotik-build.config.mjs` + `cbuild deploy`.
- [ ] Retire `scripts/audit-build-scripts.mjs` and `scripts/distill-build-scripts-audit.mjs` once `cbuild distribute --check` replaces shell-script compliance auditing.
- [ ] Clean up stale `logs/` directories across child repos after standardizing on `logs/runs/<run-id>/`.
