# Blocker: 1H Hosting, the page's policy and the app's code

## What fails

`deploy/check.sh`, the item "the page starts in WebKit with the security policy in place ...
with no error in the console". Everything else on the list passes. Under the policy in
`deploy/web/default.conf.template` (as the packet gives it), WebKit reports two things, both
from the app's code:

1. `Refused to load data:font/woff2;base64,... because it does not appear in the font-src directive`.
   The fonts are inlined as data URLs by the build (`@fontsource` through Vite), and the packet's
   policy has `font-src 'self'`.
2. `script-src eval at .../assets/index-BjF3JEWE.js:2`. The bundle runs `new Function("")`, which
   is zod's `allowsEval` probe (`frontend/node_modules/zod/v4/core/util.js`). The error is caught,
   so the app works, but the strict policy reports it as a violation and WebKit logs it as an error.

## What I tried

- Kept the packet's policy and changed nothing in `frontend/`, which is not this packet's.
- In a debug run, relaxed only those two directives on the running container (`font-src 'self' data:`
  and `script-src ... 'unsafe-eval'`). With that, the whole journey passed: sign-in on the API's
  origin, the map from the tile server's origin, no violation and no error. The API log showed the
  sign-in answered 200. That run was not kept as evidence, and the policy in the repo is unchanged.

## The question

The policy and the app disagree. Which should change?

- **A. The app (preferred; the policy stays as written).** Two changes in `frontend/`, neither
  made here: (1) start the app with zod's `jitless` configuration, which zod's own source says skips
  this probe (not yet tried); (2) stop inlining the fonts, for example with Vite's
  `build.assetsInlineLimit` in `frontend/vite.config.mts` (not yet tried).
- **B. The policy.** Add `data:` to `font-src` and `'unsafe-eval'` to `script-src`. The second
  weakens the protection that ADR 0014 relies on ("the page loads no third-party scripts"), so it
  needs the user's yes.

Until this is decided, `deploy/check.sh` exits 1 on this one item. Nothing else in the packet is
blocked.
