# 0021. A straight waypoint line first, real roads in Phase 3

Status: Accepted
Date: 2026-12-26

## Context

A route on real roads is central to the feel, but the daily map should not wait for it.

## Decision

Phase 1 draws a straight line with the distance on it, plus an edge arrow. Phase 3 follows roads, and the device finds the way itself, in the map tiles it already has. No server is asked, because a route shows where the user is and where they are going. Outside of unlocked areas (ADR 0025) the line stays straight.

## Options considered

- **Roads from day one.** Adds a service, its data build and its memory before the first useful release.
- **Our own routing engine, Valhalla or OSRM.** The first plan. It needs the street data of every country that is visited, gigabytes of memory while it prepares them, and one more service for whoever runs Blip.
- **A hosted routing service.** No setup, but sends start and end points to a third party, against ADR 0013.
- **Never.** The straight line is honest and useful, but it is not the game.

## Evidence

The line and arrow work in the prototype. `docs/evidence/phase-3/s7-road-route.md`: on foot within 3% of a full engine, found in under a second. **Unverified:** on a phone.

## Consequences

It works offline and tells nobody. Harder: turn bans are missing, so the way is a picture on the map and a distance. For turn by turn, "Directions" opens the maps app as before.

## Reopen if

A phone needs more than two seconds, or the line is often wrong enough to mislead.
