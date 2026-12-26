#!/bin/sh
# Both routes on a real server (gunicorn, as in production) with the real service. Costs
# about 2 cents. Needs ELEVENLABS_API_KEY in the environment, and never prints it.
set -eu
cd "$(dirname "$0")/../../../../backend"
eval "$(../scripts/dev-env.sh 2>/dev/null)"
export DJANGO_SETTINGS_MODULE=config.settings.local BLIP_VOICE=yqCNEx5ghicmJyXUOqTz
export BLIP_STT_PROVIDER=elevenlabs BLIP_TTS_PROVIDER=elevenlabs
BLIP_OWNER_PASSWORD=$(python3 -c 'import secrets; print(secrets.token_urlsafe(24))')
export BLIP_OWNER_PASSWORD
folder=$(mktemp -d)
name=live$$
uv run --locked python manage.py migrate --verbosity 0
uv run --locked python manage.py create_owner "$name" >/dev/null
uv run --locked python manage.py load_sample_world "$name" --starts "$(date +%Y-%m-%d)" >/dev/null
uv run --locked gunicorn config.wsgi --bind 127.0.0.1:8765 --worker-tmp-dir "$folder" >"$folder/log" 2>&1 &
server=$!
trap 'kill $server; rm -rf "$folder"' EXIT
api=http://127.0.0.1:8765/api/v1
until curl -sf http://127.0.0.1:8765/health/ >/dev/null; do sleep 0.2; done
token=$(printf '{"username":"%s","password":"%s"}' "$name" "$BLIP_OWNER_PASSWORD" |
  curl -s "$api/auth/login/" -H 'Content-Type: application/json' -d @- | python3 -c 'import json,sys; print(json.load(sys.stdin)["access"])')
ask() { curl -s -H "Authorization: Bearer $token" -H 'Content-Type: application/json' "$@"; }

ask -X POST "$api/voice/session/" -D "$folder/h1" -o "$folder/session"
python3 - "$folder/session" <<'P'
import json, sys
session = json.load(open(sys.argv[1]))
session["token"] = f"({len(session['token'])} characters)"
print("voice/session/", json.dumps(session))
P
for _ in 1 2 3; do
  ask "$api/voice/speak/" -d '{"text":"Ferry at 6:40 AM, then the stall unlocks."}' -D "$folder/h2" -o "$folder/sound" \
    -w 'voice/speak/ %{http_code} %{content_type}, first sound after %{time_starttransfer} s, all %{size_download} bytes after %{time_total} s\n'
done
grep -i '^cache-control\|^transfer-encoding' "$folder/h2" | tr -d '\r'
file -b "$folder/sound"
echo "401 characters: $(ask "$api/voice/speak/" -d "{\"text\":\"$(printf 'a%.0s' $(seq 401))\"}")"
echo "ai/status/ $(ask "$api/ai/status/")"
echo "The key is in $(cat "$folder"/* | grep -cF "$ELEVENLABS_API_KEY" || true) lines of the server's log, the headers and the answers"
echo "The last lines of the log:"
grep voice "$folder/log" | tail -2
