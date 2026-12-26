# Packets evidence

Date: 2026-12-26

| Item | Command | Exit code | Result |
|---|---|---|---|
| Every packet follows the checklist | `python3 scripts/check_packets.py` | 0 | 24 packets, no problems |
| The checker finds mistakes | five planted: a vague word, a text that does not exist, a missing section, a missing file, two owners of one path | 1 | 5 of 5 found |
| The ground for Phase 1 changes nothing yet | `make check` | 0 | 24 browser tests and the Place journey on the real API |

## Step 8: the trial

Two packets of wave 1 went to the cheapest model (Claude Haiku), each in a new session and its own worktree, with one instruction: read `docs/RULES.md` and the packet, do only that packet, and stop. Then the orchestrator ran the checks again, and tests that the workers did not know about.

| Round | Packet | Ended | Own checks | Hidden tests | Lane |
|---|---|---|---|---|---|
| 1 | 1C Mission API | Stopped with a blocker, after about 6 minutes | 3 failures, none in its own code | 13 of 14 | Kept |
| 1 | 1N Navigation | Stopped with a blocker, after about 6 minutes | 2 failures, both the packet's fault | 6 of 8 | Kept |
| 2 | 1C Mission API | **Finished without help** | `make check` exit 0, 145 backend tests | 14 of 14 | Kept |
| 2 | 1N Navigation | **Finished without help** | `make check` exit 0, 30 browser tests | 6 of 8, and 8 of 8 with the packet's numbers corrected | Kept |

Every mistake was in the packets or the ground, not in the workers' code:

| Found by | Mistake | Fixed in |
|---|---|---|
| Worker, 1N | "2D" and "3D" had no text key | `map.json`, packet |
| Worker, 1N | A browser check needed a layer that a later packet puts on the screen | Packets 1N, 1K, 1P |
| Hidden test, 1N | The waypoint line vanished when the theme changed, because of how the packet said to put it back | `MapStage` now keeps the app's own layers |
| Hidden test, 1N | The edge arrow was partly off the screen: margins too small | Packet |
| Looking at a screenshot, 1N | The arrow pointed 45 degrees off: wrong icon | Packets 1N, 1P |
| Worker, 1C | Two tests and the generated API file described the stub, so building the route broke them | The tests ask the code what is a stub; descriptions come from actions only |
| Hidden test, 1C | A new mission that waits for itself gave 400, not 409 | Packet |
| Worker, 1C | An undo could make two missions wait for each other for good | Packet, contract, and 1A never loops |

The same kinds of mistake were looked for in the other 22 packets, and the checklist in `BUILD.md` names them now.

**Not proven:** the last three packet fixes (margins, icon, cycle on undo) were made after round 2. The margins were tested with the worker's code. The other two were not built by anyone yet.

The trial worktrees, their branches and their containers were removed.
