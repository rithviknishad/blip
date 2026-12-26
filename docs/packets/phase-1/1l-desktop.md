# 1L Desktop HUD
Phase 1, wave 2, depends on: 1A, 1G, 1K, 1N, 1P. It is the last one of the wave
Goal: on a wide screen the map has a mission board, the day from left to right, and a key for everything I do often.

## Serves
| The player expects | In our app |
|---|---|
| The map is the home screen | The app opens on the full-screen map. Lists and forms slide over it and never replace it. On desktop they dock beside it as HUD panels, with keyboard shortcuts |

## Read first
1. `frontend/src/components/Desktop/Board.tsx`, `DayTimeline.tsx`, `Shortcuts.tsx` (the stubs)
2. `frontend/src/components/Hud/AppLayout.tsx` (frozen: how they are placed. It puts the timeline in `.top`, to the right of the objective, so the timeline sets no place of its own)
3. `frontend/src/components/MissionList/MissionList.tsx` and `frontend/src/components/Hud/Legend.tsx` (you render them, they are finished)
4. `frontend/src/world/types.ts`
5. `docs/design/hud.css`: the part "/* desktop: panels dock beside the map */" and `.today`
6. `docs/design/screens/map-hud.html`, at 1440 px
7. `docs/design/README.md`: "Layout"
8. `frontend/src/lib/dates.ts` and `format.ts`

## You own
- `frontend/src/components/Desktop/`
- `frontend/tests/journeys/desktop.spec.ts`
- `frontend/playwright.config.ts`, only `testIgnore` for the project `iphone`

## Build
1. `Board.tsx`: an `aside` with class `board glass`, `aria-label` `mission:list_title`. In it: an `h1` (`disp`), the weekday and the time of `world.local_now`, an icon link to `/missions/new` (`PlusIcon`, `mission:new_title`) and one to `/settings` (`SettingsIcon`, `settings:title`), `<Legend />`, and `<MissionList selectedId={...} />` in a `div` with class `scroll`. `selectedId` is `missionId` of the route.
   - Not rendered while a docked sheet is open (`mapInsetsAtom.left` over 0), because it would lie below it.
   - The `h1` is an `h2` when the page has another `h1`.
2. `timeline.ts`, pure: `daySlots(world, hiddenKinds): Slot[]`, where `Slot = { id, title, kind, left, width, dim }`, in percent of a track from 05:00 to 02:00 of the next day.
   - A mission is on the track when it occurs today, has a `window_start` on this date, and its kind is not hidden.
   - Without an end, a slot is 45 minutes long. A slot is at least 2.2% wide and never leaves the track.
   - `dim` when it is `done`, `skipped` or `missed`.
   - `nowLeft(world): number | null`, null when the time is outside of the track.
3. `DayTimeline.tsx`: a `section` with class `today glass`, `aria-label` `hud:today`. A `track` with ticks at 6, 9, 12, 15, 18, 21 and 24 (`timeText`), a `Link` with class `slot` for each mission (`title` is the title and its time, colour from `--kind-*`), and a `span` with class `now`. Slots that overlap: the later one is on top.
4. `Shortcuts.tsx`: one `keydown` listener on `document`.
   - Any element with `data-key="x"` is pressed by the key `x`: `element.click()`, or `focus()` for an `input`. Take the last visible one in the document. This is how other packets connect their buttons: `m`, `l` (1N), `1` `2` `3` (1P), `s`, `d` (1G), `/` (1K).
   - Do nothing with Ctrl, Alt or Meta held, while a key repeats, while an `input`, `textarea`, `select` or `[contenteditable]` has the focus, or while a dialog is open (`[role=dialog], [role=alertdialog]`).
   - `Escape` in a field leaves the field. Closing panels is done by the panels.
   - `preventDefault()` only when something was pressed.

## Acceptance
- [ ] `timeline.test.ts`: a slot before 05:00, one over midnight, one without an end, two at the same time, a hidden kind, and the line for now at 04:59, 05:00 and 01:59
- [ ] `Shortcuts.test.tsx`: each rule above, with plain buttons made in the test
- [ ] `desktop.spec.ts` runs on the project `desktop` only (`test.skip` is not allowed: use `testIgnore` for `iphone` in `playwright.config.ts`, your one line there. The project `desktop` has a line of 1P, leave it): the board shows the day of `setSampleTime`, the slots are links, every key named above works on its real button. `expectAccessible` at 1440 px and at 1024 px
- [ ] At 1023 px none of the three is rendered
- [ ] Screenshots at 1440 x 900 and 1024 x 768 next to the mockup, in the evidence

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/Desktop` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test desktop.spec` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Dragging a slot, resizing a panel, a help window for the keys, a second monitor, the insides of the list and the legend.

## Evidence
`docs/evidence/phase-1/1l.md`
