# Chapters, optional missions and checklists: evidence

Decision: ADR 0029. Date: 2026-12-27. Machine: macOS, Docker 29, Node 26. No real phone was used.

## What the user asked for

| In their words, made general | Where it is |
|---|---|
| Sub-tasks of something big, some of them optional | A chapter has missions. Each one is a must, or `optional` |
| Like the chapters of a game, several at a time, one in focus | `engine/chapters.ts` decides the focus. The title, the first place in the list and on the map, and the summary come from it |
| An agent makes the plan of a trip, and changes it later | `add_chapter` makes all of it in one call. `update_chapter`, `move_chapter`, `tick_items` and `delete_chapter` change it. One undo takes each back |
| A checklist of what to bring, on a chapter and on a mission | `Checklist` on both. Blip reminds in the notice when a mission starts, and in the alert before it |

## Pictures

Chromium, with the mock server and the sample chapter "Lantern festival". The names are invented.

| Phone | Computer |
|---|---|
| ![The title of a chapter over the map](img/phone-title.jpg) | ![The same on a wide screen](img/desktop-title.jpg) |
| ![The page of a chapter](img/phone-chapter.jpg) | ![The same beside the map](img/desktop-chapter.jpg) |
| ![A mission starts with an open list](img/phone-start.jpg) | ![The summary at the end](img/desktop-end.jpg) |

## How it is checked

| What | Where |
|---|---|
| Status, focus, what counts as settled, what steps back | `frontend/src/engine/chapters.test.ts` |
| The order in the list and on the map, the summary, when a title or a summary is due, the form | `components/Chapter/chapter.test.ts`, `groups.test.ts`, `layout.test.ts` |
| The server: undo of a move and of a delete with its missions, ticks, what a key may do | `backend/blip/world/tests/test_chapter_api.py` |
| The message of an alert with open items, sent and shown | `docs/contracts/alert-message.json`, by the tests of both sides |
| Eight journeys on a phone and on a computer, with the accessibility check | `frontend/tests/journeys/chapter.spec.ts` |
| One of them, from the title to the summary, against the real API | The same file, project `real` |
| An agent plans a trip, moves it, ticks and takes it all back, against the real API | `mcp/scripts/real.mjs`, `mcp/tests/chapters.test.ts` |
| The real AI: 12 requests about chapters and lists, two of them in Malayalam | `evals/director/`. 12 of 12 right, and 65 of 68 of all requests. The three that failed are the three that failed before too |

## What the pictures and the journeys found

| Found | What came of it |
|---|---|
| The summary was under the notice of the last mission | The card of that mission closes, and the summary leaves room for the notice |
| A long list went under the buttons of the card and could be read through them | The buttons have a ground now |
| Whoever ticked an item and started at once was told that it is not ticked | The notice reads the list as it is in that moment |
| On a small screen the notice cut off the list | It begins with "Started. Not ticked:" and leaves the title to the card |
| The sample light show was at a place that is closed on that day, so its chapter could never end | Another place |

## Choices

1. **A list reminds and holds nothing back.** The user has not decided this. See ADR 0029.
2. **The title of a chapter comes once on each device**, also when a chapter was made days ago. After a sign-out it comes again.
3. **The distance is between the places of the finished missions**, in straight lines. Blip does not know where the user went, and does not say that it does.
4. **Ending a chapter asks nothing**, because its notice has an undo and its page can open it again. Deleting one asks, and offers to delete its missions too.

## Not run

- A real iPhone, and a real notification on a lock screen.
- Chapters by voice with a real microphone. The text of a spoken request goes the same way as a typed one, and those were run.
