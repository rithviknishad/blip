# 0004. Leave out Care's hospital and multi-tenant parts

Status: Accepted
Date: 2026-12-26

## Context

Care serves many facilities, roles and plugins. Blip has one owner.

## Decision

No facilities, organizations, roles, permission tables, valuesets, questionnaires, tagging, FHIR, reports, MinIO, Celery, plugins or module federation. Authorization is one question, "does this belong to you", asked through `AuthorizationController.call(...)` in every viewset.

## Options considered

- **Keep the permission tables, unused.** Every query and test would carry them for no benefit.
- **Skip the controller and filter by owner only.** Shorter today, but sharing would later touch every viewset.

## Evidence

`docs/care-map.md`, section 4.

## Consequences

Far less code. Sharing can be added in one place. Harder: code copied from Care needs its permission calls replaced, not just renamed.

## Reopen if

A second user is added.
