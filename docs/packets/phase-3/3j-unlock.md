# 3J Unlock an area and keep it
Phase 3, wave 2, depends on: 3H, 3I
Goal: I look at locked ground, tap "Unlock this area", watch it clear, and have it with me in a tunnel.

## Serves
| The player expects | In our app |
|---|---|
| An undiscovered world | Fog of war clears where I go |

## Read first
1. `docs/adr/0025-world-map-areas.md`, `docs/adr/0026-quiet-interface.md`
2. `docs/packets/world-map-outline.md`: "Rules for the packets"
3. `frontend/src/map/areas.ts` and `frontend/src/map/locked/` (from 3H)
4. `frontend/src/types/area/areaApi.ts`
5. `frontend/src/lib/tileCache.ts`, `frontend/src/service-worker.ts`
6. `frontend/src/commands/schemas.ts`, `frontend/src/commands/registry.ts`, `frontend/src/commands/policy.ts`
7. `frontend/src/components/Settings/SettingsSheet.tsx`

## You own
- `frontend/src/components/Area/`, `frontend/src/lib/keptAreas.ts`, `frontend/src/routes/_app/settings/areas.tsx`
- `keptFile` in `frontend/src/map/`, one row in `frontend/src/components/Settings/SettingsSheet.tsx`, one line in `frontend/src/components/Hud/AppLayout.tsx`
- `frontend/src/commands/`, except `frontend/src/commands/outbox/`, for three commands: `unlock_area`, `remove_area`, `set_home_area`
- `docs/contracts/commands.schema.json` and the table "Commands" in `docs/contracts/README.md`
- `frontend/public/locale/en/area.json` and the same texts in `docs/design/messages.en.json`
- `frontend/tests/journeys/area.spec.ts`

## Build
1. When most of the screen is locked and the zoom is 9 or more, one pill above the bar: "Unlock this area". It names the city if the map knows one. Otherwise nothing: panning around the world never asks and never loads.
2. A tap unlocks the cell in the middle, and its neighbours that fill more than a quarter of the screen, at most 4. The pill shows "Unlocking", then goes. A failure says why, with "Try again". Leaving the place does not stop it.
3. `unlock_area {place_name?, place_id?, search_result_id?, cells?}`: for the AI only names and IDs. The app turns them into cells. `cells` is marked as not for the AI.
4. Keep for offline: an area is fetched whole after it is ready, on any connection up to 20 MB, and else asked once with its size. Saved in the Cache API as one file, read as a `Blob` in slices. The service worker answers ranges from it.
5. `navigator.storage.persist()` is asked for after the first area is kept. `estimate()` decides whether there is room. A phone that has deleted its areas is noticed at the start: say so once, and offer to load them again.
6. Settings, "Map areas": name, size, "On this phone" or not, the home area, remove. Removing the home area needs another home first. The total at the bottom.
7. The first area ever unlocked becomes the home area.

## Acceptance
- [ ] The journey: go to locked ground, unlock, wait, see streets, go offline, reload, still see them
- [ ] A failed area says why and works on the second try
- [ ] The list shows sizes, changes the home area and removes one, also from the phone's storage
- [ ] Deleted storage is noticed, once
- [ ] No request but `area/` and the files, and no coordinates in it but the cell

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Unlocking by itself or by sentence (3K).

## Evidence
`docs/evidence/phase-3/3j.md`
