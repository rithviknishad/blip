#!/bin/sh
# Starts this worktree's Postgres and Redis if needed, waits until they are healthy, and
# prints the variables to reach them. Use it as: eval "$(scripts/dev-env.sh)"
#
# The compose project is named after the path of the worktree. Every command here names
# that project, so no other container on this machine is touched.
set -eu

root=$(cd "$(dirname "$0")/.." && pwd -P)
name=$(basename "$root" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9')
hash=$(printf '%s' "$root" | cksum | cut -d ' ' -f 1)
export COMPOSE_PROJECT_NAME="blip-$name-$hash"

compose() {
  docker compose --project-name "$COMPOSE_PROJECT_NAME" --file "$root/docker-compose.yaml" "$@"
}

# Only the exports may go to stdout.
compose up --detach --wait --quiet-pull db redis >&2

echo "export DATABASE_URL=postgres://blip:blip@$(compose port db 5432)/blip" \
  "REDIS_URL=redis://$(compose port redis 6379)" \
  "COMPOSE_PROJECT_NAME=$COMPOSE_PROJECT_NAME"
