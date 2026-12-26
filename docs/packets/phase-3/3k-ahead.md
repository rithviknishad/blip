# 3K Areas ahead of time and by themselves
Phase 3, wave 3, depends on: 3J, 3A, 3L, 2G
Goal: "I'm going to Lisbon on Friday" has Lisbon ready on Friday, and a long ride never runs off the map.

## Serves
| Moment | What the AI does |
|---|---|
| I have something to do | I type or say it in my own words |

## Read first
1. `docs/adr/0025-world-map-areas.md`
2. `frontend/src/components/Area/` and `unlock_area` in `frontend/src/commands/schemas.ts` (from 3J)
3. `backend/blip/ai/prompts/command.md`, `evals/director/cases/requests.json`
4. `frontend/src/location/` (from 3A)
5. `mcp/` (from 3L)
6. `frontend/src/map/areas.ts`

## You own
- `frontend/src/components/Area/auto/`, `backend/blip/ai/prompts/command.md`, `evals/director/cases/requests.json`
- One tool in `mcp/`, one switch in `frontend/src/components/Settings/SettingsSheet.tsx`
- `frontend/tests/journeys/travel.spec.ts`

## Build
1. The director may use `unlock_area` with the name of a city or a place, next to the mission of the same sentence. The app looks the name up and unlocks the cell of its middle and the neighbours within 12 km, at most 4. Two cities of the same name: it asks which.
2. A mission whose place lies on locked ground asks for its cell, once, when it is made or moved.
3. While the app is open: moving over 3 m a second towards locked ground that is less than 10 minutes away asks for the next cell, at most 6 a day, only the cell, never the position. Not when saving data, and only up to 20 MB on a mobile connection. A switch, on by default: "Unlock the map as I travel".
4. An area that was unlocked by itself, is not home, holds no place, and was not looked at for 60 days is removed from the phone. The server keeps it.
5. The MCP server gets `unlock_area` with a name.

## Acceptance
- [ ] 8 new cases in the evaluation, right in at least 90% with the real provider (at most $0.10)
- [ ] A ride along a track over three cells asks for each once, in time, and for no other
- [ ] Standing still or turning around asks for nothing
- [ ] No request but the cell. The limit of the day holds after a reload

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Anything while the app is closed.

## Evidence
`docs/evidence/phase-3/3k.md`
