# 0012. Voice is ears and a mouth around the text director

Status: Accepted. The delay is still too long, see Evidence
Date: 2026-12-26

## Context

Phase 2 adds live conversation in English, Malayalam and a mix. ElevenLabs was preferred, with better or cheaper options welcome.

## Decision

Speech becomes text, our own text director decides, and the reply becomes speech. First picks: ElevenLabs Scribe v3 Live for listening (`scribe_v3_live`, from the browser with a 15-minute single-use token) and ElevenLabs v4 Turbo for speaking (`eleven_v4_turbo`, through the backend). The text model is Claude Haiku 5.5.

## Options considered

- **One hosted voice model** (Gemini Live, OpenAI Realtime). Fewer steps and maybe faster, but typed and spoken requests would be two brains with two sets of tests, and swapping means rewriting. Similar cost for the cheapest ones.
- **ElevenLabs Agents.** Handles the whole conversation, at two to four times the cost, with the tools defined in its dashboard.
- **Sarvam** for listening and speaking. Cheaper, and older versions did better on Malayalam. It needs a relay through our server. First to try if Scribe fails on Malayalam.
- **The browser's own speech recognition.** Free, but not dependable for Malayalam in Safari.

## Evidence

`docs/evidence/phase-0/provider-research.md`, prices read on 2026-12-26. Expected cost: about $3.20 to $6.60 a month. S5 passed with Claude Haiku 5.5 (`docs/evidence/phase-0/S5.md`), Malayalam included. S2 passed: 20 of 20 invented recordings gave the right command, and 17 of 20 in loud noise, in English, Malayalam and a mix (`docs/evidence/phase-0/S2.md`). **Not met:** it takes about 4 seconds from the last word to the first sound. Phase 2 has to shorten that. **Unverified:** the user's own voice, outdoors. Malayalam accuracy is the main risk: independent tests of an older Scribe version show 16 to 23% word errors.

The research was done by a Claude model and picked a Claude model. That is a conflict of interest. S5 was meant to run GPT-6 Luna too, but there was no key for it, so the two were not compared.

## Consequences

One prompt, one schema and one set of tests for typing and voice. Each part can be swapped alone. Harder: three services add up to more delay than one, and we handle interruptions ourselves. ElevenLabs may train on content; the user is fine with that (2026-12-26).

Since 2026-12-28 the user says when a sentence begins and ends, and interrupts Blip with a press and not by voice ([ADR 0030](0030-push-to-talk.md)). The text is there 0.3 s after that, which brings the 2 seconds closer.

## Reopen if

S2 gets fewer than 8 of 10 phrases right, or the time from end of speech to first sound is over 2 seconds.
