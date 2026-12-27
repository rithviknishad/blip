# 0029. Chapters, optional missions and checklists

Status: Accepted
Date: 2026-12-27

## Context

Some missions belong together for a while: a trip, a move, a month of exams. The user wants to see them as one story, as games do with chapters, with some that must be done and some that are optional, and a list of what to bring. An agent has to be able to plan a whole trip and change it later. Several can go on at the same time, with one in focus.

## Decision

- **A chapter is a title with a first day, maybe a last day, and a checklist.** Missions point to it with `chapter`, and are otherwise what they were: own place, time and marker. There are no missions inside missions.
- **`optional` is a field of a mission.** All others in the chapter must be done. An optional one that is done earns 10 points more.
- **What a chapter is now is never stored**, as with missions (ADR 0007). The engine says `coming`, `running` or `finished`. It is finished when all that must be done is settled, when its last day is over, or when the user ends it (`ended_at`). So a mission that is added later opens it again.
- **Focus moves by itself.** Of the running chapters, the one that started last or was chosen last (`focused_at`) is in focus. A trip takes over from a house move, and gives the focus back when it is over.
- **Focus changes what comes first, never what is there.** Missions of the focused chapter come first. Another one steps back on the map only when nothing about it runs out today.
- **A checklist belongs to a mission or to a chapter.** An item is a text and the date that it was ticked for. On a repeating mission a tick counts for that date only, so tomorrow's list is empty again. **A list only reminds**: on the card, in the notice when a mission starts, and in the alert before it. It never locks a mission.
- **Moving a chapter is one request** (`POST chapter/{id}/move/`): the days of the chapter and of the missions that the app names, which are those that are not finished. The server can't name them, because it has no engine. One undo takes it back.
- **Agents and the AI read checklists.** An item is like a title. Notes stay private, and the settings say so.
- **A device shows each beginning and each end once**, and remembers that itself. An old chapter on a new phone ends without a word.
- **The distance in the summary is between places**, in the order in which missions were finished there. The device works it out. So it needs no record of where the user went (ADR 0013), and is the same on every device.

## Options considered

- **Missions with sub-missions.** Each screen, the engine and undo would need to know about levels. A chapter gives the same with one link.
- **Status and focus as columns.** They could say something else than the missions do.
- **Unticked items that lock a mission.** The user has not decided this. A lock in the wrong moment, with the bus at the stop, is worse than a forgotten lens.
- **Distance from recorded positions.** Only known while the app is open, so mostly wrong, and private.

## Consequences

A list is saved as a whole, as every field is. So when it is changed on two devices at once, or on one without a connection, the later one wins. The app reads the list again before it adds an item, which leaves only the case without a connection.

An empty chapter without a last day runs until somebody ends it. Harder: every place that shows missions has to think about the focus. `isInBackground` and `byFocus` in the engine are the only ones that decide it.

## Reopen if

The user wants a list to hold a mission back, or a chapter inside a chapter.
