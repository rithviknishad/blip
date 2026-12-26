#!/usr/bin/env bash
# Puts a map file into the volume of the tile server, through a pod that lives only for
# that. Run it after `kubectl apply`, and again for a newer map.
#
#   deploy/copy-map.sh <file.pmtiles>
#
# It uses the current context of kubectl.
set -euo pipefail

file=${1:?usage: deploy/copy-map.sh <file.pmtiles>}
test -s "$file" || { echo "copy-map: $file is missing or empty" >&2; exit 1; }
pod=blip-copy-map
kube=(kubectl -n blip)

cleanup() { "${kube[@]}" delete pod "$pod" --ignore-not-found --wait=false >/dev/null; }
trap cleanup EXIT

# The volume can be mounted on one node only, so the pod goes where the tile server is.
"${kube[@]}" apply -f - >/dev/null <<YAML
apiVersion: v1
kind: Pod
metadata:
  name: $pod
spec:
  restartPolicy: Never
  affinity:
    podAffinity:
      requiredDuringSchedulingIgnoredDuringExecution:
        - labelSelector: { matchLabels: { app: blip-tiles } }
          topologyKey: kubernetes.io/hostname
  securityContext:
    runAsNonRoot: true
    runAsUser: 101
    fsGroup: 101
    seccompProfile: { type: RuntimeDefault }
  containers:
    - name: copy
      image: busybox:1.37
      command: ["sleep", "3600"]
      securityContext:
        allowPrivilegeEscalation: false
        readOnlyRootFilesystem: true
        capabilities: { drop: ["ALL"] }
      volumeMounts:
        - { name: tiles, mountPath: /srv/tiles }
  volumes:
    - name: tiles
      persistentVolumeClaim: { claimName: blip-tiles }
YAML
"${kube[@]}" wait --for=condition=Ready "pod/$pod" --timeout=180s >/dev/null
# First beside the old file, then in its place, so nobody reads half a map.
"${kube[@]}" cp "$file" "$pod:/srv/tiles/city.pmtiles.new"
"${kube[@]}" exec "$pod" -- mv /srv/tiles/city.pmtiles.new /srv/tiles/city.pmtiles
echo "copy-map: $(wc -c < "$file" | tr -d ' ') bytes are at /city.pmtiles"
