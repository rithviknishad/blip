# 1N Me, the waypoint and the map buttons
Phase 1, wave 1, depends on: nothing. 1P puts the line on the screen; the two buttons are on it already
Goal: I see where I am, a bold line to the active mission, and an arrow at the edge when it is out of view.

## Serves
| The player expects | In our app |
|---|---|
| A city with depth | The map opens tilted with 3D buildings. One tap switches to flat 2D |
| A waypoint | Starting a mission draws a bold line from me to it with the distance on it, and an edge arrow when it is off screen |

## Read first
1. `frontend/src/map/nav/NavLayer.tsx` and `MapControls.tsx` (the stubs)
2. `frontend/src/map/MapStage.tsx` and `frontend/src/map/mapAtom.ts`
3. `frontend/src/atoms/position.ts`, `hud.ts`, `settings.ts` and `map.ts`
4. `frontend/src/lib/geolocation.ts`, `geo.ts` and `format.ts`
5. `frontend/src/components/Place/PlacePins.tsx` (how to put React content on the map)
6. `docs/design/hud.css`: `.side`, `.ib`, `.me`, `.wp`, `.edge`
7. `docs/design/README.md`: "How each Phase 1 row is met" and "Motion"

## You own
- `frontend/src/map/nav/`
- `frontend/tests/journeys/navigation.spec.ts`

## Build
1. `watchPosition.ts`: `startWatching()` calls `navigator.geolocation.watchPosition` with `enableHighAccuracy: true, maximumAge: 5000`. It writes `positionAtom` (through `roundCoordinates`, with `accuracy`) and `positionStateAtom` with `getDefaultStore()`. States: `waiting` until the first answer, `found`, `denied` when the code is `PERMISSION_DENIED`, `unavailable` otherwise. A second call does nothing while one runs. A failure after `found` keeps the last position. Export `stopWatching()` too.
2. `useWatchPosition.ts`: on mount, if `navigator.permissions?.query({ name: "geolocation" })` says `granted`, call `startWatching()`. Never ask for permission without a tap. Stop while the page is hidden, and start again when it returns.
3. `MapControls.tsx`: a `div` with class `side fade` and two buttons with class `ib glass focus-ring`.
   - The first shows `2D` or `3D` in a `span` with class `lbl`: what a tap changes to. `aria-label` is `map:switch_2d` or `map:switch_3d`, `data-key="m"`. It flips `flatMapAtom` and calls `map.easeTo({ pitch: flat ? 0 : MAP_PITCH, duration: 700 })`, or 0 ms with reduced motion. On mount, `flatMapAtom` takes the value of `startFlatAtom`, and a flat start jumps without a flight.
   - The second has the icon `LocateFixedIcon`, `aria-label` `map:go_to_me`, `data-key="l"`. With a position it calls `frameMap(map, insets, position)`. Without one it calls `startWatching()` and flies there when the first position arrives.
   - After a tap on the second button, a toast says `map:gps_denied` or `place:gps_unavailable`, or `map:gps_weak` with `metres` when `accuracy` is over 100. Use `toast` from `sonner`.
   - Hidden while `pickingAtom` is true.
4. `Me.tsx`: a marker with `<div className="me"><i /></div>` at the position, hidden from screen readers.
5. `Waypoint.tsx`: the line from me to `target.place_read`.
   - A GeoJSON source `blip-waypoint` with one `LineString`, and two line layers: `blip-waypoint-edge` (colour from `--hud`, 10 px) below `blip-waypoint-line` (colour from `--route`, 6 px). Both with round caps and joins, added on top of all layers. Read the colours with `getComputedStyle(document.documentElement)`.
   - `ensureWaypoint(map, line | null)` adds what is missing and updates the data. Call it when the line changes and on every `styledata` event, because a theme change removes added layers. It does nothing until `map.isStyleLoaded()`.
   - A marker with class `wp` in the middle of the line shows `distanceText(target.distance_m)`.
   - No line without a position, a target or a place.
6. `edge.ts`, pure: `edgeArrow({ point, size, insets, angle }): { x: number; y: number; angle: number } | null`. `point` is where the target is on the screen, or null when it is behind the horizon. `size` is the map in pixels. `angle` is the direction to the target on the screen in degrees, 0 is up. Null when the point is inside the free area (the map without the insets, 24 px smaller on each side). Otherwise the spot where the ray from the middle of the free area, along `angle`, meets a border 34 px inside the free area.
7. `EdgeArrow.tsx`: on every `move` event of the map, work out `edgeArrow`. `angle` is `bearingBetween(centre, target) - map.getBearing()`. `point` is `map.project(...)`, or null when `map.getBounds()` does not contain the target. A `button` with class `edge`, moved with `transform: translate(x, y) translate(-50%, -50%)`, holds `NavigationIcon` turned by `angle` and the distance. A tap frames the target. `aria-label` is the title and the distance.
8. `NavLayer.tsx`: calls `useWatchPosition()` and renders the three.

## Acceptance
- [ ] `edge.test.ts`: inside, beyond each side, a corner, with a left inset and with a bottom inset, and a target behind the horizon
- [ ] `nav.test.tsx` with a fake map and a fake `navigator.geolocation`: no permission request on mount, a watch on mount when granted, the four states, line and layers present again after `styledata`, the line gone when `target` becomes null
- [ ] `frontend/tests/journeys/navigation.spec.ts`, on both projects: "Go to me" moves the map to the sample position (`standInSampleWorld`), a refused permission shows the notice, and 2D and 3D swap the label. Read the map's state only through what a user sees
- [ ] Screenshots of the buttons on `iphone` and `desktop` in the evidence

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/map/nav` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test navigation` | exit 0 |
| `make check` | exit 0 |

## Out of scope
A route on roads (Phase 3), turning the map with the phone, saving or sending positions, arrival (Phase 3).

## Evidence
`docs/evidence/phase-1/1n.md`
