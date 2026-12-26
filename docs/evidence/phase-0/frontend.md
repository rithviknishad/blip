# Phase 0 frontend skeleton evidence

> Written before the pieces were joined. `skeleton.md` has the later results: undo works on the real backend, the API cache in the service worker was removed, and tests bring their own map.
Commit: not committed yet. Run in the working tree on top of `ba9c1b7`, branch `p0/foundation`.
Date: 2026-12-26

Commands run in `frontend/` unless noted. Machine: macOS, Apple M4 Pro, Node 26 on the shell path.

| Acceptance item | Command or screenshot | Exit code | Result |
|---|---|---|---|
| Everything together | `npm run check` | 0 | 8 parts pass in 16.8 s |
| ESLint and Prettier | `npm run lint` | 0 | No problems |
| Types | `npm run typecheck` | 0 | No errors |
| Unit tests | `npm run test` | 0 | 146 tests in 10 files |
| Command contract is current | `npm run contracts:check` | 0 | 12 commands. A changed file gives exit 1 |
| Production build | `npm run build` | 0 | 68 files in the offline copy. `check` finds no mock server code in `dist` |
| Place journey and states, iPhone and desktop | `npm run e2e` | 0 | 24 tests: 12 in WebKit 390x844, 12 in Chromium 1440x900 |
| Place journey, real backend | `npx playwright test --project=real` with `BLIP_E2E_API` | 1 | **Fails at undo.** Create, edit, reopen and delete pass. See "Not run" |
| An AI command with a position is refused | `src/commands/dispatch.test.ts` | 0 | Refused and nothing sent for `text`, `voice`, `suggestion`. Works for `map` |
| Lint rules really refuse | `tests/lint/rules.test.ts` | 0 | Mutations and outbox outside commands, vendor names, colours, fixed text, relative paths |
| Mock server answers like the contract | `src/contracts.test.ts` | 0 | Every operation in `examples/index.json` |
| Accessibility | axe, part of `npm run e2e` | 0 | No violations on the login, list, detail, form, pin and delete screens. One exclusion, see "Surprises" |
| 320 px wide | `npm run e2e`, "the smallest phone fits every screen" | 0 | Nothing wider than the screen |
| Opens with no network | `npm run e2e`, "the app opens without any network" | 0 | Both engines, through the service worker |
| Mock dev server | `npm run dev:mock`, opened in WebKit | 0 | Shows the seeded places |
| Repository rules | `python3 -I scripts/check_repo.py` in the root | 0 | 459 files, no problems |
| Home, night | `frontend/iphone-night-home.png` | | |
| Place list, day | `frontend/iphone-day-list.png` | | |
| One place, night | `frontend/iphone-night-place.png`, `frontend/desktop-night-place.png` | | |
| Form | `frontend/iphone-night-form.png`, `frontend/desktop-day-form.png` | | |
| Pin under a moving map, day | `frontend/iphone-day-pin.png` | | |
| Server out of reach | `frontend/iphone-night-unreachable.png` | | |

The two desktop images have 256 colours to stay under 500 KB, so their gradients show bands that the app does not have.

## Output

`npm run check`

```
> blip-frontend@0.0.0 check
> node scripts/check.mjs

ok   contracts:check 0.3s
ok   build 1.2s
ok   no mock server in dist 
ok   build:mock 1.3s
ok   test 1.9s
ok   typecheck 2.6s
ok   lint 3.4s
ok   e2e 15.6s
Project `real` is skipped: BLIP_E2E_API is not set.


Running 24 tests using 7 workers

  ✓   2 [iphone] › tests/journeys/states.spec.ts:28:1 › a deep link survives the sign-in (1.1s)
  ✓   4 [iphone] › tests/journeys/states.spec.ts:17:1 › a wrong password says so (1.9s)
  ✓   3 [iphone] › tests/journeys/states.spec.ts:78:1 › an empty place book says what to do (2.5s)
  ✓   7 [iphone] › tests/journeys/states.spec.ts:86:1 › a place that is gone says so (2.7s)
  ✓   5 [iphone] › tests/journeys/states.spec.ts:36:1 › saved places open while the server is out of reach (3.4s)
  ✓   6 [iphone] › tests/journeys/states.spec.ts:64:1 › nothing saved and no server: say it and offer another try (3.5s)
  ✓   9 [iphone] › tests/journeys/states.spec.ts:105:3 › I'm here › saves where the phone is (2.0s)
  ✓   8 [iphone] › tests/journeys/states.spec.ts:94:3 › I'm here › offers the pin when the phone refuses (2.8s)
  ✓  12 [iphone] › tests/journeys/states.spec.ts:182:1 › the app opens without any network (1.4s)
  ✓  11 [iphone] › tests/journeys/states.spec.ts:134:1 › the saved spot is the one under the pin (3.5s)
  ✓  15 [desktop] › tests/journeys/states.spec.ts:28:1 › a deep link survives the sign-in (1.3s)
  ✓  14 [desktop] › tests/journeys/states.spec.ts:17:1 › a wrong password says so (1.5s)
  ✓  10 [iphone] › tests/journeys/states.spec.ts:124:1 › the smallest phone fits every screen (5.4s)
  ✓  17 [desktop] › tests/journeys/states.spec.ts:78:1 › an empty place book says what to do (1.7s)
  ✓  18 [desktop] › tests/journeys/states.spec.ts:86:1 › a place that is gone says so (2.0s)
  ✓  16 [desktop] › tests/journeys/states.spec.ts:36:1 › saved places open while the server is out of reach (3.0s)
  ✓  20 [desktop] › tests/journeys/states.spec.ts:105:3 › I'm here › saves where the phone is (1.4s)
  ✓  19 [desktop] › tests/journeys/states.spec.ts:64:1 › nothing saved and no server: say it and offer another try (2.3s)
  ✓   1 [iphone] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (10.4s)
  ✓  24 [desktop] › tests/journeys/states.spec.ts:182:1 › the app opens without any network (1.3s)
  ✓  22 [desktop] › tests/journeys/states.spec.ts:94:3 › I'm here › offers the pin when the phone refuses (2.0s)
  ✓  23 [desktop] › tests/journeys/states.spec.ts:134:1 › the saved spot is the one under the pin (2.4s)
  ✓  21 [desktop] › tests/journeys/states.spec.ts:124:1 › the smallest phone fits every screen (3.7s)
  ✓  13 [desktop] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (8.4s)

  24 passed (15.2s)

All checks passed in 16.8s
```

