# Push to talk

What: [ADR 0030](../../adr/0030-push-to-talk.md). Date: 2026-12-28. Machine: a Linux server without a graphics card, Node 24, Docker.

The user tried voice outdoors: "it's capturing all of the background noise and randomly deciding to end and submit". They asked for push to talk as in WhatsApp, where they decide when to begin and when to end.

## What was asked, and what shows it

| Asked | Where | Result |
|---|---|---|
| I decide when it begins | The microphone is off until the press, and off after it. `useConversation.test.tsx`, "I say when I begin and when I have finished" | Pass |
| I decide when it ends | 60 s of pauses, noise and a passing bus send nothing. Also with the real service: a pause of 3 s cuts nothing | Pass |
| Throw it away | Slide left and let go, the bin, or Escape. The words come back nowhere | Pass |
| Without the finger | Slide up, a tap, a key or a screen reader. Only "Send" sends | Pass |
| Noise is no answer | A guess of "Yes" that is empty in the final text deletes nothing. A yes counts only for the question that was on the screen when I pressed. 22 other replies delete nothing either | Pass |
| It works with a real press | `tests/journeys/voice.spec.ts`, in Safari's and Chrome's engine with a mouse. `desktop.spec.ts`, in Chrome with touches | Pass |

## Pictures

| Held | Slid to the left | Without the finger |
|---|---|---|
| ![Held: the microphone glows under the thumb](held.jpg) | ![Slid away: letting go throws it away](away.jpg) | ![Hands-free: a bin and Send](free.jpg) |

## What came up

- **The service refuses the old options.** `end_of_turn_silence_ms` with `commit_strategy=manual` ends the connection. So the app and the server have to be of the same version, which they are in a release.
- **A live guess can be noise.** 2 s of hiss was "Yeah." for a moment. The old app could send such words after 1.5 s without a final text. Now that is an error, and the words go into the bar.
- **One button turned into another.** On the panel, "Send" comes to the place of the microphone. The first version reused the element, so the click at the end of a tap would have been one on "Send". They are two elements now, a phone makes no click of the touch, and a journey taps there.
- **iOS counts letting go as a tap, and not the press.** So the sound of Blip is unlocked when I let go.

## Two journeys that fail on this machine

I ran them on the code from before this change too, on the same machine.

- **`together.spec.ts`, "everything together", on the wide screen:** fails before and after, because a notice is gone before the slow browser has tapped its button.
- **`hud.spec.ts`, "never scrolls sideways":** fails now and then. For one frame after the window changes, the map still has its old width. In 96 changes that was seen 11 times before and 10 times after, and 0.3 s later never. The test looks in that frame.

## Not run

- **NOT RUN here: `make check` as one command.** The parts were run one by one, because NixOS can't start the browsers and `ruff` of the package managers. GitHub runs all of it on a push.

- **NOT RUN: a real iPhone, a real street and the user's own voice.** Above all: how long the microphone takes to open on the phone (the panel says "One moment" until then), and the first question for permission, which takes the finger away.
- **NOT RUN: `make eval-voice provider=live`** with the new way to end a sentence. It costs about $0.35. The evaluation is changed for it, and its run with the fake passes.
- **NOT RUN: the real Malayalam voice of a person.**

## Output

Written by `scripts/evidence.py`.

<!-- run: node docs/evidence/push-to-talk/probe.mjs /tmp/ptt/sounds.json < /tmp/ptt/tokens -->
### `node docs/evidence/push-to-talk/probe.mjs /tmp/ptt/sounds.json < /tmp/ptt/tokens`

Exit code **0**, 2026-12-28 23:55, on `52d3719` and changes that are not committed.

```text
yes, no tail                       0.9s  committed_transcript "യെസ്." +369ms  [last partial "Yes.", first at 1150ms] ok
yes, 250 ms tail                   1.1s  committed_transcript "Yes." +322ms  [last partial "Yes.", first at 1156ms] ok
the gallery, tail                  1.3s  committed_transcript "The gallery." +332ms  [last partial "The gallery.", first at 1247ms] ok
parcel, tail                       4.5s  committed_transcript "Post the parcel tomorrow after 4:00, and then buy stamps." +327ms  [last partial "Post the parcel tomorrow after 4:00, and then buy stamps.", first at 1142ms] ok
parcel, 3 s pause in the middle    7.5s  committed_transcript "Post the parcel tomorrow after 4:00, and then buy stamps." +322ms  [last partial "Post the parcel tomorrow after 4:00, and then buy stamps.", first at 1119ms] ok
malayalam, tail                    2.7s  committed_transcript "നാളെ നാല് മണിക്ക് ശേഷം പാഴ്സൽ അയക്കണം." +547ms  [last partial "നാളെ 4:00 മണിക്ക്", first at 1146ms] ok
only a hiss, 2 s                   2.0s  committed_transcript "" +328ms  [last partial "Yeah.", first at 1094ms] ok
only silence, 0.5 s                0.5s  committed_transcript "" +327ms  [last partial "", first at 0ms] ok
nothing at all                     0.0s  commit_throttled "Session closed: only 0.00s of uncommitted audio. You need at least 0.3s of uncommitted au +302ms  [last partial "", first at 0ms] ok
old turn option in manual mode     1.1s  invalid_request "end_of_turn_silence_ms requires commit_strategy 'turn_prediction'"  [last partial "", first at 0ms] closed 1008
old vad option in manual mode      1.1s  committed_transcript "Yes." +325ms  [last partial "Yes.", first at 1134ms] ok
```
<!-- end -->

