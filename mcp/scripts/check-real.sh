#!/bin/sh
# One agent against the real API: real.mjs, or another script that is named, with the
# bundle that is shipped. The API runs with the settings of production and a database that
# exists only for this run.
#
#   BLIP_MCP_IMAGE=blip-mcp:dev mcp/scripts/check-real.sh    the same, with the image
set -eu
cd "$(dirname "$0")/../.."
[ -f mcp/dist/server.mjs ] || { echo "Run 'npm --prefix mcp run build' first." >&2; exit 2; }

env=$(scripts/dev-env.sh)
eval "$env"
compose() {
  docker compose --project-name "$COMPOSE_PROJECT_NAME" --file docker-compose.yaml "$@"
}
free_port() {
  python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'
}

db="blip_mcp_$$"
logs=$(mktemp -d)
api=
mcp=
cleanup() {
  for pid in $api $mcp; do kill "$pid" 2>/dev/null || true; done
  for pid in $api $mcp; do wait "$pid" 2>/dev/null || true; done
  compose exec -T db dropdb -U blip --force --if-exists "$db" >/dev/null 2>&1 || true
  rm -rf "$logs"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

compose exec -T db createdb -U blip "$db"
api_port=$(free_port)
mcp_port=$(free_port)
export DATABASE_URL="${DATABASE_URL%/*}/$db"
export BLIP_USERNAME=sample
BLIP_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export BLIP_PASSWORD BLIP_API="http://127.0.0.1:$api_port" BLIP_MCP="http://127.0.0.1:$mcp_port"

cd backend
export DJANGO_SETTINGS_MODULE=config.settings.local
uv run --locked python manage.py migrate --verbosity 0
BLIP_OWNER_PASSWORD=$BLIP_PASSWORD uv run --locked python manage.py create_owner "$BLIP_USERNAME"
uv run --locked python manage.py load_sample_world "$BLIP_USERNAME" \
  --starts "$(TZ=Asia/Kolkata date +%Y-%m-%d)"

# As in a deployment: only the name blip-api gets in. No check asks a real service.
DJANGO_SETTINGS_MODULE=config.settings.production DJANGO_ALLOWED_HOSTS=blip-api \
  DJANGO_SECRET_KEY=$BLIP_PASSWORD$BLIP_PASSWORD \
  BLIP_SEARCH_PROVIDER=fake BLIP_TEXT_PROVIDER=off BLIP_LOGIN_RATE=100/min \
  .venv/bin/gunicorn config.wsgi --config /dev/null --bind "127.0.0.1:$api_port" \
  --worker-class gthread --threads 8 >"$logs/api" 2>&1 &
api=$!
cd ..
if [ -n "${BLIP_MCP_IMAGE:-}" ]; then
  docker run --rm --init --read-only --cap-drop ALL --publish "127.0.0.1:$mcp_port:3000" \
    --add-host host.docker.internal:host-gateway \
    --env "BLIP_API_URL=http://host.docker.internal:$api_port" \
    "$BLIP_MCP_IMAGE" >"$logs/mcp" 2>&1 &
else
  BLIP_API_URL=$BLIP_API PORT=$mcp_port node mcp/dist/server.mjs >"$logs/mcp" 2>&1 &
fi
mcp=$!

tries=0
until curl --silent --fail --output /dev/null "$BLIP_API/health/" &&
  curl --silent --fail --output /dev/null "$BLIP_MCP/health"; do
  tries=$((tries + 1))
  if [ "$tries" -gt 50 ] || ! kill -0 "$api" 2>/dev/null || ! kill -0 "$mcp" 2>/dev/null; then
    echo "The servers did not start:" >&2
    cat "$logs/api" "$logs/mcp" >&2
    exit 1
  fi
  sleep 0.2
done

node "mcp/scripts/${1:-real.mjs}" || { tail -40 "$logs/api" "$logs/mcp" >&2; exit 1; }

# What the agent changed is what the phone will tell.
if [ "${1:-real.mjs}" = real.mjs ]; then
  planned=$(compose exec -T db psql -X -A -t -U blip -d "$db" -c "select a.kind, right(a.about, 5)
    from alerts_alert a join world_mission m on m.id = a.mission_id where m.title = 'Call the boatyard'")
  [ "$planned" = "starts|13:00" ] || { echo "The plan of alerts has: $planned" >&2; exit 1; }
  echo "OK  the plan of alerts has the mission of the agent, at its new time"
fi

# Neither server may write down a key.
if grep -E 'blip_[a-z]{8}' "$logs/api" "$logs/mcp"; then
  echo "A key is in a log." >&2
  exit 1
fi
echo "OK  no key in the logs of the API and of the MCP server"
