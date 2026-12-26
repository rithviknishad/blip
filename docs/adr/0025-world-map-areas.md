# 0025. The whole world, with areas that unlock

Status: Proposed
Date: 2026-12-26

## Context

The map is one file of about 33 by 33 km. Everywhere else the screen is empty and looks broken. The whole planet with streets is 140 GB, too much for a small server and for a phone.

## Decision

- **Two sources in one map.** The world up to zoom 5 (15 MB) is always drawn. Detail from zoom 6 to 15 lies on top, and is an empty tile where nothing is unlocked.
- **An area is one tile of the fixed zoom 10 grid**, 25 to 40 km wide at most latitudes where people live. It is one PMTiles file with one name, such as `10/518/352`.
- **Our server cuts an area out of the Protomaps planet once, and keeps it.** The phone asks only our server, and only for the name of an area. It never sends its position.
- **The phone keeps whole areas that the user chose**, in the browser's own storage. The rest of the map is kept as before, piece by piece.
- **Locked is a look, not a gap.** One layer dims all ground that is not unlocked, with a soft edge.

## Options considered

- **One source, with an error for a locked tile.** MapLibre then shows the coarse map by itself. Tried, and refused: it shows nothing at street level, and never asks again for the detail after an area unlocks.
- **A bigger grid.** At zoom 9 a large city is 100 to 200 MB, too long to wait for on a phone.
- **World to zoom 6.** It looks the same behind the dimming and is three times as big.
- **A live tile service, or the planet file read from the phone.** Another party would see every place that is viewed. The source also asks not to be used that way.

## Evidence

`docs/evidence/world-map/s6.md`, in the engines of Safari and Chrome. **Unverified:** everything on a real iPhone, above all how much it stores and for how long.

## Consequences

Easier: Blip works anywhere, and nobody has to cut a map by hand before the first start. Harder: the server needs the internet, one more background process and space for the areas. The list of unlocked areas says which cities matter to the user. It stays on their own server and phone. Protomaps' host sees which part of the planet our server fetched, but not who looks at it.

This changes ADR 0009, where the area was a deployment setting. The styles and the format stay.

## Reopen if

The iPhone stores less than a few hundred MB, or Protomaps stops publishing the planet.
