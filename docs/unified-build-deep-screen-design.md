# Adapting `cognotik-build` (`cbuild`) to Run on Deep Screen (`dscr`)

**Status:** Proposed Design  
**Scope:** Integrating [`packages/cognotik-build`](../packages/cognotik-build/) (`cbuild` & `cbuild serve`) with [`Tools/tools/deep-screen`](../Tools/tools/deep-screen/) (`dscr` daemon, dynamic execution graph, and Rust-hosted Web UI) via a first-class `dscr daemon start --plugin` directory-mounting mechanism.  
**Related:** [unified-build-design.md](./unified-build-design.md) (`cbuild` core design), [deep-screen/plan.md](../Tools/tools/deep-screen/plan.md) (`dscr` architecture), [deep-screen/docs/security.md](../Tools/tools/deep-screen/docs/security.md) (`dscr` threat model).

---

## 1. Motivation & Architectural Thesis

Both `packages/cognotik-build` (`cbuild`) and `Tools/tools/deep-screen` (`dscr`) are now implemented in this repository, and their execution layers overlap heavily:

| Concern | Current `cbuild` (`packages/cognotik-build`) | Current `dscr` (`Tools/tools/deep-screen`) | Target Division of Responsibility |
| :--- | :--- | :--- | :--- |
| **Workspace Discovery & Task Semantics** | Dual-graph `RepoTree` + `ModuleGraph` (`lib/discover.mjs`), task resolvers (`install`, `fixup`, `build`, `validate`, `deploy`, `demo`, `commit`, `crawl`, `distribute`), bottom-up submodule ordering (`lib/planner.mjs`). | Generic OS command execution (`OperationSpec`); intentionally agnostic to repo conventions. | **Stays in `cbuild`** (domain planner & CLI). |
| **Process Supervision & Teardown** | Node `child_process.spawn` with `detached: true` and `-pid` kill (`lib/runner.mjs`). | Native Rust `dscr-supervisor` (`tokio::process` + `portable-pty`, `setsid`/`killpg`, ring buffer, optional `dscr-shim` restart survival). | **Moves to `dscr`**. |
| **Execution DAG & Durability** | In-memory `BuildScheduler` (`lib/scheduler.mjs`) + JSON/NDJSON files in `logs/runs/`. Active runs vanish if `cbuild serve` exits. | SQLite WAL `dscr-graph` with `BEGIN IMMEDIATE` transactional edges, append-only chunked log files, resumable `seq` cursors. | **Moves to `dscr`** (after adding resource pools/mutexes to `dscr-graph`). |
| **Local Web Server & Auth** | Separate `node:http` + SSE server on `:4173` (`lib/server.mjs`) with `__CBUILD_TOKEN__` injected into HTML. | Single-binary `axum 0.8` server on `:7890` (`crates/dscr-cli/src/server.rs`) with 256-bit OTP login → `HttpOnly; SameSite=Strict` session cookie. | **Moves to `dscr`** via `--plugin <dir>` static UI mount. |
| **Interactive Debugging & AI Integration** | Pipe-only logs (no PTY attach); copy-paste `failure-handoff.md`. | Live `xterm.js` WebSocket PTY attach + Human Takeover, `listeners`+`sysinfo` port/process introspection, MCP server (`/mcp`), built-in `genai` chat (`dscr-chat`). | **Inherited for free by `cbuild` UI** once hosted on `dscr`. |

### Core Thesis

1. **Extend `dscr daemon start` with a `--plugin` flag** that mounts local directories of static UI assets onto the `dscr` HTTP server (e.g., `/plugins/cbuild/`, or `/` when selected with `--default-ui`). Because mounted plugin UIs share the `dscr` origin and `dscr_human_session` cookie (`Path=/; HttpOnly; SameSite=Strict`), they automatically make **unrestricted, authenticated `/api/v1/*` calls** as the local root human principal—with zero CORS workarounds, zero separate HTTP daemons, and zero token-in-HTML hacks.
2. **Adapt `cbuild` to target `dscr` as its execution platform** (`--executor dscr` / auto-detected), eliminating duplicate process supervision and retiring the standalone `node:http` server in `cbuild serve` (keeping a lightweight `--standalone` fallback for environments where `dscr` is not installed).

---

## 2. System Architecture Overview

