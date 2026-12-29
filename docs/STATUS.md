# Status

**Phases 0 to 3 are built, and so are the alerts by time of Phase 4.** What is left of Phase 4 is the native iPhone app (alerts near a place), which needs Xcode and a paid Apple account.

On 2026-12-26 the user approved Phase 0, with one change: no interface text in Malayalam (ADR 0018). The same day they asked for everything that was open, and dropped the tests on a real iPhone. Nothing waits for those. They stay named as not run.

## Phases 2 to 4

| Packet | State | Evidence | Reviewer result |
|---|---|---|---|
| 2A Voice routes | Merged | `docs/evidence/phase-2/2a.md` | By the orchestrator |
| 2B Audio, 2E Speech adapter | Merged | `2b.md`, `2e.md` | By the orchestrator. A late start of the session, fixed |
| 2C Replan, 2D Overlay | Merged | `2c.md`, `2d.md` | A yes is asked for a whole batch now, not for one part of it |
| 2F Voice evaluation | Merged | `2f.md` | 100% of the spoken requests right in a quiet room, 74% on a loud street |
| 2G Join up voice | Merged | `2g.md` | By the orchestrator |
| The quiet look | Merged | `docs/evidence/phase-2/look/` | ADR 0026 |
| 3A Arrival | Merged | `docs/evidence/phase-3/3a.md` | By the orchestrator |
| 3B Where I have been | Merged | `3b.md` | The glow was 300 to 600 m wide, made finer |
| 3C Progress, 3D Changes without a connection | Merged | `3c.md`, `3d.md` | The queue stood in the way of agents, moved |
| 3E Join up the game layer, with sound | Merged | `3e.md` | By the orchestrator. Notices no longer cover other parts, and a mission finished by a sentence has its banner |
| 3F Side missions | Merged | `3f.md` | It sent a rounded position to a search service. Taken out, because ADR 0013 asks for a yes |
| 3G The line follows the roads | Merged | `3g.md` | The distance stood twice on the map, fixed |
| 3H World map | Merged | `3h.md` | Streets vanished without a network when an area lay on the old city file, fixed |
| 3I Areas API | Merged | `3i.md` | Areas whose file is lost after a restore, fixed |
| 3J Unlock an area | Merged | `3j.md` | Unlocking by voice never worked with the real AI, fixed in 3K |
| 3K Areas ahead of time | Merged | `3k.md` | An agent could read the names of all areas, closed |
| 3L Agents over MCP | Merged | `3l.md`, `3l-fixes.md` | 11 findings, 4 of them high, all fixed |
| 4E Alerts by time | Merged | `docs/evidence/phase-4/4e.md` | Every alert named the repo of a person, now nobody |

The full check after each merge is in `docs/evidence/phase-3/merges.md`.

## After the plan

| What | State | Evidence | Decision |
|---|---|---|---|
| Chapters, optional missions and checklists. The user asked for them on 2026-12-27 | In version 0.3.0 | `docs/evidence/chapters/README.md` | ADR 0029 |
| Push to talk instead of a live conversation. The user tried voice outdoors on 2026-12-28, and it sent by itself | In version 0.4.0 | `docs/evidence/push-to-talk/README.md` | ADR 0030 |
| A kind of place nearby, such as food or an ATM. The user asked for it on 2026-12-29 | In version 0.5.0 | `docs/evidence/nearby/README.md` | ADR 0031 |

## Phase 1