<!-- run: npm --prefix frontend test 2>&1 | grep -E "Test Files|Tests|FAIL" -->
### `npm --prefix frontend test 2>&1 | grep -E "Test Files|Tests|FAIL"`

Exit code **0**, 2026-12-28 23:57, on `52d3719` and changes that are not committed.

```text
 Test Files  119 passed (119)
      Tests  1987 passed (1987)
```
<!-- end -->

<!-- run: npm --prefix frontend run typecheck && npm --prefix frontend run contracts:check -->
### `npm --prefix frontend run typecheck && npm --prefix frontend run contracts:check`

Exit code **0**, 2026-12-28 23:58, on `52d3719` and changes that are not committed.

```text

> blip-frontend@0.0.0 typecheck
> tsc --noEmit


> blip-frontend@0.0.0 contracts:check
> tsx scripts/contracts.ts --check

commands.schema.json is current: 20 commands
```
<!-- end -->

<!-- run: make --no-print-directory -C backend test 2>&1 | grep -E "^Ran|^OK|FAILED" -->
### `make --no-print-directory -C backend test 2>&1 | grep -E "^Ran|^OK|FAILED"`

Exit code **0**, 2026-12-28 23:58, on `52d3719` and changes that are not committed.

```text
Ran 476 tests in 18.894s
OK
```
<!-- end -->

<!-- run: make eval-voice provider=fake -->
### `make eval-voice provider=fake`

Exit code **0**, 2026-12-28 23:59, on `52d3719` and changes that are not committed.

```text
[...]
 Container blip-blip-3349937443-redis-1 Healthy
snapshots: 46 phrases -> evals/voice/.build/snapshots.json
recordings: 92 of 92 are there, 0 new, $0.0000. Each one also on a loud street
voice eval: provider fake, set clean, 92 recordings of 46 phrases, 4 at a time, 4 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
English         0     36    0.0%         0.0%     0.00     0.00     0.03     0.10   0.0000
Malayalam       0     28    0.0%         0.0%     0.00     0.00     0.03     0.04   0.0000
Mixed           0     28    0.0%         0.0%     0.00     0.00     0.02     0.07   0.0000
all             0     92    0.0%         0.0%     0.00     0.00     0.03     0.10   0.0000
cut by a pause, and joined here: 0 of 92
right: 0.0%, pass mark 90%; spent $0.0000 (limit $0.50)
results: evals/voice/results/2026-12-28-fake.json
fake provider: the runner works, the score is not judged
```
<!-- end -->

<!-- run: docker run --rm --init --ipc=host --cpus=3 --user $(id -u) -e CI=1 -e HOME=/tmp -v .:/work -w /work/frontend mcr.microsoft.com/playwright:v1.66.1-noble npx playwright test --trace off voice.spec desktop.spec 2>&1 | grep -v npm -->
### `docker run --rm --init --ipc=host --cpus=3 --user $(id -u) -e CI=1 -e HOME=/tmp -v .:/work -w /work/frontend mcr.microsoft.com/playwright:v1.66.1-noble npx playwright test --trace off voice.spec desktop.spec 2>&1 | grep -v npm`

Exit code **0**, 2026-12-29 00:04, on `52d3719` and changes that are not committed.

```text
[...]
  ✓  16 [desktop] › tests/journeys/desktop.spec.ts:177:1 › s starts the open mission, and the board says so (11.9s)
  ✓  17 [desktop] › tests/journeys/desktop.spec.ts:196:1 › d marks the open mission done, and its slot is marked done (7.4s)
  ✓  18 [desktop] › tests/journeys/desktop.spec.ts:219:3 › voice, with a real finger › hold, slide and tap are what they say, and no click comes after (8.4s)
  ✓  19 [desktop] › tests/journeys/voice.spec.ts:84:1 › two tasks in one sentence: both markers land, Blip says so, and Undo takes them back (11.7s)
  ✓  20 [desktop] › tests/journeys/voice.spec.ts:115:1 › a question, answered aloud (6.9s)
  ✓  21 [desktop] › tests/journeys/voice.spec.ts:139:1 › a delete needs a yes: no keeps it, other words are a new request, and yes deletes it (13.6s)
  ✓  22 [desktop] › tests/journeys/voice.spec.ts:175:1 › a new plan for the day is one card, and a spoken yes changes all of it (11.0s)
  ✓  23 [desktop] › tests/journeys/voice.spec.ts:208:1 › I press while Blip talks: the voice stops, and what I say is the next request (8.9s)
  ✓  24 [desktop] › tests/journeys/voice.spec.ts:225:1 › Malayalam words never reach the screen, and lead to an English answer (15.1s)
  ✓  25 [desktop] › tests/journeys/voice.spec.ts:272:1 › the AI is out of reach: what I said is in the bar (8.2s)
  ✓  26 [desktop] › tests/journeys/voice.spec.ts:291:1 › held: it stays under the thumb, waits as long as I do, and slides away to the left (8.5s)
  ✓  27 [desktop] › tests/journeys/voice.spec.ts:323:1 › a tap, or a slide up: it goes on without the finger, and only Send sends (9.4s)
  ✓  28 [desktop] › tests/journeys/voice.spec.ts:359:1 › let go without a word: it says so, and goes by itself (16.3s)

  28 passed (4.9m)
```
<!-- end -->
