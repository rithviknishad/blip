# 0021. A straight waypoint line first, real roads in Phase 3

Status: Proposed, unverified
Date: 2026-12-26

## Context

A route on real roads is central to the feel, but the daily map should not wait for it.

## Decision

Phase 1 draws a straight line with the distance on it, plus an edge arrow. Phase 3 follows roads with a self-hosted routing engine on the same OpenStreetMap data. It must run on the private network, because a route shows where the user is and where they are going.

## Options considered

- **Roads from day one.** Adds a service, its data build and its memory before the first useful release.
- **A hosted routing service.** No setup, but sends start and end points to a third party, against ADR 0013.
- **Never.** The straight line is honest and useful, but it is not the game.

## Evidence

The line and arrow work in the prototype. **Unverified:** which engine, and its memory use on the cluster. Valhalla and OSRM are the two to measure at the start of Phase 3.

## Consequences

Phase 1 ships sooner. Harder: straight-line distance is shorter than the road, so it is shown as a distance and never as a travel time.

## Reopen if

The routing engine is too heavy for the cluster.
