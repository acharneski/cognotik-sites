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
3. **Failure Propagation**: If any child fails, the parent MUST exit non-zero (either immediately under `--fail-fast` or after summarizing all failures under `--continue-on-error`).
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
| `--fail-fast` / `--continue-on-error` | **MAY** on parent scripts | Control whether recursion stops on the first child failure or aggregates all failures. |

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

### 5.2 Parent Repository Pattern (With Recursion)

```bash
#!/usr/bin/env bash
set -euo pipefail

export AWS_PAGER=""
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

RECURSE=1
PASS_ARGS=()

for arg in "$@"; do
  case "$arg" in
    --no-recurse) RECURSE=0 ;;
    -h|--help)
      echo "Usage: $0 [--no-recurse] [--dry-run]"
      exit 0
      ;;
    *) PASS_ARGS+=("$arg") ;;
  esac
done

SCRIPT_NAME="$(basename "${BASH_SOURCE[0]}")"

if [[ "$RECURSE" -eq 1 && -f ".gitmodules" ]]; then
  while IFS= read -r child; do
    [[ -n "$child" && -d "$child" ]] || continue
    if [[ -x "$child/$SCRIPT_NAME" ]]; then
      echo "==> [$child] ./$SCRIPT_NAME"
      (cd "$child" && "./$SCRIPT_NAME" "${PASS_ARGS[@]}")
    else
      echo "ERROR: Missing executable $child/$SCRIPT_NAME" >&2
      exit 1
    fi
  done < <(git config -f .gitmodules --get-regexp '^submodule\..*\.path$' | awk '{print $2}')
fi

# Parent's own logic below (for deploy.sh, call ./fixup.sh --no-recurse before build & deploy)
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
- **Parent Recursion**: For repositories with child submodules, verifies that each script implements recursion and supports `--no-recurse`.
- **Legacy Script Discovery**: Flags legacy/misplaced scripts (`scripts/deploy.sh`, `deploy-all.sh`, `build.sh`, `scripts/validate-all.sh`, etc.) to assist migration.