`npm run test`

```
 Test Files  10 passed (10)
      Tests  146 passed (146)
   Start at  12:18:39
   Duration  1.23s (environment 56%, setup 28%, tests 11%, transform 3%, import 2%)
```

`npm run contracts:check`

```
commands.schema.json is current: 12 commands
```

`npm run build`

```
PWA v2.0.0
mode      injectManifest
format:   es
precache  68 entries (2571.91 KiB)
files generated
  dist/service-worker.js
```

`npx playwright test --project=real`, an excerpt. The address, name and password came from the environment.

```
  ✘  1 [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo (12.4s)
  1) [real] › tests/journeys/place.spec.ts:5:1 › a place from its first pin to undo › undo ─────────
    Error: expect(locator).toBeVisible() failed
    Locator: getByText('Undone', { exact: true })
  1 failed
```

What the backend answered in that run:

```
   1 DELETE /api/v1/place/{id}/ 204
   1 GET /api/v1/event/ 501
   4 GET /api/v1/mission/ 501
   5 GET /api/v1/place/ 200
   2 GET /api/v1/user/me/ 200
   1 PATCH /api/v1/place/{id}/ 200
   1 POST /api/v1/place/ 200
```

## Not run

- **Undo against the real backend.** `event/` and `mission/` still answer 501, because they belong to packet 1C. The journey was not loosened, so `real` stays red until 1C is in. It ran on a throwaway Postgres and Redis, which are removed.
- **A real iPhone.** Only Playwright's WebKit. Not tried: installing to the home screen, safe areas on a device, the on-screen keyboard, VoiceOver.
- **A tile host on another origin.** Tiles came from the same origin. Another host must allow `Range` requests and expose `Content-Range` and `ETag`.
- **An update of the service worker** from one version to the next. That it keeps the map tiles follows from the code (it cleans only the precache) and was not observed.
- **Malayalam.** The texts are complete, but no native speaker has read them.
- **Two worktrees at once.** Ports come from the path of the worktree. Only one worktree was used.

## Surprises

- The tests found six faults that are now fixed:
  1. The map was framed on its middle, but the pin stands higher. A first pick was saved 230 m (iPhone) and 390 m (desktop) north of the framed centre, and picking again without moving the map would have shifted a saved place.
  2. The pin's foot was 2 px off centre, about 2.5 m on each edit.
  3. The "saved" notice covered "Use this spot" for 8 seconds on the desktop.
  4. "Use this spot" did nothing while the map was still loading.
  5. After a reload, saved data counted as fresh, so the app did not ask the server and did not say that it was out of reach.
  6. The map credit was outside every landmark.
- axe skips `[data-base-ui-focus-guard]`. In Safari, Base UI makes its invisible focus traps nameless buttons on purpose, so that VoiceOver cannot leave an open dialog.
- The list of vendor names for ESLint is in `src/voice/providers/vendors.json`, because `check_repo.py` allows such names only in a `providers/` folder.
- `docs/care-map.md` section 11 says never to cache `/api/` answers in the service worker. The packet asks for network first with a cache, so that is what was built. Auth, AI and voice are never cached.
- No case in `engine-cases.json` expects the status `skipped`, which BUILD.md defines.
- The answer to a write does not name its event, so undo first looks for the event by its command ID.
