# Unified Build System Design (`cognotik-build`)

**Status:** Proposed Design  
**Scope:** `cognotik-sites` uberrepo, hub sites (`Games/`, `Math/`, `Tools/`, `essays/`, `simiacrypt.us/`), nested submodules (including 3-level trees like `Tools/tools/git-tools/*`), and non-submodule internal build modules.  
**Related:** [legacy-build-processes-and-cleanup.md](./legacy-build-processes-and-cleanup.md) (inventory of existing scripts & migration/cleanup plan), [build-scripts.md](./build-scripts.md) (current shell script standard).

---

## 1. Goals & Non-Goals

### Goals
1. **Single Reusable Node.js Library & CLI**: Replace dozens of copy-pasted Bash orchestrators (`fixup.sh`, `validate.sh`, `deploy.sh`, `deploy-all.sh`, `run-demo-series.sh`, `sites-cli.mjs`) with one zero-dependency Node.js (`>=20.11`) ESM library and a single CLI entrypoint (`cbuild`).
2. **Recursive Command Collection with Graph Semantics**: Discover both **Build Modules** (Node, Rust/Cargo, e2e Playwright suites, HyperFrames video pipelines, static sites) and **Git Repositories** (submodules up to arbitrary depth), recognizing that repositories and build modules are **not 1:1**.
3. **Structured Output Capture & Fail-at-End**: Capture every task's `stdout`/`stderr`, exit code, duration, and command metadata to disk; continue executing independent branches on failure (fail-at-end by default), automatically marking downstream dependents as `blocked`.
4. **Safe, Lock-Aware Parallel Execution**: Maximize throughput across ~70+ repos and ~130+ build modules without causing CPU thrashing (Cargo), port collisions (Playwright), file races (same-repo `prettier`), CloudFront/S3 races, or broken submodule commits.
5. **Interactive Mode**: Provide a zero-dependency terminal UI (TUI) for selecting targets/tasks, watching live worker lanes, inspecting logs, and triaging/retrying failures.
6. **Pretty Self-Contained HTML Reports**: Emit a rich, single-file HTML run report (Gantt waterfall, dependency DAG, filterable task table, ANSI log viewer) for every run.
7. **Hosted Realtime UI (`serve`)**: Provide an embedded local web application (`cbuild serve`) with real-time SSE status streaming, execution control (run/pause/cancel/retry), graph introspection, and historical run comparison.
8. **Self-Distributing Tooling**: Include a `distribute` task that bundles and syncs the build library into every child repository so each repo remains independently buildable with standardized tooling.

### Non-Goals (Phase 1)
- Destroying or removing existing shell scripts immediately. Legacy entrypoints remain intact (and can later become thin 3-line shims delegating to `cbuild`) until migration is verified.
- Introducing third-party runtime dependencies for the build orchestrator itself. Because the library will be distributed into ~70+ repositories (including Rust-only and profile repos without `node_modules`), the orchestrator MUST run on bare Node.js `>=20.11` built-ins only.
- Replacing native toolchains (`package.json`, `Cargo.toml`, `terraform`, `sitedr`). `cbuild` orchestrates and delegates to native build definitions.

---

## 2. Core Data Model: Repositories vs. Build Modules

A central flaw of current scripts is conflating **git repositories** with **buildable units**. In `cognotik-sites`, the two graphs diverge significantly:

| Pattern | Concrete Examples in `cognotik-sites` | Implications |
| :--- | :--- | :--- |
| **1 Repo → Many Build Modules** | `Games/` contains the hub web app, `Games/server` (Rust/Cargo), `Games/e2e` (Playwright), `Games/packages/e2e-demo-kit` (TS), and non-submodule games (`Games/games/chromatic-fishes`, `Games/games/pent-crawler`). `Math/` contains `Math/glossary`. `Tools/` contains `Tools/packages/e2e-demo-kit` and `Tools/tools/antlua`. | `build`, `install`, `fixup`, and `demo` must discover and run all internal modules; `commit` must only run **once** on the owning repo. |
| **1 Repo → 0 Build Modules** | `acharneski/`, `simiacryptus.github/` (GitHub profile repos). | `build`/`deploy` are clean no-ops; `commit` still runs on the repo. |
| **1 Repo → Nested Child Repos (3+ levels)** | `.` → `Tools/` → `Tools/tools/git-tools/` → `{git-untangle, gitscope, pgit, git-fs-watcher}`. | `commit` and `deploy` must execute strictly **bottom-up** (deepest children before parent) so parent repos stage updated submodule SHAs and parent hubs aggregate updated child outputs. |
| **1 Module → Multiple Demo Pipelines** | ~50 `*/e2e/package.json` suites and ~45 `*/demo/main-video/render.sh` HyperFrames scripts. | Each `render.sh` depends on its sibling `e2e` `demo:series` output, not on unrelated modules. |
| **Site-Ring Wide Singleton** | `crawl` (`scripts/crawl-sites.mjs`) operates across `games.cognotik.com`, `math.cognotik.com`, `tools.cognotik.com`, `essays.cognotik.com`, discovered `*.cognotik.com` subdomains, and GitHub Pages. | Runs once at the uberrepo root, after all `deploy` tasks if chained. |

