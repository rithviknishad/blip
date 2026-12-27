#!/usr/bin/env bash
# Follows "Kubernetes" of deploy/README.md on a Kubernetes that runs in one Docker container,
# with the example overlay. Prints one PASS or FAIL line for each step and removes everything
# it started. It writes its own kubeconfig and never reads yours.
#
#   deploy/check-cluster.sh
#
# k3s is only a small Kubernetes for this check. Blip needs nothing of it.
# Not covered, because it needs the real world: public names and their certificates.
set -euo pipefail

here=$(cd "$(dirname "$0")" && pwd)
root=$(cd "$here/.." && pwd)
name="blip-cluster-$$"
image=rancher/k3s:v1.34.2-k3s1
work=$(mktemp -d)
bad=0

pass() { echo "PASS $*"; }
fail() { bad=$((bad + 1)); echo "FAIL $*"; }
cleanup() {
  code=$?
  if [ "$code" != 0 ] && [ -s "$work/kubeconfig" ]; then
    kubectl -n blip get pods 2>/dev/null || true
    kubectl -n blip get events --sort-by=.lastTimestamp 2>/dev/null | tail -8 || true
  fi
  docker rm -f "$name" >/dev/null 2>&1 || true
  docker image rm -f "$name/blip-"{web,api,mcp,backup}:check >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

export KUBECONFIG="$work/kubeconfig"
port() { python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])'; }
api_port=$(port)
https_port=$(port)
blip() { kubectl -n blip "$@"; }

echo "Building the images and starting the cluster."
others="postgres:17-alpine redis:8-alpine busybox:1.37"
docker build -q -f "$root/deploy/web/Dockerfile" --build-arg VERSION=check -t "$name/blip-web:check" "$root" >/dev/null &
docker build -q -t "$name/blip-api:check" "$root/backend" >/dev/null &
docker build -q -f "$root/mcp/Dockerfile" --build-arg VERSION=check -t "$name/blip-mcp:check" "$root" >/dev/null &
docker build -q -t "$name/blip-backup:check" "$root/deploy/backup" >/dev/null &
for other in $others; do docker image inspect "$other" >/dev/null 2>&1 || docker pull -q "$other" >/dev/null & done
# The planet of this run is a small file in the cluster, so that no map comes from the internet.
mkdir "$work/planet"
cp "$root/frontend/tests/fixtures/map.pmtiles" "$work/planet/20261224.pmtiles"
echo '[{"key": "20261224.pmtiles", "version": "4.15.2"}]' > "$work/planet/builds.json"
docker run -d --privileged --name "$name" -v "$work/planet:/planet:ro" -p "127.0.0.1:$api_port:6443" -p "127.0.0.1:$https_port:443" \
  "$image" server --disable=metrics-server --tls-san=127.0.0.1 >/dev/null
wait
for _ in $(seq 60); do
  docker exec "$name" cat /etc/rancher/k3s/k3s.yaml 2>/dev/null \
    | sed "s#https://127.0.0.1:6443#https://127.0.0.1:$api_port#" > "$KUBECONFIG" || true
  kubectl wait --for=condition=Ready node --all --timeout=5s >/dev/null 2>&1 && break
  sleep 1
done
kubectl wait --for=condition=Ready node --all --timeout=60s >/dev/null
# shellcheck disable=SC2086
docker save "$name/blip-"{web,api,mcp,backup}:check $others | docker exec -i "$name" ctr images import - >/dev/null
pass "a cluster runs: $(kubectl version -o json | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["serverVersion"]["gitVersion"])')"

# The images of this run take the place of the published ones.
ours() { sed -E "s#image: [^ ]*/blip-(web|api|mcp|backup):.*#image: $name/blip-\1:check#"; }
owner_password=$(openssl rand -hex 16)
cat > "$work/secrets.env" <<ENV
POSTGRES_PASSWORD=$(openssl rand -hex 32)
DJANGO_SECRET_KEY=$(openssl rand -hex 32)
EXAMPLE_API_KEY=example
ENV

