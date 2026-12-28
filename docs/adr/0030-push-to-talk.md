# 0030. I say when I begin and when I have finished

Status: Accepted
Date: 2026-12-28

## Context

Phase 2 built a live conversation: one tap, and then the microphone stayed open. The listening service decided when a sentence was over, after 0.4 s of silence, and timers in the app decided the rest. That works in a quiet room. The user tried it in real life on 2026-12-28: it took in all the noise around, and ended and sent by itself at random. The evaluation had shown the same before (`docs/evidence/phase-2/2f.md`): on a loud street, 74% of the requests right, and pauses that cut sentences in two.

No threshold fixes that. Where there is noise there is no silence to wait for, and a person who thinks for a second has not finished. Only the person knows.

## Decision

- **Push to talk, as in a messenger.** Hold the microphone, talk, let go: it is sent. Slide left and let go: it is thrown away. Slide up, or tap instead of holding: it goes on without the finger, and ends with "Send" or the bin. The tap is also the way for a keyboard and a screen reader.
- **The microphone is on only in that time.** Not while Blip thinks, and not while it talks.
- **Nothing is sent that the user did not send.** No pause, no noise and no timer does it. At the longest time, 85 s, it stops hearing and waits for "Send".
- **The words on the way are only shown.** The service corrects itself: 2 s of hiss was "Yeah." for a moment, and nothing in the end. So only the final text counts, above all for a yes that deletes something. When it does not come, that is an error, and the words go into the bar.
- **A yes counts only when the question was on the screen before I pressed.**
- **To press again while Blip thinks** adds to the same request. While Blip talks, it stops Blip.
- **The service is told where the turn ends** (`commit_strategy=manual`).

## Options considered

- **Better thresholds, or a filter for noise.** Tried in 2F: none brought the street to 90%, and the filter of the service works on finding the end of a turn, which is what we no longer ask for.
- **Live, with push to talk as a setting.** Two ways to talk mean two sets of rules and tests, and one of them fails outdoors.
- **Record, then send the whole recording** to the slower, more thorough model. The user would not see what is heard while talking, which is the moment to slide it away. The vendor gives no numbers for the difference. To be tried with 2F if words are still wrong too often.
- **A tap to begin and a tap to end only.** Kept as the second way. Holding is quicker for the short sentences that most requests are, and can't be forgotten.

## Evidence

`docs/evidence/push-to-talk/README.md`. With the real service, the final text is there about 0.5 s after letting go: 0.2 s in which the microphone still hears the end of the last word, and 0.33 s for the service. Before, it took 0.91 s. A pause of 3 s in the middle of a sentence cuts nothing. "Yes." held for 0.9 s is heard.

## Consequences

Simpler: the guard against Blip hearing itself, the measuring of the noise around, and the timers for silence are gone from `talk.ts`. Blip's voice comes at the normal loudness of the phone, because the microphone is off by then.

Harder: a conversation needs a press for each turn, so it is no longer hands-free from end to end, for example in a car. The microphone needs a moment to open, and the panel says "One moment" until it is on: words before that are lost.

Noise can still make a word wrong. What it can't do any more is end a sentence, begin one or send one.

Every press is a session, and the server can only count the most that a session can cost. So a session is 90 s long now, not 180, and counts $0.007.

This changes ADR 0012 in one point: we no longer handle interruptions by voice. The rest of it stands.

## Reopen if

The user wants to talk with both hands busy, or more than 1 in 10 requests is still misheard outdoors.
