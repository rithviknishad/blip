#!/bin/sh
# Lint, types and tests for one folder, all at the same time.
# Usage: scripts/check-fast.sh backend/blip/world
set -eu
cd "$(dirname "$0")/.."
path=${1%/}
[ -e "$path" ] || { echo "No such path: $path" >&2; exit 2; }

pids=
start() {
  "$@" &
  pids="$pids $!"
}
finish() {
  failed=0
  for pid in $pids; do wait "$pid" || failed=1; done
  [ "$failed" -eq 0 ] && echo "check-fast: $path passed" || echo "check-fast: $path FAILED"
  exit "$failed"
}

case $path in
  backend/*)
    inner=${path#backend/}
    cd backend
    start uv run --locked ruff check "$inner"
    start uv run --locked ruff format --check "$inner"
    # Django wants a package name: blip/world becomes blip.world
    start make test path="$(printf '%s' "${inner%.py}" | tr / .)"
    finish
    ;;
  frontend/*)
    inner=${path#frontend/}
    cd frontend
    start npx eslint "$inner"
    start npx prettier --check "$inner"
    start npm run --silent typecheck
    start npx vitest run --passWithNoTests "$inner"
    finish
    ;;
  mcp | mcp/*)
    start npm --prefix mcp run --silent check
    finish
    ;;
  *)
    echo "Give a path inside backend/, frontend/ or mcp/" >&2
    exit 2
    ;;
esac
