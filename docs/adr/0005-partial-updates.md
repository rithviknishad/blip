# 0005. Updates change only the fields that were sent

Status: Accepted
Date: 2026-12-26

## Context

Voice and AI commands send one field at a time. Care validates the full update spec on PATCH and dumps it with `exclude_defaults=True`.

## Decision

Every field on an Update spec is optional, and an update saves only the fields that were sent. The code dumps with `include=model_fields_set` and not `exclude_unset=True`, because the latter also drops unsent parts of nested values: `{"type": "daily"}` would be stored without `every`. Sending `null` clears a nullable field. PUT is not offered. Unknown fields are rejected with 400.

## Options considered

- **Care's way.** Setting a field back to its default, such as clearing a time, is silently ignored.
- **Send the whole object every time.** Two quick edits from different sources would overwrite each other.
- **JSON Patch.** Precise, but a harder format for an AI to write correctly.

## Evidence

`docs/care-map.md`, section 2 and its gotchas. The Place API tests cover clearing a field, resetting one to its default and rejecting an unknown one.

## Consequences

A one-field change is one field on the wire. Harder: "not sent" and "sent as null" mean different things, so every spec needs a test for both.

## Reopen if

A field needs to be updated relative to its old value, such as "add 10 minutes".
