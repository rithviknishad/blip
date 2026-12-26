# 0009. MapLibre with a self-hosted Protomaps extract

Status: Accepted
Date: 2026-12-26

## Context

The look of the map is the product. Tiled map services limit restyling, cost money per view and see every place that is viewed.

## Decision

MapLibre GL 6 draws an OpenStreetMap extract in one PMTiles file from our own server. We write the three styles ourselves. Labels are drawn from the app's own fonts, so there is no font server. The area is a deployment setting.

## Options considered

- **Google Maps or Mapbox.** Better business data. Google limits styling and 3D control, Mapbox charges by load, and both see the traffic.
- **A hosted OpenStreetMap tile service.** Less to run, but another party sees what is viewed, and it can change its terms.
- **Raster tiles.** No tilt, no 3D buildings, no restyling by hour.

## Evidence

`docs/evidence/phase-0/S1.md`. City to zoom 15: 11 MB. State to zoom 12: 27 MB. State to zoom 15: 235 MB (dry run). Twelve renders in two browser engines without errors. Panning on a Mac: 16.7 ms median frame. **Unverified:** panning on a phone (S3).

## Consequences

Full control of the look, no per-view cost, and map viewing stays private. Harder: we refresh the extract ourselves, and small shops are often missing from the data. Attribution must stay visible.

## Reopen if

A phone drops below 30 frames a second while panning, or needed streets are missing.
