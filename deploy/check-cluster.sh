#!/usr/bin/env bash
# Follows "First install" and "Restore" of deploy/README.md on a Kubernetes that runs in one
# Docker container, with the example overlay. Prints one PASS or FAIL line for each step and
# removes everything it started. It writes its own kubeconfig and never reads yours.
#
#   deploy/check-cluster.sh
#
# Not covered, because they need the real world: the ingresses, certificates, the tailnet.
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
  docker image rm -f registry.example.com/blip/{web,api,backup}:1.0.0 >/dev/null 2>&1 || true
  rm -rf "$work"
}
trap cleanup EXIT

export KUBECONFIG="$work/kubeconfig"
port=$(python3 -I -c 'import socket; s = socket.socket(); s.bind(("127.0.0.1", 0)); print(s.getsockname()[1])')
blip() { kubectl -n blip "$@"; }

echo "Building the images and starting the cluster."
docker build -q -f "$root/deploy/web/Dockerfile" --build-arg VERSION=1.0.0 -t registry.example.com/blip/web:1.0.0 "$root" >/dev/null &
docker build -q -t registry.example.com/blip/api:1.0.0 "$root/backend" >/dev/null &
docker build -q -t registry.example.com/blip/backup:1.0.0 "$root/deploy/backup" >/dev/null &
docker run -d --privileged --name "$name" -p "127.0.0.1:$port:6443" "$image" server \
  --disable=traefik,metrics-server,servicelb --tls-san=127.0.0.1 >/dev/null
wait
for _ in $(seq 60); do
  docker exec "$name" cat /etc/rancher/k3s/k3s.yaml 2>/dev/null \
    | sed "s#https://127.0.0.1:6443#https://127.0.0.1:$port#" > "$KUBECONFIG" || true
  kubectl wait --for=condition=Ready node --all --timeout=5s >/dev/null 2>&1 && break
  sleep 2
done
kubectl wait --for=condition=Ready node --all --timeout=60s >/dev/null
docker save registry.example.com/blip/{web,api,backup}:1.0.0 | docker exec -i "$name" ctr images import - >/dev/null
pass "a cluster runs: $(kubectl version -o json | python3 -I -c 'import json,sys; print(json.load(sys.stdin)["serverVersion"]["gitVersion"])')"

password=$(openssl rand -hex 16)
owner_password=$(openssl rand -hex 16)
docker run --rm --entrypoint age-keygen registry.example.com/blip/backup:1.0.0 > "$work/identity.txt" 2>/dev/null
recipient=$(sed -n 's/^# public key: //p' "$work/identity.txt")
# The backup remote of this check is a folder on the cluster's own disk.
printf '[remote]\ntype = alias\nremote = /tmp/remote\n' > "$work/rclone.conf"

# Steps 3 and 4: the namespace, then the secrets.
kubectl apply -f "$root/deploy/k8s/base/namespace.yaml" >/dev/null
blip create secret generic blip-postgres --from-literal=POSTGRES_PASSWORD="$password" >/dev/null
blip create secret generic blip-api --from-literal=DJANGO_SECRET_KEY="$(openssl rand -hex 32)" \
  --from-literal=DATABASE_URL="postgres://blip:$password@blip-postgres:5432/blip" \
  --from-literal=EXAMPLE_API_KEY=example >/dev/null
blip create secret generic blip-backup --from-file="$work/rclone.conf" >/dev/null
pass "the namespace and its secrets are made"

# Step 5. The example's age key is not a key, so the one made above takes its place.
kubectl kustomize "$root/deploy/k8s/overlays/example" \
  | sed "s/age1-replace-with-the-public-key/$recipient/" > "$work/all.yaml"
kubectl apply -f "$work/all.yaml" >/dev/null
for part in statefulset/blip-postgres deploy/blip-redis deploy/blip-api deploy/blip-web; do
  if blip rollout status "$part" --timeout=240s >/dev/null 2>&1; then
    pass "$part is ready"
  else
    fail "$part did not get ready"
  fi
done