### 2.1 Dual-Graph Discovery

Discovery runs recursively from the current working directory (or `--root <dir>`) and builds two linked structures:

1. **Repo Tree (`RepoNode`)**
   - Discovered by walking `.gitmodules` (and verifying initialized `.git` files/directories).
   - Fields: `id`, `relPath`, `absPath`, `parentRepoId`, `childRepoIds[]`, `depth`, `branch`, `dirty`, `moduleIds[]`.
2. **Module Graph (`ModuleNode`)**
   - Discovered by scanning directories (pruning `node_modules`, `target`, `dist`, `dist-server`, `.git`, `logs`, `reports`, `.vite`) for:
     - Optional explicit manifest: `cognotik-build.config.mjs` (overrides/extends auto-detection).
     - Auto-detected markers: `package.json`, `Cargo.toml`, `install.sh`, `e2e/package.json` (with `demo:series`), `demo/main-video/render.sh`, `scripts/s3-sync.cjs`, `terraform/`, `theme.themecad.js`.
   - Fields: `id`, `relPath`, `absPath`, `repoId` (nearest enclosing `RepoNode`), `parentModuleId`, `ecosystems[]` (`node`, `rust`, `static`, `e2e-demo`, `hyperframes`, `s3-site`), `tasks` (resolved command specs per task name), `dependsOn[]`.

### 2.2 Task Graph (DAG)

When a user invokes `cbuild <task...> [filters] [options]`, the planner materializes a **Task DAG** of `TaskInstance` nodes:

```ts
interface TaskInstance {
  id: string;                 // e.g. "Tools/tools/site-doctor:build"
  task: TaskName;             // install | build | fixup | validate | deploy | demo | commit | crawl | distribute
  scope: "module" | "repo" | "global";
  targetId: string;           // ModuleNode.id or RepoNode.id or "global"
  cwd: string;                // Absolute working directory
  steps: CommandStep[];       // Ordered shell/node commands executed sequentially within this task
  dependsOn: string[];        // TaskInstance IDs that MUST succeed before this task starts
  locks: LockSpec[];          // Resource pools & exclusive mutexes required while running
  mutatesFiles: boolean;      // True for fixup, build (generated assets), commit, distribute
  networked: boolean;         // True for install, deploy, commit (push), crawl, demo (TTS)
  noopReason?: string;        // If present, task is recorded as SKIPPED (no-op) cleanly
}
```

---

## 3. Architecture & Code Reuse

### 3.1 Package Layout (Zero-Dependency Node.js ESM)

The library lives canonically in `packages/cognotik-build/` inside `cognotik-sites` and is bundled into a single portable directory `.cognotik-build/` when distributed to child repos.

```text
packages/cognotik-build/
├── package.json                 # "type": "module", "bin": { "cbuild": "./bin/cbuild.mjs" }, zero runtime deps
├── bin/
│   └── cbuild.mjs               # Single CLI entrypoint (arg parsing, mode dispatch: cli / interactive / serve)
├── lib/
│   ├── index.mjs                # Public programmatic API (discover, plan, run, serve, renderReport)
│   ├── config.mjs               # Loads cognotik-build.config.mjs + defaults + env overrides
│   ├── discover.mjs             # Dual-graph discovery (RepoTree + ModuleGraph)
│   ├── planner.mjs              # Expands requested tasks + filters (--only, --skip, --changed, --no-recurse) into Task DAG
│   ├── scheduler.mjs            # Lock-aware parallel DAG executor (resource pools, mutexes, fail-at-end, cancellation)
│   ├── runner.mjs               # Child process spawner (streaming stdout/stderr, ANSI stripping, secret redaction, timeouts)
│   ├── logs.mjs                 # Run directory manager (events.ndjson, per-task .log, run.json, failed.log, retention)
│   ├── reporter-cli.mjs         # Compact terminal progress + end-of-run summary table + failure tails
│   ├── reporter-html.mjs        # Self-contained single-file HTML report generator (Gantt + DAG + log viewer)
│   ├── interactive.mjs          # Zero-dep ANSI TUI (target/task picker, live lanes, failure triage)
│   ├── server.mjs               # HTTP + SSE server for `cbuild serve`
│   ├── ui/                      # Static assets (HTML/CSS/JS) bundled inline into server.mjs for zero-build serving
│   │   ├── index.html
│   │   ├── app.js
│   │   └── style.css
│   └── tasks/                   # Pluggable task adapters
│       ├── install.mjs
│       ├── build.mjs
│       ├── fixup.mjs
│       ├── validate.mjs
│       ├── deploy.mjs           # Absorbs shared s3-sync + CloudFront invalidation logic
│       ├── demo.mjs             # Absorbs run-demo-series.sh + port pool allocation
│       ├── commit.mjs           # Repo-tree bottom-up git add / git chat commit / git push
│       ├── crawl.mjs            # Wraps site-ring crawler (sitedr + Playwright)
│       └── distribute.mjs       # Bundles & syncs .cognotik-build/ to all child repos
└── test/                        # node:test unit & integration tests
```

