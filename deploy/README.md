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

1. Copy `deploy/k8s/overlays/example` to `deploy/k8s/overlays/local`, and replace every example
   value in its three files: the public address of the page, the ingress class and the
   cert-manager issuer, the names on the tailnet, the providers, the age public key, the backup
   remote, the zone of the nightly job, and the registry.
   The API and the tiles get the addresses `https://blip-api.<tailnet>.ts.net` and
   `https://blip-tiles.<tailnet>.ts.net` from the Tailscale operator. They stand in
   `config.json`, in `DJANGO_ALLOWED_HOSTS` and in `BLIP_CONNECT_SRC`. HTTPS must be turned on
   for the tailnet.
2. Create the namespace's secrets (see the table above), for example:
   `kubectl -n blip create secret generic blip-postgres --from-literal=POSTGRES_PASSWORD=...`
3. Build and push the three images, with the registry name from the overlay:
   ```
   docker build -f deploy/web/Dockerfile --build-arg VERSION=1.0.0 -t registry.example.com/blip/web:1.0.0 .
   docker build -t registry.example.com/blip/api:1.0.0 backend
   docker build -f deploy/backup/Dockerfile -t registry.example.com/blip/backup:1.0.0 deploy/backup
   ```
4. Copy the map file into the tiles volume. The volume is `blip-tiles` (2 GiB), and it is
   read-only for the tile server. Copy it with a temporary pod that mounts the claim.
5. Apply: `kubectl apply -k deploy/k8s/overlays/local`.
6. Make the owner account. It asks for the password, which is never printed:
   `kubectl -n blip exec -it deploy/blip-api -- python manage.py create_owner <name>`
7. Check the first backup: `kubectl -n blip create job --from=cronjob/blip-backup first-backup`.

## Update

1. Take a backup first: `kubectl -n blip create job --from=cronjob/blip-backup before-update`.
2. Build and push the new images with a new tag. Change the tag in the local overlay.
3. `kubectl apply -k deploy/k8s/overlays/local`. The API's init container migrates the database
   before the new API starts.

## Going back one version

Migrations are not reversed when an image is rolled back. So a rollback works only when the
older API can read the newer schema. Otherwise, restore the backup taken before the update
(below) and point `DATABASE_URL` at it. Then set the old tag in the overlay and apply again.

## Restore

`deploy/backup/restore.sh` never overwrites a database. It creates a new one, restores into it, and
compares the number of rows in every table with the list stored inside the backup. It says
how to switch over only when every count matches.

The tools it needs (`age`, `pg_restore`, `psql`, `tar`) are in the backup image, so run it there:

```
docker run --rm -v "$PWD/backup.tar.age:/in/backup.tar.age:ro" \
  -v "$HOME/keys/blip-age.txt:/keys/identity.txt:ro" \
  -e AGE_IDENTITY=/keys/identity.txt -e BLIP_RESTORE_ADMIN_URL='postgres://blip:<password>@<server>:5432/postgres' \
  registry.example.com/blip/backup:1.0.0 /usr/local/bin/restore.sh /in/backup.tar.age
```

Then point `DATABASE_URL` in the secret `blip-api` at the database it names, and restart the API.
Keep the old database until the new one has been used.

## Backups

- Every night at 02:30 (in the zone the overlay sets): `pg_dump --format=custom`, the row count
  of every table, both packed in one archive, encrypted with the age public key.
- The archive is copied to `daily/`. On Sundays it is also copied to `weekly/`.
- 14 daily and 8 weekly files are kept. Older ones are deleted.
- The job fails if the encrypted file is smaller than 1 KiB, or if a step fails.

## Checks

`deploy/check.sh` builds both images, runs them with a throwaway Postgres and Redis, and prints
one PASS or FAIL line for each item of the acceptance list. It removes what it started.
