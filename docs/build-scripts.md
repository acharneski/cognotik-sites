# Build, Validation, and Deployment Scripts Standard

**Status:** Normative  
**Scope:** All repositories in the `cognotik-sites` uberproject (root orchestrator, hub sites, leaf projects, and nested submodules)

---

## 1. Purpose

Every repository in the `cognotik-sites` uberproject uses its own native toolchain (Node/npm/pnpm, Rust/Cargo, Python/uv/ruff/pytest, Hugo, Terraform, static HTML/JS, etc.). To make quality automation, CI, human workflows, and agentic orchestration uniform across the entire repository tree, every repository MUST expose a standard three-script shell interface at its root.

These scripts act as thin, predictable entrypoints that **delegate** to the repository's native build files (`package.json`, `Cargo.toml`, `pyproject.toml`, `Makefile`, etc.) and, for parent repositories, **recurse** into child repositories unless `--no-recurse` is passed.

---

## 2. Core Script Contract

Every repository MUST provide the following three executable scripts at the **repository root**:

| Script | Purpose | Mutates Tracked Files? |
| :--- | :--- | :---: |
| `./fixup.sh` | Runs automated formatters and linters in auto-fix mode. | **Yes** (idempotent) |
| `./validate.sh` | Runs build, lint/typecheck (check-only), and tests with coverage. | **No** |
| `./deploy.sh` | Runs `./fixup.sh`, builds artifacts, and deploys to the public site. | **Yes** (via `fixup.sh` & build) |

### 2.1 Common Requirements (All Three Scripts)

Every `fixup.sh`, `validate.sh`, and `deploy.sh` MUST satisfy:

1. **Root Location**: Placed directly at `<repo-root>/fixup.sh`, `<repo-root>/validate.sh`, and `<repo-root>/deploy.sh`. Legacy locations (e.g., `scripts/deploy.sh`, `deploy-all.sh`, `build.sh`) may remain temporarily as delegation targets or thin compatibility shims, but the root scripts are the canonical entrypoint.
2. **Executable Mode & Shebang**: Marked executable (`chmod +x`) with a portable POSIX/Bash shebang (`#!/usr/bin/env bash` preferred, or `#!/usr/bin/env sh`).
3. **Fail-Fast Execution**: Bash scripts MUST enable strict error handling (`set -euo pipefail`); POSIX `sh` scripts MUST enable `set -eu`.
4. **Working-Directory Independence**: Each script MUST resolve its own repository root (e.g., `ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"` and `cd "$ROOT_DIR"`) so it behaves identically regardless of the caller's current working directory.
5. **Non-Interactive Execution**: Scripts MUST NOT block on interactive prompts or pagers. Any script invoking AWS CLI MUST set `export AWS_PAGER=""` or pass `--no-cli-pager`.
6. **Standard Exit Codes**: Exit `0` on success and non-zero on failure.
7. **Delegation to Native Build Files**: Business logic (compiler flags, linter rules, test runners, coverage settings) MUST live in the repository's native build/config files (`package.json`, `Cargo.toml`, `pyproject.toml`, `Makefile`, etc.), not duplicated in shell.

---

### 2.2 `fixup.sh`

**Goal:** Automatically bring formatting, lint rules, and generated metadata into compliance.

- Runs automated formatters and linters in **fix** mode (e.g., `prettier --write`, `eslint --fix`, `stylelint --fix`, `cargo fmt`, `cargo clippy --fix --allow-dirty`, `ruff format`, `ruff check --fix`).
- MUST be **idempotent**: running `./fixup.sh` a second time immediately after a clean run MUST produce no further changes.
- MUST NOT deploy artifacts or require network/cloud credentials.
- For repositories with no formatter or linter configured (e.g., pure static assets or profile repos), `./fixup.sh` MUST still exist, print a clear informational message, and exit `0`.

---

### 2.3 `validate.sh`

