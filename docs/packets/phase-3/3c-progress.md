# 3C Progress
Phase 3, wave 1, depends on: nothing
Goal: finishing things adds up, quietly: points, a streak and counts, always worked out from what happened.

## Serves
| The player expects | In our app |
|---|---|
| Progress | XP, streaks and completion counts, with sound and vibration |

## Read first
1. `docs/adr/0008-append-only-events.md` and `docs/adr/0026-quiet-interface.md`
2. `docs/contracts/README.md`: "Event"
3. `frontend/src/engine/` and `docs/contracts/engine-cases.json`
4. `frontend/src/components/MissionList/MissionListSheet.tsx`, `frontend/src/components/Desktop/Board.tsx`
5. `backend/blip/world/api/viewsets/event.py`

## You own
- `frontend/src/progress/`, `frontend/public/locale/en/progress.json`
- One line each in `frontend/src/components/MissionList/MissionListSheet.tsx` and `frontend/src/components/Desktop/Board.tsx`
- `backend/blip/world/api/viewsets/event.py`, and its tests
- Shared by this wave, add only your own entry: one filter in the contract's README, what `make contracts` writes, and the texts in messages.en.json
- `frontend/tests/journeys/progress.spec.ts`

## Build
1. `GET event/?verb=completed&counted=true`: completions that were not undone, oldest first, so that the client gets all history in few pages. Write it into the contract.
2. `progress.ts`, pure: `progressOf(completions, missions, today): { points, level, into_level, streak, best_streak, done_today, done_week, by_kind }`. Points: main 30, exploration 20, chore 10. A level needs 100 points more than the one before.
3. A streak counts days on which something was finished. A day on which nothing could be done (no mission was due or open that day, or a roster day off) neither breaks nor adds. Today without a finish does not break it yet.
4. One quiet line at the top of the mission list and of the board: level, points to the next one as a thin bar, the streak. A tap opens a sheet with this week by kind and the best streak. No confetti. Nothing on the map.
5. A deleted mission keeps its points. An undone one loses them.

## Acceptance
- [ ] Table tests of `progressOf`: none, an undo, a roster day off, midnight in the user's timezone, a deleted mission, a year of data in under 20 ms
- [ ] The journey: finish the ferry, the points rise, undo, they fall
- [ ] Works offline from what was saved

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Sound and vibration (3E). Badges, ranks with names, comparisons with other people.

## Evidence
`docs/evidence/phase-3/3c.md`
