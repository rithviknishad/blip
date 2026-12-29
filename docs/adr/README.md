# Decisions

One file per decision, using the template in `BUILD.md`. "Accepted" here means the evidence is in; the user's approval at the end of Phase 0 is recorded in `docs/STATUS.md`.

| No. | Decision | Status |
|---|---|---|
| [0001](0001-one-repo.md) | One repository, each half laid out like its Care repo | Accepted |
| [0002](0002-backend-stack.md) | Django, DRF, Pydantic, Postgres and Redis, managed with uv | Accepted |
| [0003](0003-frontend-stack.md) | One installable React web app, iPhone first, with its own desktop layout | Accepted |
| [0004](0004-care-parts-left-out.md) | Leave out Care's hospital and multi-tenant parts | Accepted |
| [0005](0005-partial-updates.md) | Updates change only the fields that were sent | Accepted |
| [0006](0006-one-command-layer.md) | Every write goes through one command layer | Accepted |
| [0007](0007-engine-once.md) | The mission engine exists once, in TypeScript, as a pure function | Accepted |
| [0008](0008-append-only-events.md) | Events are append-only, and undo adds an event | Accepted |
| [0009](0009-maplibre-protomaps.md) | MapLibre with a self-hosted Protomaps extract | Accepted |
| [0010](0010-places-and-search.md) | My own place book first, then OpenStreetMap search | Accepted |
| [0011](0011-directions-by-url.md) | Directions open Google Maps by URL | Accepted |
| [0012](0012-voice-cascade.md) | Voice is ears and a mouth around the text director | Accepted, delay still too long |
| [0013](0013-location-private.md) | Raw location stays on the device | Accepted |
| [0014](0014-jwt-login.md) | Care-style JWT login, with an account made by a command | Accepted |
| [0015](0015-hosting-split.md) | Public page, private API | Accepted |
| [0016](0016-themes-by-hour.md) | Day, sunset and night maps that follow the time | Accepted |
| [0017](0017-capacitor-later.md) | The native shell is Capacitor, in Phase 4 only | Proposed, unverified |
| [0018](0018-english-on-screen.md) | Everything on screen is in English; speech may be in any language | Accepted |
| [0019](0019-ai-first.md) | AI is the main interface from Phase 1 | Accepted |
| [0020](0020-snapshot-in-commands-out.md) | The AI sees a snapshot and returns checked commands | Accepted |
| [0021](0021-waypoint-then-roads.md) | A straight waypoint line first, real roads in Phase 3 | Proposed, unverified |
| [0022](0022-schedules.md) | Repeat patterns, per-date times, and a roster type | Accepted |
| [0023](0023-swappable-ai.md) | Every AI vendor sits behind an adapter chosen by a setting | Accepted |
| [0024](0024-anyone-can-run-it.md) | Docker Compose first, one front door, tied to no server | Accepted |
| [0025](0025-world-map-areas.md) | The whole world at low zoom, and areas that unlock | Accepted |
| [0026](0026-quiet-interface.md) | A quiet interface over a loud map | Accepted |
| [0027](0027-agents-over-mcp.md) | Agents talk to Blip over MCP, with keys of their own | Accepted |
| [0028](0028-alerts-by-time.md) | Alerts at a time with web push, planned by the app | Accepted |
| [0029](0029-chapters.md) | Chapters hold missions together, one is in focus, and lists only remind | Accepted |
| [0030](0030-push-to-talk.md) | Push to talk: the user says when a sentence begins and ends | Accepted |
| [0031](0031-places-nearby.md) | A kind of place around me: the AI names it, and the map of the device has it | Accepted |
