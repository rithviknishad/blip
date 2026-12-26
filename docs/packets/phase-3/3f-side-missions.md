# 3F Side missions
Phase 3, wave 2, depends on: 3H
Goal: with an hour free, Blip knows something nice nearby, and it is only ever an offer.

## Serves
| Moment | What the AI does |
|---|---|
| I have free time | It offers side missions as "?" markers. They become missions only when I accept |

## Read first
1. `docs/contracts/README.md`: "AI", "Snapshot"
2. `backend/blip/ai/service.py`, `backend/blip/ai/checks.py`, `backend/blip/ai/prompts/brief.md`
3. `backend/blip/place_search/providers/osm.py`
4. `frontend/src/ai/director.ts`, `frontend/src/ai/snapshot.ts`
5. `frontend/src/map/markers/MissionMarker.tsx`, `docs/design/markers.mjs`: `suggestion`
6. `evals/director/README.md`

## You own
- `frontend/src/ai/side-missions/`, `frontend/src/map/markers/SuggestionMarker.tsx`, one line in `frontend/src/components/Hud/WorldLayer.tsx`
- `backend/blip/ai/`, for one new route and `backend/blip/ai/prompts/suggest.md`
- `backend/blip/place_search/`, for one new route
- Shared by this wave, add only your own entry: both routes in the contract's README and the router, what `make contracts` writes, a switch in the settings sheet, and the texts in messages.en.json
- `evals/director/cases/suggest.json` and what runs it
- `frontend/public/locale/en/suggest.json`, `frontend/tests/journeys/side-missions.spec.ts`

## Build
1. When: the user asks ("I have an hour free"), or the engine sees at least 45 minutes until the next mission, nothing is overdue, the app is open, and Blip has not offered anything for 3 hours. At most 3 offers a day by itself. A switch in the settings of the AI turns the second kind off.
2. What may be offered: places of the place book that were not visited in the last 14 days, and results of `GET place/nearby/?near=lat,lng&kind=`. That route finds parks, viewpoints, cafes, museums and markets with a name, around a point that is rounded to two decimals (about 1 km), from OpenStreetMap, cached for a week, with the rules of its server respected (one request a second, a clear User-Agent). The map tiles of an unlocked area hold such places too: use them first, and ask the server only when they give fewer than 5.
3. `POST ai/suggest/` takes the snapshot, the free minutes, and at most 20 candidates `{ref, name, category, distance, open_until}`. It returns at most 3 `{ref, title, reason}`. Any other ref is refused. Titles start with a verb, as missions do.
4. On the map: "?" markers in the colour `--kind-suggestion`. A tap opens a small card with title, reason, distance, "Add" and "Not now". "Add" creates an exploration mission through the commands, with the source `suggestion`, and its place if it is new. "Not now" hides that place for 30 days, on this device.
5. With the AI off, asking gives the three nearest open places of the place book, with a plain reason.

## Acceptance
- [ ] Nothing is ever saved without a tap or a yes, and every offer names a real candidate: tested, also with an AI that lies
- [ ] The engine's rule for free time has table tests, among them a night, a roster, and a mission that waits
- [ ] `make eval-director` runs the new cases with the fake and, once, with the real provider (at most $0.10): at least 90% right, none closed, none too far for the time
- [ ] The journey: ask, see markers, add one, undo

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Ratings, pictures, prices, events.

## Evidence
`docs/evidence/phase-3/3f.md`
