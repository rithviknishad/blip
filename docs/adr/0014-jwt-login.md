# 0014. Care-style JWT login, with an account made by a command

Status: Accepted
Date: 2026-12-26

## Context

One user, on a phone that is often offline, with no sign-up.

## Decision

`auth/login/` returns an access token for 15 minutes and a refresh token for 90 days, renewed on each use. Every token carries the user's `token_version`; signing out raises it, which ends every session. An expired token returns 401. A network failure never deletes tokens, and the app opens offline with the last data. A management command creates the account. Login is limited to 10 tries a minute.

## Options considered

- **Session cookies.** Simpler to revoke, but the page and the API are on different hosts, and Safari limits cookies across sites.
- **Trust the private network and skip login.** Any device on it could then read everything.
- **Passkeys.** Better than a password. Can be added later without changing the tokens.

## Evidence

`docs/care-map.md`, section 5 and its gotchas: Care returns 403 for an expired token, and its client signs out on a network failure. Both are changed here and covered by tests.

## Consequences

Opening the app offline never asks for a password. An older refresh token keeps working until it expires or the user signs out, so a lost phone means signing out from another device. Harder: tokens sit in browser storage, so any script on the page could read them. The page therefore loads no third-party scripts. The hosting packet must add a content security policy that blocks them; it does not exist yet.

## Reopen if

A second user is added, or a third-party script is needed.
