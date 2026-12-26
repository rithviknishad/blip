#!/usr/bin/env bash
# Builds both images, runs them with a throwaway Postgres and Redis on this machine, and
# proves each item of the hosting packet. Prints one PASS or FAIL line per item. Removes
# everything it started, also after a failure. Needs Docker, kubectl, curl and Node.
#
#   deploy/check.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
run="check$$"
work=$(mktemp -d)
net="blip-$run"
pg="pg-$run"
redis="redis-$run"
api="api-$run"
web="web-$run"
tiles="tiles-$run"
ok=0
bad=0

pass() { ok=$((ok + 1)); echo "PASS $*"; }
fail() { bad=$((bad + 1)); echo "FAIL $*"; }
die() { echo "FAIL $*" >&2; exit 1; }

cleanup() {
  docker ps -aq --filter "label=blip-check=$run" | xargs -r docker rm -f >/dev/null 2>&1 || true
  docker network rm "$net" >/dev/null 2>&1 || true
  docker image rm -f "blip-check-web:$run" "blip-check-api:$run" "blip-check-backup:$run" >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

free_port() {
  python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'
}
wait_for() { # wait_for <seconds> <command...>
  local seconds=$1; shift
  for _ in $(seq "$seconds"); do
    if "$@" >/dev/null 2>&1; then return 0; fi
    sleep 1
  done
  return 1
}
# The read-only root of Kubernetes: the same writable folders as an emptyDir.
readonly_flags=(--read-only --tmpfs /tmp:mode=1777)

command -v docker >/dev/null || die "docker is needed"
command -v kubectl >/dev/null || die "kubectl is needed"
command -v node >/dev/null || die "node is needed"
docker info >/dev/null 2>&1 || die "docker is not running"

api_port=$(free_port)
web_port=$(free_port)
tiles_port=$(free_port)
web_origin="http://localhost:$web_port"
api_origin="http://localhost:$api_port"
tiles_origin="http://localhost:$tiles_port"
pg_pass=$(openssl rand -hex 16)
owner_pass=$(openssl rand -hex 16)
secret_key=$(openssl rand -hex 32)
owner="blip-check"

echo "Building the images. This takes a few minutes the first time."
docker build -q -f "$root/deploy/web/Dockerfile" --build-arg VERSION=check \
  -t "blip-check-web:$run" "$root" >/dev/null
docker build -q -t "blip-check-api:$run" "$root/backend" >/dev/null
docker build -q -f "$root/deploy/backup/Dockerfile" -t "blip-check-backup:$run" "$root/deploy/backup" >/dev/null
pass "both images build, and the backup image too"

# What the images hold. Only the project's own tests are checked; the API image also keeps
# the tests that some third-party packages ship in its .venv, which are not Blip's.
api_uid=$(docker run --rm --entrypoint id "blip-check-api:$run" -u)
web_uid=$(docker run --rm --entrypoint id "blip-check-web:$run" -u)
# The same numbers as runAsUser in the manifests.
if [ "$api_uid" = 999 ] && [ "$web_uid" = 101 ]; then
  pass "both images run as a user that is not root (API $api_uid, page $web_uid)"
else
  fail "the images run as API $api_uid and page $web_uid, the manifests say 999 and 101"
fi
leaks=$(docker run --rm --entrypoint sh "blip-check-api:$run" -c '
  test -e /app/.env && echo ".env"
  test -e /app/docs && echo "docs"
  find /app -path /app/.venv -prune -o -type d -name tests -print | sed "s/^/tests /"' || true)
web_leaks=$(docker run --rm --entrypoint sh "blip-check-web:$run" -c '
  find /usr/share/nginx/html /etc/nginx -name ".env*" -print -o -name "tests" -print -o -name "docs" -print -o -name "*.pmtiles" -print -o -name "config.json" -print' || true)
if [ -z "$leaks$web_leaks" ]; then
  pass "neither image holds a .env, a test folder, docs/, a map file or a local config"
else
  fail "an image holds: $leaks $web_leaks"
fi

echo "Starting Postgres and Redis, then the API."
docker network create --label "blip-check=$run" "$net" >/dev/null
docker run -d --name "$pg" --network "$net" --label "blip-check=$run" \
  -e POSTGRES_DB=blip -e POSTGRES_USER=blip -e "POSTGRES_PASSWORD=$pg_pass" \
  postgres:17-alpine postgres -c log_min_error_statement=panic -c log_error_verbosity=terse >/dev/null
docker run -d --name "$redis" --network "$net" --label "blip-check=$run" \
  redis:8-alpine redis-server --save "" --appendonly no >/dev/null
wait_for 60 docker exec "$pg" pg_isready -h 127.0.0.1 -U blip -d blip || die "Postgres did not start"
wait_for 30 docker exec "$redis" redis-cli ping || die "Redis did not start"

env_file="$work/api.env"
cat > "$env_file" <<ENV
DJANGO_SETTINGS_MODULE=config.settings.production
DJANGO_SECRET_KEY=$secret_key
DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1
DATABASE_URL=postgres://blip:$pg_pass@$pg:5432/blip
REDIS_URL=redis://$redis:6379
BLIP_WEB_ORIGINS=$web_origin
WEB_CONCURRENCY=1
ENV
chmod 600 "$env_file"

docker run --rm --name "migrate-$run" --network "$net" --label "blip-check=$run" \
  "${readonly_flags[@]}" --env-file "$env_file" --entrypoint python "blip-check-api:$run" \
  manage.py migrate --noinput >/dev/null
docker run --rm --network "$net" --label "blip-check=$run" "${readonly_flags[@]}" \
  --env-file "$env_file" -e "BLIP_OWNER_PASSWORD=$owner_pass" --entrypoint python \
  "blip-check-api:$run" manage.py create_owner "$owner" >/dev/null
docker run -d --name "$api" --network "$net" --label "blip-check=$run" "${readonly_flags[@]}" \
  --env-file "$env_file" -p "127.0.0.1:$api_port:8000" "blip-check-api:$run" >/dev/null
wait_for 60 curl -fs "$api_origin/health/" || die "the API did not answer /health/"

echo "Starting the map server and the page."
mkdir -p "$work/tiles" "$work/web" "$work/remote" "$work/rclone" "$work/restore"
chmod 777 "$work/remote" "$work/restore"
cp "$root/frontend/tests/fixtures/map.pmtiles" "$work/tiles/city.pmtiles"
docker run -d --name "$tiles" --network "$net" --label "blip-check=$run" "${readonly_flags[@]}" \
  --tmpfs /var/cache/nginx:mode=1777 --tmpfs /etc/nginx/conf.d:mode=1777 \
  -e "BLIP_WEB_ORIGIN=$web_origin" \
  -v "$root/deploy/k8s/base/tiles:/etc/nginx/templates:ro" \
  -v "$work/tiles:/srv/tiles:ro" -p "127.0.0.1:$tiles_port:8080" \
  nginxinc/nginx-unprivileged:1.29-alpine >/dev/null
cat > "$work/web/config.json" <<JSON
{
  "api_url": "$api_origin",
  "tiles_url": "$tiles_origin/city.pmtiles",
  "map_center": { "latitude": 9.9712, "longitude": 76.2628 },
  "map_zoom": 14
}
JSON
docker run -d --name "$web" --network "$net" --label "blip-check=$run" "${readonly_flags[@]}" \
  --tmpfs /var/cache/nginx:mode=1777 --tmpfs /etc/nginx/conf.d:mode=1777 \
  -e "BLIP_CONNECT_SRC=$api_origin $tiles_origin" \
  -v "$work/web:/etc/blip:ro" -p "127.0.0.1:$web_port:8080" "blip-check-web:$run" >/dev/null
wait_for 60 curl -fs "$web_origin/index.html" || die "the page did not answer"
wait_for 60 curl -fs "$tiles_origin/city.pmtiles" -o /dev/null || die "the map server did not answer"

# Caches and headers of the page.
index_headers=$(curl -sI "$web_origin/index.html")
config_headers=$(curl -sI "$web_origin/config.json")
worker_headers=$(curl -sI "$web_origin/service-worker.js")
asset=$(docker exec "$web" sh -c 'ls /usr/share/nginx/html/assets | grep "\.js$" | head -1')
asset_headers=$(curl -sI "$web_origin/assets/$asset")
if grep -qi "^cache-control: no-store" <<<"$config_headers" \
  && grep -qi "^cache-control: no-store" <<<"$worker_headers" \
  && grep -qi "^cache-control: public, max-age=31536000, immutable" <<<"$asset_headers"; then
  pass "/config.json and /service-worker.js are not cached; a file in /assets/ is kept a year"
else
  fail "cache headers are not as the packet says"
fi

# CORS: the API answers the page's origin, and another origin gets no CORS headers.
# A preflight, as the browser sends before the sign-in. /health/ is answered before CORS runs.
preflight() { # preflight <origin>
  curl -s -o /dev/null -D - -X OPTIONS -H "Origin: $1" -H "Access-Control-Request-Method: POST" \
    -H "Access-Control-Request-Headers: content-type" "$api_origin/api/v1/auth/login/" \
    | tr -d '\r' | grep -i "^access-control-allow-origin:" || true
}
allowed=$(preflight "$web_origin")
other=$(preflight "https://elsewhere.example")
if echo "$allowed" | grep -q "$web_origin" && [ -z "$other" ]; then
  pass "the API allows the page's origin and gives no CORS header to another origin"
else
  fail "CORS: allowed=[$allowed] other=[$other]"
fi

# The page in WebKit, with the policy in place.
if (cd "$root/frontend" && test -d node_modules/@playwright/test); then
  if WEB_URL="$web_origin/" API_URL="$api_origin" TILES_URL="$tiles_origin" \
    BLIP_CHECK_USERNAME="$owner" BLIP_CHECK_PASSWORD="$owner_pass" \
    FRONTEND_DIR="$root/frontend" node "$here/test/webkit.mjs"; then
    pass "WebKit journey: page, sign-in on another origin, map from a third origin, no error"
  else
    fail "WebKit journey did not pass (see the lines above)"
  fi
else
  fail "frontend/node_modules is missing. Run: npm --prefix frontend ci"
fi

# The API's own log: the sign-in from the page's origin was answered 200 on the API.
# Read whole before searching: grep -q leaves at the first match, and the log that is still
# being written into the closed pipe would count as a failure.
api_log=$(docker logs "$api" 2>&1)
if grep -q "POST /api/v1/auth/login/ 200" <<<"$api_log"; then
  pass "the API answered the page's sign-in on another origin with 200"
else
  fail "the API log has no 200 for the sign-in"
fi

# Backup: encrypted, copied, and restored into a new database with the same rows.
docker run --rm --entrypoint age-keygen -v "$work/rclone:/out" "blip-check-backup:$run" \
  -o /out/identity.txt >/dev/null 2>&1 || die "could not make a test key"
recipient=$(grep '^# public key:' "$work/rclone/identity.txt" | cut -d' ' -f4)
mv "$work/rclone/identity.txt" "$work/identity.txt"
printf '[remote]\ntype = local\n' > "$work/rclone/rclone.conf"
docker run --rm --name "backup-$run" --network "$net" --label "blip-check=$run" \
  "${readonly_flags[@]}" \
  -e PGHOST="$pg" -e PGPORT=5432 -e PGUSER=blip -e PGDATABASE=blip -e "PGPASSWORD=$pg_pass" \
  -e "BLIP_AGE_RECIPIENT=$recipient" -e BLIP_BACKUP_REMOTE=remote:/remote/blip-backups \
  -e RCLONE_CONFIG=/etc/rclone/rclone.conf \
  -v "$work/rclone:/etc/rclone:ro" -v "$work/remote:/remote" \
  "blip-check-backup:$run" /usr/local/bin/backup.sh >"$work/backup.log" 2>&1 \
  || { cat "$work/backup.log"; die "the backup failed"; }
archive=$(find "$work/remote/blip-backups/daily" -name 'blip-*.tar.age' | head -1)
if [ -n "$archive" ] && [ "$(wc -c < "$archive")" -ge 1024 ]; then
  pass "a backup is made, encrypted, and copied ($(basename "$archive"))"
else
  fail "no encrypted backup of at least 1 KiB was copied"
fi
cp "$archive" "$work/restore/backup.tar.age"

docker run --rm --name "restore-$run" --network "$net" --label "blip-check=$run" \
  "${readonly_flags[@]}" \
  -e "AGE_IDENTITY=/keys/identity.txt" \
  -e "BLIP_RESTORE_ADMIN_URL=postgres://blip:$pg_pass@$pg:5432/postgres" \
  -v "$work/identity.txt:/keys/identity.txt:ro" -v "$work/restore:/in:ro" \
  "blip-check-backup:$run" /usr/local/bin/restore.sh /in/backup.tar.age >"$work/restore.log" 2>&1 \
  || { cat "$work/restore.log"; die "the restore failed"; }
restored=$(sed -n 's/.*New database: //p' "$work/restore.log")
rows() { # rows <database>: the row count of every table, sorted
  docker exec -i "$pg" psql -X -A -t -F "$(printf '\t')" -U blip -d "$1" <<'SQL' | sort
select format('select %L, count(*) from %I.%I', table_name, table_schema, table_name)
from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
\gexec
SQL
}
source_rows=$(rows blip)
if [ -n "$restored" ] && [ "$(wc -l <<<"$source_rows")" -gt 10 ] \
  && diff <(echo "$source_rows") <(rows "$restored") >/dev/null; then
  pass "the backup restores into an empty database ($restored) with the same rows in every table"
else
  fail "restored rows do not match the source (restored database: ${restored:-none})"
fi

# The manifests: the example overlay renders, and the output is valid strict Kubernetes.
kubectl kustomize "$root/deploy/k8s/overlays/example" > "$work/example.yaml"
if docker run --rm -v "$work:/w:ro" ghcr.io/yannh/kubeconform:v0.7.0-alpine \
  -strict -summary /w/example.yaml >"$work/kubeconform.log" 2>&1; then
  pass "kubectl kustomize deploy/k8s/overlays/example works, and kubeconform -strict accepts it ($(grep -o 'Valid: [0-9]*' "$work/kubeconform.log"))"
else
  cat "$work/kubeconform.log"
  fail "kubeconform rejected the example overlay"
fi

# An object without a namespace goes to `default`, where it finds none of the others.
strays=$(python3 -I -c '
import re, sys
for doc in open(sys.argv[1]).read().split("\n---\n"):
    kind, name, space = (re.search(p, doc, re.M) for p in (r"^kind: (\S+)", r"^  name: (\S+)", r"^  namespace: (\S+)"))
    if kind and kind[1] != "Namespace" and not (space and space[1] == "blip"):
        print(kind[1], name[1])' "$work/example.yaml")
if [ -s "$work/example.yaml" ] && [ -z "$strays" ]; then
  pass "every object of the example overlay is in the namespace blip"
else
  fail "not in the namespace blip: ${strays:-nothing was rendered}"
fi

echo "Checks passed: $ok. Failed: $bad."
[ "$bad" = 0 ]
