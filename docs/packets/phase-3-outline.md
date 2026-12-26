# Phase 3: outlines

Not ready to build. The orchestrator turns each into a full packet when Phase 2 has passed, using what Phases 1 and 2 taught.

| Packet | Goal | Owns | Must settle first |
|---|---|---|---|
| 3A Arrival | "You're at the gallery. Done with it?" appears while the app is open, and bad GPS never triggers it | `frontend/src/location/` | How many good readings make an arrival: record a real walk and a ride first. Uses `arrival_radius_m`, sends `record` `arrived`, shows `mission.arrived_prompt` |
| 3B Fog of war | The map clears where I have been, on this device only | `frontend/src/map/fog/` | Cell size and storage for a year of movement, and its speed on the phone (S3). Export and delete are part of it. New texts for "discovered" |
| 3C Progress | XP, streaks and counts, worked out from events and never stored | `frontend/src/progress/` | `for_status=true` leaves out old events, so it needs a route that counts, or all history. How a streak treats a day off in a roster |
| 3D Offline writes | Changes made without a connection arrive once and in order | `frontend/src/commands/outbox/` | What to do when the server refuses a change that already shows. `Blip-Command-Id` and client IDs are ready for it |
| 3F Side missions | With an hour free, "?" markers offer something worth doing nearby | `frontend/src/ai/side-missions/`, a prompt, a route | A contract for the answer: only IDs from the place book or from search results. Source `suggestion`. How often it may ask, within the budget |
| 3G Road route | The waypoint line follows real roads | `deploy/routing/`, backend `route` module, `frontend/src/map/route/` | ADR 21: Valhalla or OSRM, memory on the cluster, and how the position reaches our own server without being logged |
| 3E Join up | All six together, with sound and vibration that can be turned off | map page, `tests/journeys/` | Sounds: made for Blip or freely licensed. Settings for both |

**Order:** 3A to 3D, 3F and 3G in parallel, then 3E.

**Exit test:** `BUILD.md`, Phase 3.
