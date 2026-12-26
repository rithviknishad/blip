# 0011. Directions open Google Maps by URL

Status: Accepted
Date: 2026-12-26

## Context

Turn-by-turn directions with live traffic are a product of their own.

## Decision

"Directions" opens `https://www.google.com/maps/dir/?api=1&destination=<lat>,<lng>`. No key, no embedded map. It happens only on a tap.

## Options considered

- **Build navigation.** No live traffic data, and a large amount of work.
- **Apple Maps links.** Good on iPhone, not on every desktop. Could become a setting.
- **Google Directions API.** Needs a key and billing, and its results may not be drawn on our map.

## Evidence

Google's Maps URLs format is public and needs no key. **Unverified:** that the link opens the Google Maps app from a home-screen app on iPhone (S3).

## Consequences

Free and always current. Harder: the destination is sent to Google when tapped, and Blip does not see the trip.

## Reopen if

The link stops working from a home-screen app.
