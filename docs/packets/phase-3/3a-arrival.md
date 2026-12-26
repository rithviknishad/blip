# 3A Arrival
Phase 3, wave 1, depends on: nothing
Goal: when I get there, Blip notices and offers "Done", and a bad position never makes it think so.

## Serves
| The player expects | In our app |
|---|---|
| A HUD that gets out of the way | Controls return when a mission needs me |

## Read first
1. `docs/adr/0013-location-private.md`
2. `frontend/src/atoms/position.ts`, `frontend/src/lib/geolocation.ts`, `frontend/src/lib/geo.ts`
3. `frontend/src/components/MissionCard/useMissionActions.ts`
4. `frontend/src/engine/types.ts`
5. `docs/design/messages.en.json`: `mission`
6. `frontend/src/components/Hud/WorldLayer.tsx`

## You own
- `frontend/src/location/`
- One line in `frontend/src/components/Hud/WorldLayer.tsx`
- `frontend/tests/journeys/arrival.spec.ts` and `frontend/tests/fixtures/tracks/`

## Build
1. `arrival.ts`, pure: `step(state, fix, targets, now): { state, arrived: string[], left: string[] }`. A fix counts when its accuracy is under 60 m, or under the radius of the place if that is larger, and it is not older than 30 s. Arrival needs 3 counting fixes inside, over at least 20 s. Leaving needs 3 outside of 1.5 times the radius. A jump of more than 70 m/s is ignored.
2. Targets are places of missions that are `active`, `available`, `overdue`, or `upcoming` within 30 minutes. At most one arrival for each occurrence of a mission.
3. On arrival: record `arrived` with the source `gps`, and one notice: `mission:arrived_prompt`, with "Done". It wakes the HUD. For an `active` mission the card opens if nothing else is open.
4. The position is never stored, sent or logged. Only the verb and the mission are.
5. Two tracks as test data, invented on the sample world: a walk and a ride, one position a second, with a tunnel, a jump, and 200 m errors. `record.ts` in the settings page of a development build writes such a track from a real phone into a file on the phone. It is not in the production build.

## Acceptance
- [ ] Both tracks give exactly the arrivals that their file names, 100 times out of 100
- [ ] Standing next to a place, just outside, for ten minutes with noise gives none
- [ ] The journey plays a track through the browser's position: the notice comes, "Done" completes
- [ ] No request holds a coordinate

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Anything while the app is closed. Unlocking areas (3K).

## Evidence
`docs/evidence/phase-3/3a.md`
