# Deploying Blip

One command puts the page on the cluster, with the API and the map on the private network.
Nothing here names a real host, address, cluster or person. Names end in `example.com`, and
the real settings live in `deploy/k8s/overlays/local/`, which git ignores.

## What runs where

| Part | Image or file | Reachable from | Notes |
|---|---|---|---|
| `blip-web` (2 replicas) | `deploy/web/Dockerfile`: the built page, served by nginx | the public internet, HTTPS by cert-manager | Serves `/config.json` from the ConfigMap |
| `blip-api` (1 replica) | `backend/Dockerfile`: gunicorn on port 8000 | the private network only (Tailscale) | An init container runs `migrate` first |
| `blip-tiles` | nginx, with the `.pmtiles` file on a volume | the private network only (Tailscale) | CORS for the page's origin only |
| `blip-postgres` | `postgres:17-alpine`, 5 GiB volume | the API and the backup job only | NetworkPolicy |
| `blip-redis` | `redis:8-alpine`, no volume | the API only | Nothing is saved to disk |
| `blip-backup` | `deploy/backup/Dockerfile`, a CronJob at 02:30 | nothing; it writes to the remote | Encrypted with age, copied with rclone |

The page holds no data and no secret. It signs in to the API on another origin, with a
token that lasts 15 minutes and a refresh token for 90 days (ADR 0014, ADR 0015).

## Settings

Set the first ones where the cluster reads them, never in a file that git sees.

Secrets (created by hand with `kubectl`, never written to a file in the repo):

