# 0015. Public page, private API

Status: Accepted
Date: 2026-12-26

## Context

The page should open from a normal web address, and nothing should work without the private network.

## Decision

The static frontend is served on a public hostname. The API and the map tiles are reachable only on the private network, over HTTPS. The page reads the API address from `/config.json` at start, so one build runs anywhere. Hostnames are deployment settings and never enter the repo. The page holds no data and no secret.

## Options considered

- **Everything on the private network.** Safest and simplest. The page would not load at all without it, so it could not even say what is wrong.
- **Everything public behind login.** Easier to reach, but puts personal data one password away from the internet.
- **A public proxy to the API.** The same exposure with more parts.

## Evidence

**Unverified in a real browser:** Chrome treats private network addresses as local, and asks permission when a public page calls one. The API has to allow the page's origin. No sign was found that Safari does the same. Read on 2026-12-26 in the WICG Local Network Access draft of 7 August 2026.

The Place journey runs in Safari's engine with the page and the API on different origins, so CORS and the command headers work across them.

## Consequences

A stranger who finds the page sees a login screen that cannot reach anything. Harder: the first visit in Chrome shows a permission question, HTTPS certificates are needed on the private host, and "can't reach Blip" must be a clear message of its own.

**Changed by ADR 0024 (2026-12-26):** this split is now a choice of two settings. The default is one address for everything. The map comes from the API's address, and has no address of its own.

## Reopen if

Safari blocks the call, or public access to the API is wanted.
