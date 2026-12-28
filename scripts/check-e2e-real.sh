#!/bin/sh
# The Place, Day, Together and Chapter journeys in Safari's engine, against the real API
# on another origin.
# Uses a database that exists only for this run. Needs `npm run build` in frontend/.
#
#   scripts/check-e2e-real.sh live   The exit test with the real AI instead. It needs the
#                                    provider and its key in the environment or in .env,
#                                    and costs about one cent.
set -eu
cd "$(dirname "$0")/.."
[ -f frontend/dist/index.html ] || { echo "Run 'npm --prefix frontend run build' first." >&2; exit 2; }

env=$(scripts/dev-env.sh)
eval "$env"
compose() {
  docker compose --project-name "$COMPOSE_PROJECT_NAME" --file docker-compose.yaml "$@"
}

# Empty, or the name of the one journey to run.
BLIP_E2E_LIVE=${1:-}
export BLIP_E2E_LIVE
starts=2026-12-28
manage=../scripts/on_sample_monday.py
# Whatever .env says: no check asks a real service, except the live one.
export BLIP_SEARCH_PROVIDER=fake
if [ "$BLIP_E2E_LIVE" = live ]; then
  # The server's own date is today, so the sample's Monday is today as well.
  starts=$(TZ=Asia/Kolkata date +%Y-%m-%d)
  manage=manage.py
  export BLIP_TEXT_PROVIDER="${BLIP_TEXT_PROVIDER:-claude}"
  # The key of the provider. Variables that are set already win over the file.
  export DJANGO_READ_DOT_ENV_FILE=1
else
  export BLIP_TEXT_PROVIDER=fake
fi

db="blip_e2e_$$"
log=$(mktemp)
server=
cleanup() {
  [ -z "$server" ] || kill "$server" 2>/dev/null || true
  compose exec -T db dropdb -U blip --force --if-exists "$db" >/dev/null 2>&1 || true
  rm -f "$log"
}
trap cleanup EXIT
trap 'exit 130' INT TERM

compose exec -T db createdb -U blip "$db"
export DATABASE_URL="${DATABASE_URL%/*}/$db"
export DJANGO_SETTINGS_MODULE=config.settings.local
export BLIP_E2E_USERNAME=player
BLIP_E2E_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
port=$(python3 -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
export BLIP_E2E_PASSWORD BLIP_E2E_API="http://127.0.0.1:$port"

cd backend
uv run --locked python manage.py migrate --verbosity 0
# place.spec needs an account with no places. The others need the sample world, each one
# for itself, because they run at the same time and change it.
export BLIP_E2E_SAMPLE_USERNAME=sample BLIP_E2E_TOGETHER_USERNAME=together
export BLIP_E2E_CHAPTER_USERNAME=chapter
BLIP_OWNER_PASSWORD=$BLIP_E2E_PASSWORD uv run --locked python manage.py create_owner "$BLIP_E2E_USERNAME"
BLIP_OWNER_PASSWORD=$BLIP_E2E_PASSWORD uv run --locked python manage.py create_owner "$BLIP_E2E_SAMPLE_USERNAME"
uv run --locked python manage.py load_sample_world "$BLIP_E2E_SAMPLE_USERNAME" --starts "$starts"
BLIP_OWNER_PASSWORD=$BLIP_E2E_PASSWORD uv run --locked python manage.py create_owner "$BLIP_E2E_TOGETHER_USERNAME"
uv run --locked python manage.py load_sample_world "$BLIP_E2E_TOGETHER_USERNAME" --starts "$starts" --new-ids
BLIP_OWNER_PASSWORD=$BLIP_E2E_PASSWORD uv run --locked python manage.py create_owner "$BLIP_E2E_CHAPTER_USERNAME"
uv run --locked python manage.py load_sample_world "$BLIP_E2E_CHAPTER_USERNAME" --starts "$starts" --new-ids --chapter
# Not `uv run`: that is a parent process, and killing it would leave the server running.
.venv/bin/python "$manage" runserver --noreload "127.0.0.1:$port" >"$log" 2>&1 &
server=$!
cd ../frontend

tries=0
until curl --silent --fail --output /dev/null "$BLIP_E2E_API/health/"; do
  tries=$((tries + 1))
  if [ "$tries" -gt 50 ] || ! kill -0 "$server" 2>/dev/null; then
    echo "The API did not start:" >&2
    cat "$log" >&2
    exit 1
  fi
  sleep 0.2
done

npx playwright test --project=real $BLIP_E2E_LIVE || { tail -40 "$log" >&2; exit 1; }