| Secret | Keys | Used by |
|---|---|---|
| `blip-api` | `DJANGO_SECRET_KEY` (at least 50 random characters), `DATABASE_URL` (`postgres://blip:<password>@blip-postgres:5432/blip`), and the key of each AI provider under the name its adapter reads (see `backend/blip/ai/providers/`) | the API and its migration. Every key in it becomes an environment variable |
| `blip-postgres` | `POSTGRES_PASSWORD` | the database, and the backup's `pg_dump` |
| `blip-backup` | `rclone.conf` (the remote's settings, with a `[remote]` section) | the backup job |

ConfigMaps (in the base and the overlay):

| ConfigMap | Key | Meaning |
|---|---|---|
| `blip-api-config` | `DJANGO_SETTINGS_MODULE` | `config.settings.production` |
| | `DJANGO_ALLOWED_HOSTS` | the API's host name on the private network, such as `blip-api.example.ts.net` |
| | `BLIP_WEB_ORIGINS` | the page's origin, with scheme, such as `https://map.example.com` |
| | `REDIS_URL` | `redis://blip-redis:6379` |
| | `WEB_CONCURRENCY` | gunicorn workers, `1` |
| | `BLIP_TEXT_PROVIDER`, `BLIP_STT_PROVIDER`, `BLIP_TTS_PROVIDER` | the AI adapters. `off` in the base, so the app says that the AI is off. The names are in each `providers/__init__.py` |
| | `BLIP_SEARCH_PROVIDER` | the place search, `osm` |
| | `BLIP_MONTHLY_LIMIT` | US dollars a month for all AI together |
| `blip-web-config` | `config.json` | `api_url` (the API's origin), `tiles_url` (the `.pmtiles` address), `map_center`, `map_zoom` |
| `blip-web-settings` | `BLIP_CONNECT_SRC` | origins the page may connect to: the API, the tiles, and the speech service |
| `blip-tiles-settings` | `BLIP_WEB_ORIGIN` | the page's origin, for the tiles' CORS |
| `blip-backup-config` | `BLIP_AGE_RECIPIENT` | the public age key that encrypts the backups. The private key stays off the cluster |
| | `BLIP_BACKUP_REMOTE` | the rclone remote and path, such as `remote:blip-backups` |
| | `PGHOST`, `PGPORT`, `PGUSER`, `PGDATABASE` | the database the backup reads |

The CronJob's `timeZone` is `UTC` in the base. The local overlay sets the user's zone.
The page's build takes one argument: `--build-arg VERSION=<version>`, which the settings show.

The restore script reads two variables from the shell, never from the cluster:
`AGE_IDENTITY` (the private age key file) and `BLIP_RESTORE_ADMIN_URL` (a connection to the
server, to the database `postgres`, with the right to create databases).

## First install

Each step asks for a yes from the user: the public address, the images, and the cluster.
`deploy/check-cluster.sh` goes through steps 3 to 8 on a throwaway Kubernetes in Docker.

The cluster needs: an ingress controller and cert-manager with an issuer for the page, the
Tailscale operator for the API and the map, a default storage class, a DNS entry for the page,
and HTTPS turned on for the tailnet.

1. Copy `deploy/k8s/overlays/example` to `deploy/k8s/overlays/local`, and replace every example
   value in its three files: the public address of the page, the ingress class and the
   cert-manager issuer, the names on the tailnet, the providers, the age public key, the backup
   remote, the zone of the nightly job, and the registry (`newName` and `newTag`).
   The API and the tiles get the addresses `https://blip-api.<tailnet>.ts.net` and
   `https://blip-tiles.<tailnet>.ts.net` from the Tailscale operator. They stand in
   `config.json`, in `DJANGO_ALLOWED_HOSTS` and in `BLIP_CONNECT_SRC`.
   **Everybody can read `config.json`.** Take the middle of a city for `map_center`, never a
   home. The name of the tailnet is in it too. That name opens nothing, but it is not a secret
   any more.
2. Build the three images for the processor of the cluster, and push them:
   ```
   docker buildx build --platform linux/amd64 --push -f deploy/web/Dockerfile --build-arg VERSION=1.0.0 -t registry.example.com/blip/web:1.0.0 .
   docker buildx build --platform linux/amd64 --push -t registry.example.com/blip/api:1.0.0 backend
   docker buildx build --platform linux/amd64 --push -f deploy/backup/Dockerfile -t registry.example.com/blip/backup:1.0.0 deploy/backup
   ```
   For a private registry, make a pull secret in the namespace and add it to the default
   service account. Some registries keep a new image private until you change that by hand.
3. Make the namespace, because the secrets go into it:
   `kubectl apply -f deploy/k8s/base/namespace.yaml`
4. Make the three secrets of the table above. The password is the same in the first two:
   ```
   kubectl -n blip create secret generic blip-postgres --from-literal=POSTGRES_PASSWORD=...
   kubectl -n blip create secret generic blip-api --from-literal=DJANGO_SECRET_KEY=... \
     --from-literal=DATABASE_URL='postgres://blip:...@blip-postgres:5432/blip' --from-literal=<PROVIDER>_API_KEY=...
   kubectl -n blip create secret generic blip-backup --from-file=rclone.conf
   ```
5. `kubectl apply -k deploy/k8s/overlays/local`. The tile server is not ready before step 6.
6. Copy the map: `deploy/copy-map.sh <file.pmtiles>`
7. Make the owner account. It asks for the password, which is never printed:
   `kubectl -n blip exec -it deploy/blip-api -- python manage.py create_owner <name>`
8. Make the first backup, and wait for it:
   ```
   kubectl -n blip create job --from=cronjob/blip-backup first-backup
   kubectl -n blip wait --for=condition=complete job/first-backup --timeout=5m
   ```

### A cluster without cert-manager or the Tailscale operator

The base needs neither. It only needs one public HTTPS origin for the page, and a private one
for the API and the map. The local overlay can reach that in other ways:

- **The page through a tunnel.** The tunnel ends HTTPS and sends plain HTTP to the ingress
  controller. Leave `tls` and the issuer out of the page's ingress.
- **The API and the map through `tailscale serve` on the host.** Leave both ingresses out, so
  that the ingress controller never answers for them. Give the services `blip-api` and
  `blip-tiles` a fixed `clusterIP`, and point the host at the two addresses. One origin is
  enough: with the map under `/tiles`, `tiles_url` ends in `/tiles/city.pmtiles`.

Two more settings that belong in the local overlay:

- **The storage class of the database**, if the default one deletes the data with the
  namespace. Set it before the first install. It cannot be changed afterwards.
- **`suspend: true` on the CronJob**, as long as there is no place for the backups. Then the
  database is the only copy.

## Update

1. Take a backup first, and wait for it:
   ```
   job=before-update-$(date +%Y%m%d-%H%M)
   kubectl -n blip create job --from=cronjob/blip-backup $job
   kubectl -n blip wait --for=condition=complete job/$job --timeout=5m
   ```
2. Build and push the new images with a new tag. Change the tag in the local overlay.
3. `kubectl apply -k deploy/k8s/overlays/local`. The API's init container migrates the database
   before the new API starts.

## Going back one version

Migrations are not reversed when an image is rolled back. So a rollback works only when the
older API can read the newer schema. Otherwise, restore the backup taken before the update
(below). Then set the old tag in the overlay and apply again.

## Restore

`deploy/backup/restore.sh` never overwrites a database. It creates a new one, restores into it,
and compares the number of rows in every table with the list stored inside the backup.

The private key stays on your computer, so the restore runs there, in the backup image. It
reaches the database through `kubectl`:

```
rclone copy remote:blip-backups/daily/<file>.tar.age .
kubectl -n blip port-forward statefulset/blip-postgres 15432:5432 &
docker run --rm --user "$(id -u)" --add-host=host.docker.internal:host-gateway \
  -v "$PWD/<file>.tar.age:/in/backup.tar.age:ro" -v "$HOME/keys/blip-age.txt:/keys/identity.txt:ro" \
  -e AGE_IDENTITY=/keys/identity.txt \
  -e BLIP_RESTORE_ADMIN_URL='postgres://blip:<password>@host.docker.internal:15432/postgres' \
  registry.example.com/blip/backup:1.0.0 /usr/local/bin/restore.sh /in/backup.tar.age
```

It ends with the name of the new database. Give it the name of the old one, so that the API
and the nightly backup both find it and no setting changes:

```
kubectl -n blip scale deploy/blip-api --replicas=0
kubectl -n blip exec blip-postgres-0 -- psql -U blip -d postgres \
  -c 'ALTER DATABASE blip RENAME TO blip_old' -c 'ALTER DATABASE <new name> RENAME TO blip'
kubectl -n blip scale deploy/blip-api --replicas=1
```

Keep `blip_old` until the new one has been used.

## Backups

- Every night at 02:30 (in the zone the overlay sets): `pg_dump --format=custom`, the row count
  of every table, both packed in one archive, encrypted with the age public key.
- The archive is copied to `daily/`. On Sundays it is also copied to `weekly/`.
- 14 daily and 8 weekly files are kept. Older ones are deleted.
- The job fails if the dump is smaller than 1 KiB or lists no table, or if a step fails.

## Checks

`deploy/check.sh` builds both images, runs them with a throwaway Postgres and Redis, and prints
one PASS or FAIL line for each item of the acceptance list. It removes what it started.

`deploy/check-cluster.sh` starts a Kubernetes in one Docker container, follows this guide on it,
and removes it again. It has its own kubeconfig and never looks at yours.