| Packet                       | State  | Branch                      | Evidence                                      | Reviewer result                                                                                                        |
| ---------------------------- | ------ | --------------------------- | --------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Phase 0 skeleton and packets | Done   | `p0/foundation`             | `docs/evidence/phase-0/`                      | -                                                                                                                      |
| 1C Mission API               | Merged | `p1/1c-mission-api`         | `docs/evidence/phase-1/1c.md`                 | 4 edge cases found, fixed                                                                                              |
| 1A Engine and world          | Merged | `p1/1a-engine`              | `docs/evidence/phase-1/1a.md`                 | Shared clock and speed, fixed                                                                                          |
| 1J AI routes                 | Merged | `p1/1j-ai-api`              | `docs/evidence/phase-1/1j.md`                 | Lost spending records found, fixed                                                                                     |
| 1D Place search API          | Merged | `p1/1d-place-search-api`    | `docs/evidence/phase-1/1d.md`                 | Outages cached as "nothing found", fixed                                                                               |
| 1B Markers                   | Merged | `p1/1b-markers`             | `docs/evidence/phase-1/1b.md`                 | Order, repeats and flights, fixed                                                                                      |
| 1N Navigation                | Merged | `p1/1n-navigation`          | `docs/evidence/phase-1/1n.md`                 | 8 edge cases, fixed. Edited test output in the evidence, replaced                                                      |
| 1Q Director core             | Merged | `p1/1q-director-core`       | `docs/evidence/phase-1/1q.md`                 | Broken answers and cancelling, fixed                                                                                   |
| 1F Mission form              | Merged | `p1/1f-mission-form`        | `docs/evidence/phase-1/1f.md`                 | A flaky journey, no `<main>`, roster rows too high, fixed                                                              |
| 1M Settings                  | Merged | `p1/1m-settings`            | `docs/evidence/phase-1/1m.md`                 | AI asked for its status while off, two saves at once, fixed                                                            |
| 1G Mission card and list     | Merged | `p1/1g-mission-card`        | `docs/evidence/phase-1/1g.md`                 | Pictures of one state only, a double tap that also finished a mission, fixed                                           |
| 1K Director bar              | Merged | `p1/1k-director-bar`        | `docs/evidence/phase-1/1k.md`                 | 9 bugs, most from double taps and late answers, fixed                                                                  |
| 1P HUD                       | Merged | `p1/1p-hud`                 | `docs/evidence/phase-1/1p.md`                 | The worker did not finish, the orchestrator did. The review then found 4 bugs and a false claim in the evidence, fixed |
| 1E Place search              | Merged | `p1/1e-place-search`        | `docs/evidence/phase-1/1e.md`                 | Leaving during a save pulled the user back, fixed                                                                      |
| The card stands on the bar   | Merged | `p1/card-over-bar`          | `docs/evidence/phase-1/merges.md`             | By the orchestrator: the packet had the card cover the bar, the mockup does not                                        |
| 1H Hosting                   | Merged | `p1/1h-hosting`             | `docs/evidence/phase-1/1h.md`                 | The first install would have failed. Fixed, and proved. Tied to no server since ADR 0024. Nothing is deployed                  |
| 1L Desktop                   | Merged | `p1/1l-desktop`             | `docs/evidence/phase-1/1l.md`                 | The day track after midnight, a form thrown away, fixed                                                                |
| 1R Evaluation                | Merged | `p1/1r-director-evaluation` | `docs/evidence/phase-1/1r.md`                 | Unfair to the AI in some cases and too kind in one, fixed. 93% of the requests right                                   |
| 1I Join up                   | Merged | `p1/1ia`, `p1/1ib`          | `docs/evidence/phase-1/1i.md`, `1i-states.md` | The worker stopped at a console check. The orchestrator found the causes, among them three faults of the offline map   |

## Phase 1 exit test

| What BUILD.md asks for                                               | Rehearsed here                                                     | On the user's phone |
| -------------------------------------------------------------------- | ------------------------------------------------------------------ | ------------------- |
| Add missions by typing, a sentence with two tasks, both markers land | `make check-live`, with the real AI                                | Dropped             |
| A brief that names the right next one                                | `make check-live`; 95% of the briefs right in `make eval-director` | Dropped             |
| A week of different times                                            | `make check-live`, `day.spec.ts`                                   | Dropped             |
| Complete a mission, the banner, the next one unlocks                 | `day.spec.ts` on three projects                                    | Dropped             |
| Start and get directions                                             | `day.spec.ts` checks the address                                   | Dropped             |
| Flight mode: the map, the missions, a plain next step                | `offline.spec.ts` compares the map picture by picture              | Dropped             |
| At least 90% of the requests right, no brief to a locked mission     | 93.2%, none (`docs/evidence/phase-1/1r.md`)                        | -                   |

The deployment is tied to no server any more (ADR 0024, 2026-12-26): Docker Compose first, or any Kubernetes. The repo is public, and each version has published images for amd64 and arm64: 0.1.0, 0.2.0, 0.3.0, 0.4.0 and 0.5.0. The user's own engineer installs it.

The tests on the user's phone, S3 of Phase 0 among them, were dropped by the user on 2026-12-26. They are not run, and nothing waits for them. Safari's engine is tested on a computer, in every journey.

## Phases 2 to 4 exit tests

