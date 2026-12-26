# 1P HUD
Phase 1, wave 2, depends on: 1A, 1B, 1N, 1Q
Goal: the live map shows my missions, the one current objective, and a moment worth having when I finish one. The rest gets out of the way.

## Serves
| The player expects | In our app |
|---|---|
| The map is the home screen | The app opens on the full-screen map. Lists and forms slide over it and never replace it. On desktop they dock beside it as HUD panels, with keyboard shortcuts |
| A HUD that gets out of the way | Controls fade when nothing is happening and return on touch or when a mission needs me. The mic never fades. In Phase 1 it opens the "Tell me what to do" bar, and from Phase 2 it starts live voice |
| One current objective | A single line on the HUD, such as "Catch the ferry, 6:40 AM", with distance and direction |
| A legend that filters | Tap Main, Chores or Exploration to show or hide them, with a count left for each |
| A mission-complete moment | A short full-width banner with the mission title, under 2 seconds, never blocking a tap |

## Read first
1. `frontend/src/components/Hud/AppLayout.tsx` (frozen) and the four stubs next to it
2. `frontend/src/map/markers/MissionMarkers.tsx` and `frontend/src/map/nav/NavLayer.tsx` (you render them)
3. `frontend/src/atoms/hud.ts`, `position.ts` and `map.ts`
4. `frontend/src/ai/plainNext.ts`
5. `frontend/src/lib/format.ts` and `geo.ts`
6. `docs/design/hud.css`: `.top`, `.obj-tag`, `.legend`, `.chip`, `.banner`, `.fade`
7. `docs/design/screens/map-hud.html` (open every state in a browser)
8. `frontend/public/locale/en/hud.json`

## You own
- `frontend/src/components/Hud/`, except `AppLayout.tsx`
- `frontend/src/components/Common/HomePage.tsx`
- `openPlaces` in `frontend/tests/helpers/app.ts`
- `frontend/tests/journeys/hud.spec.ts`

## Build
1. `WorldLayer.tsx`: `useWorld()`. Nothing until `ready`, or every marker would drop in at the start. Then `MissionMarkers` with the missions whose kind is not in `hiddenKindsAtom`, `selectedId` from the route, and `onSelect` that goes to `/missions/$missionId`. `NavLayer` gets the `active` mission with the latest `starts_at`, or null. It also calls `useIdle()`.
2. `ObjectiveTag.tsx`, in the `top` area, a `div` with class `objective`:
   - The mission is `briefNextAtom` if it is in the world and is `active`, `overdue`, `available` or `upcoming`, or else `plainNext(world)`.
   - A `Link` to its card with class `obj-tag`: `MissionIcon` (`size-10.5`), the title (class `t disp`, and `long` over 21 characters), then a line with class `m`: `hud:now` when `active`; the time of `starts_at` when `upcoming`; `hud:overdue`; `hud:until` with `endText(ends_at)` when it has an end; else `hud:open`. Then the distance, and an arrow (class `arrow`, `Navigation2Icon`, which points straight up).
   - The arrow turns by `bearingBetween(position, place) - map.getBearing()` and follows the map's `rotate` event. Without a position there is no distance and no arrow.
   - Nothing next: `hud:all_clear`, not a link. No missions at all: `hud:empty_title`, below it `hud:empty_body` in a `p` with class `brief glass`, and a button with class `glass` and the text `hud:empty_example` that puts it into `barTextAtom`.
   - Not ready: a skeleton of the same height. Failed: `mission:list_failed`.
   - On phones, right of the tag: an icon link to `/missions` (`ListIcon`, class `ib glass`, `hud:all_missions`).
3. `Legend.tsx`: a `div` with class `legend fade` and three buttons with class `chip glass`: `MissionIcon`, the word (class `w`: `hud:main`, `hud:chores`, `hud:explore`) and the count in a `b`.
   - The count: missions of that kind that are `active`, `overdue`, `available`, `upcoming` or `locked`.
   - A tap hides or shows the kind (`hiddenKindsAtom`). `aria-pressed` is true while it is shown. `aria-label` is `hud:left`. `data-key` is `1`, `2`, `3`.
4. `CompleteBanner.tsx`: while `completedTitleAtom` has a title, `banner-clip` with `banner` in it: `small` with `hud:mission_complete`, `b` with the title, `role="status"`. Set the atom to null on `animationend`, or after 2 s if that does not come.
5. `useIdle.ts`: adds the class `idle` to `document.body` after 6 s without `pointerdown`, `keydown`, `wheel` or a movement of the map by the user. Any of these removes it at once, and so do a new notice, a mission that becomes `overdue`, and a page that becomes visible.
6. Legend and bar share the `bottom` area. `Legend` places itself above the bar with `bottom: calc(var(--safe-b) + 22px + var(--tap-hero) + 10px)`, and hides while `pickingAtom` is true, or on a phone while a sheet or a card takes its place (`mapInsetsAtom.bottom` over 0).
7. `HomePage.tsx`: only the hidden `h1`. The link to the places moves to the settings. `openPlaces` in the test helpers becomes `await page.goto("/places")`.

## Acceptance
- [ ] `hud.test.tsx`: the objective for each status, from the brief and without it, a brief that points to a locked mission; the counts; hiding a kind; all clear; no missions; the banner shows the title of `completedTitleAtom`, has `pointer-events: none`, and is gone after 2 s
- [ ] The journey on both projects, with `setSampleTime` and `standInSampleWorld`: markers of the sample world; the ferry as the objective, "6:40 AM" and a distance; hiding the chores removes their markers; a tap on a marker changes the address to its card (1G draws the card); the position, the waypoint line's distance and the edge arrow of 1N are there when the ferry is under way, and still there after the theme changes; the HUD fades after 6 s and returns (`setSampleTime` stops only the date, timers run on: wait for the class with a limit of 8 s). `expectAccessible` on the map
- [ ] `document.body.scrollWidth` never passes the screen, at 320 px, 390 px and 1440 px
- [ ] With reduced motion, nothing moves, and the banner appears and disappears
- [ ] Screenshots at 390 px in the three themes, and at 1440 px, next to the mockups

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/Hud` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test hud` | exit 0 |
| `make check` | exit 0 |

## Out of scope
The brief and the bar (1K), the card (1G), "discovered", XP, sound.

## Evidence
`docs/evidence/phase-1/1p.md`
