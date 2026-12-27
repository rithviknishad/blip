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
| Five spoken requests about chapters, in English, Malayalam and a mix, by two computer voices in a quiet room, with the real services | `evals/voice/`. 10 of 10 recordings right |

## What the pictures and the journeys found

| Found | What came of it |
|---|---|
| The summary was under the notice of the last mission | The card of that mission closes, and the summary leaves room for the notice |
| A long list went under the buttons of the card and could be read through them | The buttons have a ground now |
| Whoever ticked an item and started at once was told that it is not ticked | The notice reads the list as it is in that moment |
| On a small screen the notice cut off the list | It begins with "Started. Not ticked:" and leaves the title to the card |
| The sample light show was at a place that is closed on that day, so its chapter could never end | Another place |

## What a second reader found

A reviewer who had not built it read the whole change. All ten findings were right, and each has a test that fails without its fix.

| Found | Now |
|---|---|
| "Add an item" sent the list as the page had it, and so took away what an agent had added since | It reads the list again first, and one item waits for the one before |
| An agent's undo of a move put the old day over what the user had changed since, without a word. The same for the user's own missions in a chapter that goes | It asks first, and names them. A mission that has left the chapter keeps its days |
| "Book the hotel by Friday" for a trip in two weeks was refused: it began with the trip and was due before | What is due before the trip begins today |
| Two choices of the focus within a minute: the first one could win | The later one does |
| Blip's AI could not tick for the next turn of a mission that is done for today | It can |
| The form moved a trip by one day too many when an agent had moved it in the meantime | It counts from where the chapter is now |
| Deleting a chapter with its missions stopped halfway when one of them was gone already | It goes on. After any other failure, all comes back |
| An agent's "one more day later" looked like a repeat and did nothing | The tool takes the new first day, so a repeat and a wish are different |
| Without a connection: a refused chapter had no name, its new missions were lost later, and a move could show twice | The queue knows chapters as it knows places |
| A mission that the last version had saved could not be edited before the lists had loaded | It can |

## Choices

1. **A list reminds and holds nothing back.** The user has not decided this. See ADR 0029.
2. **The title of a chapter comes once on each device**, also when a chapter was made days ago. After a sign-out it comes again.
3. **The distance is between the places of the finished missions**, in straight lines. Blip does not know where the user went, and does not say that it does.
4. **Ending a chapter asks nothing**, because its notice has an undo and its page can open it again. Deleting one asks, and offers to delete its missions too.

## Not run

- A real iPhone, and a real notification on a lock screen.
- Chapters by voice with a real microphone, or on a loud street.

## Output

Written by `scripts/evidence.py`.

<!-- run: make check -->
### `make check`

Exit code **0**, 2026-12-27 23:43, on `79b257f`.

```text
OK  Deleted "Noodles". Undone: deleting "Noodles" (by an agent).
OK  ask_blip: Blip's own AI is off on this installation. Work out the changes yourself and use the other tools, such as add_missions and set_days.
OK  a key that is read only: This key may only read. The person can make one that may change things in Blip, under Settings, Agents.
OK  a key can't make, see or end keys, sign in or sign out (403)
OK  an ended key fails at once
OK  no position in 37 answers
OK  the plan of alerts has the mission of the agent, at its new time
OK  no key in the logs of the API and of the MCP server
  ✓    4 [iphone] › tests/journeys/area.spec.ts:204:1 › a failed area says why, and works on the second try (17.5s)
  ✓  123 [desktop] › tests/journeys/area.spec.ts:204:1 › a failed area says why, and works on the second try (14.6s)
  236 passed (3.3m)
All checks passed in 200.6s
  4 passed (21.0s)
Ran 31 tests in 0.001s
OK
[...]
voice eval: provider fake, set clean, 2 recordings of 1 phrases, 4 at a time, 0 s

                                        wrong        text after     command after
language    right  total                words   median  slowest   median  slowest   cost $
Mixed           0      2    0.0%         0.0%     0.00     0.00     0.00     0.00   0.0000
all             0      2    0.0%         0.0%     0.00     0.00     0.00     0.00   0.0000
cut by a pause, and joined here: 0 of 2
right: 0.0%, pass mark 90%; spent $0.0000 (limit $0.50)
results: evals/voice/results/2026-12-27-fake.json
fake provider: the runner works, the score is not judged
...........
----------------------------------------------------------------------
Ran 11 tests in 0.122s

OK
```
<!-- end -->

<!-- run: deploy/check.sh -->
### `deploy/check.sh`

Exit code **0**, 2026-12-27 23:45, on `79b257f` and changes that are not committed.

```text
[...]
PASS two addresses: the page leaves the sign-in screen
PASS two addresses: shows the map
PASS two addresses: no Content-Security-Policy violation
PASS two addresses: no error in the console
PASS an API container with a new address is found without a restart
PASS maps stops when it is told to
PASS alerts stops when it is told to
PASS the logs name the path of a search, but not its words or position
PASS the logs say that an area was cut, but not which
PASS the logs say that an alert was sent, but not its title, its time or the address
PASS a backup is made, encrypted, and copied
PASS the backup restores into an empty database with the same rows in every table
PASS kubeconform -strict accepts the Kubernetes files (Valid: 20)
PASS every Kubernetes object is in the namespace blip
Checks passed: 27. Failed: 0.
```
<!-- end -->
