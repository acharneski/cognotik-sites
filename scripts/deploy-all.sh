#!/usr/bin/env bash
# Unified repository-wide deploy orchestrator for cognotik-sites.
#
# Automatically discovers every source-controlled (git-tracked, non-ignored)
# deploy.sh across the repository and all initialized submodules (recursively),
# executes each from its own directory (deeper sub-projects before parent hubs),
# curates per-target logs and a consolidated summary/error report, and continues
# through failures before exiting non-zero at the end.
#
# Usage:
#   ./scripts/deploy-all.sh                          # discover and run all tracked deploy.sh scripts
#   ./scripts/deploy-all.sh --dry-run                # print discovered targets and commands without running
#   ./scripts/deploy-all.sh --list                   # list discovered deploy.sh paths and exit
#   ./scripts/deploy-all.sh Tools essays             # filter targets by path substring (case-insensitive)
#   ./scripts/deploy-all.sh --only rotor,tartlet     # comma-separated include filters (substring, case-insensitive)
#   ./scripts/deploy-all.sh --skip simiacrypt,aol    # comma-separated exclude filters (substring, case-insensitive)
#   ./scripts/deploy-all.sh --fail-fast              # stop immediately on first failure
#   ./scripts/deploy-all.sh --continue-on-error      # continue remaining targets on failure (default)
#   ./scripts/deploy-all.sh --log-dir <dir>          # log output directory (default: logs/deploy-<timestamp>)
#   ./scripts/deploy-all.sh --tail-lines <n>         # trailing log lines per failure in error report (default: 30)
#   ./scripts/deploy-all.sh -h | --help              # show this help
set -euo pipefail

# Never block in an interactive pager for AWS CLI output (e.g. CloudFront invalidations).
export AWS_PAGER=""

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

DRY_RUN=0
LIST_ONLY=0
CONTINUE_ON_ERROR=1
LOG_DIR=""
TAIL_LINES=30
ONLY_FILTERS=()
SKIP_FILTERS=()

usage() {
  sed -n '2,/^set -/{/^set -/!p;}' "${BASH_SOURCE[0]}" | sed 's/^# \{0,1\}//'
}

log()  { printf '\n==> %s\n' "$*"; }
warn() { printf 'WARN: %s\n' "$*" >&2; }
die()  { printf 'ERROR: %s\n' "$*" >&2; exit 1; }

append_csv() {
  local target_var="$1"
  local csv="$2"
  local IFS=','
  local item
  for item in $csv; do
    [[ -n "$item" ]] || continue
    eval "${target_var}+=(\"\$item\")"
  done
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --dry-run)           DRY_RUN=1; shift ;;
    --list)              LIST_ONLY=1; shift ;;
    --continue-on-error) CONTINUE_ON_ERROR=1; shift ;;
    --fail-fast)         CONTINUE_ON_ERROR=0; shift ;;
    --log-dir)
      [[ $# -ge 2 ]] || die "--log-dir requires a directory path"
      LOG_DIR="$2"; shift 2 ;;
    --log-dir=*)
      LOG_DIR="${1#*=}"; shift ;;
    --tail-lines)
      [[ $# -ge 2 ]] || die "--tail-lines requires a positive integer"
      TAIL_LINES="$2"; shift 2 ;;
    --tail-lines=*)
      TAIL_LINES="${1#*=}"; shift ;;
    --only)
      [[ $# -ge 2 ]] || die "--only requires a comma-separated filter list"
      append_csv ONLY_FILTERS "$2"; shift 2 ;;
    --only=*)
      append_csv ONLY_FILTERS "${1#*=}"; shift ;;
    --skip)
      [[ $# -ge 2 ]] || die "--skip requires a comma-separated filter list"
      append_csv SKIP_FILTERS "$2"; shift 2 ;;
    --skip=*)
      append_csv SKIP_FILTERS "${1#*=}"; shift ;;
    -h|--help)
      usage; exit 0 ;;
    -*)
      die "Unknown argument: $1 (try --help)" ;;
    *)
      append_csv ONLY_FILTERS "$1"; shift ;;
  esac
done

[[ "$TAIL_LINES" =~ ^[0-9]+$ ]] || die "--tail-lines must be a non-negative integer (got: ${TAIL_LINES})"

