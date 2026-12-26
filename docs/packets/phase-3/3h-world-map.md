# 3H The whole world, and the locked look
Phase 3, wave 1, depends on: nothing
Goal: no view of the Earth is ever empty. Ground without detail looks deliberately locked, and clears when its detail arrives.

## Serves
| The player expects | In our app |
|---|---|
| An undiscovered world | Fog of war clears where I go, and new places are marked "discovered" |
| The map is the home screen | The app opens on the full-screen map |

## Read first
1. `docs/adr/0025-world-map-areas.md`
2. `spikes/s6-world-map/index.html` (it works; copy its ideas, not its code) and `docs/evidence/world-map/s6.md`
3. `docs/packets/world-map-outline.md`: "Rules for the packets"
4. `frontend/src/map/MapStage.tsx`, `frontend/src/map/style.ts`
5. `frontend/src/lib/tileCache.ts`, `frontend/src/map/firstTiles.ts`
6. `frontend/src/types/area/area.ts`
7. `frontend/vite.config.mts`

## You own
- `frontend/src/map/`, except `frontend/src/map/markers/` and `frontend/src/map/nav/`
- `frontend/src/lib/tileCache.ts` and `frontend/src/lib/tileCache.test.ts`
- `frontend/src/config.ts` and its test, `frontend/public/config.example.json`
- `frontend/vite.config.mts`, only the lines that serve map files
- `frontend/tests/fixtures/world.pmtiles` (up to zoom 3, at most 2 MB) and `frontend/tests/fixtures/areas/`
- `frontend/tests/journeys/world.spec.ts` and `frontend/tests/journeys/offline.spec.ts`

## Build
1. Two vector sources on one map. `blip-world` holds zoom 0 to 5 and is always drawn, with a few layers: earth, park, water, highways, major roads and city names. `base` holds zoom 6 to 15, on top, and is an **empty tile, never an error**, where nothing is unlocked. Both come through one protocol of our own over PMTiles.
2. `config.json` gets `tiles_base` (default `/tiles/`). The world is `world.pmtiles` below it, an area is `area.file` below it. `tiles_url`, the one city file of an old installation, goes on working when it is set: it counts as an unlocked rectangle, read from the file's own header.
3. `frontend/src/map/areas.ts`, pure and tested: `cellAt(coordinates)`, `cellBounds(cell)`, `cellsIn(bounds)`, `neighbours(cell)`.
4. `frontend/src/map/locked/`: one custom WebGL layer below the names that dims all ground that is not unlocked. A soft edge **inside** the unlocked side, no edge between two unlocked neighbours, at most 64 rectangles (join neighbours first). Its colour follows the look of the map, and at night the difference must be as clear as by day. A faint pattern that is original art, so that it reads as "locked", not as "broken".
5. When an area turns `ready`, its detail loads, and the dimming clears in 900 ms. With reduced motion at once. While `waiting` or `cutting`, its cell pulses softly. `failed` looks locked.
6. Below zoom 6 all names come from the world. Above, inside an unlocked area, names come only from the detail. No name stands twice.
7. The areas come from `queries.areas()`. While one is on its way, ask again every 2 s.
8. Offline: the world file is fetched whole once, after the first map is drawn, and kept. Pieces of areas are kept as now. Whole areas are packet 3J: leave a function `keptFile(url): Promise<Blob | null>` that it will fill in.
9. The camera may leave the city: no bounds, zoom 1 to 20. The sky above the horizon is drawn, so a tilted map has no hard end.

## Acceptance
- [ ] In 48 views (6 places on Earth, 8 zooms) no point is without land or water
- [ ] Two neighbouring areas show no seam and no edge
- [ ] An area that becomes ready while it is on screen shows its streets without a reload
- [ ] No name appears twice at zoom 5, 6.5, 8, 9.5 and 11
- [ ] Offline after one visit, the world is there everywhere, and the seen city as before
- [ ] Changing the look keeps the locked layer. No console message in any journey
- [ ] Pictures of day, sunset and night, in 2D and 3D, phone and desktop, that you have looked at yourself

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Asking for an area, buttons and texts (3J). Cutting files (3I). Markers.

## Evidence
`docs/evidence/phase-3/3h.md`
