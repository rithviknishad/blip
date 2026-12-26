# The exit test of Phase 1, rehearsed

BUILD.md asks for this test on the user's own phone. That is still open. This is the rehearsal on this Mac: the production build of the app in Safari's engine at the size of a phone, the real API with a real database, and the real AI. The data is the sample world. `frontend/tests/journeys/live.spec.ts` is the test, and the lines below are what the AI really said and how long it took.

What it does not show: a real iPhone, the installed app, the phone's own GPS and keyboard, a real network, and the real map of a whole city.

The other parts of the exit test are in `day.spec.ts` (finish a mission, the banner, the next one unlocks, directions) and `offline.spec.ts` (flight mode). The share of right answers is in `1r.md`.