### 3.2 Shared Infrastructure Absorbed into the Library

Moving shared helpers into `packages/cognotik-build/lib/` eliminates duplicated scripts across repos:
- **S3 Sync & CloudFront Invalidation**: Replaces the 4 divergent copies of `scripts/s3-sync.cjs` (`Games`, `Math`, `Tools`, `essays`) and AWS CLI boilerplate (`AWS_PAGER=""`, Terraform output lookup, `--dry-run`, `--no-prune`, `--no-invalidate`).
- **Demo Series Runner**: Replaces the 3 copies of `run-demo-series.sh` (`Games`, `Math`, `Tools`) with port-isolated, concurrency-bounded execution.
- **Job Runner & Log Curating**: Replaces the ~150-line Bash `run_job`/`record_job` template duplicated across root, `Games`, `Math`, `Tools`, and `git-tools`.

### 3.3 Per-Repo Configuration (`cognotik-build.config.mjs`)

Most repositories require **zero config** because auto-detection reads `package.json`, `Cargo.toml`, `install.sh`, `e2e/package.json`, and `demo/main-video/render.sh`. Repos with custom steps (e.g., hub sites with CloudFront IDs, ThemeCAD solves, or custom `deploy` targets) declare a concise config file:

```js
// Example: Tools/cognotik-build.config.mjs
export default {
  id: 'tools',
  site: {
    host: 'tools.cognotik.com',
    bucket: 'tools.cognotik.com',
    cloudfrontId: 'E3CXB74QMM8V1J',
    ringAssets: ['css/cognotik-ring.css', 'js/cognotik-ring.js'],
  },
  tasks: {
    build: {
      steps: [
        'npm run theme:solve',
        'npm run manifest:build',
        'npm run build:seo:prod',
        'npm run assets',
        'npm run seo:apply',
      ],
    },
    fixup: {
      steps: ['npm run lint:all:fix', 'npm run format'],
    },
    validate: {
      steps: ['npm run validate'],
    },
  },
};
```

---

## 4. Parallelism & Concurrency Model

Naive global parallelism (`Promise.all` across all modules) breaks in real multi-ecosystem monorepos: 8 concurrent `cargo build --release` processes OOM the machine, concurrent Playwright runs collide on port `8080`, concurrent `prettier --write` inside the same repo corrupt files, and parallel parent+child `git commit` produces stale submodule SHAs.

Instead, the scheduler enforces **DAG dependencies** + **typed resource locks** (`LockSpec`):

### 4.1 Resource Pools & Mutexes

| Lock / Pool | Type | Default Limit | Purpose |
| :--- | :--- | :---: | :--- |
| `pool:cpu` | Semaphore | `Math.max(1, Math.min(os.cpus().length - 1, 6))` | General Node/TS/Vite/esbuild/lint/format workloads. |
| `pool:cargo` | Semaphore | `1` (configurable `--cargo-jobs`) | Rust/Cargo builds (`Games/server`, `site-doctor`, `git-tools/*`, `entropy-codec`, `img-pgp`, `Temple8`, `antlua`). Cargo already parallelizes across all cores internally and shares `~/.cargo` locks. |
| `pool:pkg-install` | Semaphore | `3` | `npm ci`/`npm install` to avoid npm cache lock contention and network saturation. |
| `pool:browser` | Semaphore | `2` (or `1` on `<16GB` RAM) | Playwright/Chromium + ffmpeg + HyperFrames demo video pipelines. Acquires a unique allocated `PORT` from the scheduler's port pool. |
| `pool:aws` | Semaphore | `4` | Concurrent S3 syncs / CloudFront invalidations across *different* buckets/distributions. |
| `pool:llm` | Semaphore | `2` (forced `1` if interactive) | Rate-limiting `git chat commit` LLM calls during `commit`. |
| `mutex:repo:<repoId>` | Exclusive | `1` | Serializes mutating operations (`fixup`, `build`, `commit`, `distribute`) that target files within the same git repository. |
| `mutex:bucket:<bucket>` | Exclusive | `1` | Serializes deploys targeting the same S3 bucket / CloudFront distribution. |
| `mutex:global` | Exclusive | `1` | Global singleton lock (used by `crawl` and uberrepo `sync-ring`). |

