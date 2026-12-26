#!/usr/bin/env bash
# Starts Blip with deploy/compose.yaml, as a person would, and checks it in both ways: with
# one address, and with the page on an address of its own. Prints one PASS or FAIL line for
# each item. Has its own names and ports, and removes everything it started, also after a
# failure. Needs Docker, kubectl, curl and Node.
#
#   deploy/check.sh
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
run="check$$"
work=$(mktemp -d)
ok=0
bad=0

pass() { ok=$((ok + 1)); echo "PASS $*"; }
fail() { bad=$((bad + 1)); echo "FAIL $*"; }
die() { echo "FAIL $*" >&2; exit 1; }
# The settings of a person come from `.env`. These come from a file of this run only.
compose() {
  env -u BLIP_WEB_URL -u BLIP_API_URL docker compose --project-name "blip-$run" --env-file "$work/env" \
    -f "$here/compose.yaml" -f "$work/folders.yaml" --profile backup "$@"
}
cleanup() {
  docker rm -f "blip-$run-one" "blip-$run-taker" >/dev/null 2>&1 || true
  compose down --volumes --rmi local --timeout 1 >/dev/null 2>&1 || true
  docker image rm -f "blip-$run/blip-"{web,api,backup}:check >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT
free_port() {
  python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'
}
answers() { # answers <seconds> <url>
  for _ in $(seq "$1"); do curl -fs -o /dev/null "$2" && return 0; sleep 1; done
  return 1
}

for tool in docker kubectl curl node; do command -v "$tool" >/dev/null || die "$tool is needed"; done
docker info >/dev/null 2>&1 || die "docker is not running"
test -d "$root/frontend/node_modules/@playwright/test" || die "run: npm --prefix frontend ci"

all="http://localhost:$(free_port)"
page="http://localhost:$(free_port)"
one="http://localhost:$(free_port)"
owner=blip-check
owner_pass=$(openssl rand -hex 16)
pg_pass=$(openssl rand -hex 32)
mkdir -p "$work/map" "$work/backups" "$work/rclone" "$work/keys"
cp "$root/frontend/tests/fixtures/map.pmtiles" "$work/map/city.pmtiles"
# From the example, so that a setting that is missing there shows here.
sed -e "s/^POSTGRES_PASSWORD=.*/POSTGRES_PASSWORD=$pg_pass/" \
  -e "s/^DJANGO_SECRET_KEY=.*/DJANGO_SECRET_KEY=$(openssl rand -hex 32)/" "$here/.env.example" > "$work/env"
cat >> "$work/env" <<ENV
BLIP_IMAGES=blip-$run
BLIP_VERSION=check
BLIP_WEB_URL=$page
BLIP_API_URL=$all
BLIP_PORT=127.0.0.1:${all##*:}
BLIP_PAGE_PORT=127.0.0.1:${page##*:}
BLIP_MAP_CENTER=9.9712,76.2628
BLIP_MAP_ZOOM=14
ENV
cat > "$work/folders.yaml" <<YAML
services:
  web: { volumes: !override ["$work/map:/srv/tiles:ro"] }
  backup: { volumes: !override ["$work/backups:/backups", "$work/rclone:/etc/rclone:ro"] }
YAML

echo "Building the images. This takes a few minutes the first time."
compose build --quiet
pass "the three images build"
compose up -d --no-build --quiet-pull >/dev/null 2>&1 || { compose logs --tail 20; die "docker compose up failed"; }
answers 90 "$all/health/" || { compose logs --tail 20; die "the API does not answer"; }
pass "docker compose up starts everything, with nothing but .env filled in"
compose exec -T -e "BLIP_OWNER_PASSWORD=$owner_pass" api python manage.py create_owner "$owner" >/dev/null

# What the images hold. The API image keeps the tests of some third-party packages in .venv.
ids="$(compose exec -T api id -u) $(compose exec -T web id -u)"
[ "$ids" = "999 101" ] && pass "both images run as a user that is not root" \
  || fail "the images run as $ids, the Kubernetes files say 999 101"
leaks=$(compose exec -T api sh -c 'ls -d /app/.env /app/docs 2>/dev/null; find /app -path /app/.venv -prune -o -type d -name tests -print' || true)
leaks+=$(compose exec -T web find /usr/share/nginx/html /etc/nginx -name '.env*' -o -name tests -o -name docs -o -name '*.pmtiles' -o -name config.json || true)
[ -z "$leaks" ] && pass "no image holds a .env, a test folder, docs/, a map or settings" || fail "an image holds: $leaks"

# The same page without BLIP_WEB_URL and BLIP_API_URL, for the way with one address.
compose run -d --no-deps --name "blip-$run-one" -e BLIP_WEB_URL= -e BLIP_API_URL= \
  -p "127.0.0.1:${one##*:}:8080" web >/dev/null 2>&1
answers 30 "$one/health/" || die "the page with one address does not answer"

head_of() { curl -s -o /dev/null -D - "$@" | tr -d '\r'; }
asset=$(compose exec -T web sh -c 'ls /usr/share/nginx/html/assets | grep "\.js$" | head -1' | tr -d '\r')
if grep -qi "^cache-control: no-store" <<<"$(head_of "$page/config.json")" \
  && grep -qi "^cache-control: no-store" <<<"$(head_of "$page/service-worker.js")" \
  && grep -qi "^cache-control: public, max-age=31536000, immutable" <<<"$(head_of "$page/assets/$asset")"; then
  pass "/config.json and /service-worker.js are not cached; a file in /assets/ is kept a year"
else
  fail "the cache headers are wrong"
fi
code() { curl -s -o /dev/null -w '%{http_code}' "$@"; }
closed="$(code "$page/api/v1/user/me/") $(code "$page/health/") $(code "$page/tiles/city.pmtiles") $(code "$all/api/v1/user/me/")"
[ "$closed" = "404 404 404 401" ] && pass "the page's own port gives no API and no map" || fail "the page's own port answers $closed"

allowed() { # allowed <origin> <path>: the origin that may read the answer
  head_of -X OPTIONS -H "Origin: $1" -H "Access-Control-Request-Method: POST" \
    -H "Access-Control-Request-Headers: content-type" "$all$2" | sed -n 's/^access-control-allow-origin: //Ip'
}
cors="$(allowed "$page" /api/v1/auth/login/) $(allowed "$page" /tiles/city.pmtiles)"
other="$(allowed https://elsewhere.example /api/v1/auth/login/)$(allowed https://elsewhere.example /tiles/city.pmtiles)"
[ "$cors" = "$page $page" ] && [ -z "$other" ] && pass "the API and the map allow the page's address and no other" \
  || fail "CORS: allowed=[$cors] other=[$other]"

# A wrong setting stops the container with a sentence, instead of a page that half works.
wrong=0
for setting in BLIP_MAP_CENTER=here BLIP_API_URL=blip.example.com "BLIP_WEB_URL=https://a.example/x';" BLIP_MAP_FILE=../city; do
  said=$(compose run --rm --no-deps -T -e "$setting" web 2>&1 </dev/null) && wrong=1
  grep -q '^blip: ' <<<"$said" || wrong=1
done
[ "$wrong" = 0 ] && pass "a wrong setting stops the page's container and says why" || fail "a wrong setting was accepted: $said"

# The app in WebKit, in both ways at the same time.
browser() { # browser <page> <api>
  WEB_URL="$1/" API_URL="$2" BLIP_CHECK_USERNAME="$owner" BLIP_CHECK_PASSWORD="$owner_pass" \
    FRONTEND_DIR="$root/frontend" node "$here/test/webkit.mjs"
}
browser "$one" "$one" > "$work/one.log" 2>&1 & first=$!
browser "$page" "$all" > "$work/two.log" 2>&1 & second=$!
for way in "one:$first" "two:$second"; do
  if wait "${way#*:}"; then pass "WebKit signs in and shows the map (${way%:*})"; else fail "WebKit journey (${way%:*})"; fi
  cat "$work/${way%:*}.log"
done

# A new API container can get a new address in the network. The page's container must find it.
# A second Redis takes the old address, so that the new one is really new.
address() { docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$(compose ps -q api)"; }
old=$(address)
compose rm --stop --force api >/dev/null 2>&1
docker run -d --rm --name "blip-$run-taker" --network "blip-${run}_default" --ip "$old" redis:8-alpine >/dev/null 2>&1 \
  || compose run -d --no-deps --name "blip-$run-taker" redis >/dev/null 2>&1
compose up -d --no-build --no-deps api >/dev/null 2>&1
if answers 60 "$all/health/" && [ "$(address)" != "$old" ]; then
  pass "an API container with a new address is found without a restart"
else
  fail "the new API container is not found (address before $old, now $(address))"
fi

# The logs: a search has its words and the middle of the map in its address.
curl -s -o /dev/null "$all/api/v1/place/search_external/?q=findme&near=12.3,45.6"
logs=$(compose logs 2>&1)
if grep -q "GET /api/v1/place/search_external/ 401" <<<"$logs" && ! grep -q -E "findme|12\.3,45\.6" <<<"$logs"; then
  pass "the logs name the path of a search, but not its words or position"
else
  fail "the logs hold a search, or no log was read"
fi

# Backup: encrypted, copied, and restored into a new database with the same rows.
backup() { compose run --rm -T --user "$(id -u)" "$@"; }
backup --entrypoint age-keygen backup > "$work/keys/identity.txt" 2>/dev/null
BLIP_AGE_RECIPIENT=$(sed -n 's/^# public key: //p' "$work/keys/identity.txt" | tr -d '\r')
export BLIP_AGE_RECIPIENT
backup backup > "$work/backup.log" 2>&1 || { cat "$work/backup.log"; die "the backup failed"; }
archive=$(find "$work/backups/daily" -name 'blip-*.tar.age' | head -1)
[ -n "$archive" ] && [ "$(wc -c < "$archive")" -ge 1024 ] && ! grep -q 'PGDMP' "$archive" \
  && pass "a backup is made, encrypted, and copied" || fail "no encrypted backup of at least 1 KiB"
backup -v "$work/keys:/keys:ro" -e AGE_IDENTITY=/keys/identity.txt \
  -e "BLIP_RESTORE_ADMIN_URL=postgres://blip:$pg_pass@db:5432/postgres" \
  backup /usr/local/bin/restore.sh "/backups/daily/$(basename "$archive")" > "$work/restore.log" 2>&1 \
  || { cat "$work/restore.log"; die "the restore failed"; }
restored=$(sed -n 's/.*New database: //p' "$work/restore.log" | tr -d '\r')
rows() { # rows <database>: the row count of every table, sorted
  compose exec -T db psql -X -A -t -U blip -d "$1" <<'SQL' | sort
select format('select %L, count(*) from %I.%I', table_name, table_schema, table_name)
from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'
\gexec
SQL
}
source_rows=$(rows blip)
if [ -n "$restored" ] && [ "$(wc -l <<<"$source_rows")" -gt 10 ] \
  && diff <(echo "$source_rows") <(rows "$restored") >/dev/null; then
  pass "the backup restores into an empty database with the same rows in every table"
else
  fail "restored rows do not match the source (restored database: ${restored:-none})"
fi

# The Kubernetes files: the example renders, and the output is valid strict Kubernetes.
kubectl kustomize "$here/k8s/overlays/example" > "$work/example.yaml"
kubectl kustomize "$here/backup" > "$work/backup.yaml"
if docker run --rm -v "$work:/w:ro" ghcr.io/yannh/kubeconform:v0.7.0-alpine \
  -strict -summary /w/example.yaml /w/backup.yaml >"$work/kubeconform.log" 2>&1; then
  pass "kubeconform -strict accepts the Kubernetes files ($(grep -o 'Valid: [0-9]*' "$work/kubeconform.log"))"
else
  cat "$work/kubeconform.log"
  fail "kubeconform rejected the Kubernetes files"
fi
# An object without a namespace goes to `default`, where it finds none of the others.
strays=$(python3 -I -c '
import re, sys
for doc in open(sys.argv[1]).read().split("\n---\n"):
    kind, name, space = (re.search(p, doc, re.M) for p in (r"^kind: (\S+)", r"^  name: (\S+)", r"^  namespace: (\S+)"))
    if kind and kind[1] != "Namespace" and not (space and space[1] == "blip"):
        print(kind[1], name[1])' "$work/example.yaml")
[ -s "$work/example.yaml" ] && [ -z "$strays" ] && pass "every Kubernetes object is in the namespace blip" \
  || fail "not in the namespace blip: ${strays:-nothing was rendered}"

echo "Checks passed: $ok. Failed: $bad."
[ "$bad" = 0 ]
