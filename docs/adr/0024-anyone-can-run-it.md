# 0024. Anyone can run it

Status: Accepted
Date: 2026-12-26

## Context

The first deployment was written around one kind of cluster: Kubernetes with cert-manager and the Tailscale operator, and three addresses. The user wants the project public, tied to no server of theirs, and simple enough for someone else to set up.

## Decision

- **Docker Compose is the first way.** Kubernetes is the second, with plain files that need only a default storage class.
- **One front door.** The `web` image serves the page, the API and the map on port 8080, and the page alone on port 8081. The separate map server is gone.
- **One address is the default, and needs no setting.** ADR 0015, a public page with a private API, is now two settings.
- **Blip does not choose how HTTPS gets there.** The guide names one easy way and keeps the rest open.
- **Secrets are a plain list of names and values.** Compose, Kubernetes and sops all read it.

## Options considered

- **A Helm chart.** One more tool to learn for files that hardly change.
- **HTTPS inside Blip.** Easy on a public server, in the way behind a tunnel or on a private network.
- **Keep one container for each part.** Three addresses to set up instead of one or two.

## Evidence

`deploy/check.sh` uses both ways in WebKit. `deploy/check-cluster.sh` follows the guide on a small Kubernetes. The output is in `docs/evidence/phase-1/1h.md`.

## Consequences

Easier: a new person fills in two passwords. Harder: the page and the private API are in the same container, so pointing the public address at the wrong port shows the sign-in of the API to everybody. The check proves that port 8081 gives no API and no map.

## Reopen if

The page has to run on more than one machine, or someone needs it without containers.