```text
┌─────────────────────────────────────────────────────────────────────────────┐
│                             Browser (127.0.0.1:7890)                        │
│  ┌──────────────────────────────┐     ┌──────────────────────────────────┐  │
│  │ Built-in Deep Screen UI      │     │ Mounted Plugin UI: cbuild        │  │
│  │ (/_dscr/ or /)               │◀───▶│ (/plugins/cbuild/ or /)          │  │
│  │ • Generic Ops / Graph / PTY  │     │ • Workspace Explorer & Plan DAG  │  │
│  │ • Approvals / Policy / Chat  │     │ • Gantt Waterfall & Pool Gauges  │  │
│  │ • Plugin Switcher in TopBar  │     │ • PTY Attach & Failure Triage    │  │
│  └──────────────┬───────────────┘     └────────────────┬─────────────────┘  │
│                 │  Same-origin HttpOnly session cookie │                    │
│                 │  Unrestricted /api/v1/* + SSE + WS   │                    │
└─────────────────┼──────────────────────────────────────┼────────────────────┘
                  ▼                                      ▼
┌─────────────────────────────────────────────────────────────────────────────┐
│                   dscr Daemon (Single Native Rust Binary)                   │
│  dscr daemon start --plugin packages/cognotik-build/plugin [--default-ui]   │
│                                                                             │
│  • /api/v1/*  (REST, SSE, WS PTY, Environment, Chat, Export, Plugins)       │
│  • /mcp       (Streamable HTTP for AI agents — sees the exact same runs!)   │
│  • /plugins/<id>/*  (Mounted plugin static assets + optional read-only dir) │
│  • /_dscr/*   (Embedded Rust-hosted Deep Screen UI — always reachable)      │
│                                                                             │
│  ┌───────────────────────────────────────────────────────────────────────┐  │
│  │ dscr-graph (SQLite WAL) + Resource Pools/Mutexes + dscr-supervisor    │  │
│  │  • Runs `cbuild graph --json` & `cbuild plan --json` for UI discovery │  │
│  │  • Executes compiled build/demo/deploy/commit/crawl DAG operations    │  │
│  └───────────────────────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────────────────────┘
```

---

## 3. Deep Screen Plugin System (`dscr daemon start --plugin`)

### 3.1 CLI Interface (`crates/dscr-cli/src/main.rs`)

Extend `DaemonAction::Start` in `crates/dscr-cli/src/main.rs` with two flags:

```rust
#[derive(Subcommand)]
enum DaemonAction {
    /// Start the HTTP/SSE/WS/MCP daemon and Rust-hosted Web UI
    Start {
        #[arg(long, default_value = "127.0.0.1")]
        host: String,
        #[arg(long, default_value_t = 7890)]
        port: u16,
        /// Mount a UI plugin directory (repeatable).
        /// Formats: `<dir>` (reads dscr-plugin.json) or `<id>=<dir>`
        #[arg(long = "plugin", value_name = "SPEC")]
        plugins: Vec<String>,
        /// Serve the specified plugin id at `/` instead of the built-in Deep Screen UI
        /// (the built-in UI remains accessible at `/_dscr/`).
        #[arg(long, value_name = "PLUGIN_ID")]
        default_ui: Option<String>,
        /// Escape hatch for automated test harnesses
        #[arg(long, hide = true)]
        allow_unauthenticated_human: bool,
    },
    /// Check daemon health
    Status,
}
```

**Usage examples:**

```bash
# Mount cbuild alongside the default Deep Screen UI (available at /plugins/cbuild/)
dscr daemon start --plugin ./packages/cognotik-build/plugin

# Mount multiple plugins and make cbuild the default landing page at /
dscr daemon start \
  --plugin ./packages/cognotik-build/plugin \
  --plugin metrics=./tools/my-metrics-ui \
  --default-ui cbuild
```

At startup, `dscr daemon start` prints the one-time login URL for both the default UI and each mounted plugin:

```text
Deep Screen daemon listening on http://127.0.0.1:7890
  Web UI (one-time login link): http://127.0.0.1:7890/?otp=dscr_otp_...
  Plugin [cbuild]:              http://127.0.0.1:7890/plugins/cbuild/
  Built-in UI:                  http://127.0.0.1:7890/_dscr/
  API:                          http://127.0.0.1:7890/api/v1/health
  MCP:                          http://127.0.0.1:7890/mcp
```

*(If `--default-ui cbuild` is set, the printed OTP link points directly to `http://127.0.0.1:7890/?otp=...`, which lands on the `cbuild` UI.)*

### 3.2 Plugin Directory Layout & Manifest (`dscr-plugin.json`)

A mounted plugin directory contains static web assets plus an optional `dscr-plugin.json` manifest (if omitted, defaults are inferred from the directory name or `<id>=<dir>` flag):

```text
packages/cognotik-build/plugin/
├── dscr-plugin.json        # Plugin metadata & mount configuration
├── index.html              # SPA entrypoint (relative asset paths: ./app.js, ./style.css)
├── app.js                  # Pure ESM frontend calling /api/v1/* directly
└── style.css               # Stylesheet
```

**`dscr-plugin.json` schema:**

```json
{
  "schema_version": "dscr-plugin/1",
  "id": "cbuild",
  "name": "cbuild Control Plane",
  "version": "1.0.0",
  "description": "Unified Cognotik monorepo build, deploy, demo, commit, and crawl dashboard.",
  "entry": "index.html",
  "spa_fallback": true,
  "nav": {
    "label": "Build & Deploy",
    "order": 10
  },
  "static_mounts": [
    {
      "url_prefix": "reports",
      "rel_dir": "../../../reports"
    }
  ],
  "config": {
    "default_cbuild_bin": "node packages/cognotik-build/bin/cbuild.mjs"
  }
}
```

