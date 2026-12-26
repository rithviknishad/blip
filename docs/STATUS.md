# Status

Current phase and wave: **Phase 1 is built. It waits for the user: the exit test on their own phone, after their engineer has installed it.** Everything is on `main`. Phase 2 has not started.

The user approved the prototype, mockups and decisions on 2026-12-26, with one change: no interface text in Malayalam (ADR 0018).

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
| Add missions by typing, a sentence with two tasks, both markers land | `make check-live`, with the real AI                                | Open                |
| A brief that names the right next one                                | `make check-live`; 95% of the briefs right in `make eval-director` | Open                |
| A week of different times                                            | `make check-live`, `day.spec.ts`                                   | Open                |
| Complete a mission, the banner, the next one unlocks                 | `day.spec.ts` on three projects                                    | Open                |
| Start and get directions                                             | `day.spec.ts` checks the address                                   | Open                |
| Flight mode: the map, the missions, a plain next step                | `offline.spec.ts` compares the map picture by picture              | Open                |
| At least 90% of the requests right, no brief to a locked mission     | 93.2%, none (`docs/evidence/phase-1/1r.md`)                        | -                   |

The deployment is tied to no server any more (ADR 0024, 2026-12-26): Docker Compose first, or any Kubernetes. The repo is public, and version 0.1.0 has published images for amd64 and arm64. The user's own engineer installs it.

What only the user can do: have it installed, install the app on the iPhone, and go through the list above. S3 of Phase 0 is part of that.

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

## Open blockers

| What                                               | Blocks                                                                  | Needs                                                                |
| -------------------------------------------------- | ----------------------------------------------------------------------- | -------------------------------------------------------------------- |
| Voice takes about 4 s to answer, ADR 12 asks for 2 | The exit test of Phase 2                                                | An idea in `docs/evidence/phase-0/S2.md` tried before Phase 2 starts |
| S3 phone not run                                   | Nothing yet. ADRs 0003, 0009, 0011 and 0016 have parts that wait for it | The user's iPhone, after the first deployment                        |

## Unverified ADRs

| ADR            | What is unverified                                                  |
| -------------- | ------------------------------------------------------------------- |
| 0017 Capacitor | Not looked at yet. Phase 4                                          |
| 0021 Roads     | Which routing engine, and whether the cluster can carry it. Phase 3 |

Accepted, with a part that is unverified: 0003, 0009, 0011 and 0016 (a real iPhone), 0015 (Chrome's permission question for private addresses), 0023 (the adapters themselves), 0012 (the user's own voice, and the delay).
