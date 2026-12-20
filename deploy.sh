#!/usr/bin/env bash
# Root deploy script for cognotik-sites uberproject.
# Recurses to all initialized child submodules unless --no-recurse is passed,
# runs root fixup (--no-recurse), builds, and deploys via sites-cli.mjs.
set -euo pipefail

export AWS_PAGER=""
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT_DIR"

RECURSE=1
DRY_RUN=0
PASS_ARGS=()

for arg in "$@"; do
  case "$arg" in
    --no-recurse) RECURSE=0 ;;
    --dry-run)
      DRY_RUN=1
      PASS_ARGS+=("$arg")
      ;;
    -h|--help)
      echo "Usage: ./deploy.sh [--no-recurse] [--dry-run]"
      exit 0
      ;;
    *) PASS_ARGS+=("$arg") ;;
  esac
done

if [[ "$RECURSE" -eq 1 && -f ".gitmodules" ]]; then
  while IFS= read -r child; do
    [[ -n "$child" && -d "$child" ]] || continue
    if [[ -x "$child/deploy.sh" ]]; then
      echo "==> [$child] ./deploy.sh"
      (cd "$child" && ./deploy.sh "${PASS_ARGS[@]}")
    else
      echo "ERROR: Missing executable $child/deploy.sh" >&2
      exit 1
    fi
  done < <(git config -f .gitmodules --get-regexp '^submodule\..*\.path$' | awk '{print $2}')
fi

./fixup.sh --no-recurse
npm run build

if [[ "$DRY_RUN" -eq 1 ]]; then
  npm run deploy:dry
else
  npm run deploy
fi
