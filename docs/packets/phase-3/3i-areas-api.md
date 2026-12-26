# 3I Areas on the server
Phase 3, wave 1, depends on: nothing
Goal: the server cuts any area of the world out of the planet once, keeps it, and serves it, and a new installation has a map without anyone cutting one by hand.

## Serves
None, supporting work.

## Read first
1. `docs/adr/0025-world-map-areas.md` and `docs/adr/0024-anyone-can-run-it.md`
2. `docs/contracts/README.md`: "Area" and "Errors"
3. `docs/packets/world-map-outline.md`: "Rules for the packets"
4. `backend/blip/world/api/viewsets/place.py` and `backend/blip/world/resources/place/`
5. `spikes/s6-world-map/run.sh` (how a cell becomes a box, and how to cut)
6. `deploy/compose.yaml`, `deploy/web/16-blip.envsh`, `deploy/k8s/base/`
7. `deploy/check.sh` and `deploy/check-cluster.sh`

## You own
- `backend/blip/area/` (a new app with its own migration)
- `backend/Dockerfile`, `deploy/`
- Shared by this wave, add only your own entry: the base settings, the API router, the examples of the contracts app, and what `make contracts` writes

## Build
1. The model `Area` and the routes, exactly as in the contract. Unique by owner and cell. Checks of the cell in one place.
2. A program that runs beside the API: `python manage.py cut_areas`. It takes the oldest `waiting` area (`select_for_update(skip_locked=True)`), one at a time, and runs `pmtiles extract` with zoom 6 to 15 and the box of the cell drawn in a hair, so no neighbour comes along. `--once` for tests. An area that was `cutting` when the program stopped goes back to `waiting`.
3. At the start it makes `world.pmtiles` (zoom 0 to 5) when it is not there.
4. Write to a new file in the same folder, check that it opens and its size fits, then rename. File names carry the build, as in the contract.
5. The build: the newest entry of `https://build-metadata.protomaps.dev/builds.json` of the major version 4. When a cut finds no file (404), take the next one back in that list. The addresses are settings. Network trouble is `source_unavailable`, after 3 tries with a growing pause.
6. Limits as settings, with defaults: 40 areas, 2 GB in all, 150 MB for one (ask the size with `--dry-run` first), 10 minutes for one cut.
7. A delete removes the row, then the file. At the start, files without a row are removed, but never one younger than an hour, and never a file that this program did not make.
8. No log line holds a cell, a name or a box.
9. The `pmtiles` program comes from its published image, by digest, into the API's image, for amd64 and arm64.
10. Compose: a service `maps` from the API's image, with `./map` writable. `web` keeps reading it. Kubernetes: a Deployment `blip-maps` on the same node as `blip-web` (pod affinity), and the database's network policy lets it in. Nothing but a default storage class is needed.
11. `BLIP_MAP_FILE` is empty by default now. Set, it still gives `tiles_url`. `config.json` gets `tiles_base`. The guide loses its step of cutting a map by hand, and says how much space and which two addresses the server needs.

## Acceptance
- [ ] Tests with a fake `pmtiles` program cover: the queue, one at a time, a restart in the middle, too big, no space, a missing build, a retry after a failure, a delete, a home area that cannot be deleted, another owner's area
- [ ] `deploy/check.sh` cuts the world up to zoom 1 and one small area from a tiny planet file on this machine, not from the internet, and the page's port 8081 gives no map
- [ ] `deploy/check-cluster.sh` does the same in Kubernetes
- [ ] One real cut from the internet of an area of at most 10 MB, once, by hand, in the evidence

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |
| `deploy/check.sh` | exit 0 |
| `deploy/check-cluster.sh` | exit 0 |

## Out of scope
Anything in `frontend/`. A new cut of an area that is ready.

## Evidence
`docs/evidence/phase-3/3i.md`
