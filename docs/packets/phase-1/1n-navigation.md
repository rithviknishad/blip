# 1N Me, the waypoint and the map buttons
Phase 1, wave 1, depends on: nothing

The two buttons are on the screen already, through `AppLayout.tsx`. `NavLayer` is not: 1P renders it. So the browser checks here are about the buttons, and the rest is checked in unit tests.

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
1. `watchPosition.ts`: `startWatching()` calls `navigator.geolocation.watchPosition` with `enableHighAccuracy: true, maximumAge: 5000`. It writes `positionAtom` (through `roundCoordinates`, with `accuracy`) and `positionStateAtom` with `getDefaultStore()`. States: `waiting` until the first answer, `found`, `denied` when the code is `PERMISSION_DENIED`, `unavailable` otherwise. A second call does nothing while one runs. A failure after `found` keeps the last position. Export `stopWatching()`, and `pauseWatching()` and `resumeWatching()` for step 2: resuming does nothing if nobody asked to watch.
2. `useWatchPosition.ts`: on mount, if `navigator.permissions?.query({ name: "geolocation" })` says `granted`, call `startWatching()`. Never ask for permission without a tap. Stop while the page is hidden, and start again when it returns.
3. `MapControls.tsx`: a `div` with class `side fade` and two buttons with class `ib glass focus-ring`.
   - The first shows `map:short_2d` or `map:short_3d` in a `span` with class `lbl`: what a tap changes to. `aria-label` is `map:switch_2d` or `map:switch_3d`, `data-key="m"`. It flips `flatMapAtom` and calls `map.easeTo({ pitch: flat ? 0 : MAP_PITCH, duration: 700 })`, or 0 ms with reduced motion. On mount, `flatMapAtom` takes the value of `startFlatAtom`. When the map arrives and the start is flat, `map.setPitch(0)`: no flight.
   - The second has the icon `LocateFixedIcon`, `aria-label` `map:go_to_me`, `data-key="l"`. With a position it calls `frameMap(map, insets, position)`. Without one it calls `startWatching()` and flies there when the first position arrives.
   - Notices come only after a tap on the second button, never from the watch alone: `map:gps_denied`, `place:gps_unavailable`, or, when it flies to a position with an `accuracy` over 100, `map:gps_weak` with `metres`. Use `toast` from `sonner`.
   - Hidden while `pickingAtom` is true.
4. `Me.tsx`: a marker with `<div className="me"><i /></div>` at the position, hidden from screen readers.
5. `Waypoint.tsx`: the line from me to `target.place_read`.
   - A GeoJSON source `blip-waypoint` with one `LineString`, and two line layers: `blip-waypoint-edge` (colour from `--hud`, 10 px) below `blip-waypoint-line` (colour from `--route`, 6 px). Both with round caps and joins, added on top of all layers. Read the colours with `getComputedStyle(document.documentElement)`.
   - `ensureWaypoint(map, line | null)` adds what is missing and updates the data. `MapStage` keeps sources and layers whose ID starts with `blip-` when the theme changes, so adding them once is enough. A style must be there first: if `map.getStyle()` is undefined, wait for the next `style.load` event. Do not use `map.isStyleLoaded()`: it is false while tiles load.
   - A marker with class `wp` in the middle of the line shows `distanceText(target.distance_m)`.
   - No line without a position, a target or a place.
6. `edge.ts`, pure. The arrow must not lie under the objective, the buttons or the bar, so it moves on a rectangle inside them.
   - `freeArea({ size, insets, docked }): { left, top, right, bottom }` in pixels from the top left corner of the map. The space kept free on each side is, on a phone, left 68, top 170, right 124, bottom 170, and docked, left 456, top 130, right 68, bottom 110 (the arrow is about 100 px wide, and the point is its middle). A panel can need more: left is at least `insets.left + 68`, bottom at least `insets.bottom + 44`.
   - `edgeArrow({ point, area, angle }): { x: number; y: number; angle: number } | null`. `point` is where the target is on the screen, or null when it is out of the map's bounds. `angle` is the direction to the target on the screen in degrees, 0 is up, 90 is right. Null when `point` is inside `area`. Otherwise the spot where the ray from the middle of `area`, along `angle`, meets its border.
   - Example: size 390 x 844 on a phone without a panel gives left 68, top 170, right 266, bottom 674. With angle 90 the arrow is at (266, 422), with angle 0 at (167, 170).
7. `EdgeArrow.tsx`: on every `move` event of the map, work out `edgeArrow`. `angle` is `bearingBetween(map.getCenter(), target) - map.getBearing()`, from the middle of the map and not from the user. `point` is `map.project(...)`, or null when `map.getBounds()` does not contain the target. A `button` with class `edge`, moved with `transform: translate(x, y) translate(-50%, -50%)`, holds `Navigation2Icon` (it points straight up, `NavigationIcon` does not) turned by `angle` and the distance. A tap frames the target. `aria-label` is the title and the distance.
8. `NavLayer.tsx`: calls `useWatchPosition()` and renders the three.

## Acceptance
- [ ] `edge.test.ts`: the example above, inside, beyond each side, a corner, docked, with a left and with a bottom inset, and a target out of the bounds
- [ ] `nav.test.tsx` with a fake map and a fake `navigator.geolocation`: no permission request on mount, a watch on mount when granted, the four states, both layers added once a style is there, the data updated and not added twice when the position moves, the line gone when `target` becomes null
- [ ] `frontend/tests/journeys/navigation.spec.ts`, on both projects: 2D and 3D swap the label and its name; a refused permission shows its notice; with `standInSampleWorld`, "Go to me" shows no notice. `expectAccessible` on the map
- [ ] Screenshots of the whole screen with the buttons, on `iphone` and `desktop`, in `docs/evidence/phase-1/img/`. Take them with `npx playwright screenshot` or a temporary line in the test, and do not commit that line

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