| What BUILD.md asks for | Result | Where |
|---|---|---|
| Phase 2: at least 90% of the spoken phrases give the right command | **Pass in quiet, 100%. Fail on a loud street, 74%.** With the noise 10 dB below the voice it is 91% | `docs/evidence/phase-2/2f.md` |
| No delete ever runs without a yes, and the form works without the AI | Pass | `director.spec.ts`, `voice.spec.ts`, `states.spec.ts` |
| Phase 3: a recorded track gives exactly the expected arrivals and cleared areas | Pass | `docs/evidence/phase-3/3e.md`, 160 of 160 with 5 repeats |
| Ten offline changes sync with no duplicates | Pass | the same |
| No side mission is saved without a yes, and each names a real place | Pass | the same |
| Phase 4: an alert in my pocket as I walk past | **Not built.** It needs the native app. Alerts by time are there instead | `docs/evidence/phase-4/4e.md` |
| The parts on the user's phone | Dropped by the user | - |

## Phase 0 checklist

- [x] `make check` passes on a fresh clone (`docs/evidence/phase-0/skeleton.md`)
- [x] All 23 ADRs are Accepted, or marked "Proposed, unverified" with the reason
- [x] The user approved the prototype, the AI's role, the mockups and the decisions on 2026-12-26
- [x] The Place slice works end to end, with its Playwright run saved
- [x] Every Phase 1 and 2 packet passes the checklist in BUILD.md section 9 (`scripts/check_packets.py`, 24 packets). Phases 3 and 4 are outlines
- [x] Both trial packets passed without help, in the second round (`docs/evidence/phase-0/packets.md`)

## Frozen file changes

Files froze on 2026-12-26, when the user approved Phase 0. Changes by the orchestrator since then:

