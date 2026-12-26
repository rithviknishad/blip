# 0020. The AI sees a snapshot and returns checked commands

Status: Accepted
Date: 2026-12-26

## Context

A model that invents a time or a mission sends someone to the wrong place.

## Decision

The engine builds a snapshot: mission ids, titles, kinds, statuses with reasons, windows, place names, rough distances and the time. The model returns commands that match a schema, or a brief that points at a mission id. The server checks both, and the app checks again before running anything. Unknown ids, unknown fields and finished missions are rejected. Commands in one request can point to each other with a `ref`, such as `new-1`. A coordinate in a command from the AI is refused. When unsure, the model asks one question. The snapshot is marked as data, never as instructions.

## Options considered

- **Let the model query the database.** More flexible, harder to test, and it could read more than it needs.
- **Free text parsed afterwards.** Fails quietly.
- **Trust the vendor's structured output alone.** It guarantees the shape, not that an id exists. The vendor in S5 also refused our command schema as too large for that mode.

## Evidence

`docs/contracts/README.md` and `commands.schema.json`. The fake provider and its tests run the full path. S5 ran a real model through it: 54 of 54 requests right, and the server's checks caught the 4 bad briefs in 60 (`docs/evidence/phase-0/S5.md`).

## Consequences

Every AI answer can be tested without the AI. Harder: the snapshot grows with the number of missions, so it needs a cap.

## Reopen if

The snapshot passes 8,000 tokens in normal use.
