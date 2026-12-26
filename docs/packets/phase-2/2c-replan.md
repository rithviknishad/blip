# 2C Replan
Phase 2, wave 1, depends on: Phase 1
Goal: "I'm running late, move everything" becomes one plan that I accept or refuse as a whole, with one Undo.

## Serves
| Moment | What the AI does |
|---|---|
| Plans change | "I'm running late, move everything" gives a new plan as one change I accept or refuse |

## Read first
1. `frontend/src/ai/director.ts` and `frontend/src/ai/types.ts`
2. `frontend/src/commands/policy.ts`, `types.ts` and `frontend/src/atoms/confirm.ts`
3. `frontend/src/components/Common/ConfirmDialog.tsx`
4. `frontend/src/world/types.ts` and `frontend/src/engine/types.ts`
5. `docs/design/screens/command-bar.html#confirm-many`
6. `backend/blip/ai/prompts/command.md` (frozen)

## You own
`frontend/src/ai/replan/`

## Build
1. `effects.ts`, pure: `effectsOf(commands: ValidCommand[], world: World): Effect[]`, where `Effect = { mission_id: string; title: string; kind: MissionKind; before: string; after: string; problem: "missed" | "closed" | "blocked" | null }`.
   - Apply the commands to a copy of the missions (only `update_mission`, `set_days` and `skip` can change a time), and derive both worlds with `deriveWorld`.
   - `before` and `after`: the window as text (`whenText`, `endText`), "skipped" as `mission:status_skipped`, or `mission:status_any_time`.
   - `problem`: `missed` when the new window has already ended, `closed` when the place is closed during the whole new window, `blocked` when it now waits for a mission that ends later than it.
2. `ReplanCard.tsx`: a `section` with class `card glass`. Title `director:confirm_many` with the count. One row for each effect: `MissionIcon`, title, `before` struck through, an arrow, `after`. A problem is a line in the warn colour. Buttons: `director:confirm_many_yes` (main) and `director:confirm_no`. Focus on the title, `Escape` is no.
3. `confirmPlan.ts`: `confirmPlan(world): Confirm`. For a batch with more than one `update_mission` or `set_days` it shows the card and resolves with the answer. For anything else it passes on to `askInDialog`. `askDirector` gets it as `confirm` in packet 2G.
4. `replan.ts`: `isReplan(commands): boolean`, true for two or more commands that move a time of existing missions.

The orchestrator adds the texts `director.problem_missed`, `problem_closed` and `problem_blocked` before this packet starts, and the policy that a batch of several `set_days` from the AI also asks (`if_many`).

## Acceptance
- [ ] `effects.test.ts` on the sample world: a move by 30 minutes, a move over midnight, a skip, a move past the closing time, a move that breaks an order, and a mission that does not change is not listed
- [ ] `ReplanCard.test.tsx`: yes, no and Escape; nothing is sent before the yes; after the yes one batch and one undo that restores every time
- [ ] `expectAccessible`, and screenshots at 390 px and 1440 px next to the mockup

## Checks
| Command | Expect |
|---|---|
| `make check-fast path=frontend/src/ai/replan` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Working out a better plan in code, changing one line of the plan by hand, changing the prompt.

## Evidence
`docs/evidence/phase-2/2c.md`