### 4.2 Per-Task Parallelism & Ordering Matrix

| Task | Scope | Parallelizable? | Ordering / Dependencies | Locks Acquired | Notes |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **`install`** | Module | **Yes** (bounded) | Independent across modules; `e2e-demo-kit` before dependent `e2e` suites if local `file:` dep. | `pool:pkg-install` (Node) or `pool:cargo` (Rust `install.sh`), `mutex:repo:<repoId>` | Installs `node_modules` (including `*/e2e`), builds/installs Rust CLI binaries (`sitedr`, `git-tools`, `ecdc`, etc.) into `~/.local/bin`. |
| **`fixup`** | Module | **Yes** (across distinct repos) | Children before parent; uberrepo `sync-ring` runs **before** hub fixups so ring files are formatted once. | `pool:cpu` (or `pool:cargo`), `mutex:repo:<repoId>` | Serialized within a single repo to prevent root `prettier` colliding with internal modules (`Games/games/chromatic-fishes`, `Math/glossary`). |
| **`build`** | Module | **Yes** (across independent branches) | Strictly **bottom-up**: leaf modules & internal packages (`e2e-demo-kit`, `Games/server`, sub-tools) → parent hub (`manifest:build`, `seo:apply`, `build:seo:prod`, `assets`). | `pool:cpu` or `pool:cargo`, `mutex:repo:<repoId>` | Hub builds depend on all child module builds in that hub so manifests, SEO pages, and `llms.txt` reflect fresh child artifacts. |
| **`validate`** | Module | **Yes** (highly parallel) | Read-only; can run across all modules concurrently (after `build` if chained). | `pool:cpu` or `pool:cargo` (no `mutex:repo` needed unless running alongside mutating tasks) | Non-mutating check-only lint, typecheck, tests, and web-ring parity check. |
| **`deploy`** | Module | **Partially** (parallel across distinct buckets/sites) | Strictly **bottom-up**: leaf sub-tool deploys (`pcad`, `rotor`, `sitedr`, etc.) → parent hub deploy (`tools.cognotik.com`, `games.cognotik.com`, `math.cognotik.com`, `essays.cognotik.com`, `simiacrypt.us`). | `pool:aws`, `mutex:bucket:<bucket>` | Non-deployable repos (`acharneski`, `simiacryptus.github`, pure libraries) resolve to clean `SKIPPED (no-op)`. Sets `AWS_PAGER=""` automatically. |
| **`demo`** | Module (`e2e` + `main-video`) | **Bounded** (`1`–`2` workers) | Per-project: `e2e` (`npm run demo:series`) → sibling `demo/main-video/render.sh`. Independent projects can overlap up to `pool:browser`. | `pool:browser` + allocated ephemeral port (`COGNOTIK_DEMO_PORT`) | Heavy CPU/RAM/Chromium/ffmpeg/TTS workload. Supports `--skip-main-video` and `--main-video-only`. |
| **`commit`** | **Repo** (not module!) | **Partially** (sibling leaves only; **strictly bottom-up**) | Every child submodule MUST finish `commit` before its parent repo starts `commit`, so parent `git add .` stages the new child commit SHAs! | `mutex:repo:<repoId>`, `pool:llm` | Runs `git add . && git chat commit; git push origin` only on repos with uncommitted changes (or unpushed commits). Skips clean repos cleanly. |
| **`crawl`** | **Global** (site-ring wide) | **No** (singleton; internally parallel) | Runs **once** at uberrepo root. If chained with `deploy` (`cbuild deploy crawl`), waits for all `deploy` tasks to complete. | `mutex:global` | Invokes `scripts/crawl-sites.mjs` (`sitedr` + Playwright) and links `reports/site-map.html` into the build report. |
| **`distribute`** | **Repo** | **Yes** (across distinct repos) | Bundles `packages/cognotik-build` once → copies to all target repos in parallel. | `pool:cpu`, `mutex:repo:<repoId>` | Updates `.cognotik-build/` and verifies version/hash parity (`--check` mode for CI). |
| **`serve`** | **Global** (daemon) | N/A (long-running server) | Starts HTTP + SSE control plane; executes triggered runs through the exact same `scheduler`. | None (runs scheduler on demand) | Binds `127.0.0.1:4173` by default. |

---

## 5. Task Specifications