Key fields:
- **`id`**: Lowercase alphanumeric + `-`/`_` (`^[a-z0-9][a-z0-9_-]{0,31}$`). Rejects reserved IDs (`api`, `mcp`, `_dscr`, `plugins`, `assets`).
- **`entry`**: Entry HTML file relative to plugin root (default `"index.html"`).
- **`spa_fallback`**: When `true` (default), unmatched paths under `/plugins/<id>/*` without a file extension serve `entry` so client-side routing works.
- **`static_mounts`** (optional): Explicit read-only subdirectories mounted under `/plugins/<id>/<url_prefix>/*` (e.g., serving `reports/site-map.html` and historical `report.html` files without needing a separate Node static server). Paths are resolved relative to the plugin directory and canonicalized at startup.
- **`config`** (optional): Arbitrary JSON metadata returned by `GET /api/v1/plugins` so the plugin frontend knows its mount prefix, workspace root, and configured CLI binary path without hardcoding.

### 3.3 Axum Router & Static Asset Resolution (`crates/dscr-cli/src/server.rs`)

Add `plugins: Arc<PluginRegistry>` and `default_ui: Option<String>` to `AppState`, and register routes in strict precedence order:

```text
Priority 1 (Reserved, never shadowable):
  /api/v1/*          → Existing Deep Screen REST/SSE/WS API + GET /api/v1/plugins
  /mcp               → Streamable HTTP MCP endpoint

Priority 2 (Always-reachable built-in UI):
  /_dscr             → Redirect to /_dscr/
  /_dscr/{*path}     → serve_embedded_ui (strips /_dscr prefix)

Priority 3 (Mounted UI plugins):
  /plugins/{id}      → Redirect to /plugins/{id}/
  /plugins/{id}/{*path} → serve_plugin_asset (looks up PluginRegistry by id)

Priority 4 (Root fallback):
  /*                 → If default_ui == Some(id), delegate to serve_plugin_asset(id, path)
                       Else delegate to serve_embedded_ui(path)
```

**New discovery endpoint:**
- `GET /api/v1/plugins` (authenticated; returns `200 OK` with list of mounted plugins `{ id, name, version, description, mount_url, is_default, nav, config }`).
- `GET /api/v1/health` also includes `"plugins": [...]` (only when `authenticated == true`, preserving the fail-closed privacy boundary in `server.rs:458`) and `"default_ui": "cbuild" | null`.
- **Built-in `TopBar.tsx` integration**: When `plugins.length > 0`, the built-in Deep Screen UI renders a clean **UI Switcher** pill/dropdown in `TopBar.tsx` linking to `/plugins/<id>/` and `/_dscr/`, so humans can jump seamlessly between the generic Deep Screen console and any mounted plugin UI.

### 3.4 OTP Auto-Login Path Preservation & Unrestricted API Calls

Currently, `serve_embedded_ui` (`crates/dscr-cli/src/server.rs:1947–1964`) intercepts `?otp=...`, sets `dscr_human_session`, and always redirects to `/`:

```rust
// Current behavior in server.rs:1953
let mut resp = (StatusCode::SEE_OTHER, [(header::LOCATION, "/")]).into_response();
```

**Required refinement:**
Extract OTP exchange into a shared helper `maybe_exchange_otp(&headers, &state, &uri)` invoked by **both** `serve_embedded_ui` and `serve_plugin_asset`:
1. Validate `check_loopback_host(&headers)` and atomically `consume_otp(&state, otp)`.
2. Issue `dscr_human_session=<key>; HttpOnly; SameSite=Strict; Path=/`.
3. Redirect (`303 See Other`) to the **same `uri.path()`** (plus any remaining non-`otp` query parameters), stripping `otp` from the URL.
   - Visiting `http://127.0.0.1:7890/plugins/cbuild/?otp=dscr_otp_...` sets the root cookie and lands cleanly on `/plugins/cbuild/`.
   - Because the cookie has `Path=/` and `SameSite=Strict`, every `fetch('/api/v1/...')`, `new EventSource('/api/v1/events/stream?...')`, and `new WebSocket('ws://127.0.0.1:7890/api/v1/executions/.../attach')` from `/plugins/cbuild/` is **same-origin**, sends `Sec-Fetch-Site: same-origin` + `dscr_human_session`, and resolves in `resolve_api_principal()` (`server.rs:320`) to the **root `Principal::Human` with full `admin` scopes**.

### 3.5 Security Model & Guardrails for Mounted Plugins

Granting a mounted UI unrestricted human-level `/api/v1/*` access is safe **if and only if** the trust boundary matches `dscr`'s local threat model ([deep-screen/docs/security.md](../Tools/tools/deep-screen/docs/security.md)):

1. **Explicit Local CLI Trust Only**: Plugins are mounted strictly via `dscr daemon start --plugin ...` by the local user. There is **no** HTTP API to upload, register, or hot-mount plugins, and `dscr` never auto-loads plugins from arbitrary workspace directories.
2. **Strict Path Traversal & Symlink Containment**:
   - Reject any request path segment containing `..`, `\0`, or Windows drive prefixes.
   - Canonicalize both the plugin root (`root_canon`) at startup and the resolved file path (`target_canon`) on every request; require `target_canon.starts_with(&root_canon)`. Return `404` otherwise.
