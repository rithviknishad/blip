# 0006. Every write goes through one command layer

Status: Accepted
Date: 2026-12-26

## Context

Changes come from forms, taps, typed sentences, voice and GPS. They must behave the same and all be undoable.

## Decision

`frontend/src/commands/` defines each command once with a zod schema. The registry sends it to its route with an id, a batch id, a source and the time it happened. Forms and AI tools are both built from the same schema. No component calls a write route itself.

## Options considered

- **Each feature calls the API.** Undo, confirmation and "who did this" would be written five times and drift.
- **Commands on the server only, one `/command/` route.** Simple for AI, but it drops Care's resource routes and their tests.

## Evidence

`docs/contracts/commands.schema.json` is generated from the schemas, and CI fails if it is stale.

## Consequences

Undo, confirmation rules and offline sending work for everything at once. A new kind of input needs no new write code. Harder: a quick change to one field still goes through a command.

## Reopen if

Another client needs to write without running this code.
