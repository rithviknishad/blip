# Status

Current phase and wave: **Phase 0 is done. Phase 1 has not started: it waits for the user's word.**

The user approved the prototype, mockups and decisions on 2026-12-26, with one change: no interface text in Malayalam (ADR 0018).

| Packet | State | Branch | Evidence | Reviewer result |
|---|---|---|---|---|
| Phase 0 skeleton and packets | Done | `p0/foundation` | `docs/evidence/phase-0/` | - |

## Phase 0 checklist

- [x] `make check` passes on a fresh clone (`docs/evidence/phase-0/skeleton.md`)
- [x] All 23 ADRs are Accepted, or marked "Proposed, unverified" with the reason
- [x] The user approved the prototype, the AI's role, the mockups and the decisions on 2026-12-26
- [x] The Place slice works end to end, with its Playwright run saved
- [x] Every Phase 1 and 2 packet passes the checklist in BUILD.md section 9 (`scripts/check_packets.py`, 24 packets). Phases 3 and 4 are outlines
- [x] Both trial packets passed without help, in the second round (`docs/evidence/phase-0/packets.md`)

## Frozen file changes

Files froze on 2026-12-26, when the user approved Phase 0. Changes by the orchestrator since then:

| Date | Files | Change | Why |
|---|---|---|---|
| 2026-12-26 | `frontend/src/atoms/`, `routes/`, `lib/`, `world/types.ts`, `AppLayout.tsx`, `MissionIcon.tsx`, locale files | Ground for Phase 1: routes, places on the screen, shared state, formats, texts, and a stub for each packet | Packets of one wave could not be built apart without it |
| 2026-12-26 | `docs/contracts/`, `backend/blip/ai/spec.py`, `frontend/src/ai/types.ts`, provider base classes, settings, `backend/pyproject.toml` | AI requests take `earlier`; answers gain `options` and `mission_id`; the checks on AI answers are written down; prompts and a copy of the command schema live in `backend/blip/ai/`; new settings; `anthropic`, `jsonschema` and `requests` added | S5, and gaps found while writing packets |
| 2026-12-26 | `docs/design/`, `docs/contracts/README.md`, `frontend/package.json` | Malayalam interface texts and the language setting removed, `voice.heard_other` added, AI answers in English only | The user asked. ADR 0018 |

## Open blockers

| What | Blocks | Needs |
|---|---|---|
| S2 listening not run | Phase 2, not Phase 1 | The user turns on "Speech to Text" for the ElevenLabs key. Before a real recording, training on data is turned off in the account |
| S3 phone not run | Nothing yet. ADRs 0003, 0009, 0011 and 0016 have parts that wait for it | The user's iPhone, after the first deployment |

## Unverified ADRs

| ADR | What is unverified |
|---|---|
| 0012 Voice cascade | Listening: accuracy, delay, cost. Text and speaking have run |
| 0017 Capacitor | Not looked at yet. Phase 4 |
| 0021 Roads | Which routing engine, and whether the cluster can carry it. Phase 3 |

Accepted, with a part that is unverified: 0003, 0009, 0011 and 0016 (a real iPhone), 0015 (Chrome's permission question for private addresses), 0023 (the adapters themselves).