### 5.1 `install`
- **Node modules**: Runs `npm ci` if `package-lock.json` exists and `node_modules` is missing/stale (hash-checked against lockfile), else `npm install`. Covers root, hubs, leaf projects, `packages/*`, and `*/e2e`.
- **Rust CLI tools**: For modules with `install.sh` (`site-doctor`, `git-tools`, `entropy-codec`, `img-pgp`, `Temple8`, `antlua`), runs `./install.sh` (or `cargo build --release` when `--no-global-install` is passed).
- **Playwright browsers**: Optional `--with-browsers` flag runs `npx playwright install chromium` once globally.

### 5.2 `build`
- **Leaf modules**: Delegates to `npm run build` (Node), `cargo build --release` (Rust), or `hugo --gc --minify` (Hugo).
- **Hub sites (`Games`, `Math`, `Tools`, `essays`)**: Runs the hub's build pipeline (`theme:solve` where present, `manifest:build`, `seo:apply`, `game-bar:apply`, `build:seo:prod`, `assets`, `sitemap`, `llms-txt`, `og-image`) **after** all child modules finish.
- **Root uberrepo**: Runs `sync-ring --check` (or `sync-ring` if `--sync-ring` is passed).

### 5.3 `fixup`
- **Root uberrepo**: Optionally runs `sync-ring` first to propagate canonical `css/cognotik-ring.css` and `js/cognotik-ring.js`.
- **Leaf & Hub modules**: Delegates to `npm run fixup` / `npm run lint:all:fix && npm run format` (Node), `cargo fmt && cargo clippy --fix --allow-dirty --allow-staged` (Rust), or clean no-op.
- Must remain **idempotent** and never require network or cloud credentials.

### 5.4 `validate`
- Non-mutating check-only verification: `typecheck`, `lint`, `format:check`, `manifest:build:check`, `seo:check`, `theme:check`, unit tests, and uberrepo web-ring integrity checks (byte-for-byte ring asset parity, JSON-LD, footer links).

### 5.5 `deploy`
- Pre-flight check: verifies AWS credentials (`aws sts get-caller-identity`) once before scheduling any deploy (skipped on `--dry-run`).
- Pipeline per deployable module: `fixup` (skipped with `--skip-fixup`) → `build` (skipped with `--skip-build`) → `s3-sync` + CloudFront invalidation (or native `npm run deploy` / `deploy.sh --no-recurse` fallback).
- Flags: `--dry-run`, `--skip-build`, `--skip-fixup`, `--no-prune`, `--no-invalidate`.

### 5.6 `demo` (`build demo videos`)
- Discovers all `*/e2e/package.json` containing a `"demo:series"` script and all `*/demo/main-video/render.sh` scripts.
- Links each `render.sh` as a child dependency of its sibling `e2e` task so episode recordings complete before HyperFrames composites the main showcase video.
- Allocates unique ephemeral ports via `COGNOTIK_DEMO_PORT` so multiple demo suites can run safely under `pool:browser`.
- Flags: `--skip-main-video`, `--main-video-only`, `--concurrency <n>`.

### 5.7 `commit`
- Traverses the **Repo Tree** (not Module Graph) in **strict bottom-up topological order**:
  - Depth 3: `Tools/tools/git-tools/{git-untangle, gitscope, pgit, git-fs-watcher}`
  - Depth 2: `Games/games/*`, `Math/experiments/*`, `Math/essays/*`, `Tools/tools/*`
  - Depth 1: `Games`, `Math`, `Tools`, `essays`, `simiacrypt.us`, `acharneski`, `simiacryptus.github`
  - Depth 0: `.` (`cognotik-sites` uberrepo)
