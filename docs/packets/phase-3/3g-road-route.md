# 3G The line follows the roads
Phase 3, wave 2, depends on: 3H
Goal: the waypoint runs along real streets, like in the game, found on the phone and told to nobody.

## Serves
| The player expects | In our app |
|---|---|
| A route on real roads | The waypoint line follows the roads |

## Read first
1. `docs/adr/0021-waypoint-then-roads.md`
2. `spikes/s7-road-route/route.mjs` (the way it works) and `docs/evidence/phase-3/s7-road-route.md`
3. `frontend/src/map/nav/Waypoint.tsx`, `frontend/src/map/nav/NavLayer.tsx`
4. `frontend/src/map/areas.ts` and how `frontend/src/map/` reads tiles (from 3H)
5. `frontend/src/lib/geo.ts`, `frontend/src/lib/format.ts`

## You own
- `frontend/src/map/route/`
- `frontend/src/map/nav/Waypoint.tsx` and `frontend/src/map/nav/NavLayer.tsx`
- `frontend/tests/journeys/route.spec.ts`

## Build
1. A web worker with the network and the search, written cleanly from the experiment: typed arrays, a binary heap, no copy of a tile kept longer than needed. It gets tile bytes from the page, so that offline areas work too.
2. On foot by default. Over 3 km the way by car, with one-way streets; the start and the goal have to lie in the part of the network where every point reaches every other. No way by car: the way on foot. No way at all, a locked area, or more than 2 s: the straight line, as now.
3. At most 25 km as the crow flies. Tiles in a band around the straight line first, twice as wide if nothing was found.
4. While the user moves: cut off what lies behind. Find a new way only when they are more than 60 m from the line for 10 s, and at most every 15 s.
5. The look: the thick coral line with a soft glow from the design guide, drawn from the user to the goal in 600 ms when a mission starts, under the names and over the streets. With reduced motion it is just there. The last bit from the street to the goal is a dotted line. Distances on the line, in the objective and in lists come from the way when there is one.
6. Nothing about a route is stored, sent or logged.

## Acceptance
- [ ] Tests on a small invented street network: one-way, bridge over a street, two tiles, no way, a ferry
- [ ] On the sample world the ferry's way is at least as long as the straight line, and under 1.6 times as long
- [ ] The journey: start, see the line on the streets, move along it, leave it, see a new one. Offline too
- [ ] The map never stands still for more than 50 ms while a way is looked for
- [ ] Pictures of day, sunset and night that you have looked at

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Turn by turn, traffic, travel times.

## Evidence
`docs/evidence/phase-3/3g.md`
