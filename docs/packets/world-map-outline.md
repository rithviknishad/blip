# World map: outline

Not ready to build. It waits for the user's yes. Then the orchestrator turns each row into a full packet. The decision is ADR 0025, and the numbers are in `docs/evidence/world-map/s6.md`.

Goal: nowhere on Earth looks broken. Areas without detail look locked, and unlock when their detail arrives.

## Packets

| Packet | Goal | Owns | Must settle first |
|---|---|---|---|
| W1 World and locked look | The whole planet is always there, also offline. Locked ground is dimmed with a soft edge, in 2D and 3D, in all three looks | `frontend/src/map/`, `frontend/src/lib/tileCache.ts`, a frozen design page for the look | The look itself, as a mockup for the user. At night the difference is weak in the experiment |
| W2 Areas on the server | `area/` lists, requests and removes areas. A background process cuts one at a time. The world file is made at the first start | `backend/blip/area/`, `deploy/`, contract and migration by the orchestrator | Nothing |
| W3 Unlock and keep | "Unlock this area" on locked ground, with waiting, failed and retry. It clears with a short animation. Settings lists areas and their sizes, and removes them | `frontend/src/components/Area/`, `frontend/src/commands/` (one command to unlock, one to remove, one to choose the home area) | S3: how much the iPhone stores |
| W4 Ahead of time | "I'm going to Lisbon on Friday" unlocks Lisbon. A mission on locked ground asks for its area | prompt, AI commands, evaluation cases | Which cells belong to a city: the one under its middle, or also its neighbours |
| W5 By itself | While Blip is open and moves towards locked ground, it asks for that area | `frontend/src/location/` | Battery and data use on a real trip |

**Order:** W1 and W2 at the same time, then W3. Then the user tries it on the phone. W4 and W5 after that.

## What the measurements say

| Question | Answer |
|---|---|
| World map | Zoom 5: 15 MB. Zoom 6: 45 MB. Zoom 7: 191 MB |
| One area with streets and buildings | Tokyo 71 MB, Paris 60 MB, New York 38 MB, Mexico City 14 MB, an Alpine valley 6 MB, farmland 2 MB, desert 21 kB |
| Time to cut one | 14 to 25 seconds, with 25 MB of memory |
| Space on the server | 2 GB, the size of the map volume now, holds 28 areas like Tokyo, or hundreds of ordinary ones |
| Space on the iPhone | WebKit's policy allows a web app up to 60% of the disk. **Not measured on a phone.** It may delete everything when space runs out, unless it grants `persist()`, which it decides by itself |
| Builds of the planet | Removed after a week, except the last one of each version. So there is always one to fall back on |
| Neighbouring areas | No seam: 0 pixels differ from one file that holds both |
| Unlocking on screen | 17 ms for each frame in Safari's engine. Chrome's test browser stuttered, up to 200 ms |

## Rules for the packets

- The phone sends the name of an area, never a position. No log holds the name of an area. The AI gets the names of places only.
- The server checks the name, and refuses more than 40 areas, 2 GB in all or 150 MB for one. These are settings. One area is cut at a time.
- A cut goes into a new file and gets its name at the end, so nobody reads half an area. If the newest build is gone, the list of builds names another one.
- An area is asked for once. A failed one can be tried again. Asking twice gives the same area.
- The home area is chosen by the user. It is never removed automatically, on the server or the phone.
- When the phone has deleted its areas, Blip says so once and offers to load them again. The world map loads again by itself.
- Markers, missions and pins lie above the dimming, and work on locked ground.
- The soft edge lies inside the unlocked area, because outside it there is no detail to show. Between two unlocked neighbours there is no edge.
- Below zoom 6 all names come from the world. Above, names inside an unlocked area come from the detail, so that none stands twice. The experiment gets this wrong at zoom 5.
- With reduced motion nothing animates.
- The map file of an existing installation goes on working until its areas are cut.

## To know before starting

- **Fog of war (3B) wants the same effect** for "where I have been". Two kinds of dimming on one map would confuse. Proposal: one layer and one look. "Locked" means no detail yet. 3B later adds only a mark for places that were visited.
- **Mission times are wrong while travelling.** All times are read in the one time zone of the account. In a city five hours away, "opens at 09:00" is judged five hours off. Changing the zone in Settings moves the missions at home instead. This is not part of these packets, and needs its own decision, such as a time zone for each place.
- iOS gives a web app no position in the background. W5 works only while Blip is open.
- The brief asked for the free disk space of one particular cluster. Blip is tied to no server any more (ADR 0024), so the guide will name the space it needs instead.

## Done when

- No view of the Earth shows empty background, at any zoom, online or offline.
- A locked area can be asked for, unlocks visibly, and works offline afterwards.
- Tests cover locked, waiting, failed, unlocked and offline, on both projects.
- `make check`, `deploy/check.sh` and `deploy/check-cluster.sh` pass, with evidence.
