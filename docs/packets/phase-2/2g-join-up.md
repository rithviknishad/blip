# 2G Join up voice
Phase 2, wave 3, depends on: 2A to 2F
Goal: I tap the mic, talk, see the marker drop in, hear a short answer, and can take it back, all without looking for a button.

## Serves
| The player expects | In our app |
|---|---|
| Talking to the game | Voice appears over the map, and a new marker drops in as I speak |

| Moment | What the AI does |
|---|---|
| I'm travelling | A full conversation without touching the screen, and I can interrupt |
| Plans change | "I'm running late, move everything" gives a new plan as one change I accept or refuse |

## Read first
1. `frontend/src/components/Voice/state.ts` and `VoiceOverlay.tsx`
2. `frontend/src/voice/providers/index.ts` and `frontend/src/voice/audio/index.ts`
3. `frontend/src/ai/director.ts` and `frontend/src/ai/replan/confirmPlan.ts`
4. `frontend/src/components/Director/useDirector.ts` and `CommandBar.tsx`
5. `frontend/src/types/voice/voiceApi.ts`
6. `frontend/src/components/Hud/AppLayout.tsx`
7. `docs/evidence/phase-2/`: the "Surprises" of the other packets

## You own
- `frontend/src/voice/conversation/`
- The mic button in `CommandBar.tsx`, and one line in `AppLayout.tsx`
- `frontend/tests/journeys/voice.spec.ts`
- Small fixes in other folders, at most 40 changed lines in all, each named in the evidence

## Build
1. `useConversation.ts` runs one conversation:
   1. A tap on the mic: `unlock()` the player, open the microphone, and get a session, at the same time. Then `listening`.
   2. `onFinal`: `thinking`, and `askDirector` with source `voice` and `confirm: confirmPlan(world)`. The microphone stays open.
   3. `done`: the same effects as typing (markers, notice, Undo), through the function that `useDirector` uses. Say `reply` with `voice/speak/` (`tts` is `ready`), and show it. Then listen again.
   4. `question`: say it, show the answers, listen. The next words, or a tap, are the answer.
   5. A delete or a plan needs a yes: Blip says the question. "Yes" or "no", spoken in English or Malayalam, or a tap. Any other words mean no, and are then treated as a new request. The words for yes and no are a list in `yesNo.ts`, compared as a whole sentence.
   6. While Blip speaks, `speechGate` listens. When I talk, the voice stops at once, and what I say is the next request.
   7. 8 seconds without a word after an answer: close. 6 seconds without a word at the start: `silent`.
2. The conversation keeps the last 3 turns for `earlier`, only while it is open.
3. It stops, and the microphone closes, when the page is hidden, when the overlay closes, at the time limit, and when the session is signed out.
4. `stt` not `ready`: the mic does what it did in Phase 1. `tts` not `ready`: everything works, without the voice.
5. If anything fails, the words that were heard are put into the command bar.

## Acceptance
- [ ] `useConversation.test.tsx` with the fakes: each step above, an interruption, a "no" to a delete, other words instead of yes, the three ways it stops, and each failure
- [ ] The journey on both projects with the fake provider: say a sentence with two tasks, see both markers, undo; a question and a spoken answer; a delete that needs a yes; Malayalam words that never show on the screen; the AI out of reach, and the words are in the bar
- [ ] No delete ever runs without a yes: a test with 20 different replies
- [ ] The orchestrator runs `make eval-voice` with the real provider, clean and street, and adds the results

## Checks
| Command | Expect |
|---|---|
| `cd frontend && npm run build:mock && npx playwright test voice` | exit 0 |
| `make check` | exit 0 |

## Out of scope
Listening without a tap, a wake word, listening in the background, a new kind of command.

## Evidence
`docs/evidence/phase-2/2g.md`
