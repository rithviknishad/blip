# 1K Director bar
Phase 1, wave 2, depends on: 1A, 1J, 1Q
Goal: the largest control on the map takes a sentence, does what it says, and Blip tells me what is next before I ask.

## Serves
| Moment | What the AI does |
|---|---|
| I open the app | One or two sentences on what is next and why, shown on the HUD |
| I have something to do | I type or say it in my own words, in English, or in spoken Malayalam or a mix. It becomes a mission on the map, written in English |
| I say several things at once | "Post the parcel, then the gallery, and move the ferry to 7:15 on Friday" becomes three commands |
| My week changes | "Monday 6:40, Tuesday off, Wednesday to Friday 2 pm" sets each day of a roster in one go, with one Undo |
| I ask "what now?" | It picks one available mission and gives the reason |

**On screen:** the mic and the "Tell me what to do" bar are the largest controls on the map. Adding by form sits one level below.

## Read first
1. `frontend/src/ai/index.ts` and `frontend/src/ai/director.ts` (from 1Q: everything you call)
2. `frontend/src/components/Director/Brief.tsx` and `CommandBar.tsx` (the stubs)
3. `frontend/src/atoms/hud.ts` and `settings.ts`
4. `frontend/public/locale/en/director.json`
5. `docs/design/screens/brief.html` and `command-bar.html` (open every state in a browser)
6. `docs/design/hud.css`: `.brief`, `.bar`, `.say`, `.send`, `.mic`, `.tries`
7. `docs/design/README.md`: "AI first" and "Motion"
8. `frontend/src/lib/undoToast.ts`

## You own
- `frontend/src/components/Director/`
- `frontend/tests/journeys/director.spec.ts`
- `frontend/src/mocks/handlers.ts`, only the two `ai/` answers (see Acceptance)

## Build
1. `useDirector.ts`: one shared state, a jotai atom in this folder: `{ phase: "idle" | "thinking" | "question"; text: string; earlier: EarlierTurn[]; line: string | null; answers: Answer[] }`, and `{ ask, answer, reset }`.
   - `ask(text)` calls `askDirector` with source `text`. While it runs, a second `ask` does nothing. After 15 s it is cancelled and counts as `unavailable`.
   - What happens with each outcome:

     | Outcome | On the screen |
     |---|---|
     | `done` with a batch | The field empties. `line` is `reply`. `showOnMapAtom` gets the IDs of all created and changed missions, and a kind of theirs that is hidden is shown again (`hiddenKindsAtom`). One notice with Undo: `director:days_set` when the batch is one `set_days`, `director:added_one` when it made one mission, `director:added_many` when it made several, otherwise the `reply` |
     | `done` without a batch | The field empties. `line` is `reply`. With a `mission_id`, go to its card |
     | `question` | `phase` is `question`, `line` is the question, `answers` are shown. The field keeps nothing, and `earlier` grows by `{ text, question }`, at most 3 |
     | `list` | Go to `/missions`. With a kind, hide the other two in `hiddenKindsAtom` |
     | `declined`, `cancelled` | The words stay in the field |
     | `failed` | The words stay in the field. A notice: `offline` is `hud:server_unreachable`, `limit` is `director:limit` with the first day of the next month, `unavailable` is `director:failed`, `commands` is the text of `commandErrorText`, with Undo if there is one |
   - `answer(tap)`: `say` asks again with that text. `save_place` runs `dispatch("save_place", { name, category, search_result_id })` and then asks again with the name of the place. `drop_pin` puts the first text of `earlier` back into the field and goes to `/places/new`.
   - Any new text while a question is open counts as its answer. Closing the question (`actions.close`) drops it.
2. `useBrief.ts`: when AI is on, online, `world.ready` and `canBrief(world)`: ask `fetchBrief` with TanStack Query, key `["brief", briefKey(world)]`, `staleTime` 10 minutes, no retry. Write `briefNextAtom`, and null when there is no brief.
3. `Brief.tsx`: a `p` with class `brief glass`, with `BlipMark` and one of these, the first that applies:
   1. `line` of `useDirector`, until 60 s after it came or until the next `ask`
   2. `director:thinking` while asking
   3. the brief: `headline` and `reason`
   4. `plainLine(world)`. It shows at once and the brief replaces it. There is no loading text when there is a plain line
   5. `director:brief_loading` while the world is not ready

   `aria-live="polite"`. At most 6 lines, then it scrolls (4 at first, which cut real answers). Not shown while there are no missions: 1P shows the empty state.
4. `CommandBar.tsx`: a `form` with class `bar`. `AppLayout` places it, and the brief, and lifts both over the on-screen keyboard: no `top`, `bottom` or `--keyboard` here.
   - `label` with class `say glass` (and `has` with text), an `input` with `aria-label` and placeholder `director:bar_label`, `enterKeyHint="send"`, `maxLength` 2000, `autoComplete="off"`, `data-key="/"`, and a submit button with class `send` and the name `director:send`.
   - The mic: class `mic`, name `voice:talk`. In Phase 1 a tap focuses the field, which opens the keyboard with its own dictation.
   - Above the bar, a row with class `tries`: the answers while there is a question (`role="group"`, `director:answers`), or, while the field has the focus and is empty, up to 3 suggestions (`director:suggestions`): `try_now`, `try_add`, and `try_week` when there is a `roster` mission, with its title. A tap on a suggestion fills the field and does not send it.
   - `barTextAtom` fills the field, gives it the focus, and is set back to null.
   - Hidden while `pickingAtom` is true, or on a phone while a sheet or a card takes its place (`mapInsetsAtom.bottom` over 0).
5. AI off (`aiOnAtom` false, or `ai/status/` says `off` or `limit_reached`): the field and the mic are disabled, no `ai/` route is called, and above the bar one line says `director:off_by_you`, `director:off` or `director:limit`, with a link to `/missions/new` (`director:add_by_form`). Offline is the same with `common:connection.offline`, or `hud:server_unreachable` when only the API is out of reach. While a sheet is open beside the map (`mapInsetsAtom.left` over 0) the line is left out, because the sheet says it: one notice, never two.

## Acceptance
- [ ] `useDirector.test.tsx` has one test for each row of the outcome table, each kind of answer, the 15 s limit, and a second `ask` while the first runs
- [ ] `Brief.test.tsx`: the plain line first, then the brief; a brief that names a locked mission is not shown; a line of the director, and its end after 60 s
- [ ] With AI off, no request to `ai/command/` or `ai/brief/` is sent (assert on the mock server)
- [ ] The journey on both projects, with answers set as described below: two missions from one sentence give one notice with their number, and Undo says "Undone" (1I checks that they land on the map); a question, a tap on an answer, the mission; a delete that asks first; an answer that fails and leaves the words; AI off. `expectAccessible` on the question and on AI off
- [ ] On the iPhone project the bar and the mic are at least 64 px high, and no other control on the map is larger

The mock server runs inside the page, so `page.route` does not see its requests. In `handlers.ts`, let `ai/command/` and `ai/brief/` take their next answer from a JSON list in `sessionStorage`, under `blip.mock.ai.command` and `blip.mock.ai.brief`: `{ "status": 200, "body": {...} }`, first one first. Without that key, the answers stay as they are.

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/components/Director` | exit 0 |
| `cd frontend && npm run build:mock && npx playwright test director` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Voice (Phase 2), a history of the conversation, streaming the answer, changing a prompt, side missions.

## Evidence
`docs/evidence/phase-1/1k.md`
