#!/usr/bin/env bash
# Root validation script for cognotik-sites uberproject (non-mutating).
# Recurses to all initialized child submodules (including per-repo test coverage)
# unless --no-recurse is passed, then runs uberrepo web-ring & site validation.
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

RECURSE=1
PASS_ARGS=()

for arg in "$@"; do
  case "$arg" in
    --no-recurse) RECURSE=0 ;;
    -h|--help)
      echo "Usage: ./validate.sh [--no-recurse]"
      exit 0
      ;;
    *) PASS_ARGS+=("$arg") ;;
  esac
done

if [[ "$RECURSE" -eq 1 && -f ".gitmodules" ]]; then
  while IFS= read -r child; do
    [[ -n "$child" && -d "$child" ]] || continue
    if [[ -x "$child/validate.sh" ]]; then
      echo "==> [$child] ./validate.sh"
      (cd "$child" && ./validate.sh "${PASS_ARGS[@]}")
    else
      echo "ERROR: Missing executable $child/validate.sh" >&2
      exit 1
    fi
  done < <(git config -f .gitmodules --get-regexp '^submodule\..*\.path$' | awk '{print $2}')
fi

# Per-repo test coverage is executed by child validate.sh scripts.
npm run validate