kubectl apply -f "$here/k8s/base/namespace.yaml" >/dev/null
blip create secret generic blip-secrets --from-env-file="$work/secrets.env" >/dev/null
pass "the namespace and the secret are made"
nearby() { # adds where the planet and the push service of this run are
  awk '{ print } /^  BLIP_API_URL:/ {
    print "  BLIP_PLANET_URL: http://planet:8080\n  BLIP_PLANET_BUILDS_URL: http://planet:8080/builds.json"
    print "  BLIP_PUSH_SERVICES: http://push:8090" }'
}
kubectl kustomize "$here/k8s/overlays/example" | ours | nearby | kubectl apply -f - >/dev/null
until blip get serviceaccount default >/dev/null 2>&1; do sleep 1; done
blip run planet --image=busybox:1.37 --restart=Never --expose --port=8080 --overrides='{"spec": {
  "volumes": [{"name": "planet", "hostPath": {"path": "/planet"}}],
  "containers": [{"name": "planet", "image": "busybox:1.37", "command": ["httpd", "-f", "-p", "8080", "-h", "/planet"],
    "volumeMounts": [{"name": "planet", "mountPath": "/planet"}]}]}}' >/dev/null
blip run push --image="$name/blip-api:check" --restart=Never --expose --port=8090 --command -- \
  python -I -c "$(cat "$here/test/push.py")" >/dev/null
for part in statefulset/blip-postgres deploy/blip-redis deploy/blip-api deploy/blip-web deploy/blip-mcp deploy/blip-maps deploy/blip-alerts; do
  if blip rollout status "$part" --timeout=180s >/dev/null 2>&1; then pass "$part is ready"; else fail "$part did not get ready"; fi
done

blip exec deploy/blip-api -c api -- env BLIP_OWNER_PASSWORD="$owner_password" python manage.py create_owner blip-check >/dev/null

# From outside, by name, through the ingress of the example.
outside() { curl -sk -m 5 --resolve "blip.example.com:$https_port:127.0.0.1" "https://blip.example.com:$https_port$1" "${@:2}"; }
for _ in $(seq 90); do outside /config.json 2>/dev/null | grep -q api_url && break; sleep 1; done
outside /config.json | grep -q '"api_url":""' && outside / | grep -qi '<!doctype html' \
  && pass "the page answers through the ingress" || fail "the page does not answer through the ingress"
field() { python3 -I -c 'import json, sys; print(json.load(sys.stdin).get(sys.argv[1]))' "$1" 2>/dev/null || true; }
token=$(outside /api/v1/auth/login/ -H 'Content-Type: application/json' \
  -d "{\"username\":\"blip-check\",\"password\":\"$owner_password\"}" | field access)
