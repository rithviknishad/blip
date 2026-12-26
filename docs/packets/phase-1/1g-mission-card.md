# 1G Mission card and list
Phase 1, wave 2, depends on: 1A, 1C, 1Q
Goal: one tap shows a mission, says exactly why it is in its state, and offers the one or two things to do about it.

## Serves
| The player expects | In our app |
|---|---|
| The map is the home screen | The app opens on the full-screen map. Lists and forms slide over it and never replace it. On desktop they dock beside it as HUD panels, with keyboard shortcuts |
| Missions unlock | Finishing one mission visibly unlocks the ones waiting for it. Locked markers say why |

## Read first
1. `frontend/src/components/Place/PlaceDetail.tsx` and `PlaceList.tsx` (copy how they load, act and fail)
2. `frontend/src/world/types.ts` and `frontend/src/engine/types.ts`
3. `frontend/src/lib/format.ts`, `undoToast.ts` and `commandErrors.ts`
4. `frontend/public/locale/en/mission.json`
5. `docs/design/screens/mission-card.html` and `mission-list.html` (open every state in a browser)
6. `docs/design/hud.css`: `.card`, `.state`, `.acts`, `.row`, `.group`
7. `frontend/src/atoms/hud.ts`
8. `frontend/src/components/ui/hud-sheet.tsx`

## You own
- `frontend/src/components/MissionCard/`
- `frontend/src/components/MissionList/`
- `frontend/tests/journeys/mission.spec.ts`

## Build
1. `MissionCard/statusLine.ts`: `statusLine(mission: WorldMission, world: World): { key: string; values: Record<string, string | number>; tone: "plain" | "warn" | "bad" }`. Keys are in `mission.json`:

   | Status | Key | Values | Tone |
   |---|---|---|---|
   | `active` with an end | `status_active_until` | `time`: `endText(ends_at)` | plain |
   | `active` | `status_active` | | plain |
   | `available`, no end | `status_any_time` | | plain |
   | `available`, ends at midnight tonight | `status_any_time_today` | | plain |
   | `available` | `status_available_until` | `time`: `endText(ends_at)` | plain |
   | `upcoming` | `status_upcoming` | `time`: `whenText(starts_at)` | plain |
   | `overdue` | `status_overdue` | `day`: `dayText` of the last day (a midnight end is the day before) | bad |
   | `missed` | `status_missed` | `time`: `endText(ends_at)` | bad |
   | `done`, `skipped` | `status_done`, `status_skipped` | | plain |
   | `dormant` with `unlocks_at` | `status_next` | `time`: `whenText(unlocks_at)` | plain |
   | `dormant` | `status_nothing` | | plain |
   | `locked`, one mission | `locked_waiting` | `title` of it | warn |
   | `locked`, more | `locked_waiting_many` | `title` of the first, `count` of the rest | warn |
   | `locked`, place closed | `locked_closed` | `place`, `time`: `whenText(unlocks_at)` | warn |
2. `MissionCard/unlocked.ts`: `unlockedBy(before: DerivedWorld, after: DerivedWorld): string[]`: IDs that were `locked` with reason `waiting_for` and are not `locked` now.
3. `MissionCard/useMissionActions.ts`: `useMissionActions(mission, world)` returns `{ start, complete, skip, remove, busy }`. Each calls `dispatch` with source `map`.
   - After `complete`: set `completedTitleAtom` to the title. Derive the world again with `deriveWorld` from the query cache, and find what was unlocked. One notice: `hud:unlocked` with the first unlocked title, or else `mission:completed_notice`, both with Undo.
   - After `start`, `skip` and `remove`: `started_notice`, `skipped_notice`, `deleted`, with Undo. After `remove` go to `/`.
   - A failure: `toast.error(commandErrorText(error))`, except `declined`.
