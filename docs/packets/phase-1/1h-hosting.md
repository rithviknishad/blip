# 1H Hosting
Phase 1, wave 2, depends on: nothing. Deploying needs the user's yes and access to the cluster
Goal: one command puts Blip on the cluster, the page is public, the API is private, and the data survives the loss of the cluster.

## Serves
None, supporting work.

## Read first
1. `docs/adr/0015-hosting-split.md` and `docs/adr/0014-jwt-login.md`
2. `backend/Dockerfile` and `backend/.env.example`
3. `backend/config/settings/production.py`
4. `frontend/src/config.ts` and `frontend/public/config.example.json`
5. `frontend/scripts/tiles.mjs`
6. `scripts/check_repo.py`
7. `frontend/index.html`

## You own
`deploy/`

## Build
1. `deploy/README.md`: what runs where, every setting, first install, update, restore, and how to go back one version. Example hostnames end in `example.com`. No real hostname, IP, tailnet name, cluster name or user name is in any file.
2. `deploy/web/Dockerfile`, built from the root of the repo: stage 1 runs `npm ci` and `npm run build` in `frontend/` with the design and contract files it needs; the build argument `VERSION` becomes `VITE_VERSION`, which the settings show; stage 2 is `nginxinc/nginx-unprivileged:1.29-alpine` with `dist/`.
3. `deploy/web/default.conf.template`:
   - Unknown paths give `/index.html`. `/assets/` is cached for a year (`immutable`). `/index.html`, `/service-worker.js` and `/config.json` get `no-store`.
   - Headers on every answer: `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, `Permissions-Policy: geolocation=(self), microphone=(self), camera=()`, and this `Content-Security-Policy`: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self' ${BLIP_CONNECT_SRC}; media-src 'self' blob:; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`.
   - `BLIP_CONNECT_SRC` holds the origins of the API, the tiles, and the speech service, and is filled in at start.
4. `deploy/k8s/base/`, for Kustomize, namespace `blip`:
   - `web`: Deployment (2 replicas), Service. `config.json` comes from a ConfigMap.
   - `api`: Deployment (1 replica, port 8000, readiness and liveness on `/health/`), an init container that runs `python manage.py migrate --noinput`, a Service.
   - `tiles`: the same nginx image, serving a volume with the `.pmtiles` file, with `Accept-Ranges` and CORS for the origin of the page only.
   - `postgres`: StatefulSet, `postgres:17-alpine`, with the same two logging arguments as `docker-compose.yaml`, 5 GiB. `redis`: Deployment, `redis:8-alpine`, no volume.
   - Every container: `runAsNonRoot`, no privilege escalation, all capabilities dropped, a read-only root with an `emptyDir` for `/tmp`, requests and limits.
   - A NetworkPolicy: only `api` reaches `postgres` and `redis`.
   - Secrets are named (`blip-api`, `blip-postgres`, `blip-backup`) and described in the README, never in a file.
5. `deploy/k8s/overlays/example/`: the public Ingress for `web` with a certificate from cert-manager, and for `api` and `tiles` an Ingress with `ingressClassName: tailscale`. `deploy/k8s/overlays/local/` is in `deploy/.gitignore`: the real one lives there.
6. `deploy/backup/`: a CronJob at 02:30 in the user's timezone. `pg_dump --format=custom`, encrypted with `age` for a public key from the ConfigMap, copied with `rclone` to a target from the secret. It keeps 14 daily and 8 weekly files. The job fails if the file is smaller than 1 KiB.
7. `deploy/restore.sh <file>`: decrypts, restores into a new database, compares the number of rows in every table with the file's own list, and only then says how to switch over. It never overwrites a running database.
8. `deploy/check.sh`: builds both images, runs them with a throwaway Postgres and Redis, and tests everything below on this machine. It removes what it started, also after a failure.

## Acceptance
`deploy/check.sh` proves each of these, and prints one line for each:
- [ ] Both images build, run as a user that is not root, and hold no `.env`, no tests and no `docs/`
- [ ] The page starts in WebKit with the security policy in place, signs in to the API on another origin, and shows the map from the tile server on a third origin, with no error in the console
- [ ] `/config.json` and `/service-worker.js` are not cached, a file in `/assets/` is
- [ ] The API allows the page's origin, and answers another origin without CORS headers
- [ ] A backup is made, encrypted, and restored into an empty database with the same rows
- [ ] `kubectl kustomize deploy/k8s/overlays/example` works, and `kubeconform -strict` accepts its output (run it from its container image)

Then, only with the user, and not part of finishing this packet: the first install, a backup and a restore on the cluster, and S3 on the phone.

## Checks
| Command | Expect |
|---|---|
| `deploy/check.sh` | exit 0, in under 5 minutes |
| `make check-repo` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Running anything against a cluster, choosing hostnames, Helm, monitoring, a registry account, GitHub Actions that deploy.

## Evidence
`docs/evidence/phase-1/1h.md`
