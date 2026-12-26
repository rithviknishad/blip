# 0008. Events are append-only, and undo adds an event

Status: Accepted
Date: 2026-12-26

## Context

AI will sometimes change the wrong thing. Undo has to be reliable, and history feeds progress later.

## Decision

Each change writes one Event in the same transaction, with the state before it. Undo puts back the fields that the event changed, so later changes to other fields survive, and writes an `undone` event that points at the first. Commands from one request share a `batch_id` and are undone together, newest first. A repeated `command_id` returns the first result and changes nothing.

## Options considered

- **Put the whole object back.** Simpler, but undoing an old change would also throw away newer ones.
- **Delete the event on undo.** Loses history, and a late sync could bring it back.
- **A version table per model.** More complete, but it covers fields nobody will undo and doubles the tables.
- **Full event sourcing.** Rebuilding every read from events is too much for this size.

## Evidence

`docs/contracts/README.md`, "Events and undo". The backend tests cover batch undo, repeated ids and undoing twice.

## Consequences

Retrying is always safe, which offline sending needs. Harder: `before` snapshots must stay readable after a migration.

## Reopen if

The event table slows down normal reads.