[ -n "$token" ] && [ "$token" != None ] && pass "the owner signs in through the ingress" || fail "the sign-in gives no session"
agent=$(outside /api/v1/user/token/ -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d '{"name":"Check","read_only":true}' | field token)
tools=$(outside /mcp -H "Authorization: Bearer $agent" -H 'Content-Type: application/json' -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/list"}')
grep -q '"get_day"' <<<"$tools" && pass "an agent with a key finds the tools at /mcp" || fail "/mcp answers ${tools:0:300}"
# The map: the world by itself, and an area when somebody asks for it.
starts() { outside "$1" -f -r 0-6 2>/dev/null || true; }
area() { outside "/api/v1/area/$1" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' "${@:2}"; }
for _ in $(seq 60); do [ "$(starts /tiles/world.pmtiles)" = PMTiles ] && break; sleep 1; done
id=$(area "" -d '{"cell":"10/728/483","name":"Checktown"}' | field id)
for _ in $(seq 60); do
  now=$(area "$id/" -X PATCH -d '{}')
  case $(field state <<<"$now") in ready | failed) break ;; esac
  sleep 1
done
file=$(field file <<<"$now")
[ "$(starts /tiles/world.pmtiles) $(starts "/tiles/$file")" = "PMTiles PMTiles" ] \
  && pass "the world and one area are cut, and answer in pieces" || { blip logs deploy/blip-maps --tail=5; fail "the area answers $now"; }
# An alert: its program reaches the database and the push service.
blip wait --for=condition=Ready pod/push --timeout=60s >/dev/null
alert() { outside "/api/v1/alert/subscription/$1" -H "Authorization: Bearer $token" -H 'Content-Type: application/json' -d "$2"; }
phone=$(alert "" '{"endpoint":"http://push:8090/checkaddress","keys":{"p256dh":"BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4","auth":"BTBZMqHH6r4Tts7J_aSIgg"}}' | field id)
alert "$phone/test/" '{}'
for _ in $(seq 30); do blip logs deploy/blip-alerts | grep -q "1 sent" && break; sleep 1; done
blip logs deploy/blip-alerts | grep -q "1 sent" && ! blip logs deploy/blip-alerts | grep -E "checkaddress|push:8090" \
  && pass "an alert is sent, and the log does not say where to" || { blip logs deploy/blip-alerts --tail=5; fail "no alert was sent"; }
[ "$(blip exec deploy/blip-api -c api -- printenv EXAMPLE_API_KEY)" = example ] \
  && pass "a provider's key in the secret reaches the API" || fail "the API does not see the keys of its secret"

# Only the API and the backup reach the database.
# The stranger reaches the page, or its silence about the database would prove nothing.
blip run stranger --image=busybox:1.37 --restart=Never --command -- sleep 600 >/dev/null
blip wait --for=condition=Ready pod/stranger --timeout=60s >/dev/null
sleep 5
reaches() { blip exec stranger -- nc -z -w 4 "$1" "$2" >/dev/null 2>&1; }
has() { blip exec stranger -- wget -q -O /dev/null "http://blip-web$1" >/dev/null 2>&1; }
if ! reaches blip-web 80 || ! reaches blip-web 8081; then
  fail "the pod of this test reaches nothing at all"
elif reaches blip-postgres 5432 || reaches blip-redis 6379; then
  fail "a stranger in the namespace reaches the database or the cache"
else
  pass "a stranger in the namespace reaches the page, but not the database or the cache"
fi
if has "/tiles/$file" && has :8081/index.html && ! has :8081/tiles/world.pmtiles && ! has ":8081/tiles/$file"; then
  pass "the page's own port gives no map"
else
  fail "the page's own port gives a map, or the other one gives none"
fi

# The nightly backup. The remote of this check is a folder on the cluster's own disk.
docker run --rm --entrypoint age-keygen "$name/blip-backup:check" > "$work/identity.txt" 2>/dev/null
printf '[remote]\ntype = alias\nremote = /tmp/remote\n' > "$work/rclone.conf"
blip create secret generic blip-backup --from-file="$work/rclone.conf" >/dev/null
kubectl kustomize "$here/backup" | ours \
  | sed "s/age1-replace-with-your-public-key/$(sed -n 's/^# public key: //p' "$work/identity.txt")/" | kubectl apply -f - >/dev/null
blip create job --from=cronjob/blip-backup first-backup >/dev/null
if blip wait --for=condition=complete job/first-backup --timeout=120s >/dev/null 2>&1; then
  pass "the first backup: $(blip logs job/first-backup | tail -1 | cut -d, -f2- | sed 's/^ //')"
else
  blip logs job/first-backup --tail=5 2>/dev/null || true
  fail "the first backup did not finish"
fi

# Restore: the last commands of the guide, that give the new database the name of the old one.
# The backup's own pod is gone with its folder, so the copy comes from the running database.
blip scale deploy/blip-api deploy/blip-maps deploy/blip-alerts --replicas=0 >/dev/null
blip wait --for=delete pod -l 'app in (blip-api, blip-maps, blip-alerts)' --timeout=90s >/dev/null 2>&1 || true
blip exec blip-postgres-0 -- psql -q -U blip -d postgres -c 'CREATE DATABASE blip_restore_try TEMPLATE blip'
blip exec blip-postgres-0 -- psql -q -U blip -d postgres \
  -c 'ALTER DATABASE blip RENAME TO blip_old' -c 'ALTER DATABASE blip_restore_try RENAME TO blip'
blip scale deploy/blip-api deploy/blip-maps deploy/blip-alerts --replicas=1 >/dev/null
if blip rollout status deploy/blip-api --timeout=180s >/dev/null 2>&1 \
  && [ "$(blip exec blip-postgres-0 -- psql -U blip -d blip -Atc 'select count(*) from users_user' 2>/dev/null)" = 1 ]; then
  pass "after the switch the API runs on the restored database, and no setting changed"
else
  fail "the API does not run on the restored database"
fi

echo "Failed: $bad."
[ "$bad" = 0 ]
