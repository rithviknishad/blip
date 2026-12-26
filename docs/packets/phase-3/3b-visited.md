# 3B Where I have been
Phase 3, wave 2, depends on: 3H, 3A
Goal: the city fills with traces of where I went, on this phone only.

## Serves
| The player expects | In our app |
|---|---|
| An undiscovered world | Fog of war clears where I go, and new places are marked "discovered" |

## Read first
1. `docs/adr/0013-location-private.md` and `docs/adr/0025-world-map-areas.md`
2. `docs/packets/world-map-outline.md`: "To know before starting"
3. `frontend/src/map/locked/` and `frontend/src/map/areas.ts` (from 3H)
4. `frontend/src/location/` (from 3A): which positions count
5. `frontend/src/components/Settings/SettingsSheet.tsx`

## You own
- `frontend/src/map/visited/`
- `frontend/public/locale/en/visited.json`
- Shared by this wave, add only your own entry: a row in the settings sheet, and the texts in messages.en.json
- `frontend/tests/journeys/visited.spec.ts`

## Build
1. There is one kind of darkness on the map: locked (3H). Visited ground is therefore not less dark, but warmer: a soft glow of the look's own colour under the streets, about 60 m around where I was.
2. Cells of the zoom 17 grid, as a set of numbers in IndexedDB, packed by zoom 10 cell. A year of daily movement stays under 2 MB. Written at most every 30 s, and when the page is hidden.
3. Only positions that count for 3A, and only at under 40 m a second.
4. A place whose cell is visited for the first time gets one quiet notice, "Discovered: Spice market", and a small mark in the place list.
5. Settings, "Where you've been": the size as "3.2 km² discovered", a switch to stop, export as GeoJSON to a file, and delete, which asks first.
6. It never leaves the phone: no request, no log, and it goes with a sign-out only when the user says so.

## Acceptance
- [ ] The tracks of 3A give exactly the expected cells
- [ ] 20,000 cells draw at 60 frames a second on this Mac, and are read at the start in under 100 ms
- [ ] Export, delete, stop. A reload keeps everything
- [ ] No request in the whole journey holds a cell or a position

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Other devices. Statistics beyond the size.

## Evidence
`docs/evidence/phase-3/3b.md`
