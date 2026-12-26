# 1I Join up
Phase 1, wave 3, depends on: every other packet of Phase 1, except 1R
Goal: the parts are one app. The exit test of Phase 1 runs by itself, on the mock server and on the real API.

Two people work on this packet at the same time. **Part A** is steps 1 to 4 of Build. **Part B** is steps 5 and 6: it changes nothing in the app, and lists the differences for part A and the orchestrator.

## Serves
Every Phase 1 row of "Game feel" and "AI first" in `BUILD.md`. This packet is where they are seen together.

## Read first
1. `BUILD.md`: the paragraph "Exit test on my phone" under Phase 1
2. `frontend/src/components/Hud/AppLayout.tsx`
3. `frontend/tests/journeys/` (all files) and `frontend/tests/helpers/app.ts`
4. `scripts/check-e2e-real.sh`
5. `backend/blip/users/management/commands/create_owner.py` (copy it for the new command)
6. `docs/contracts/sample-world.json`
7. `docs/design/README.md`: "How each Phase 1 row is met" and "States every screen handles"
8. `docs/evidence/phase-1/`: the "Surprises" of the other packets

## You own
- `frontend/src/components/Hud/AppLayout.tsx`
- `frontend/tests/journeys/day.spec.ts` and `offline.spec.ts`
- `frontend/playwright.config.ts`: `testMatch` of the project `real`
- `backend/blip/world/management/commands/load_sample_world.py` and its test
- `scripts/check-e2e-real.sh`
- Part B: `frontend/scripts/states.mjs`, `docs/evidence/phase-1/states/` and `docs/evidence/phase-1/1i-states.md`
- Part A: small fixes in other folders, at most 60 changed lines in all, each named in the evidence with its reason. A bigger one is a blocker

## Build
1. `load_sample_world <username>`: puts the sample world into an account that has no places, missions or events, or else stops with an error. `--starts <date>` moves all dates so that the sample's Monday, 2026-12-28, becomes that date. It refuses to run with `config.settings.production`.
2. `check-e2e-real.sh`: after `create_owner`, run `load_sample_world` for the account. The project `real` runs `place.spec.ts` and `day.spec.ts`, each with its own account.
3. `day.spec.ts`, on `iphone`, `desktop` and `real`, in this order:
   1. The app opens on the map. The objective is the ferry, and a line says what is next.
   2. One sentence makes two missions. Both land on the map, and one Undo removes both. Do it again.
   3. A week of different times sets each day.
   4. Start the ferry: the line and its distance appear. Directions has the right address. The line, the position and the arrow at the edge of the screen are still there after the map look changes.
   5. Done: the banner, "Unlocked", and the stall is no longer locked. With reduced motion the banner shows without moving, and goes away by itself.
   6. "What now?" opens a mission that is available.
   7. Chores are hidden and shown again.
   8. On `desktop`, start and finish a mission with the keys `s` and `d`.

   On `real`, the text provider is the fake one, whose answer is always the same. There, steps 2, 3 and 6 use the form and the list instead.
4. `offline.spec.ts`, on `iphone` and `desktop`: open the app once, cut the network, reload. The map, the missions, the objective and the plain line are there. The bar says why it is off. Every button that writes is disabled. The network returns, and everything works without a reload.
5. (Part B) Go through the states of the mockups that belong to Phase 1: every screen in `docs/design/screens/build.mjs` except `voice-overlay`. Take one screenshot of the app for each, at 390 px, and put it next to the mockup in `docs/evidence/phase-1/states/index.html`, with one line that names the difference. Pictures are JPEG, 390 px wide, under 60 KB each. The script that takes them stays in `frontend/scripts/states.mjs`, so it can run again. A state that the app cannot reach is named with the reason.
6. (Part B) Measure on the production build with `iphone`: the time until the objective is on the screen, first visit and with the service worker, and the size of the JavaScript before the map. Record them. They have no limit yet.

## Acceptance
- [ ] `day.spec.ts` passes on all three projects, `offline.spec.ts` on two
- [ ] 20 runs of `day.spec.ts` in a row pass (`npx playwright test day --repeat-each=20`)
- [ ] Nothing in the console: `page.on("console")` and `page.on("pageerror")` fail the test on an error or a warning
- [ ] The comparison page shows every Phase 1 state, with every difference named
- [ ] `docs/STATUS.md` lists what only the user can check: S3 on the phone

## Checks
| Command | Expect |
|---|---|
| `make check-e2e-real` | exit 0 |
| `make check` | exit 0 |

## Out of scope
A new feature, a new text, deploying, the real AI provider (1R), changes to a contract.

## Evidence
`docs/evidence/phase-1/1i.md` for part A, `docs/evidence/phase-1/1i-states.md` for part B