3. **Reserved Namespace Isolation**: `/api/*`, `/mcp`, and `/_dscr/*` are matched before plugin routes and cannot be shadowed even when `--default-ui` is active.
4. **Content-Security-Policy (CSP) on Plugin HTML**:
   - Serve plugin HTML responses with:
     ```http
     Content-Security-Policy: default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self' ws://127.0.0.1:* ws://localhost:*; frame-ancestors 'self'
     ```
   - This prevents a plugin from loading external CDN scripts that could exfiltrate root-human `/api/v1/*` capabilities, while still allowing self-contained single-file HTML/CSS/JS plugins (like `cbuild`'s zero-build UI).
5. **Audit Attribution (`X-DSCR-Plugin`)**:
   - Plugin frontends should attach `X-DSCR-Plugin: cbuild` on mutating API calls. `dscr` records `plugin:<id>` in `intent.tags` and `events.payload_json` so the immutable audit journal distinguishes operations triggered from the `cbuild` UI vs. the core Deep Screen UI vs. CLI/MCP.
6. **Unauthenticated Plugin Access**:
   - Static plugin assets (`index.html`, `app.js`, `style.css`) are served even before login (just like the built-in UI), so the plugin can render a clean "Paste OTP / Login" screen when `GET /api/v1/health` reports `authenticated: false`—matching how `dscr`'s core UI handles unauthenticated browsers. All `/api/v1/*` endpoints remain strictly fail-closed (`401 Unauthorized`).

---

## 4. Adapting `cbuild` (`packages/cognotik-build`) to Use `dscr` as the Execution Platform

### 4.1 Making 100% of `cbuild` Steps OS-Executable

An audit of `packages/cognotik-build/lib/tasks/*.mjs` shows that **every task except one** already produces shell/argv OS commands (`{ cmd, args }` or `{ shell }`). The sole exception is `packages/cognotik-build/lib/tasks/distribute.mjs:110`, which uses an in-process JS callback (`step.fn`).

**Adaptation:**
- Add a hidden internal subcommand to `bin/cbuild.mjs`:
  ```bash
  cbuild _internal distribute-sync --target <repoPath> [--check] [--force]
  ```
- Update `buildDistributeTasks()` in `lib/tasks/distribute.mjs` to emit:
  ```js
  {
    label: check ? 'check-distribute' : 'sync-distribute',
    cmd: process.execPath,
    args: [cbuildBinPath, '_internal', 'distribute-sync', '--target', repo.absPath, ...(check ? ['--check'] : []), ...(force ? ['--force'] : [])],
  }
  ```
- Now **every single `TaskInstance` step across all 9 `cbuild` tasks** is a clean, deterministic `argv: string[]` OS process that `dscr-supervisor` can execute, supervise, log, signal, and audit without any Node-only in-process closure.

### 4.2 Bridging the Concurrency Gap: Two-Phase Execution Architecture

`cbuild`'s `BuildScheduler` (`lib/scheduler.mjs`) enforces **typed resource pools** (`pool:cpu`, `pool:cargo`, `pool:pkg-install`, `pool:browser`, `pool:aws`, `pool:llm`), **exclusive mutexes** (`mutex:repo:<id>`, `mutex:bucket:<name>`, `mutex:global`), and **ephemeral port allocation** (`COGNOTIK_DEMO_PORT` / `PORT` from `18100–19999` for `pool:browser`).

Today, `dscr-graph` (`crates/dscr-graph/src/lib.rs`) dispatches every `Ready` operation immediately without resource-lock gating. To deliver immediate value without blocking on a large `dscr-graph` refactor—while cleanly converging on a single native Rust scheduler—we structure the adaptation in two phases:

---

#### Phase 1: Hybrid `DscrRunner` Bridge (Minimal `dscr` Changes)

In Phase 1, `dscr` only needs the `--plugin` mount feature (Section 3). `cbuild` introduces `lib/dscr-client.mjs` and an `--executor <auto|dscr|local>` flag:

1. **Auth & Discovery (`lib/dscr-client.mjs`)**:
   - Checks `DEEP_SCREEN_URL` (default `http://127.0.0.1:7890`) via `GET /api/v1/health`.
   - Authenticates as the local human CLI using `<data_dir>/daemon.human.token` via `X-DSCR-Human-Token` (matching `dscr run` in `dscr-cli/src/main.rs:347`), or as a scoped agent via `DEEP_SCREEN_TOKEN` (`Authorization: Bearer ...`).
2. **Process Execution Delegation (`lib/runner.mjs`)**:
   - When `executor === 'dscr'`, `runStep()` submits the step to `POST /api/v1/operations` instead of calling `child_process.spawn`:
     - `graph_id`: `"cbuild_" + runId` (groups all tasks of the build run into one visualizable `dscr` graph!)
     - `command`: `step.shell ? ["bash", "-lc", step.shell] : [step.cmd, ...(step.args || [])]`
     - `cwd`: `stepCwd`
     - `env_overrides`: `{ AWS_PAGER: "", FORCE_COLOR: "1", ...task.env, ...extraEnv }`
     - `intent`: `{ summary: "${task.id}: ${step.label}", tags: ["cbuild", "run:${runId}", "task:${task.task}", "repo:${task.repoId}"] }`
     - `depends_on`: upstream `op_id`s from `task.dependsOn` (recorded in `dscr-graph` for full provenance and graph visualization)
     - `timeout_ms`: `timeoutMs`
   - Streams output chunks by subscribing to `GET /api/v1/events/stream?workspace=...` (or byte-offset polling `GET /api/v1/executions/{exec_id}/logs`), feeding `onChunk` and `RunLogStore` identically to local mode.
   - Maps `AbortSignal` cancellation to `DELETE /api/v1/operations/{op_id}` (which triggers `dscr-supervisor`'s `killpg(-pgid, SIGTERM)` → `SIGKILL` escalation).
3. **What Phase 1 achieves immediately**:
   - Every `cbuild` build/deploy/demo/commit/crawl step is supervised by `dscr`, visible in `dscr`'s Environment Inspector, inspectable by MCP AI agents, and recorded in `dscr`'s immutable SQLite audit journal.
   - `cbuild`'s `LockManager` still prevents Cargo OOMs, same-repo `prettier` races, and Playwright port collisions.

---

#### Phase 2: Native `dscr-graph` Resource Pools & Bulk DAG Submission (Target Architecture)

In Phase 2, we promote `cbuild`'s resource-lock scheduling primitives directly into `dscr-core`, `dscr-store`, and `dscr-graph`, making `dscr` a **lock-aware parallel DAG scheduler for all clients** and eliminating `BuildScheduler` when running on `dscr`:

1. **Add `locks` and `allocations` to `OperationSpec` (`crates/dscr-core/src/lib.rs`)**:
   ```rust
   pub struct OperationSpec {
       pub command: Vec<String>,
       pub cwd: PathBuf,
       pub env_overrides: BTreeMap<String, String>,
       pub interactive: bool,
       pub timeout_ms: Option<u64>,
       pub max_retries: u32,
       pub pty_size: Option<(u16, u16)>,
       /// Optional resource locks required while Running (e.g. "pool:cargo", "mutex:repo:Tools")
       #[serde(default)]
       pub locks: Vec<String>,
       /// Optional env var names to populate with daemon-allocated ephemeral TCP ports
       #[serde(default)]
       pub allocate_port_envs: Vec<String>,
   }
   ```
2. **Pool Configuration in `dscr` (`policy.toml` / `dscr-graph`)**:
   ```toml
   [pools]
   cpu = 6
   cargo = 1
   pkg-install = 3
   browser = 2
   aws = 4
   llm = 2
   ephemeral_port_range = [18100, 19999]
   ```
   - `dscr-graph`'s `Engine` maintains a `LockManager` (matching `packages/cognotik-build/lib/scheduler.mjs:35–113`).
   - Operations whose dependencies are satisfied and policy is `allow` transition to `Ready` (queued for resources).
   - A `pump_ready_queue()` method runs inside/after every `submit`, `approval`, and `execution_settled` event: it sorts `Ready` operations by downstream fan-out (critical-path priority), checks `locks.can_acquire(&op.spec.locks)`, acquires leases (+ optional ephemeral ports injected into `env_overrides`), and calls `dispatch_ready_operation()`.
   - When an execution settles, its locks and allocated ports are released and `pump_ready_queue()` immediately schedules the next waiting `Ready` operations.
3. **Atomic Bulk Graph Submission (`POST /api/v1/graphs/submit`)**:
   - Accepts a complete `cbuild` plan (`graph_id`, `workspace`, `metadata`, `nodes: [{ client_id, spec, intent, join_mode }]`, `edges: [{ from_client_id, to_client_id, condition }]`) and inserts all operations + edges in a **single SQLite `BEGIN IMMEDIATE` transaction**, running cycle detection once and returning `{ graph_id, op_id_map }`.
   - Multi-step `cbuild` tasks either:
     - Compile to a chain of `OnSuccess` `dscr` operations (`step_0 → step_1 → ...`, giving per-step timing, logs, and retry!), or
     - Run as a single shell step when `--compact-steps` is requested.
4. **Graph-Level Control Endpoints**:
   - `GET /api/v1/graphs?tag=cbuild&limit=30` — Lists recent graphs (runs) with aggregated status counts (`pending`, `ready`, `running`, `succeeded`, `failed`, `cancelled`), start/end timestamps, and wall-clock vs. sum-of-tasks speedup.
   - `POST /api/v1/graphs/{id}/pause` & `POST /api/v1/graphs/{id}/resume` — Sets a `paused` flag on `graph_id` in `Engine` so `pump_ready_queue()` holds `Ready` operations for that graph without killing in-flight executions.
   - `POST /api/v1/graphs/{id}/cancel` — Cancels all `Pending`/`Ready`/`Running` operations in `graph_id`.
   - `POST /api/v1/graphs/{id}/retry-failed` — Retries all `Failed` (and cascades re-arming of `Cancelled`-by-upstream) operations in `graph_id` (or creates a new linked retry graph).

**Result of Phase 2:**
Once `POST /api/v1/graphs/submit` returns, **no Node.js process needs to stay alive** for the build to run, stream logs, pause/resume, cancel, or recover. The `dscr` daemon owns the entire build lifecycle natively in Rust + SQLite.

---

## 5. Adapting `cbuild serve` into a `dscr` UI Plugin

### 5.1 Zero-Server Discovery & Planning from Static Plugin Assets

In the original `cbuild serve` (`packages/cognotik-build/lib/server.mjs`), the Node server had two non-execution responsibilities:
1. Running `discoverWorkspace()` (`GET /api/graph`)
2. Running `createPlan()` (`POST /api/plan`)

When `cbuild`'s UI is mounted as a static directory inside `dscr` (`--plugin packages/cognotik-build/plugin`), **there is no Node HTTP server**. Instead, the plugin UI uses `dscr`'s own unrestricted `/api/v1/operations` API to run `cbuild` as fast, ephemeral CLI queries:

| UI Action | Old `cbuild serve` Endpoint | New `dscr` Plugin Implementation (Direct `/api/v1/*` Calls) |
| :--- | :--- | :--- |
| **Load Workspace Graph** | `GET /api/graph?refresh=1` | `POST /api/v1/operations` with `command: ["node", "packages/cognotik-build/bin/cbuild.mjs", "graph", "--json"]`, `intent.tags: ["cbuild:meta", "cbuild:discover"]`. Wait via SSE `execution.succeeded`, then `GET /api/v1/executions/{exec_id}/logs?stream=stdout` → `JSON.parse()`. |
| **Preview Execution Plan** | `POST /api/plan` | `POST /api/v1/operations` with `command: ["node", ".../cbuild.mjs", ...tasks, "--plan", "--json", ...filterFlags]`, `intent.tags: ["cbuild:meta", "cbuild:plan"]`. Parse JSON stdout into the Plan Preview DAG! |
| **Start Build / Deploy Run** | `POST /api/runs` | **Phase 1:** `POST /api/v1/operations` running `cbuild <tasks> --executor dscr --graph-id <gid> ...` (coordinator op whose child steps appear in the same `graph_id`).<br>**Phase 2:** `POST /api/v1/graphs/submit` with the JSON plan returned by `cbuild --plan --json` directly! |
| **List Current & Past Runs** | `GET /api/runs` | `GET /api/v1/graphs?tag=cbuild` (Phase 2) or `GET /api/v1/operations?tag=cbuild` grouped by `graph_id` (Phase 1). |
| **Live Run Snapshot** | `GET /api/runs/:id` | `GET /api/v1/graphs/{graph_id}` (returns all `operations`, `edges`, and `executions` in one call). |
| **Realtime Status & Log Stream** | `GET /api/runs/:id/stream` (SSE) | `GET /api/v1/events/stream?workspace=<ws>&after_seq=<seq>` (existing `dscr` SSE) + `GET /api/v1/executions/{exec_id}/logs?offset=<n>` or WebSocket `/api/v1/executions/{exec_id}/attach`. |
| **Pause / Resume / Cancel / Retry** | `POST /api/runs/:id/{pause,resume,cancel,retry}` | `POST /api/v1/graphs/{id}/{pause,resume,cancel,retry-failed}` (Phase 2) and `DELETE /api/v1/operations/{op_id}` / `POST /api/v1/operations/{op_id}/retry` (works in Phase 1 & 2!). |
| **Failure Handoff / Export** | `GET /api/runs/:id/failure-handoff` | Client-side **Copy Failure Handoff** Markdown generator (repro commands, extracted high-signal errors, ANSI-stripped log tails, and blocked downstream ops) for pasting directly into your coding agent, **plus** `GET /api/v1/export` (`.dscr-audit.json`). |
| **Site Map & HTML Reports** | `GET /api/reports/site-map` | Served via `dscr-plugin.json`'s read-only `static_mounts` at `/plugins/cbuild/reports/site-map.html`! |

> **Performance Note on `cbuild:meta` Queries:**  
> `cbuild graph --json` and `cbuild ... --plan --json` complete in ~150–400ms. Marking them with `intent.tags: ["cbuild:meta"]` lets both the `cbuild` UI and the core Deep Screen UI hide/collapse metadata queries from the main run history by default, while keeping them auditable if inspected.

### 5.2 Adapting the `cbuild serve` CLI Command

In `packages/cognotik-build/bin/cbuild.mjs`, `cbuild serve` becomes a smart launcher that defaults to `dscr`:

```bash
cbuild serve                  # Default: launches/attaches to dscr with --plugin <cbuild>/plugin
cbuild serve --port 7890      # Custom dscr port
cbuild serve --standalone     # Legacy fallback: runs zero-dep node:http server (lib/server.mjs)
```

**`cbuild serve` startup sequence (default `dscr` mode):**
1. Locate the `dscr` binary (`DEEP_SCREEN_BIN`, `PATH`, or `Tools/tools/deep-screen/target/release/dscr`). If not found, print a clear message and automatically fall back to `--standalone` (with a hint to run `Tools/tools/deep-screen/install.sh`).
2. Probe `GET http://127.0.0.1:<port>/api/v1/health`:
   - **If `dscr` is already running and has the `cbuild` plugin mounted:** print `http://127.0.0.1:<port>/plugins/cbuild/` (and optionally mint a fresh OTP or open the browser).
   - **If `dscr` is not running:** spawn `dscr daemon start --host <host> --port <port> --plugin <pkg>/plugin --default-ui cbuild` with `stdio: 'inherit'` (forwarding `SIGINT`/`SIGTERM` cleanly) so the user immediately sees the one-time login link.

### 5.3 New Capabilities Unlocked in the `cbuild` Web UI

Moving the `cbuild` UI onto `dscr` unlocks capabilities that were impossible or prohibitively expensive in the standalone zero-dep Node server:

1. **Interactive PTY Terminal & Human Takeover**:
   - Tasks like `commit` (`git chat commit` interactive review) or debugging a hung Playwright `demo` run can set `interactive: true`.
   - Clicking any running task opens an embedded `xterm.js` terminal connected to `WS /api/v1/executions/{exec_id}/attach`, complete with live resize and **Take Control** locking.
2. **Live Environment & Port Collision Inspector**:
   - The `cbuild` UI can display a live badge/drawer backed by `GET /api/v1/environment`, showing active OS child trees, listening TCP/UDP ports, and `unmanaged_os_process` processes—immediately surfacing stray dev servers blocking a Playwright or Vite port.
3. **One-Click Failure Handoff for External Coding Agents**:
   - Both Mission Control and Run History provide a **Copy Failure Handoff** button whenever a run has failures, building a compact Markdown report (repro `cd <cwd> && <cmd>`, `op_id`/`exec_id`, extracted error lines, trimmed ANSI-stripped log tails, and blocked downstream operations) ready to paste directly into your coding agent—without routing through hosted `dscr-chat`.
4. **Shared Human + Agent Operational Memory**:
   - An AI coding agent connected to `dscr` via `/mcp` or `dscr mcp` can see a `cbuild` run started by the human in the browser, read its failing logs, fix the bug, and attach a continuation (`POST /api/v1/operations/{id}/continuations`) or retry the failed build task directly.
5. **Policy-Gated High-Blast-Radius Tasks**:
   - Live `deploy` (without `--dry-run`) and `commit` (with `git push`) triggered by an automated agent can automatically route into `dscr`'s HITL **Approval Queue** (`AwaitingApproval`), which the `cbuild` UI renders inline via `GET /api/v1/approvals` and `POST /api/v1/approvals/{id}/decide`.

---

## 6. Distribution (`cbuild distribute`) & Standalone Compatibility

A core invariant of [unified-build-design.md](./unified-build-design.md) is that every child repository in `cognotik-sites` remains independently buildable via `.cognotik-build/` even when cloned standalone without `dscr` installed:

1. **`--executor auto` (default)**:
   - Uses `dscr` if a running `dscr` daemon responds on `DEEP_SCREEN_URL` (or `DEEP_SCREEN_FORCE=1`).
   - Falls back cleanly to the built-in zero-dependency Node `runner.mjs` if `dscr` is absent (e.g., GitHub Actions CI or a fresh machine).
2. **Plugin Asset Distribution**:
   - `cbuild distribute` copies the lightweight zero-build plugin bundle into `.cognotik-build/plugin/` (`dscr-plugin.json`, `index.html`, `app.js`, `style.css` — ~30 KB total).
   - Any standalone child repo can immediately run:
     ```bash
     dscr daemon start --plugin .cognotik-build/plugin --default-ui cbuild
     ```
     or simply `node .cognotik-build/cbuild.mjs serve`.

---

## 7. Concrete File-by-File Implementation Plan

### 7.1 Deep Screen (`Tools/tools/deep-screen/`)

| File | Changes |
| :--- | :--- |
| `crates/dscr-cli/src/plugins.rs` *(new)* | `PluginManifest`, `MountedPlugin`, `PluginRegistry::load(specs: &[String])` with manifest parsing, reserved-ID validation, `static_mounts` canonicalization, MIME lookup, and safe `resolve_file(rel_path)` path-containment check. |
| `crates/dscr-cli/src/main.rs` | Add `--plugin` (repeatable) and `--default-ui` to `DaemonAction::Start`; load `PluginRegistry`; pass into `AppState`; print mounted plugin URLs and OTP login link on startup. |
| `crates/dscr-cli/src/server.rs` | Add `plugins` and `default_ui` to `AppState`; add `GET /api/v1/plugins`; expose `plugins` & `default_ui` in authenticated `GET /api/v1/health`; mount `/_dscr/*`, `/plugins/{id}/*`, and conditional `/` fallback; extract `maybe_exchange_otp()` so OTP redirects preserve plugin paths; add strict CSP header on plugin HTML; record `X-DSCR-Plugin` header in audit metadata. |
| `src/components/TopBar.tsx` | Fetch `/api/v1/plugins` when authenticated; render a subtle **UI Switcher** menu linking to `/_dscr/` and each mounted `/plugins/<id>/`. |
| *(Phase 2)* `crates/dscr-core/src/lib.rs` | Add `locks: Vec<String>` and `allocate_port_envs: Vec<String>` to `OperationSpec`; add `BulkSubmitGraphRequest`, `GraphSummary` DTOs. |
| *(Phase 2)* `crates/dscr-graph/src/lib.rs` | Add `LockManager` (pools, mutexes, ephemeral port allocator) + `paused_graphs: Mutex<HashSet<String>>`; gate `dispatch_ready_operation()` via `pump_ready_queue()`; implement `submit_graph_bulk()`, `pause_graph()`, `resume_graph()`, `cancel_graph()`, `retry_graph_failed()`. |
| *(Phase 2)* `crates/dscr-store/src/lib.rs` | Add `list_graphs(tag_filter, limit)` query aggregating operation counts and timestamps per `graph_id`. |
| *(Phase 2)* `crates/dscr-cli/src/server.rs` | Add `GET /api/v1/graphs`, `POST /api/v1/graphs/submit`, `POST /api/v1/graphs/{id}/{pause,resume,cancel,retry-failed}`. |

### 7.2 Unified Build (`packages/cognotik-build/`)

| File | Changes |
| :--- | :--- |
| `lib/tasks/distribute.mjs` & `bin/cbuild.mjs` | Replace in-process `step.fn` with `cbuild _internal distribute-sync`; add `--executor <auto\|dscr\|local>` and `--graph-id <id>` flags; update `cbuild serve` to launch/attach to `dscr --plugin` with `--standalone` fallback. |
| `lib/dscr-client.mjs` *(new)* | Zero-dependency `fetch`-based client for `dscr` (`/api/v1/health`, `/api/v1/operations`, `/api/v1/executions/{id}/logs`, `/api/v1/events/stream`, `/api/v1/graphs/submit`), reading `daemon.human.token` or `DEEP_SCREEN_TOKEN`. |
| `lib/runner.mjs` | Support `executor: 'dscr'` path delegating step execution, streaming logs, and cancellation to `DscrClient`. |
| `plugin/dscr-plugin.json` *(new)* | Plugin manifest for `cbuild` (`id: "cbuild"`, `static_mounts` for `reports/`). |
| `plugin/index.html`, `plugin/app.js`, `plugin/style.css` *(new)* | Port `lib/ui/index.html` into a `dscr`-native SPA calling `/api/v1/*` directly (no `__CBUILD_TOKEN__`), adding OTP login prompt (if unauthenticated), Workspace Explorer via `cbuild graph --json`, Plan Preview via `cbuild --plan --json`, Live Mission Control over `dscr` SSE, inline PTY attach / environment port drawer, and one-click `dscr-chat` failure diagnosis. |

---

## 8. Phased Rollout & Verification Matrix

| Phase | Deliverables | Exit Criteria & Verification |
| :--- | :--- | :--- |
| **Phase 1: `dscr` Plugin Host** | `plugins.rs`, `--plugin` & `--default-ui` CLI flags, `/_dscr/*` + `/plugins/{id}/*` routing, path-preserving OTP redirect, `GET /api/v1/plugins`, CSP & path-traversal containment, `TopBar.tsx` switcher. | `cargo test` in `Tools/tools/deep-screen` verifies: (1) mounted plugin serves HTML/JS/CSS; (2) `?otp=...` on `/plugins/cbuild/` sets cookie and redirects to `/plugins/cbuild/`; (3) plugin origin makes authenticated `POST /api/v1/operations` using the cookie; (4) `../` traversal returns `404`; (5) `/api/v1/*`, `/mcp`, and `/_dscr/` cannot be shadowed. |
| **Phase 2: `cbuild` Bridge & Plugin UI** | `distribute.mjs` OS-command refactor, `lib/dscr-client.mjs`, `runner.mjs` `dscr` backend, `packages/cognotik-build/plugin/`, `cbuild serve` launcher. | `node --test` passes in `packages/cognotik-build`; `cbuild build --executor dscr --only ...` executes steps inside `dscr` with live logs & audit trail; `cbuild serve` opens `http://127.0.0.1:7890/plugins/cbuild/` and drives a dry-run deploy & live build end-to-end. |
| **Phase 3: Native `dscr-graph` Pools & Bulk DAG** | `OperationSpec.locks` & `allocate_port_envs`, `LockManager` in `dscr-graph`, `POST /api/v1/graphs/submit`, `GET /api/v1/graphs`, graph `pause`/`resume`/`cancel`/`retry-failed`. | `cargo test` verifies `pool:cargo=1` serializes concurrent Cargo ops, `mutex:repo:X` serializes same-repo ops, `pool:browser` allocates distinct ports, and `pause`/`resume`/`cancel` work atomically. `cbuild` plugin UI submits plans directly to `/api/v1/graphs/submit` with zero Node coordinator process. |
| **Phase 4: Deep Integration & Distribution** | `xterm.js` PTY attach in `cbuild` plugin UI, Environment/Port drawer, one-click `dscr-chat` failure triage, `.cognotik-build/plugin/` synced via `cbuild distribute`. | Playwright E2E test launches `dscr daemon start --plugin packages/cognotik-build/plugin`, logs in via OTP, runs a multi-repo build plan, attaches to a task log, and verifies failure triage + report links. |