# Discover all source-controlled (git-tracked, non-ignored) deploy.sh files
# across the repository and all initialized submodules recursively.
# Sorted deepest-first so nested sub-tools/sub-games deploy before parent hubs,
# then lexicographically within the same depth.
discover_deploy_scripts() {
  local raw=()
  local rel
  while IFS= read -r -d '' rel; do
    if [[ "$rel" == "deploy.sh" || "$rel" == */deploy.sh ]]; then
      if [[ -f "${ROOT_DIR}/${rel}" ]]; then
        raw+=("$rel")
      fi
    fi
  done < <(git -C "$ROOT_DIR" ls-files -z --recurse-submodules)

  [[ ${#raw[@]} -gt 0 ]] || return 0

  local slashes depth
  for rel in "${raw[@]}"; do
    slashes="${rel//[^\/]/}"
    depth="${#slashes}"
    printf '%04d\t%s\n' "$depth" "$rel"
  done | sort -t$'\t' -k1,1nr -k2,2 | cut -f2- | awk '!seen[$0]++'
}

matches_any_filter() {
  local target_lc="${1,,}"
  shift
  local token
  for token in "$@"; do
    if [[ "$target_lc" == *"${token,,}"* ]]; then
      return 0
    fi
  done
  return 1
}

preflight() {
  command -v git >/dev/null 2>&1 || die "Required command not found: git"
  if [[ "$DRY_RUN" == "0" && "$LIST_ONLY" == "0" ]]; then
    command -v aws >/dev/null 2>&1 || die "Required command not found: aws"
    aws sts get-caller-identity >/dev/null 2>&1 || die "AWS credentials are not configured"
  fi
}

declare -A STATUS=()
declare -A ELAPSED=()
declare -A EXIT_CODE=()
declare -A LOG_FILE=()
FAILED_TARGETS=()
FAILURES=0

init_logs() {
  if [[ "$DRY_RUN" == "1" || "$LIST_ONLY" == "1" ]]; then
    return 0
  fi
  if [[ -z "$LOG_DIR" ]]; then
    LOG_DIR="${ROOT_DIR}/logs/deploy-$(date +%Y%m%d-%H%M%S)"
  fi
  mkdir -p "$LOG_DIR"
  log "Logging per-target output to: ${LOG_DIR}"
}

target_log_path() {
  local rel="$1"
  local safe
  if [[ "$rel" == "deploy.sh" ]]; then
    safe="root"
  else
    safe="${rel%/deploy.sh}"
  fi
  safe="${safe//\//-}"
  safe="${safe// /-}"
  printf '%s/%s.log' "$LOG_DIR" "$safe"
}

run_target() {
  local rel="$1"
  local abs_script="${ROOT_DIR}/${rel}"
  local script_dir script_name
  script_dir="$(dirname "$abs_script")"
  script_name="$(basename "$abs_script")"

  local start end rc log_file
  start="$(date +%s)"

  if [[ "$DRY_RUN" == "1" ]]; then
    local rel_dir
    rel_dir="$(dirname "$rel")"
    printf '[dry-run] (cd %s && bash ./%s)\n' "$rel_dir" "$script_name"
    rc=0
    log_file=""
  else
    log_file="$(target_log_path "$rel")"
    LOG_FILE["$rel"]="$log_file"
    set +e
    (
      cd "$script_dir"
      bash -c "./${script_name} --no-recurse"
    ) 2>&1 | tee "$log_file"
    rc=${PIPESTATUS[0]}
    set -e
  fi

  end="$(date +%s)"
  ELAPSED["$rel"]="$((end - start))s"
  EXIT_CODE["$rel"]="$rc"

  if [[ "$rc" -eq 0 ]]; then
    STATUS["$rel"]="OK"
  else
    STATUS["$rel"]="FAILED"
    FAILED_TARGETS+=("$rel")
    FAILURES=$((FAILURES + 1))
    if [[ "$CONTINUE_ON_ERROR" == "0" ]]; then
      warn "Deploy failed (exit ${rc}): ${rel}${log_file:+ — see ${log_file}}"
      return "$rc"
    else
      warn "Deploy failed (exit ${rc}, continuing): ${rel}${log_file:+ — see ${log_file}}"
    fi
  fi
}

print_error_report() {
  [[ "$FAILURES" -gt 0 ]] || return 0
  local rel rc lf
  printf '\n==> Error Report (%d target(s) failed)\n' "$FAILURES"
  for rel in "${FAILED_TARGETS[@]}"; do
    rc="${EXIT_CODE["$rel"]:-1}"
    lf="${LOG_FILE["$rel"]:-}"
    printf '\n--- FAILED: %s (exit %s) ---\n' "$rel" "$rc"
    if [[ -n "$lf" && -f "$lf" ]]; then
      printf 'Logfile: %s\n' "$lf"
      if [[ "$TAIL_LINES" -gt 0 ]]; then
        printf 'Last %d lines:\n' "$TAIL_LINES"
        tail -n "$TAIL_LINES" "$lf" | sed 's/^/  | /'
      fi
    fi
  done
}

print_summary() {
  local total_elapsed="$1"
  shift
  local targets=("$@")
  local rel st el rc lf
  local passed=0 skipped=0
  for rel in "${targets[@]}"; do
    st="${STATUS["$rel"]:-SKIPPED}"
    if [[ "$st" == "OK" ]]; then
      passed=$((passed + 1))
    elif [[ "$st" == "SKIPPED" ]]; then
      skipped=$((skipped + 1))
    fi
  done

  printf '\n==> Deploy Summary (total: %ss, targets: %d, passed: %d, failed: %d, skipped: %d)\n' \
    "$total_elapsed" "${#targets[@]}" "$passed" "$FAILURES" "$skipped"

  for rel in "${targets[@]}"; do
    st="${STATUS["$rel"]:-SKIPPED}"
    el="${ELAPSED["$rel"]:-0s}"
    lf="${LOG_FILE["$rel"]:-}"
    if [[ "$st" == "FAILED" ]]; then
      rc="${EXIT_CODE["$rel"]:-1}"
      printf '  %-52s %-16s (%-5s) %s\n' "$rel" "FAILED (exit ${rc})" "$el" "$lf"
    else
      printf '  %-52s %-16s (%-5s) %s\n' "$rel" "$st" "$el" "$lf"
    fi
  done

  print_error_report
}

main() {
  local total_start total_end total_elapsed
  total_start="$(date +%s)"

  preflight

  local all_targets=()
  local rel
  while IFS= read -r rel; do
    [[ -n "$rel" ]] && all_targets+=("$rel")
  done < <(discover_deploy_scripts)

  [[ ${#all_targets[@]} -gt 0 ]] || die "No source-controlled deploy.sh files found under ${ROOT_DIR}."

  local selected_targets=()
  for rel in "${all_targets[@]}"; do
    if [[ ${#ONLY_FILTERS[@]} -gt 0 ]] && ! matches_any_filter "$rel" "${ONLY_FILTERS[@]}"; then
      continue
    fi
    if [[ ${#SKIP_FILTERS[@]} -gt 0 ]] && matches_any_filter "$rel" "${SKIP_FILTERS[@]}"; then
      continue
    fi
    selected_targets+=("$rel")
  done

  [[ ${#selected_targets[@]} -gt 0 ]] || die "No deploy.sh targets matched the given --only / --skip filters."

  if [[ "$LIST_ONLY" == "1" ]]; then
    printf '%s\n' "${selected_targets[@]}"
    return 0
  fi

  init_logs

  log "Discovered ${#selected_targets[@]} source-controlled deploy target(s):"
  for rel in "${selected_targets[@]}"; do
    printf '  - %s\n' "$rel"
  done

  for rel in "${selected_targets[@]}"; do
    log "Deploying: ${rel}"
    if ! run_target "$rel"; then
      break
    fi
  done

  total_end="$(date +%s)"
  total_elapsed="$((total_end - total_start))"

  if [[ "$DRY_RUN" == "0" && -n "$LOG_DIR" ]]; then
    local summary_file="${LOG_DIR}/summary.log"
    print_summary "$total_elapsed" "${selected_targets[@]}" | tee "$summary_file"
    printf '\nSummary report saved to: %s\n' "$summary_file"
    if [[ "$FAILURES" -gt 0 ]]; then
      local errors_file="${LOG_DIR}/errors.log"
      print_error_report > "$errors_file"
      printf 'Curated error report saved to: %s\n' "$errors_file"
    fi
  else
    print_summary "$total_elapsed" "${selected_targets[@]}"
  fi

  if [[ "$FAILURES" -gt 0 ]]; then
    die "${FAILURES} deploy target(s) failed.${LOG_DIR:+ See logs in ${LOG_DIR}}"
  fi
}

main
