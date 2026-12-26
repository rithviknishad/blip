# 4E Alerts by time
Phase 4, wave 1, depends on: 3D, 3I, 3L
Goal: with the phone locked in my pocket, I hear that the ferry leaves in 15 minutes, once.

## Serves
| Moment | What the AI does |
|---|---|
| I pass near something open | It speaks up at the right moment |

## Read first
1. `docs/adr/0028-alerts-by-time.md` and `docs/adr/0007-engine-once.md`
2. `frontend/src/engine/`, `frontend/src/world/useWorld.ts`
3. `backend/blip/area/management/commands/` (from 3I: a program beside the API)
4. `frontend/src/service-worker.ts`
5. `frontend/src/components/Settings/SettingsSheet.tsx`
6. `mcp/` (from 3L): where a change ends
7. `deploy/compose.yaml`

## You own
- `backend/blip/alerts/` (a new app with its own migration), `frontend/src/alerts/`
- `frontend/src/service-worker.ts`, for `push` and `notificationclick` only
- One call in `mcp/`, and the program that runs beside the API in `deploy/`
- `frontend/public/locale/en/alerts.json`, `frontend/tests/journeys/alerts.spec.ts`
- Shared: a row in the settings sheet, the base settings, the router, the contract's README, what `make contracts` writes, and the texts in messages.en.json

## Build
1. `planOf(world, settings): Alert[]`, pure, for the next 7 days, at most 60: 15 minutes before a main mission with a time starts, when a mission opens that waited for another one and has under 2 hours left, and once when a main mission becomes overdue. Nothing in the quiet hours (default 22:00 to 07:00) except a mission that starts in them. At most one alert for each mission and kind on a day.
2. `PUT alert/plan/` replaces the plan: `[{mission_id, occurrence_date, kind, at, about}]`. The app sends it after a change, when it opens, and at most once a minute.
3. `alert/subscription/`: POST what the browser gives, DELETE. The server makes its VAPID keys itself at the first start and keeps them in the database.
4. The program beside the API sends what is due, once, in the minute it is due. Never more than 10 minutes late. An answer 404 or 410 removes the subscription. It drops an alert whose mission was changed, finished, skipped or deleted after the plan came.
5. The notification: the title of the mission, and one line in the words of the app. A tap opens the mission. "Done" where the platform shows buttons, through the commands.
6. Settings, "Alerts": a switch, quiet hours, 5, 15 or 30 minutes before, and "Send a test". On an iPhone that has not put Blip on the home screen, it says how. A refused permission says how to change it.
7. No alert text, time or address of a subscription in any log.

## Acceptance
- [ ] Table tests of `planOf`: a roster, a night over midnight, quiet hours, a mission that unlocks, a change of the clock
- [ ] Against a push service of the test's own: the message arrives, decrypts, and says the right thing; never twice, also after a restart
- [ ] The journey in Chromium: switch on, test alert, tap, the mission opens
- [ ] An agent's change over MCP changes the plan

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |
| `deploy/check.sh` | exit 0 |

## Out of scope
Alerts near a place. Email.

## Evidence
`docs/evidence/phase-4/4e.md`