**Goal:** Verify that the repository builds cleanly, passes all lint/style/type checks, and passes its test suite with code coverage — **without modifying source code**.

- MUST run:
  1. **Build** (or static integrity check if no compile step exists)
  2. **Lint & Format Check** in check-only mode (e.g., `prettier --check`, `eslint`, `cargo fmt --check`, `cargo clippy -- -D warnings`, `ruff format --check`, `ruff check`, `pyright`)
  3. **Tests with Coverage** (e.g., `npm run test:coverage`, `vitest run --coverage`, `jest --coverage`, `pytest --cov`, `cargo llvm-cov` / `cargo tarpaulin` / `cargo test`)
- **Strict Non-Mutation Rule**: `validate.sh` MUST NOT modify tracked source files. It MUST NOT invoke `--fix`, `--write`, `cargo fmt` without `--check`, or `ruff format` without `--check`. Build/coverage outputs written to git-ignored directories (`dist/`, `coverage/`, `target/`) are permitted.
- MUST NOT deploy artifacts or require cloud deployment credentials.

---

### 2.4 `deploy.sh`

**Goal:** Prepare, build, and publish the repository to its public site or distribution target.

- MUST execute the pipeline in order:
  1. **Fixup**: Run `./fixup.sh` (passing `--no-recurse` when the parent's own recursion already handles children, to avoid double-running child fixups).
  2. **Build**: Run the repository's production build (via its native build files).
  3. **Deploy**: Publish built artifacts to the public target (e.g., S3 sync + CloudFront invalidation, GitHub Pages, package registry).
- SHOULD support `--dry-run` to print the deployment plan without mutating remote infrastructure.
- **Non-Deployable Repositories**: Repositories that do not publish a public site (e.g., pure libraries, theme submodules, GitHub org `.github` repos) MUST still provide a root `deploy.sh` that prints a concise no-op message (e.g., `No public site deployment target for <repo>; skipping.`) and exits `0` (after running `./fixup.sh` if appropriate, or simply exiting `0` cleanly). This guarantees parent recursion never fails on non-deployable children.

---

## 3. Parent Projects & Recursion (`--no-recurse`)

A **parent project** is any repository that owns child repositories (such as git submodules declared in `.gitmodules`, or nested sub-projects orchestrated by the parent). Examples in `cognotik-sites` include:

- `.` (root uberrepo)
- `Games/`, `Math/`, `Tools/`, `blog.simiacryptus.com/`, `QQN/qqn-llm/`, `Tools/tools/git-tools/`

### 3.1 Default Recursive Behavior

When `fixup.sh`, `validate.sh`, or `deploy.sh` is invoked on a parent project **without** `--no-recurse`:

1. It MUST recurse into its direct child repositories and invoke the **same script** (`./fixup.sh`, `./validate.sh`, or `./deploy.sh`) in each child.
2. **Execution Order**: Children MUST run **before** the parent's own steps (bottom-up / depth-first), so child outputs, manifests, and sub-sites are up to date before the parent hub aggregates, validates, or deploys them.
3. **Failure Propagation (Fail-at-End with Stored Logs & Summary)**: When a parent script calls child repositories, it MUST continue through all children by default (unless `--fail-fast` is explicitly passed) and **fail at the end** if any child (or the parent itself) fails:
   - **File-Stored Logs**: Capture each job's full combined output (`stdout` + `stderr`) to a log file (e.g., under a git-ignored `logs/<script>-<timestamp>/` directory, overridable via `--log-dir <dir>`).
   - **Clean Up Success Logs by Default**: Delete the log file of every job that exits `0` (and remove the run's log directory if all jobs succeed), unless `--keep-logs` is passed.
   - **Retained Failed Logs**: Retain the full log of every failed job on disk and write a consolidated failed-logs file (e.g., `logs/<script>-<timestamp>/failed.log`) containing the complete logs of all failed jobs.
   - **End-of-Run Job Status Summary & Tail**: Print a job status summary table listing every executed job (`OK` / `FAILED (exit N)`, duration, and failed log path), followed by a `tail` excerpt (default last 30 lines, configurable via `--tail-lines <n>`) of each failed job's log and the path to the combined failed-logs file, before exiting non-zero.
4. **No Double Recursion in `deploy.sh`**: When a parent `deploy.sh` recurses to children, each child's `deploy.sh` already runs that child's `fixup.sh`. Therefore, when the parent's `deploy.sh` runs its own `./fixup.sh`, it MUST pass `--no-recurse` (`./fixup.sh --no-recurse`) so children are not fixed up twice.

### 3.2 Disabling Recursion (`--no-recurse`)

- Every parent project's `fixup.sh`, `validate.sh`, and `deploy.sh` MUST accept the `--no-recurse` flag.
- When `--no-recurse` is passed, the script MUST skip all child repositories and execute **only** the current repository's own steps.
- Leaf repositories SHOULD also accept `--no-recurse` as a silent no-op flag so callers and orchestrators can pass `--no-recurse` uniformly to any repository.

### 3.3 Standard CLI Flags

| Flag | Required On | Behavior |
| :--- | :--- | :--- |
| `--no-recurse` | **MUST** on parents; **SHOULD** on leaves | Run only the current repository's steps; do not recurse into children. |
| `-h`, `--help` | **SHOULD** on all scripts | Print usage information and exit `0`. |
| `--dry-run` | **SHOULD** on `deploy.sh` | Show planned build/deploy actions without modifying remote targets. |
| `--log-dir <dir>` | **SHOULD** on parent scripts | Override the directory used to store job logs (default: `logs/<script>-<timestamp>-<pid>`). Not forwarded to children. |
| `--tail-lines <n>` | **SHOULD** on parent scripts | Number of trailing lines per failed job to print in the end-of-run summary (default: `30`). Not forwarded to children. |
| `--keep-logs` | **SHOULD** on parent scripts | Keep log files for successful jobs instead of cleaning them up by default. Not forwarded to children. |
| `--fail-fast` / `--continue-on-error` | **MAY** on parent scripts | Override the default fail-at-end (`--continue-on-error`) behavior to stop on the first child failure (still printing the summary and stored failed log). Not forwarded to children. |

---

## 4. Delegation to Native Build Files

The shell scripts are a thin facade over each ecosystem's native build configuration:

| Ecosystem | Native Build File(s) | `fixup.sh` delegates to | `validate.sh` delegates to | `deploy.sh` delegates to |
| :--- | :--- | :--- | :--- | :--- |
| **Node / npm / pnpm** | `package.json` | `npm run fixup` (or `format` + `lint:fix`) | `npm run build && npm run lint && npm run test:coverage` (or `npm run validate`) | `./fixup.sh --no-recurse && npm run build && npm run deploy` |
| **Rust / Cargo** | `Cargo.toml` | `cargo fmt && cargo clippy --fix --allow-dirty --allow-staged` | `cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test` (+ `cargo llvm-cov` if installed) | `./fixup.sh --no-recurse && cargo build --release && <publish/sync>` |
| **Python** | `pyproject.toml` | `ruff format . && ruff check --fix .` | `ruff format --check . && ruff check . && pyright && pytest --cov` | `./fixup.sh --no-recurse && <build & publish or no-op>` |
| **Hugo** | `hugo.toml` / `config.toml` | Formatter/linter if present (or no-op) | `hugo --gc --minify` (+ link/HTML checks) | `./fixup.sh --no-recurse && hugo --gc --minify && <sync>` |
| **Static HTML/JS** | `package.json` (optional) / `index.html` | `prettier --write` / `eslint --fix` (or no-op) | `htmlhint` / `eslint` / `stylelint` / smoke tests | `./fixup.sh --no-recurse && <build/sync or no-op>` |

---

## 5. Reference Templates

### 5.1 Leaf Repository Templates

**`fixup.sh` (Leaf)**
```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

for arg in "$@"; do
  case "$arg" in
    --no-recurse) ;; # leaf repo; accepted for uniform invocation
    -h|--help) echo "Usage: ./fixup.sh [--no-recurse]"; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

npm run fixup
```

**`validate.sh` (Leaf)**
```bash
#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

for arg in "$@"; do
  case "$arg" in
    --no-recurse) ;;
    -h|--help) echo "Usage: ./validate.sh [--no-recurse]"; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

npm run build
npm run lint
npm run test:coverage
```

**`deploy.sh` (Leaf)**
```bash
#!/usr/bin/env bash
set -euo pipefail

export AWS_PAGER=""
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

DRY_RUN=0
for arg in "$@"; do
  case "$arg" in
    --no-recurse) ;;
    --dry-run) DRY_RUN=1 ;;
    -h|--help) echo "Usage: ./deploy.sh [--no-recurse] [--dry-run]"; exit 0 ;;
    *) echo "Unknown argument: $arg" >&2; exit 2 ;;
  esac
done

./fixup.sh --no-recurse
npm run build

if [[ "$DRY_RUN" -eq 1 ]]; then
  echo "[dry-run] Would deploy build artifacts to public site."
  exit 0
fi

npm run deploy
```

### 5.2 Parent Repository Pattern (With Recursion, Stored Failure Logs & Job Status Summary)

```bash
#!/usr/bin/env bash
set -euo pipefail

export AWS_PAGER=""
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

SCRIPT_NAME="$(basename "${BASH_SOURCE[0]}")"
SCRIPT_BASE="${SCRIPT_NAME%.sh}"

RECURSE=1
KEEP_LOGS=0
FAIL_FAST=0
LOG_DIR=""
TAIL_LINES=30
PASS_ARGS=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --no-recurse) RECURSE=0; shift ;;
    --keep-logs) KEEP_LOGS=1; shift ;;
    --fail-fast) FAIL_FAST=1; shift ;;
    --continue-on-error) FAIL_FAST=0; shift ;;
    --log-dir)
      [[ $# -ge 2 ]] || { echo "ERROR: --log-dir requires a path" >&2; exit 2; }
      LOG_DIR="$2"; shift 2 ;;
    --log-dir=*) LOG_DIR="${1#*=}"; shift ;;
    --tail-lines)
      [[ $# -ge 2 ]] || { echo "ERROR: --tail-lines requires a number" >&2; exit 2; }
      TAIL_LINES="$2"; shift 2 ;;
    --tail-lines=*) TAIL_LINES="${1#*=}"; shift ;;
    -h|--help)
      echo "Usage: ./$SCRIPT_NAME [--no-recurse] [--keep-logs] [--log-dir <dir>] [--tail-lines <n>] [--fail-fast]"
      exit 0
      ;;
    *) PASS_ARGS+=("$1"); shift ;;
  esac
done

run_self() {
  # Parent's own logic here (for deploy.sh, call ./fixup.sh --no-recurse before build & deploy)
  :
}

if [[ "$RECURSE" -eq 0 || ! -f ".gitmodules" ]]; then
  run_self
  exit 0
fi

RUN_TS="$(date +%Y%m%d-%H%M%S)"
if [[ -z "$LOG_DIR" ]]; then
  LOG_DIR="${ROOT_DIR}/logs/${SCRIPT_BASE}-${RUN_TS}-$$"
fi
mkdir -p "$LOG_DIR"
FAILED_LOG="${LOG_DIR}/failed.log"

JOB_NAMES=()
JOB_STATUSES=()
JOB_CODES=()
JOB_ELAPSED=()
JOB_LOGS=()
FAILED_INDICES=()
FAILURES=0

record_job() {
  local label="$1" rc="$2" elapsed="$3" job_log="$4"
  local idx="${#JOB_NAMES[@]}"
  JOB_NAMES+=("$label")
  JOB_CODES+=("$rc")
  JOB_ELAPSED+=("${elapsed}s")

  if [[ "$rc" -eq 0 ]]; then
    JOB_STATUSES+=("OK")
    if [[ "$KEEP_LOGS" -eq 0 ]]; then
      rm -f "$job_log"
      JOB_LOGS+=("")
    else
      JOB_LOGS+=("$job_log")
    fi
  else
    JOB_STATUSES+=("FAILED")
    JOB_LOGS+=("$job_log")
    FAILED_INDICES+=("$idx")
    FAILURES=$((FAILURES + 1))
    {
      printf '========================================================================\n'
      printf 'FAILED: %s (exit %d, %ss)\n' "$label" "$rc" "$elapsed"
      printf 'Logfile: %s\n' "$job_log"
      printf '========================================================================\n'
      cat "$job_log"
      printf '\n'
    } >> "$FAILED_LOG"
  fi
}

run_job() {
  local label="$1" workdir="$2"
  shift 2
  local safe_name
  safe_name="$(printf '%s' "$label" | sed 's|[^A-Za-z0-9._-]|__|g')"
  local job_log="${LOG_DIR}/${safe_name}.log"
  local start end rc

  echo "==> [$label] $*"
  start="$(date +%s)"
  set +e
  (cd "$workdir" && "$@") 2>&1 | tee "$job_log"
  rc="${PIPESTATUS[0]}"
  set -e
  end="$(date +%s)"

  record_job "$label" "$rc" "$((end - start))" "$job_log"
  return "$rc"
}

ABORTED=0
while IFS= read -r child; do
  [[ -n "$child" && -d "$child" ]] || continue
  if [[ -x "$child/$SCRIPT_NAME" ]]; then
    if ! run_job "$child" "$ROOT_DIR/$child" "./$SCRIPT_NAME" ${PASS_ARGS[@]+"${PASS_ARGS[@]}"}; then
      if [[ "$FAIL_FAST" -eq 1 ]]; then
        ABORTED=1
        break
      fi
    fi
  else
    safe_name="$(printf '%s' "$child" | sed 's|[^A-Za-z0-9._-]|__|g')"
    missing_log="${LOG_DIR}/${safe_name}.log"
    printf 'ERROR: Missing executable %s/%s\n' "$child" "$SCRIPT_NAME" | tee "$missing_log" >&2
    record_job "$child" 127 0 "$missing_log"
    if [[ "$FAIL_FAST" -eq 1 ]]; then
      ABORTED=1
      break
    fi
  fi
done < <(git config -f .gitmodules --get-regexp '^submodule\..*\.path$' | awk '{print $2}')

if [[ "$ABORTED" -eq 0 ]]; then
  run_job "(self)" "$ROOT_DIR" run_self || true
fi

PASSED=$(( ${#JOB_NAMES[@]} - FAILURES ))
printf '\n==> Job Status Summary (%s): total=%d passed=%d failed=%d\n' \
  "$SCRIPT_NAME" "${#JOB_NAMES[@]}" "$PASSED" "$FAILURES"
for i in "${!JOB_NAMES[@]}"; do
  if [[ "${JOB_STATUSES[$i]}" == "FAILED" ]]; then
    printf '  %-44s FAILED (exit %s) (%s) %s\n' \
      "${JOB_NAMES[$i]}" "${JOB_CODES[$i]}" "${JOB_ELAPSED[$i]}" "${JOB_LOGS[$i]}"
  else
    printf '  %-44s %-16s (%s)%s\n' \
      "${JOB_NAMES[$i]}" "${JOB_STATUSES[$i]}" "${JOB_ELAPSED[$i]}" "${JOB_LOGS[$i]:+ ${JOB_LOGS[$i]}}"
  fi
done

if [[ "$FAILURES" -gt 0 ]]; then
  printf '\n==> Failed Job Log Tails (last %d lines each)\n' "$TAIL_LINES"
  for i in "${FAILED_INDICES[@]}"; do
    printf '\n--- FAILED: %s (exit %s) ---\n' "${JOB_NAMES[$i]}" "${JOB_CODES[$i]}"
    printf 'Full log: %s\n' "${JOB_LOGS[$i]}"
    if [[ "$TAIL_LINES" -gt 0 && -f "${JOB_LOGS[$i]}" ]]; then
      tail -n "$TAIL_LINES" "${JOB_LOGS[$i]}" | sed 's/^/  | /'
    fi
  done
  printf '\nCombined failed logs saved to: %s\n' "$FAILED_LOG"
  exit 1
fi

if [[ "$KEEP_LOGS" -eq 0 ]]; then
  rmdir "$LOG_DIR" 2>/dev/null || true
else
  printf '\nLogs retained in: %s\n' "$LOG_DIR"
fi
```

---

## 6. Compliance & Auditing

Compliance across the entire `cognotik-sites` nested submodule tree is audited automatically by `scripts/audit-build-scripts.mjs`:

```bash
# Run full audit (writes reports/build-scripts-audit.{md,json,html})
npm run audit:build-scripts

# Filter to a subtree (e.g. Tools or Games)
node scripts/audit-build-scripts.mjs --filter Tools

# Inspect only parent repositories
node scripts/audit-build-scripts.mjs --parents-only

# CI mode: exit non-zero if any repository is not fully compliant
node scripts/audit-build-scripts.mjs --strict
```

### 6.1 Compliance Levels

| Status | Definition |
| :--- | :--- |
| **`compliant`** | All three root scripts (`fixup.sh`, `validate.sh`, `deploy.sh`) exist, are executable, have a shebang and strict mode, satisfy script-specific rules (including non-mutating `validate.sh`, `deploy.sh` invoking `fixup.sh`, and `--no-recurse` + recursion on parent repos), with zero errors. |
| **`partial`** | At least one of the three root scripts exists, or legacy scripts exist alongside partial root scripts, but one or more required checks fail. |
| **`non-compliant`** | None of the three root scripts (`fixup.sh`, `validate.sh`, `deploy.sh`) exist at the repository root. |
| **`uninitialized`** | Submodule directory is not initialized locally; cannot be audited. |

### 6.2 Audit Checks Summary

For every discovered repository, the audit script checks:

- **Presence & Permissions**: Root `fixup.sh`, `validate.sh`, `deploy.sh` exist and have executable (`+x`) permissions.
- **Shell Hygiene**: Shebang (`#!`), strict mode (`set -e` / `set -euo pipefail`), working-directory safety (`dirname`/`BASH_SOURCE`/`$0`), and AWS pager guard (`AWS_PAGER` / `--no-cli-pager`) when `aws` is invoked.
- **Delegation**: Whether each script delegates to the repository's detected native build system (`package.json`, `Cargo.toml`, `pyproject.toml`, `Makefile`, `hugo`, etc.) or explicitly documents a no-op.
- **Role Conformance**:
  - `fixup.sh`: Auto-fix/format intent (or explicit no-op).
  - `validate.sh`: Build/lint/test/coverage checks and **absence** of mutating flags (`--fix`, `--write`, unguarded `cargo fmt` / `ruff format`).
  - `deploy.sh`: Invokes `fixup.sh`, performs build, and deploys (or explicitly documents a no-op).
- **Parent Recursion & Failure Reporting**: For repositories with child submodules, verifies that each script implements recursion, supports `--no-recurse`, fails at the end with file-stored failure logs (cleaning up success logs by default), and prints a tail-summarized job status summary.
- **Legacy Script Discovery**: Flags legacy/misplaced scripts (`scripts/deploy.sh`, `deploy-all.sh`, `build.sh`, `scripts/validate-all.sh`, etc.) to assist migration.