# Step 6.
blip wait --for=jsonpath='{.status.phase}'=Running pod -l app=blip-tiles --timeout=120s >/dev/null
"$here/copy-map.sh" "$root/frontend/tests/fixtures/map.pmtiles" >/dev/null
if blip rollout status deploy/blip-tiles --timeout=120s >/dev/null 2>&1; then
  pass "the map is copied, and the tile server is ready"
else
  fail "the tile server did not get ready"
fi

# Step 7, and a sign-in over the API's own service.
blip exec deploy/blip-api -c api -- env BLIP_OWNER_PASSWORD="$owner_password" python manage.py create_owner blip-check >/dev/null
inside() { blip exec deploy/blip-api -c api -- python -c "$1"; }
signed=$(inside "
import json, urllib.request
body = json.dumps({'username': 'blip-check', 'password': '$owner_password'}).encode()
call = urllib.request.Request('http://blip-api:8000/api/v1/auth/login/', body, {'Content-Type': 'application/json', 'Host': 'blip-api.example.ts.net'})
print(urllib.request.urlopen(call, timeout=10).status)" 2>/dev/null || true)
[ "$signed" = 200 ] && pass "the owner signs in" || fail "the sign-in answered [$signed]"
[ "$(inside 'import os; print(os.environ.get("EXAMPLE_API_KEY"))')" = example ] \
  && pass "a provider's key in the secret reaches the API" || fail "the API does not see the keys of its secret"
answers=$(inside "
import urllib.request as u
print(u.urlopen('http://blip-web/config.json', timeout=10).status, u.urlopen(u.Request('http://blip-tiles/city.pmtiles', headers={'Range': 'bytes=0-6'}), timeout=10).read().decode())" 2>/dev/null || true)
[ "$answers" = "200 PMTiles" ] && pass "the page and the map answer" || fail "the page and the map answered [$answers]"

# Only the API and the backup reach the database.
# The stranger reaches the page, or its silence about the database would prove nothing.
blip run stranger --image=busybox:1.37 --restart=Never --command -- sleep 600 >/dev/null
blip wait --for=condition=Ready pod/stranger --timeout=60s >/dev/null
sleep 5
reaches() { blip exec stranger -- nc -z -w 4 "$1" "$2" >/dev/null 2>&1; }
if ! reaches blip-web 80; then
  fail "the pod of this test reaches nothing at all"
elif reaches blip-postgres 5432 || reaches blip-redis 6379; then
  fail "a stranger in the namespace reaches the database or the cache"
else
  pass "a stranger in the namespace reaches the page, but not the database or the cache"
fi

# Step 8.
blip create job --from=cronjob/blip-backup first-backup >/dev/null
if blip wait --for=condition=complete job/first-backup --timeout=180s >/dev/null 2>&1; then
  pass "the first backup: $(blip logs job/first-backup | tail -1 | cut -d, -f2- | sed 's/^ //')"
else
  blip logs job/first-backup --tail=5 2>/dev/null || true
  fail "the first backup did not finish"
fi

# Restore: the last commands of the guide, that give the new database the name of the old one.
# The backup's own pod is gone with its folder, so the copy comes from the running database.
blip scale deploy/blip-api --replicas=0 >/dev/null
blip wait --for=delete pod -l app=blip-api --timeout=90s >/dev/null 2>&1 || true
blip exec blip-postgres-0 -- psql -q -U blip -d postgres -c 'CREATE DATABASE blip_restore_try TEMPLATE blip'
blip exec blip-postgres-0 -- psql -q -U blip -d postgres \
  -c 'ALTER DATABASE blip RENAME TO blip_old' -c 'ALTER DATABASE blip_restore_try RENAME TO blip'
blip scale deploy/blip-api --replicas=1 >/dev/null
if blip rollout status deploy/blip-api --timeout=180s >/dev/null 2>&1 \
  && [ "$(blip exec blip-postgres-0 -- psql -U blip -d blip -Atc 'select count(*) from users_user' 2>/dev/null)" = 1 ]; then
  pass "after the switch the API runs on the restored database, and no setting changed"
else
  fail "the API does not run on the restored database"
fi

echo "Failed: $bad."
[ "$bad" = 0 ]
