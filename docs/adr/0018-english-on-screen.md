# 0018. Everything on screen is in English

Status: Accepted. Changed by the user on 2026-12-26, when they approved Phase 0
Date: 2026-12-26

## Context

The user speaks Malayalam but does not read or write it. The plan had asked for Malayalam interface text, and a first version was built. Speech-to-text also writes spoken Malayalam in Malayalam script, so the script could still reach the screen without anyone choosing it.

## Decision

1. Interface text is English only. It still goes through i18next, one file per feature, so wording stays out of the code.
2. Speech and typing may be in any language, or a mix. The AI writes everything back in English: titles, names, notes, replies, questions and briefs. The server refuses an AI answer that holds letters outside the Latin script, unless it copies them from the snapshot.
3. While I speak, the voice panel shows my words only if they are in Latin script. Otherwise it shows `voice.heard_other`, and then the English draft. That draft is how I check what was understood.
4. Map labels use `name:en`, then `name`. A place found by search uses its English name first too.

## Options considered

- **English and Malayalam interface texts.** Built and removed. Nobody using the app can read them, and a model wrote them.
- **Malayalam speech shown in Latin letters.** Readable, but it needs one more step while speaking, and spelling varies. The English draft answers the real question, which is whether it understood me.

## Evidence

The user's words: "let's not have interface texts in malayalam". `docs/evidence/phase-0/S1.md`: the map data has almost no Malayalam names.

## Consequences

One set of texts to keep right. Harder: when a Malayalam sentence is misheard, I see a wrong English draft and not the wrong word, so Undo and the confirm step matter more.

## Reopen if

Someone who reads another language starts to use the app.
