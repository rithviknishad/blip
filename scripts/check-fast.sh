#!/bin/sh
# Lint, types and tests for one folder. Usage: scripts/check-fast.sh backend/blip/world
set -eu
cd "$(dirname "$0")/.."
path=${1%/}
[ -e "$path" ] || { echo "No such path: $path" >&2; exit 2; }

case $path in
  backend/*)
    inner=${path#backend/}
    (cd backend && uv run --locked ruff check "$inner" && uv run --locked ruff format --check "$inner")
    # Django wants a package name: blip/world becomes blip.world
    make -C backend test path="$(printf '%s' "${inner%.py}" | tr / .)"
    ;;
  frontend/*)
    inner=${path#frontend/}
    cd frontend
    npx eslint "$inner"
    npx prettier --check "$inner"
    npm run --silent typecheck
    npx vitest run --passWithNoTests "$inner"
    ;;
  *)
    echo "Give a path inside backend/ or frontend/" >&2
    exit 2
    ;;
esac