| Date       | Files                                                                                                                               | Change                                                                                                                                                                                                                                            | Why                                                     |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------- |
| 2026-12-26 | `frontend/src/atoms/`, `routes/`, `lib/`, `world/types.ts`, `AppLayout.tsx`, `MissionIcon.tsx`, locale files                        | Ground for Phase 1: routes, places on the screen, shared state, formats, texts, and a stub for each packet                                                                                                                                        | Packets of one wave could not be built apart without it |
| 2026-12-26 | `docs/contracts/`, `backend/blip/ai/spec.py`, `frontend/src/ai/types.ts`, provider base classes, settings, `backend/pyproject.toml` | AI requests take `earlier`; answers gain `options` and `mission_id`; the checks on AI answers are written down; prompts and a copy of the command schema live in `backend/blip/ai/`; new settings; `anthropic`, `jsonschema` and `requests` added | S5, and gaps found while writing packets                |
| 2026-12-26 | `docs/design/`, `docs/contracts/README.md`, `frontend/package.json`                                                                 | Malayalam interface texts and the language setting removed, `voice.heard_other` added, AI answers in English only                                                                                                                                 | The user asked. ADR 0018                                |
| 2026-12-26 | `docs/design/messages.en.json` and the locale files, `ui/hud-sheet.tsx`, `ui/sonner.tsx`, `ui/segments.tsx`, `ui/radio-tiles.tsx`, `atoms/hud.ts`, `AppLayout.tsx` | "you're here" inside a sentence, "Next: tomorrow", one extra button in a sheet's title, notices above the bar, two rows of segments, the card on the bar | Found by looking at the finished screens beside the mockups |
| 2026-12-26 | `docs/design/hud.css`, `docs/design/map-*.json` | Finished slots of the day can be read. City names without a rank no longer make a warning | 1L, 1I |
| 2026-12-26 | `lib/tileCache.ts`, `lib/zodWithoutEval.ts`, `atoms/confirm.ts`, locale files | The offline map, the security policy, questions that end with the session, "1 day set" | 1H, 1I and their reviews |
| 2026-12-26 | `backend/blip/ai/prompts/`, `backend/config/settings/production.py` | "What now?" knows what starts soon. No made-up answers in production | 1R, 1H |
| 2026-12-26 | `frontend/tests/helpers/`, `frontend/playwright.config.ts` | The colour check waits for a still page. One browser run at a time on one computer | False failures |
| 2026-12-26 | `docs/design/`: tokens, `hud.css`, map styles, README | The quiet look (ADR 0026). Panels that need no blur, smaller names on the map, a listening panel of one row | The user asked for clean, sharp and minimal |
| 2026-12-26 | `docs/contracts/`: areas, tokens of agents, `arrive`, `counted=true` with `kind`, null for what a key may not see | The world map, agents, arrival, progress | ADRs 0025 and 0027, 3A, 3C |
| 2026-12-26 | `frontend/src/commands/`: `schemas.ts`, `policy.ts`, `registry.ts`, `dispatch.ts`, `types.ts`, `index.ts` | `AiCommandName`, `ONLY_FROM`, `changesToConfirm`, and `withQueue`, which gives the queue to the app and not to agents | 2C, 3A, 3D, 3L |
| 2026-12-26 | `frontend/src/voice/types.ts`, `backend/config/settings/`, `scripts/check_repo.py` | The listening service may start with its session on the way. New settings. `mcp/` is checked too | 2E, 2A, 3L |
| 2026-12-27 | `docs/contracts/`: `ai/suggest/`, `free_minutes`, alerts, `area/by_name/`, three commands for areas | Side missions, alerts, unlocking | 3F, 3J, 3K, 4E |
| 2026-12-27 | `docs/design/`: `hud.css`, README, messages | Notices and suggestions no longer cover the map buttons. The settings have three groups. "Varies" for "Different every day" | The second look at the whole design |
| 2026-12-27 | `docs/design/` (README, `hud.css`, messages), `commands/` (`dispatch.ts`, `types.ts`, `index.ts`), `atoms/hud.ts`, `lib/storage.ts`, `lib/undoToast.ts`, `ui/sonner.tsx`, `AppLayout.tsx` | "Who comes first": the order of cards, notices and pills. The parts measure where the HUD ends and count no pixels. `onDone`, which the sounds hear | 3E: parts of the screen covered each other |
| 2026-12-27 | `lib/geolocation.ts`, `ui/hud-sheet.tsx`, `frontend/tests/helpers/app.ts`, `playwright.config.ts` | "I'm here" works after standing still in Chrome. The form keeps the focus after a pin is dropped. A less sharp map at GitHub, where no graphics card draws it | Found by the checks at GitHub, on slow machines |
| 2026-12-27 | `docs/contracts/` (chapters, ticks, the message of an alert, five commands, `sample-chapter.json`), `docs/design/` (README, `hud.css`, messages), `commands/`, `world/types.ts`, `AppLayout.tsx`, `lib/storage.ts`, `lib/format.ts`, `ui/hud-sheet.tsx`, the prompts | Chapters, optional missions and checklists. Two buttons in the title of a sheet | ADR 0029 |
| 2026-12-28 | `frontend/vite.config.mts`, `mcp/vitest.config.ts`, `scripts/check-e2e-real.sh` | The unit tests and the server of the real journeys begin on the days of the sample world | Three tests failed on 28 December, the day of that world, and about 60 would have failed from February on |
| 2026-12-28 | `docs/design/` (README, messages), `frontend/public/locale/en/voice.json` | How to talk, and its words. "That's it", "Stop" and "Try again" after silence are gone | ADR 0030. The user asked |
| 2026-12-29 | `docs/contracts/` (`nearby` in `ai/command/`), `docs/design/` (README, messages), `frontend/public/locale/`, `frontend/src/ai/types.ts` | A kind of place nearby | ADR 0031. The user asked |

## Known limits

| What | Where it is written down |
|---|---|
| Whether an open checklist should hold a mission back is not decided. It only reminds | ADR 0029 |
| A spoken answer takes about 3 s, and ADR 0012 asks for 2. The text model alone takes 2 of them | `docs/evidence/phase-2/2g.md`, `2f.md` |
| On a very loud street, one spoken request in four was misheard, most of them single words. Noise can't end or send a request any more, but it can still make a word wrong. Not measured again since ADR 0030 | `docs/evidence/phase-2/2f.md` |
| Blip doesn't know the hours or the ratings of the places that it finds. Google Maps is one tap away | ADR 0031 |
| Nothing was tried on a real iPhone, with a real microphone in a car, or with the user's own voice | Each evidence file, under "Not run" |

## Unverified ADRs

| ADR | What is unverified |
|---|---|
| 0017 Capacitor | Not looked at. It needs Xcode and a paid Apple account |

Accepted, with a part that is unverified: 0003, 0009, 0011 and 0016 (a real iPhone), 0015 (Chrome's permission question for private addresses), 0012 (the user's own voice, and the delay).
