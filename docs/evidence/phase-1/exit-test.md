# The exit test of Phase 1, rehearsed

BUILD.md asks for this test on the user's own phone. That is still open. This is the rehearsal on this Mac: the production build of the app in Safari's engine at the size of a phone, the real API with a real database, and the real AI. The data is the sample world. `frontend/tests/journeys/live.spec.ts` is the test, and the lines below are what the AI really said and how long it took.

What it does not show: a real iPhone, the installed app, the phone's own GPS and keyboard, a real network, and the real map of a whole city.

The other parts of the exit test are in `day.spec.ts` (finish a mission, the banner, the next one unlocks, directions) and `offline.spec.ts` (flight mode). The share of right answers is in `1r.md`.

## Output

Written by `scripts/evidence.py`.

<!-- run: make check-live -->
### `make check-live`

Exit code **0**, 2026-12-26 18:38, on `999d089` and changes that are not committed.

```text
[...]
3.6 s  "Drop the library books at the community garden at five, and buy a lamp at the night market tomorrow evening"
         Library books drop at the community garden from 5 PM today. Buying a lamp at the night market is set for tomorrow.
4.4 s  "Ferry this week: tomorrow 7:15, the day after off, then 2 pm on the two days after that"
         Ferry set: 7:15 AM tomorrow, off on Monday, then 2 PM on Tuesday and Wednesday.
2.3 s  "What now?"
         Catch the ferry next. It starts at 6:40 AM at the Harbour ferry jetty, about 1 km away.
2.6 s  "നാളെ രാവിലെ പത്തു മണിക്ക് പോസ്റ്റ് ഓഫീസിൽ നിന്ന് സ്റ്റാമ്പ് വാങ്ങണം"
         Buying stamps at the Old town post office, from 10 AM tomorrow. The parcel mission is unchanged.
3.0 s  "Drop the ladder at my uncle's"
         Where is your uncle's?
2.4 s  "Delete the viewpoint mission"
         Thinking…
  ✓  1 [real] › tests/journeys/live.spec.ts:42:1 › a day with the real AI (23.7s)

  1 passed (25.9s)
```
<!-- end -->
