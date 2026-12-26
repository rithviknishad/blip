# 3E Join up the game layer
Phase 3, wave 4, depends on: 3A, 3B, 3C, 3D, 3F, 3G, 3J, 3K, 2G
Goal: all of it together feels like one game, with sound and touch that I can turn off.

## Serves
| The player expects | In our app |
|---|---|
| Progress | XP, streaks and completion counts, with sound and vibration |
| A mission-complete moment | A short full-width banner, under 2 seconds, never blocking a tap |

## Read first
1. `docs/design/README.md`: "Motion" and "The look in five rules"
2. `docs/adr/0026-quiet-interface.md`
3. `frontend/src/components/Hud/AppLayout.tsx`, `frontend/src/components/Hud/CompleteBanner.tsx`
4. `frontend/src/voice/audio/` (from 2B: one audio context)
5. `frontend/src/components/Settings/SettingsSheet.tsx`
6. `docs/evidence/phase-1/1i.md`

## You own
- `frontend/src/sound/`, one switch each for sound and vibration in the settings
- `frontend/tests/journeys/together.spec.ts`
- Small fixes anywhere, at most 80 changed lines in all, each named in the evidence

## Build
1. Five short sounds, made in code with Web Audio, original, quiet and warm, under 600 ms (the finish under 1.2 s): mission added, started, complete, an area unlocked, something went wrong. No file, no loop, nothing while Blip talks or listens. They respect the silent switch as far as a web page can.
2. Vibration where the browser has it. iPhones have none for web pages: say nothing about it there.
3. Only one notice, one card or one sheet at a time, whichever part it comes from. Write down the order in which they win.
4. One long journey through everything, on both projects and on the real API.

## Acceptance
- [ ] The exit test of Phase 3 in `BUILD.md`
- [ ] No two parts cover each other, at 320, 390, 1024 and 1440 px
- [ ] Off means off, also after a reload

## Checks
| Command | Expect |
|---|---|
| `make check` | exit 0 |

## Out of scope
Music. New screens.

## Evidence
`docs/evidence/phase-3/3e.md`
