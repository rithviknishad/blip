# 0019. AI is the main interface from Phase 1

Status: Accepted
Date: 2026-12-26

## Context

AI first is one of the two goals. Adding it on top of finished forms would make it a side feature.

## Decision

"Tell me what to do" and the mic are the largest controls from the first release. Phase 1 takes typed sentences, Phase 2 adds live voice on the same commands. Forms sit one level below. With the AI off, everything still works by form, and the objective line comes from the engine.

## Options considered

- **Forms first, AI later.** Safer to build, but the screen would be shaped around forms.
- **Voice first.** The boldest version, but speech errors and command errors would be hard to tell apart.
- **AI only.** One outage would make the app useless.

## Evidence

The prototype, played from first brief to unlocked mission by typing, with scripted replies. A real model then got 54 of 54 test requests right (S5).

## Consequences

Voice arrives with its commands already proven. Harder: every feature needs a command and a wording for the AI, not only a screen.

## Reopen if

S5 fails with both text models.
