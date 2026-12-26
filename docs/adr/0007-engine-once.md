# 0007. The mission engine exists once, in TypeScript, as a pure function

Status: Accepted
Date: 2026-12-26

## Context

A mission's status depends on time, place, history and other missions. It must be right offline and the same on the map, in lists and in the AI snapshot.

## Decision

`deriveStatus()` in `frontend/src/engine/` has no I/O and never reads the clock. The server stores facts, never statuses. `docs/contracts/engine-cases.json` fixes what it must return.

Writing the cases changed four rules in the plan: windows and opening hours may cross midnight; a mission started less than 6 hours ago stays current after midnight; a repeating mission does not block one whose window ends before it starts; a one-off mission still to come does block.

## Options considered

- **On the server.** Needs a connection to know what is next, and a status goes stale the moment a window opens.
- **On both sides.** Two copies drift, and the difference shows up as a wrong marker.
- **Store the status and update it on a timer.** A late or missed timer is a wrong status.

## Evidence

76 cases, worked out by hand and checked against a separate Python version in `spikes/engine/`: 0 disagreements. The finished engine agrees with that version on 4,000 random worlds too. It found one mistake, in the Python version: an end at midnight without a start. A JavaScript version in the prototype also gives 74 of 74.

## Consequences

Works offline and is fast to test. Harder: the server cannot answer "what is overdue", which Phase 4 push alerts need.

## Reopen if

The server must know a status, for example to send a push alert.
