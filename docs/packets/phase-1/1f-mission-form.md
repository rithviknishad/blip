# 1F Mission form
Phase 1, wave 2, depends on: 1A, 1C
Goal: everything a mission can be, including a different time every day, can be made and changed by hand.

## Serves
None, supporting work. The form is the backup when the AI is off.

## Read first
1. `frontend/src/components/Place/PlaceForm.tsx` and `placeFormSchema.ts` (copy these two)
2. `frontend/src/components/Place/WithPlace.tsx`
3. `frontend/src/commands/schemas.ts`: `missionFields`, `recurrenceSchema`, and the schemas of `create_mission`, `update_mission` and `set_days`
4. `frontend/src/types/mission/mission.ts`
5. `frontend/public/locale/en/mission.json`
6. `docs/design/screens/mission-form.html` with `#create`, `#roster` and `#errors` (open them in a browser)
7. `frontend/src/components/ui/segments.tsx`, `radio-tiles.tsx`, `select.tsx`
8. `frontend/tests/journeys/place.spec.ts`

## You own
- `frontend/src/components/MissionForm/`
- `frontend/tests/journeys/mission-form.spec.ts`

## Build
1. `missionFormSchema.ts`: the form's values, built from the command's own field rules.
   - Values: `title`, `kind`, `place` (`""` is none), `starts_on`, `due_on`, `ends_on`, `window_start`, `window_end` (all text, `""` is none), `repeat` (`once`, `daily`, `weekly`, `monthly`, `roster`), `every`, `weekdays`, `day_of_month`, `days` (the dates the user changed, by date), `after`, `estimate_minutes`, `notes`.
   - `missionFormValues(mission?: MissionRead, today: string)`: defaults are `chore`, `once`, `starts_on` today, `every` 1, the weekday and the day of month of today.
   - `missionCommands(values, mission?)` returns the list for `dispatchBatch`: for a new mission one `create_mission`, with `days` if there are any. For a saved one, `update_mission` with only the fields that changed, and `set_days` with only the dates that changed. Nothing changed: an empty list. Fields that do not fit the repeat (`due_on` when it repeats, `ends_on` and `days` when it does not) are sent as null or left out, so that the server accepts them.
2. `MissionForm.tsx`: header, body and footer like `PlaceForm`. The fields, in this order, with these labels from `mission.json`:
   1. `field_title`: `Input`
   2. `field_kind`: `RadioTiles` with `MissionIcon` and `hud:main`, `hud:chores`, `hud:explore`
   3. `field_place`: `Select` of all places by name, first `anywhere`
   4. `field_repeat`: `Segments` with `repeat_*`
   5. the fields of `RepeatFields`
   6. `field_after`: `AfterField`
   7. `field_estimate`: `Input type="number"`, 1 to 1440
   8. `field_notes`: `Textarea`
3. `RepeatFields.tsx`, by `repeat`:
   - `once`: `field_when` (`Input type="date"`), `field_due` (date), `field_from`, `field_to` (`Input type="time"`).
   - `daily`, `weekly`, `monthly`: `field_every` (`Select` 1 to 12, texts `every_*`), for weekly `field_weekdays` (`ToggleGroup`, as in `OpeningHoursField.tsx`), for monthly `field_day_of_month` (1 to 31), then `field_when`, `field_ends`, `field_from`, `field_to`.
   - `roster`: `RosterEditor`, without `field_from` and `field_to`.
   - Below `field_to`: `next_day_hint` when both times are set and the end is not later than the start.
4. `RosterEditor.tsx`: seven rows, Monday to Sunday, of the week that holds today. `roster_earlier` and `roster_later` move by a week. Each row: the short weekday and the date, a `Switch` (`roster_on`), and two time inputs (`roster_from`, `roster_to`), off and empty when there is no turn. Switching a day off that had a turn makes it `cancelled: true`. Below: `roster_hint`.
5. `AfterField.tsx`: the chosen missions, each with a button to remove it, and a `Select` that adds one. Leave out the mission itself and those already chosen. At most 10.
6. `WithMission.tsx`: like `WithPlace`, with `queries.missions()` and `mission:missing.*`.
7. `MissionCreate.tsx` and `MissionEdit.tsx`: a `HudSheet` (label `mission:new_title` or `mission:edit_title`, `tall`) with the form in it. After saving: `toastWithUndo(mission:saved, batch.undo)`, then go to `/missions/$missionId`, replacing the form. Closing or going back goes to `/` for a new mission, or to its card.
8. Leaving with changes asks first: `useBlocker` from TanStack Router with `mission:discard`, `discard_yes`, `discard_no` in an `AlertDialog`.
9. Problems: those of the schema go below their field. A field error of the server goes below the field with that name; `place` and `after` too. `409 cycle` goes below `field_after`. Anything else goes above the button.

## Acceptance
- [ ] `missionFormSchema.test.ts`: values and back for each of the 8 sample missions gives no command; a change of one field gives one `update_mission` with that field alone; a changed roster day gives one `set_days` with that date alone; `once` to `weekly` and back; an end before the start of a window is allowed; a due date before the start is not
- [ ] The journey on both projects, with `setSampleTime`: make a one-time mission with a place and a time; make a roster with two days and a day off; edit one roster day; see both errors of the mockup; leave with changes, keep editing, then discard. `expectAccessible` on each
- [ ] The smallest phone (320 px wide) shows every field without scrolling sideways
- [ ] Every control is at least 44 px high, and inputs at least 16 px in text size

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/MissionForm` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test mission-form` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Deleting (1G), making a place from inside the form, a template or a copy of a mission, natural language.

## Evidence
`docs/evidence/phase-1/1f.md`
