# 1B Mission markers
Phase 1, wave 1, depends on: nothing. 1P puts it on the screen
Goal: every mission with a place stands on the map as a marker that says its kind and state at a glance.

## Serves
| The player expects | In our app |
|---|---|
| Mission markers I can read at a glance | Kind and state are clear from shape and badge without tapping |
| Missions unlock | Finishing one mission visibly unlocks the ones waiting for it. Locked markers say why |

## Read first
1. `frontend/src/map/markers/MissionMarkers.tsx` (the stub: keep its props)
2. `frontend/src/components/Place/PlacePins.tsx` (copy how `MapMarker` puts React content on the map)
3. `frontend/src/components/Common/MissionIcon.tsx`
4. `frontend/src/world/types.ts` and `frontend/src/engine/types.ts`
5. `frontend/src/map/mapAtom.ts` and `frontend/src/atoms/hud.ts`
6. `docs/design/hud.css`, only the part "/* markers */"

## You own
`frontend/src/map/markers/`

## Build
1. `layout.ts`, pure functions:
   - `drawn(missions, selectedId): WorldMission[]`: those with a `place_read`. Leave out a repeating mission that is `dormant`, unless it is the selected one: it has nothing to do today. A `once` mission that is `dormant` is drawn: it is still to come, and a mission made for tomorrow must land on the map. Sort so that the most important is last and so on top: `skipped`, `missed`, `done`, `dormant`, `locked`, `upcoming`, `available`, `overdue`, `active`, then the selected one.
   - `shifts(missions): Map<string, number>`: missions at the same place stand side by side. For `n` of them, number `i` (by `id`, sorted) is moved right by `(i - (n - 1) / 2) * 34` pixels. One alone gets 0.
   - `changes(before, after): { landed: string[]; unlocked: string[] }`. `landed`: IDs that are only in `after`. `unlocked`: IDs whose status was `locked` and is now `available`, `upcoming` or `active`. When `before` is null (first draw) both are empty.
2. `MissionMarker.tsx`: one mission. Markup: a `button` with `type="button"`, `tabIndex={-1}` and class `mk-wrap`, holding `<span className="mk-pin"><MissionIcon kind status title /></span>`. Give the icon `className="size-14"`. Add class `sel` when selected, `drop` when it landed, `unlock` when it unlocked. Remove `drop` and `unlock` on `animationend`.
3. `MissionMarkers.tsx`: replace the stub.
   - Render `drawn(...)` with a `MapMarker` like the one in `PlacePins.tsx`, anchor `center`, offset `[shift, 0]`. Copy that component into `MapMarker.tsx` here. `PlacePins.tsx` stays as it is.
   - A tap calls `onSelect(id)`.
   - When `selectedId` changes to a mission with a place, call `frameMap(map, insets, place)`.
   - When `showOnMapAtom` holds IDs: one with a place, `frameMap` to it; several, `map.fitBounds` around them with 80 px of padding added to the insets and `maxZoom: 16`. Then set the atom to null. Use the places of all `missions`, drawn or not. IDs that are not in `missions` yet stay in the atom until they are.
   - With `prefers-reduced-motion`, `fitBounds` gets `duration: 0`.

## Acceptance
- [ ] `layout.test.ts` covers: a mission without a place, a dormant one, a selected dormant one, the order of all nine statuses, three missions at one place, and `changes` for a first draw, a landing, an unlock, and a removal
- [ ] `markers.test.tsx` renders with a fake `Marker` (`vi.mock("maplibre-gl")`, whose `addTo` puts the element into `document.body`): every sample mission with a place appears, a click calls `onSelect` with the right ID, an unlock adds the class `unlock` once, and an unmount removes everything
- [ ] Every marker is hidden from screen readers, because the mission list offers the same. The icon's words are in the list
- [ ] No status, title, place or ID is written into the code

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/map/markers` | exit 0 |
| `make check` | exit 0 |

## Out of scope
The user's position and the waypoint line (1N), the legend (1P), clusters, labels with titles, a new marker shape.

## Evidence
`docs/evidence/phase-1/1b.md`
