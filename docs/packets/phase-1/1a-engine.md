# 1A Engine and world
Phase 1, wave 1, depends on: nothing
Goal: one pure function works out every mission's status, and one hook gives every screen the joined-up day.

## Serves
None, supporting work. Every marker, list, card and AI answer reads its result.

## Read first
1. `BUILD.md`, only the part "### Mission engine"
2. `frontend/src/engine/types.ts` (frozen: your input and output)
3. `docs/contracts/engine-cases.json`: read `note` and the first 3 cases, not all of them
4. `frontend/src/world/types.ts` (frozen)
5. `frontend/src/Utils/request/queries.ts`
6. `frontend/src/lib/dates.ts` and `frontend/src/lib/geo.ts`
7. `frontend/src/map/theme.ts`: `useMapTheme` shows how to tick with the clock

## You own
- `frontend/src/engine/`, except `types.ts`
- `frontend/src/world/`, except `types.ts`

Do not open `spikes/engine/` or `docs/design/prototype/engine.mjs`. The value of your engine is that it was written from the rules alone.

## Build
1. `frontend/src/engine/time.ts`. All local times are text, `YYYY-MM-DDTHH:MM`, and compare as text. Export:
   - `localDateTime(now: string, timezone: string): LocalDateTime`, the wall clock of an instant. Use `Intl.DateTimeFormat`, as `lib/dates.ts` does.
   - `addDays(date: string, days: number): string`, `isoWeekday(date: string): number` (1 is Monday), `daysBetween(from: string, to: string): number`. Use UTC dates inside, so a clock change cannot shift a day.
2. `frontend/src/engine/occurrence.ts`:
   - `occursOn(mission: EngineMission, date: string): boolean`
   - `windowOn(mission: EngineMission, date: string): { starts_at: LocalDateTime; ends_at: LocalDateTime | null; crosses: boolean }`. No `window_start` means `00:00`. An override replaces both times, so its null means none. `once` ignores overrides.
   - `isOpenAt(place: EnginePlace | null, at: LocalDateTime): boolean`. No place or no rules means open. Look at the rules of that date and of the day before.
   - `nextOpening(place: EnginePlace, after: LocalDateTime): LocalDateTime | null`, looking 7 days ahead.
3. `frontend/src/engine/index.ts`: replace the two stubs. Keep their signatures and the `export type *` line. `deriveWorld` derives predecessors first, each mission once. The server allows no cycle in `after`. If one comes anyway, leave out the link that closes it: never loop.
4. What each status returns besides `status`. A field that is not named is null, and `waiting_for` is then `[]`:

   | Status | Fields |
   |---|---|
   | `dormant`, no occurrence now | `unlocks_at`: start of the next occurrence after today, looking 400 days ahead, or null |
   | `dormant`, `once` in the future | `occurrence_date`, `starts_at`, `ends_at`, `unlocks_at` = `starts_at` |
   | `upcoming` | `occurrence_date`, `starts_at`, `ends_at`, `unlocks_at` = `starts_at` |
   | `locked`, `waiting_for` | `occurrence_date`, `starts_at`, `ends_at`, `reason`, `waiting_for` in the order of `after` |
   | `locked`, `place_closed` | `occurrence_date`, `starts_at`, `ends_at`, `reason`, `unlocks_at` = next opening |
   | every other status | `occurrence_date`, `starts_at`, `ends_at` |

   For `once`, `ends_at` is the deadline (see "The deadline" in BUILD.md), or null without one.
5. Events: drop those that a `undone` event names in `reverts`. Of `started`, `completed` and `skipped` for the mission and date, the latest `occurred_at` wins. Compare instants, not text. If two are equal, the larger `id` wins.
6. `frontend/src/world/joinWorld.ts`: `joinWorld(input: { missions: MissionRead[]; places: PlaceRead[]; events: EventRead[]; now: Date; timezone: string; position: Coordinates | null }): Omit<World, "ready" | "failed">`. Calls `deriveWorld` once and `metresBetween` for `distance_m`.
7. `frontend/src/world/useWorld.ts`: replace the stub.
   - Data: `queries.missions()`, `queries.places()`, `queries.events()`, `queries.me()`. Position: `positionAtom` in `@/atoms/position`.
   - `now` moves every 30 s, when the page becomes visible, and when `events` or `missions` change.
   - `ready` is true when all four have data. `failed` is true when `ready` is false and one has an error. Until `ready`, return empty lists.
   - Memoise with `useMemo`, so the same input returns the same object.

## Acceptance
- [ ] All cases in `engine-cases.json` pass in `frontend/src/engine/engine.test.ts`, one `it` for each, named by `rule` and `title`. Build each case the way `note` says. Compare the whole result with `toEqual`
- [ ] No file in `frontend/src/engine/` calls `Date.now()`, `new Date()` without an argument, or imports React, jotai or `@/Utils`
- [ ] `deriveWorld` gives the same result for missions and events in any order (one test that shuffles), and it ends for two missions that wait for each other
- [ ] `frontend/src/world/world.test.tsx`: `joinWorld` joins places and distances; `useWorld` is not ready at first, then ready, and changes after `dispatch("complete", ...)` on the mock server. Wrap it in `QueryClientProvider` with the shared `queryClient`. Set the clock with `vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-28T00:50:00Z") })`: only the date is fake, so requests still finish. Undo it with `vi.useRealTimers()` after each test

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/engine` | exit 0, a test for each case |
| `make check-fast path=frontend/src/world` | exit 0 |
| `grep -rnE "Date\.now\(\)|new Date\(\)" frontend/src/engine` | no output |
| `make check` | exit 0 |

## Out of scope
Notifications, any new field or status, caching between calls, a screen. If a case seems wrong, write a blocker. Never change the case.

## Evidence
`docs/evidence/phase-1/1a.md`
