# 1Q Director core
Phase 1, wave 1, depends on: nothing. Its tests use a hand-made `World`
Goal: plain functions that show the AI the day, check what it says, run what it proposes, and find the next mission without it.

## Serves
| Moment | What the AI does |
|---|---|
| I say several things at once | "Post the parcel, then the gallery, and move the ferry to 7:15 on Friday" becomes three commands |
| I ask "what now?" | It picks one available mission and gives the reason |

## Read first
1. `docs/contracts/README.md`: "AI", "Snapshot" with its rules and checks, "Commands" and "Refs"
2. `frontend/src/ai/types.ts` and `frontend/src/world/types.ts` (both frozen)
3. `frontend/src/types/ai/aiApi.ts` and `frontend/src/Utils/request/query.ts`
4. `frontend/src/commands/types.ts` and `frontend/src/commands/index.ts`
5. `frontend/src/commands/dispatch.test.ts`, the first 80 lines (how to test on the mock server)
6. `frontend/src/lib/format.ts` (`roughDistance`)
7. `BUILD.md`, only the paragraph that starts with "**The brief** returns"

## You own
`frontend/src/ai/`, except `types.ts`

## Build
1. `snapshot.ts`: `buildSnapshot(world: World): Snapshot`, following every rule in the contract.
   - `now` is `world.local_now`. `weekday` is its English name.
   - Missions: at most 60, in the order the contract gives. `place` is `place_read.name`. `distance` is `roughDistance(distance_m)`. `repeats` is `recurrence.type`.
   - `next_days` needs to know which dates occur. Do not write that rule again: call `deriveStatus` from `@/engine` for the mission without events and predecessors, once for each of the 7 dates, with ``now: `${date}T23:59:00Z` `` and `timezone: "UTC"` (the engine compares wall clocks only). Take the date if `occurrence_date` is that date. The times come from the override of that date, or else from the mission.
   - `ends_at` at `T00:00` becomes `T23:59` of the day before.
   - Places: at most 100, nearest first, then by name.
   - Build every object field by field. Never spread a mission or a place: that is how a note or a coordinate would leak.
2. `plainNext.ts`: `plainNext(world: World): WorldMission | null`. The first match of: `active`; `overdue`; an `available` `main`; an `upcoming` `main` that starts today within 2 hours; any other `available`, earliest `ends_at` first (null last), then `main`, `chore`, `exploration`; the next `upcoming`. Ties: earlier `starts_at`, then `title`.
3. `plainLine.ts`: `plainLine(world: World): string`, a finished sentence: `hud:offline_plain_next`, or `director:brief_none` when nothing is next. For `plainNext`: `title`, and `time` is `whenText(starts_at)` when `upcoming`, "now" from `hud:now` when `active` or `available`, `hud:overdue` when `overdue`. Everything this packet returns is finished text, made with `i18n.t` as in `lib/undoToast.ts`.
4. `brief.ts`:
   - `canBrief(world): boolean`: some mission is `active`, `overdue`, `available` or `upcoming`.
   - `checkBrief(brief: Brief, world: World): Brief | null`: null when `next_mission_id` is null, unknown, or not in one of those four statuses. Unknown IDs leave `order`.
   - `briefKey(world): string`: changes only when the answer could change. Join the ID and status of every mission that is not `dormant`, sorted, and the local date.
   - `fetchBrief(world, signal): Promise<Brief | null>`: `aiApi.brief` through `query`, with a limit of 6 s, then `checkBrief`. Null after any failure.
5. `director.ts`:
   ```ts
   export interface Answer {
     label: string;
     /** What a tap does. */
     tap:
       | { type: "say"; text: string }
       | { type: "save_place"; result: PlaceSearchResult }
       | { type: "drop_pin" };
   }
   export type Outcome =
     | { type: "done"; reply: string; mission_id: string | null; batch: BatchResult | null }
     | { type: "question"; question: string; answers: Answer[] }
     | { type: "list"; kind: MissionKind | null }
     | { type: "declined" }
     | { type: "cancelled" }
     | { type: "failed"; reason: "offline" | "limit" | "unavailable" | "commands"; error: CommandError | null; undo: UndoHandle | null };
   export function askDirector(input: {
     text: string; earlier: EarlierTurn[]; source: "text" | "voice"; world: World; signal?: AbortSignal;
   }): Promise<Outcome>;
   ```
   - Send `{ text, earlier, snapshot, source }`. `NetworkError` is `offline`. `HTTPError` with type `spending_limit` is `limit`. Anything else is `unavailable`.
   - An answer without `commands`, `reply` and `question` is `unavailable`.
   - With a `question`: if there is a `find_place`, run it with `dispatch` and make up to 3 `save_place` answers (label: the name and the address), then `drop_pin` (`director:drop_pin`) and `say` (`director:nowhere_special`). A search that fails gives only the last two. Without `find_place`, one `say` for each of `options`.
   - Only `list_missions`: `list`, with its `kind`.
   - Otherwise leave out `find_place` and `list_missions` and run the rest with `dispatchBatch(commands, { source })`. All worked: `done`. The user said no: `declined`. Else `failed`, reason `commands`, with the first error that is not `not_run`, and the batch's `undo`.
   - No commands: `done` with `batch: null`.
6. `index.ts` exports all of the above.

## Acceptance
- [ ] `snapshot.test.ts`: the sample ferry on Monday 6:20 gives the example in the contract, apart from the distance; the order and both limits; midnight; an override that cancels a day; and one test that puts a unique word into every `notes` and `aliases`, and every coordinate, and finds none of the notes and coordinates in the JSON
- [ ] `plainNext.test.ts`: one test for each of the 6 rules against the rule below it, ties, and nothing left
- [ ] `brief.test.ts`: each status for `next_mission_id`, an unknown ID, a timeout, and that `briefKey` stays the same when only the clock moves
- [ ] `director.test.ts` on the mock server, with `server.use(...)` for the answers: three commands with a `ref` make one batch and one undo; a delete that is declined; a question with a search, with options, with a failed search; every reason for `failed`; a second command that fails leaves an `undo`
- [ ] Nothing in `src/ai/` imports a component

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/ai` | exit 0 |
| `make check` | exit 0 |

Until 1A is merged, `deriveStatus` throws. In your tests replace it: `vi.mock("@/engine", ...)` with a function that answers for the dates the test needs.

## Out of scope
Anything on the screen (1K, 1P), prompts, voice, keeping a conversation after the outcome.

## Evidence
`docs/evidence/phase-1/1q.md`
