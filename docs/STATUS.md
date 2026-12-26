# Status

Current phase and wave: **Phase 0, step 6. Waiting for the user to approve the prototype, mockups and decisions.**

After approval: write the packets (step 7), then prove two of them with a cheap model (step 8).

| Packet | State | Branch | Evidence | Reviewer result |
|---|---|---|---|---|
| Phase 0 skeleton | Built, waiting for approval | `p0/foundation` | `docs/evidence/phase-0/` | - |

## Phase 0 checklist

- [x] `make check` passes on a fresh clone (`docs/evidence/phase-0/skeleton.md`)
- [x] All 23 ADRs are Accepted, or marked "Proposed, unverified" with the reason
- [ ] The user played the prototype and approved the feel, the AI's role and the mockups
- [x] The Place slice works end to end, with its Playwright run saved
- [ ] Every Phase 1 and 2 packet passes the checklist in BUILD.md section 9
- [ ] Both trial packets passed without help

## Frozen file changes

None yet. Files freeze when the user approves Phase 0.

## Open blockers

| What | Blocks | Needs |
|---|---|---|
| S5 text director not run | Exit test of Phase 1 | A key for Claude, OpenAI or both |
| S2 voice not run | Phase 2 | An ElevenLabs key, with training on data turned off in the account |
| S3 phone not run | Nothing yet. ADRs 0003, 0009, 0011 and 0016 have parts that wait for it | The user's iPhone, after the first deployment |

## Unverified ADRs

| ADR | What is unverified |
|---|---|
| 0012 Voice cascade | Everything that needs a key: accuracy, delay, cost |
| 0017 Capacitor | Not looked at yet. Phase 4 |
| 0021 Roads | Which routing engine, and whether the cluster can carry it. Phase 3 |

Accepted, with a part that is unverified: 0003, 0009, 0011 and 0016 (a real iPhone), 0015 (Chrome's permission question for private addresses), 0019, 0020 and 0023 (a real AI provider).
