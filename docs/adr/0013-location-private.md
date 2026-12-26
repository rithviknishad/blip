# 0013. Raw location stays on the device

Status: Accepted
Date: 2026-12-26

## Context

The app knows where one person goes and when. That is the most sensitive data it has.

## Decision

Live position is used in the browser and never stored or sent, with one exception: saving a place at "I'm here" sends that one point to our own server. The AI gets place names and rounded distances, never coordinates. Coordinates, prompts, transcripts and audio are never logged. Only paid AI tiers are used, with training turned off.

## Options considered

- **Send the position to the AI for better advice.** Rounded distances are enough to choose what is next.
- **Keep a location history on the server.** Useful for fog of war in Phase 3, which can keep it on the device instead.
- **Free AI tiers.** Some use the content to improve their products.

## Evidence

Vendor data terms are in `docs/evidence/phase-0/provider-research.md`, section 7. The snapshot format in `docs/contracts/README.md` has no coordinate field, and the server rejects unknown fields.

## Consequences

A leak at an AI vendor shows plans, not positions. Harder: mission titles and place names still reach the vendor, so private details belong in notes, which are not in the snapshot. Bugs that depend on position are harder to trace.

## Reopen if

A feature truly needs position on the server. It then needs its own decision and a yes from the user.
