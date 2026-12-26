# 1i-states evidence

Branch: `p1/1ib`
Date: 2026-12-26
Result: **pass for part B. 71 of 72 states reached, 1 not reached (reason below). All checks exit 0.**

## Result

| Item | Result |
|---|---|
| States of the mockups, every screen except `voice-overlay` | 72. 71 reached on the app, with one app picture and one mockup picture each. 1 not reached: `brief-all-clear` |
| Not reached: `brief-all-clear` | The sample missions were moved to 2027, so the ferry is still on the map and the "All clear" tag never shows. The mockup picture is kept, the app picture is missing |
| Pictures | 71 app and 72 mockup JPEGs, 390 px wide, all under 60 KB (`0` over 60 KB) |
| Comparison page | `docs/evidence/phase-1/states/index.html`: 72 rows, one difference line each |
| Time to objective, first visit (median of 5) | 443 ms |
| Time to objective, with service worker (median of 5) | 129 ms |
| JavaScript before the objective (first visit) | 27 files, 651,516 bytes transferred (no limit yet) |
| `make check-repo` | exit 0 |
| `make check-fast path=frontend/scripts` | exit 0. Note: vitest found no test files in `frontend/scripts`, so this check covers formatting and lint only |

## After part B

The orchestrator went through the list of differences. Fixed: "1 days set", places without distances, no way out of "Your missions didn't load", the question that did not say what changes, the hint for a pin on top of the objective, and Blip's line cut in half by a sheet. All app pictures were taken again after that. The offline picture showed an empty map only because the script cut the network before a map had arrived.

Left as they are: "You're at ... Done with it?" is Phase 3. The app tries again by itself when the server is out of reach, so that notice has no button.

## Assumptions and limits

- The packet's "production build" is the mock build (`npm run build:mock`, `dist-mock/`). No backend runs in this worktree, and the mock answers inside the page, so the times include no network time. They are measured on a Mac with a phone-sized viewport, not on a phone.
- Each app picture is taken after the app settles, except the two states that must catch a 1.8 s banner (`map-hud-complete`, `map-hud-unlocked`).
- The daily brief comes from a test answer (`ferry first, then the stall`), because the mock's own brief names a mission the app cannot brief. This is a limit of the mock, not of the app.
- The "production build" measurement used one profile per run, and the service-worker case reloads after install.


## Output

Written by `scripts/evidence.py`.

<!-- run: cd frontend && node scripts/states.mjs -->
### `cd frontend && node scripts/states.mjs`

Exit code **0**, 2026-12-26 18:15, on `2d5fd50` and changes that are not committed.

```text
ok   mission-form-save-failed 38828 bytes q80
[...]
ok   place-book-edit 40958 bytes q80
ok   place-book-delete 38300 bytes q80
ok   pin-drop-moving 51917 bytes q80
ok   pin-drop-gps-denied 40040 bytes q80
ok   pin-drop-gps-weak 37778 bytes q80
ok   login-idle 24149 bytes q80
ok   login-submitting 24547 bytes q80
ok   login-wrong 29219 bytes q80
ok   login-too-many 28014 bytes q80
ok   login-unreachable 27020 bytes q80
ok   settings-normal 41658 bytes q80
ok   settings-ai-off 38974 bytes q80
ok   settings-limit 40424 bytes q80
71 of 72 states reached
pictures over 60 KB: 0
```
<!-- end -->

<!-- run: cd frontend && node scripts/states.mjs --measure -->
### `cd frontend && node scripts/states.mjs --measure`

Exit code **0**, 2026-12-26 18:20, on `2d5fd50` and changes that are not committed.

```text
[...]
    "runsMs": [
      129,
      132,
      109,
      135,
      119
    ],
    "medianMs": 129
  },
  "jsBeforeObjective": {
    "basis": "first visit, first run",
    "files": 27,
    "transferBytes": 651516
  }
}
```
<!-- end -->

<!-- run: make check-repo -->
### `make check-repo`

Exit code **0**, 2026-12-26 18:20, on `2d5fd50` and changes that are not committed.

```text
python3 -I scripts/check_repo.py
check-repo: 930 files, no problems
python3 -I scripts/check_packets.py
check-packets: 24 packets, no problems
```
<!-- end -->

<!-- run: make check-fast path=frontend/scripts -->
### `make check-fast path=frontend/scripts`

Exit code **0**, 2026-12-26 18:20, on `2d5fd50` and changes that are not committed.

```text
scripts/check-fast.sh "frontend/scripts"
Checking formatting...
All matched files use Prettier code style!

 RUN  v5.1.2 /private/tmp/claude-501/s/229219275173/scratchpad/p1/1ib/frontend

No test files found, exiting with code 0

filter: scripts
include: src/**/*.test.{ts,tsx}, tests/lint/**/*.test.ts
exclude:  **/node_modules/**, **/.git/**

check-fast: frontend/scripts passed
```
<!-- end -->
