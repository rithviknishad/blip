# 0010. My own place book first, then OpenStreetMap search

Status: Accepted
Date: 2026-12-26

## Context

People say "the stall" or "the gallery", not an address. Google restricts showing its place content on other maps.

## Decision

Names and aliases in the place book match first. If nothing matches, the backend searches Photon, then Nominatim, behind one adapter with a cache. Search runs on submit, never while typing. Results are shown to pick from and never chosen by the AI. If nothing is found, the user drops a pin.

## Options considered

- **Google Places.** Best coverage, but its terms restrict use with a non-Google map.
- **Nominatim only.** Its policy allows 1 request a second and forbids autocomplete. It missed 3 of our 11 places.
- **Host our own Photon.** Private and unlimited, but it needs a large index. Kept as the next step; it is a change of URL.

## Evidence

`docs/evidence/phase-0/S4.md`. Out of 11 public places: Photon found 9, Nominatim 8, both together 10. The pass mark was 6 of 10.

## Consequences

Works for well-known places, and the place book gets better with use. Harder: the public Photon server is for light use only, and search terms leave our server. A search is limited to the area around the centre of the map, rounded to about 10 km. The user's position is never sent.

## Reopen if

Search blocks us, or fewer than half of real searches find the place.