4. `MissionCard/MissionCard.tsx`: reads `missionId` from the route and the mission from `useWorld()`.
   - A `section` with class `card glass`, in a `div` with class `bottom` on phones. `aria-label` is the title. The heading takes the focus when the card opens, like `SheetHeader`. `Escape` closes it.
   - On a phone the card stands on the command bar (`cardSlotAtom`), so that Blip can be told about the mission, and takes the place of the legend. (Changed after 1K: at first it covered the bar.) Like `HudSheet`, it reports what it covers: a `ResizeObserver` sets `mapInsetsAtom`, and closing sets it back to 0. On wide screens it leaves the insets alone.
   - Header: `MissionIcon`, the title (`h2`, class `disp`, and `long` over 28 characters), a line with place, distance and `estimate`, joined with commas; `anywhere` without a place; `you_are_here` instead of the distance when it is within the place's `arrival_radius_m`. A close button to `/`, and nothing else: more buttons here crush the title on a phone.
   - The state line: icon (`LockIcon`, `ClockIcon`, `CircleDotIcon`), the text of `statusLine`, class `state` with `warn` or `bad`, `role="status"`.
   - Buttons in `.acts`:

     | Status | Main (class `btn go`) | Others |
     |---|---|---|
     | `active` | Done | Directions, with a place |
     | `available`, `upcoming`, `overdue`, with a place | Start | Done, Skip |
     | the same, without a place | Done | Skip |
     | `locked`, waiting | Go to the first blocker: `go_to_blocker` | Skip |
     | `locked`, place closed | none | Skip |
     | `done`, `skipped`, `missed`, `dormant` | none | none |

   - The Start button has `data-key="s"` and the Done button `data-key="d"`, each with a `<kbd>` that shows the letter. Take both from one constant, `<kbd>{START_KEY.toUpperCase()}</kbd>`: a letter in the code counts as text for the linter. Desktop keys press them (1L).
   - Directions is a link to `directionsUrl(place)`, exported by `@/commands`, in a new tab with `rel="noreferrer"`.
   - Below the buttons, in every status, a row of two quiet text buttons, 44 px high, in the soft ink colour: Edit, a link to `/missions/$missionId/edit` (`mission:edit`), and Delete (`mission:delete`) in the danger colour at the other end.
   - Offline: `ConnectionNote` in the card, and the buttons that write are disabled.
   - Unknown ID: `mission:missing.*`. Not ready: two skeleton lines.
5. `MissionList/groups.ts`: `groupMissions(world, hiddenKinds)` returns the groups that are not empty, in this order: `group_now` (`active`, `overdue`, `available`), `group_later` (`upcoming`), `group_locked`, `group_done` (`done`, `skipped`, `missed`), `group_other` (`dormant`). Within a group: `active` first, then `overdue`, then by `starts_at`, then by title. `dormant` by `unlocks_at`, null last.
6. `MissionList/MissionList.tsx`: the stub's props. An `h2` with class `group` and a `ul` for each group. A row is a `Link` to the card with class `row`, and `on` when selected: icon, title, the text of `statusLine`, and `distanceText`. Loading: six skeleton rows. Failed: `LoadFailed` with `list_failed`. No missions: `EmptyState` with `hud:empty_title` and `hud:empty_body`. All kinds hidden: `list_filtered_empty`.
7. `MissionList/MissionListSheet.tsx`: a `HudSheet` (`mission:list_title`, `tall`) with an icon link to `/settings` (`SettingsIcon`, `settings:title`) in the body's first line, the list, and in the footer a primary link to `/missions/new` with `mission:new_title`.

## Acceptance
- [ ] `statusLine.test.ts` has every row of the table. `groups.test.ts` and `unlocked.test.ts` cover every rule
- [ ] The journey on both projects, with `setSampleTime` and `standInSampleWorld`: open `/missions`, open the ferry, Start, Done; see "Unlocked: Open the market stall"; open the stall: it says when it starts; undo the completion; the stall is locked again and names the ferry; tap the button that goes to it; skip; delete after a yes; undo. `expectAccessible` on the list, on a locked card and on an active one. Call `setSampleTime` again, one minute later, between two actions: with a stopped clock their events would have the same time, and no order
- [ ] Screenshots of all states of the card at 390 px and 1440 px, next to the mockups, in the evidence
- [ ] No text in the code: every word comes from the locale files

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/MissionCard` | exit 0 |
| `make check-fast path=frontend/src/components/MissionList` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test mission.spec` | exit 0 |
| `make check` | exit 0 |

## Out of scope
The banner and the objective (1P), "You're at …. Done with it?" (3A), sorting by the user, swipes.

## Evidence
`docs/evidence/phase-1/1g.md`