- Per-repo logic:
  1. Check `git status --porcelain` and ahead/behind count (`git rev-list --count @{u}..HEAD`).
  2. If clean and nothing to push → record `SKIPPED (clean)`.
  3. If dirty → run `git add .` followed by `git chat commit` (respecting `pool:llm`; if `git chat commit` fails or exits non-zero, record failure and **do not push**, which also marks the parent repo as `blocked` so broken states aren't committed into parent gitlinks).
  4. If commit succeeded (or repo had unpushed commits) and `--no-push` is not set → run `git push origin`.
- Flags: `--dry-run`, `--no-push`, `--include-clean` (no-op check), `--message <msg>` (bypass `git chat commit` with explicit commit message for non-LLM/CI runs).

### 5.8 `crawl`
- Global singleton task at uberrepo root.
- Invokes `scripts/crawl-sites.mjs` (forwarding crawler flags like `--from-json`, `--skip-playwright`, `--sites`).
- Captures stdout/stderr into the run log and links the generated `reports/site-map.html` and `reports/site-map.json` directly into the build run's HTML report and `serve` UI.

### 5.9 `distribute`
- Bundles `packages/cognotik-build/` into a self-contained artifact (`.cognotik-build/cbuild.mjs` + `.cognotik-build/version.json`, zero external deps).
- Writes `.cognotik-build/` into every target git repository (and optionally updates a root `cbuild` shim or `package.json` `"cbuild"` script).
- Supports `cbuild distribute --check` to audit version/hash drift across all repos without mutating files.
- Because each repo gets `.cognotik-build/`, any repo cloned standalone can run `node .cognotik-build/cbuild.mjs build` (or `./cbuild build`) with identical behavior, logging, HTML reports, interactive mode, and `serve` UI!

---

## 6. Output Capture, Logging & Fail-at-End

Every run creates a run directory under `logs/runs/<run-id>/` (where `<run-id>` is `YYYYMMDD-HHMMSS-<task>-<shortid>`):

```text
logs/runs/20261224-180512-build-a3f9/
├── run.json            # Full run metadata, DAG, lock timings, task outcomes, environment info
├── events.ndjson       # Append-only structured event stream (task:queued, task:start, task:log, task:end)
├── tasks/
│   ├── Games__games__0x800__build.log      # Raw combined output (with ANSI)
│   ├── Games__games__0x800__build.txt      # Plain text (ANSI stripped, for grep/LLM debugging)
│   └── ...
├── failed.log          # Consolidated full logs of every failed task (only created if failures > 0)
└── report.html         # Self-contained interactive HTML report for this run
```

### Log Hygiene & Security
- **Secret Redaction**: The runner filters known secret patterns (`AWS_SECRET_ACCESS_KEY`, `AWS_SESSION_TOKEN`, `GEMINI_API_KEY`, `OPENAI_API_KEY`, `Authorization: Bearer ...`) before writing to `.log`, `events.ndjson`, `report.html`, or SSE streams.
- **Retention**: Configurable via `--keep-logs` (default: retain last 10 runs, auto-prune older successful runs; always retain failed runs until manually cleared or `--prune-logs`).
- **Fail-at-End Semantics**:
  - Default mode is `--continue-on-error` (fail-at-end).
  - When task `A` fails, all transitive dependents of `A` are immediately transitioned to `blocked` (recording `blockedBy: "A"`), while all independent branches continue to completion.
  - At the end of the run, `cbuild` prints:
    1. Concise summary counts (`passed`, `failed`, `blocked`, `skipped`, wall-clock time, and estimated serial time saved).
    2. Status table sorted with `FAILED` and `BLOCKED` first.
    3. Tail excerpt (default `--tail-lines 30`) of each failed task's log + path to `failed.log` and `report.html`.
    4. Exits with code `1` if any task failed, `0` otherwise.
  - `--fail-fast` cancels in-flight workers and aborts scheduling on first failure, still writing `failed.log` and `report.html`.

---

## 7. CLI Design & Interactive Mode

### 7.1 CLI Interface

```bash
# Run one or more tasks in sequence across the discovered tree
cbuild build
cbuild fixup build validate
cbuild deploy --dry-run
cbuild demo --only Games/games/0x800,Tools/tools/Rotor
cbuild commit --only Tools --no-push
cbuild crawl
cbuild distribute --check

# Filtering & execution flags
cbuild build --only Games,Math          # Include paths/ids matching substring or glob
cbuild build --skip aol,simiacrypt      # Exclude matching targets
cbuild build --changed                  # Only modules/repos with git changes (+ dependents)
cbuild build --no-recurse               # Only current directory's own module/repo
cbuild build -j 4 --cargo-jobs 1        # Override pool concurrency
cbuild build --fail-fast                # Stop on first failure
cbuild build --plan                     # Print resolved DAG, order, and locks without executing
cbuild build --json                     # Machine-readable summary output on stdout

# Interactive TUI mode
cbuild -i                               # Launch interactive task & target selector + live TUI
cbuild build -i                         # Run `build` with live interactive TUI dashboard

# Hosted Web UI
cbuild serve                            # Start realtime web UI on http://127.0.0.1:4173
cbuild serve --port 4173 --open         # Start and open in browser
```

### 7.2 Interactive Mode (`-i` / `--interactive`)

Implemented using Node's built-in `readline` + ANSI escape codes (no `ink` or `blessed` dependency):

1. **Pre-Run Selector** (when invoked as `cbuild -i` without tasks):
   - Tree browser of repos & modules with spacebar toggle, `/` fuzzy search, and dirty-repo indicators (`*`).
   - Task checklist (`install`, `fixup`, `build`, `validate`, `deploy`, `demo`, `commit`, `crawl`, `distribute`) and flag toggles (`--dry-run`, `--fail-fast`, `--changed`, concurrency).
   - `Enter` shows the planned DAG summary and starts execution.
2. **Live Execution Dashboard**:
   - Top bar: Overall progress bar, elapsed time, active pool utilization (`cpu 4/6 | cargo 1/1 | browser 0/2 | aws 0/4`).
   - Left pane: Scrollable task list with status icons (`⏳ queued`, `▶ running`, `✅ ok`, `❌ failed`, `⛔ blocked`, `⏭ skipped`) and live duration.
   - Right pane: Live streaming log tail of the currently highlighted task.
   - Hotkeys: `↑/↓` select task, `f` follow active/failed, `p` pause/resume queue, `k` cancel selected task, `r` retry failed task, `o` open HTML report, `q` quit (gracefully sends `SIGTERM` to child processes).
3. **Post-Run Triage**:
   - Automatically focuses the first failed task's log, offering one-key `r` (retry failed tasks only), `o` (open `report.html`), or `s` (launch `cbuild serve` pre-loaded with this run).

---

## 8. Pretty Self-Contained HTML Report

Generated automatically at `logs/runs/<run-id>/report.html` and copied/linked to `reports/build-latest.html`.

### Design & Visual Features
- **Single-File, Zero External CDN**: Inline CSS + vanilla JS, dark/light theme toggle, works offline via `file://`.
- **Header & KPI Strip**: Run ID, git root SHA, invoked command, wall-clock duration, cumulative CPU time, **Parallel Speedup Factor** (`sum(task durations) / wall-clock`), and Passed / Failed / Blocked / Skipped counts.
- **Interactive Gantt Waterfall**:
  - Horizontal timeline bars grouped by **worker lane** or **repository**.
  - Color-coded by status, showing **queued/lock-wait time** (muted) vs **active execution time** (bright), and highlighting the **critical path** (longest dependency chain).
  - Clicking any bar opens that task's log drawer.
- **Interactive Dependency DAG View**:
  - Collapsible SVG tree/graph showing `Repo → Module → Task` relationships and upstream/downstream failure propagation (`failed` → `blocked`).
- **Filterable Task Table & Log Inspector**:
  - Instant search + filter chips (`Failed`, `Blocked`, `Slowest >10s`, ecosystem, repo).
  - Expandable ANSI-to-HTML colored log viewer with line numbers, search-in-log, stdout/stderr toggle, and a **Copy Repro Command** button (`cd <cwd> && <cmd>`).
- **Cross-Links**: Links directly to `reports/site-map.html` (if `crawl` ran) and `reports/module-health.html`.

---

## 9. Hosted Realtime UI (`cbuild serve`)

Running `cbuild serve` starts a local HTTP + SSE control plane built on Node's `node:http` (zero external dependencies) serving a modern single-page web app.

### 9.1 Server Architecture & API

- **Bind Address**: `127.0.0.1:4173` by default (`--host` / `--port` configurable).
- **Security**: Generates a per-session random bearer/CSRF token injected into the served HTML; mutating `POST` endpoints require this token and reject cross-origin `Origin` headers.
- **Endpoints**:
  - `GET /` — Serves the SPA dashboard.
  - `GET /api/graph` — Returns the discovered `RepoTree`, `ModuleGraph`, git dirty status, and submodule SHA drift.
  - `POST /api/plan` — Dry-run planner: given `{ tasks, only, skip, changed, noRecurse }`, returns the exact `TaskInstance[]` DAG, lock requirements, and estimated ordering without executing.
  - `POST /api/runs` — Starts a new run; returns `{ runId }`.
  - `GET /api/runs` — Lists current & historical runs from `logs/runs/`.
  - `GET /api/runs/:id` — Returns full `run.json` snapshot.
  - `GET /api/runs/:id/stream` — **Server-Sent Events (SSE)** stream emitting real-time `task:update`, `task:log`, `pool:metrics`, and `run:complete` events (supports `Last-Event-ID` reconnect).
  - `GET /api/runs/:id/tasks/:taskId/log` — Fetches full ANSI/plain log for a task.
  - `POST /api/runs/:id/pause` / `POST /api/runs/:id/resume` — Pauses or resumes scheduling new tasks.
  - `POST /api/runs/:id/cancel` — Cancels the run (or a specific `taskId` via `POST /api/runs/:id/tasks/:taskId/cancel`).
  - `POST /api/runs/:id/retry` — Starts a new run containing only the `failed` and `blocked` tasks from `:id`.
  - `GET /api/reports/*` — Serves `reports/site-map.html`, `reports/module-health.html`, and past `report.html` files inline.

### 9.2 Web UI Views

1. **Mission Control (Live Run)**:
   - Live-updating Gantt waterfall + worker pool gauges (`cpu`, `cargo`, `browser`, `aws`, `llm`) + pause/resume/cancel/retry buttons.
   - Multi-tab streaming terminal drawer with ANSI colors, search, and auto-follow.
2. **Graph & Workspace Explorer (Introspection)**:
   - Toggle between **Module Graph** (grouped by hub/ecosystem) and **Git Repo Tree** (showing branch, dirty file count, ahead/behind, and `.cognotik-build` distribution version).
   - Click any repo or module to inspect its resolved `install`/`build`/`fixup`/`validate`/`deploy`/`demo`/`commit` commands, edit selection checkboxes, and preview the **Execution Plan** before clicking **Run**.
3. **Run Launcher & Safety Guardrails**:
   - Quick-action presets (`Fixup + Build All`, `Dry-Run Deploy`, `Commit Dirty Repos`, `Rebuild Demos`, `Full Site Crawl`, `Check Tooling Distribution`).
   - Explicit confirmation dialog showing target count and blast radius before executing external/mutating tasks (`deploy` without `--dry-run`, `commit` with push, `distribute`).
4. **History & Diff**:
   - Browse past runs in `logs/runs/`, compare task durations across runs to spot regressions, and jump straight into any historical HTML report or `site-map.html`.

---

## 10. Distribution Strategy (`cbuild distribute`)

To keep every repository independently runnable while maintaining a single source of truth:

1. **Canonical Source**: `packages/cognotik-build/` in `cognotik-sites` (or promoted to its own submodule `Tools/tools/cognotik-build` if desired later).
2. **Self-Contained Bundle**: `cbuild distribute` concatenates/bundles the ESM modules and inline UI assets into `.cognotik-build/`:
   - `.cognotik-build/cbuild.mjs` (executable ESM bundle)
   - `.cognotik-build/version.json` (`{ version, sha256, sourceCommit, builtAt }`)
3. **Target Sync**: Copies `.cognotik-build/` into every initialized repository in the Repo Tree (skipping repos with `distribute: false` in config).
4. **Standalone Usage**: Inside any child repo (e.g., `Tools/tools/Rotor/`), a developer or CI job can run:
   ```bash
   node .cognotik-build/cbuild.mjs build
   node .cognotik-build/cbuild.mjs serve
   ```
   without needing the parent `cognotik-sites` uberrepo or `npm install` of build tooling.
5. **Drift Auditing**: `cbuild distribute --check` compares every repo's `.cognotik-build/version.json` SHA-256 against the canonical bundle and reports outdated repos (eventually replacing `scripts/audit-build-scripts.mjs`).

---

## 11. Phased Implementation Plan

| Phase | Deliverable | Exit Criteria |
| :--- | :--- | :--- |
| **Phase 1: Core Engine & CLI** | `packages/cognotik-build` with `discover.mjs`, `planner.mjs`, `scheduler.mjs`, `runner.mjs`, `logs.mjs`, `reporter-cli.mjs`, and tasks `install`, `build`, `fixup`, `validate`. | `cbuild build --plan` accurately maps all ~70+ repos and ~130+ modules; `cbuild build` and `cbuild fixup` pass end-to-end with lock-aware parallelism and fail-at-end logs. |
| **Phase 2: Deploy, Demo, Commit & Crawl** | Add `deploy` (shared `s3-sync` + CloudFront), `demo` (port-isolated Playwright + HyperFrames), `commit` (bottom-up repo tree + `git chat commit`), and `crawl` (`crawl-sites.mjs` wrapper). | `cbuild deploy --dry-run`, `cbuild demo --only ...`, `cbuild commit --dry-run`, and `cbuild crawl` all succeed and produce structured logs. |
| **Phase 3: HTML Report & Interactive TUI** | `reporter-html.mjs` (Gantt + DAG + ANSI log viewer) and `interactive.mjs` (`-i` TUI selector + live dashboard + failure triage). | Every run writes `reports/build-latest.html`; `cbuild -i` works smoothly in standard Linux/macOS terminals. |
| **Phase 4: Hosted Realtime UI (`serve`)** | `server.mjs` + embedded SPA with SSE streaming, plan inspector, live Gantt, run controls, and history browser. | `cbuild serve` drives live runs, streams logs in real time, supports pause/cancel/retry, and passes security checks (localhost + token). |
| **Phase 5: Distribution & Shim Migration** | `distribute` task bundling `.cognotik-build/` into all repos; optionally convert legacy `fixup.sh`/`validate.sh`/`deploy.sh` into thin shims delegating to `cbuild`. | `cbuild distribute --check` reports 100% parity; legacy scripts documented in [legacy-build-processes-and-cleanup.md](./legacy-build-processes-and-cleanup.md) can be retired safely. |
