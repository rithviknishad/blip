# Design guide

Read this with the mockup for your screen open. If a packet and this file disagree, stop and report it.

| File | What it is |
|---|---|
| `prototype/prototype.html` | Playable map HUD. Open it in a browser; it needs no network. This is the feel to match |
| `screens/index.html` | Every screen in every state, phone and desktop. `screens/<name>.html#<state>` opens one |
| `tokens.css` | Every colour, size, space and duration. Import it, never copy values |
| `hud.css` | The styles of every HUD part. The app imports it; do not restyle these classes in Tailwind |
| `messages.en.json` | The exact wording. Each top-level key becomes `frontend/public/locale/en/<key>.json` |
| `markers.mjs`, `markers/*.svg` | Marker art: 3 kinds, 7 states, and the "?" suggestion |
| `map-day.json`, `map-sunset.json`, `map-night.json` | Map styles, written by `build-map-styles.mjs` |
| `fonts/` | Figtree and Barlow Condensed, SIL Open Font License |

`node docs/design/check-contrast.mjs` checks 62 colour pairs. Text needs 4.5:1, large text and shapes 3:1.

## The look in five rules

1. **The map is the screen.** Panels float over it with a gap, or slide up from the bottom. Nothing replaces it except login.
2. **The HUD stays dark at every hour.** Only the map changes between day, sunset and night. Text contrast is then the same at noon and midnight.
3. **Quiet panels, one white button.** Neutral surfaces, hairlines, corners of 6, 10 and 14 px. The single main action is white. The orange gradient (`--sun`) is only for the mic, the mission-complete banner and the short line in the title of a chapter (ADR 0026).
4. **Say it once.** No box repeats what another one says. If a panel can be a line in its neighbour, it is a line.
5. **Shape says kind, badge says state.** Never colour alone.

Everything is Figtree, in sentence case. `.disp` is a title: the same face, a little heavier. Barlow Condensed is for the map, markers, the mission-complete banner, and the title and the summary of a chapter. Any other script falls back to the system font.

## Screens and components

Component names are the ones packets use. "Class" is in `hud.css`.

| Mockup | Component in `frontend/src/` | Class |
|---|---|---|
| map-hud | `components/Hud/ObjectiveTag` | `.objective`, `.obj-tag` |
| map-hud, brief | `components/Director/Brief` | `.brief` |
| map-hud | `components/Hud/Legend` | `.legend`, `.chip` |
| map-hud | `components/Hud/MapControls` (2D/3D, go to me) | `.side`, `.ib` |
| map-hud | `components/Hud/Notice` (one at a time, with an optional action) | `.toast` |
| map-hud | `components/Hud/CompleteBanner` | `.banner-clip` > `.banner` |
| map-hud | `map/Marker`, `map/Waypoint`, `map/EdgeArrow` | `.mk-wrap`, `.wp`, `.edge` |
| command-bar | `components/Director/CommandBar` | `.bar`, `.say`, `.mic` |
| command-bar | `components/Director/Suggestions`, `Question`, `ConfirmCard` | `.tries`, `.card` |
| mission-card | `components/MissionCard/MissionCard` | `.card`, `.state`, `.acts` |
| mission-list | `components/MissionList/MissionList`, in a `Sheet` on phones, in `components/Desktop/Board` on desktop | `.sheet`, `.board`, `.row`, `.group` |
| mission-form | `components/MissionForm/MissionForm`, `RosterEditor` | `.sheet` |
| place-book | `components/Place/PlaceList`, `PlaceForm`, `PlaceSearch` | `.sheet`, `.row` |
| pin-drop | `components/Place/PinDrop` | see `screens/screens.css` |
| voice-overlay (the states only; for the look see `docs/evidence/phase-2/2d/`) | `components/Voice/VoiceOverlay` | `components/Voice/voice.css` |
| login | `components/Auth/LoginPage` | see `screens/screens.css` |
| settings | `components/Settings/SettingsSheet` | `.sheet` |
| chapters (no mockup; for the look see `docs/evidence/chapters/`) | `components/Chapter/ChapterList`, `ChapterSheet`, `ChapterForm` | `.sheet`, `.row` |
| the title and the summary of a chapter | `components/Chapter/ChapterMoments` | `.chapter-title`, a dialog |
| a checklist | `components/Checklist/Checklist`, `ChecklistField` in forms | `.row` |

`screens/screens.css` holds form fields, switches, the pin and the voice panel. Those are drawn with the shadcn-style parts in `components/ui/`; match the sizes and colours shown there.

## How each Phase 1 row is met

### Game feel

| Row | How |
|---|---|
| The map is the home screen | `/` renders the map first and the HUD over it. Lists, forms, places and settings are sheets on phones and docked panels from 1024 px |
| A city with depth | Opens at 60 degrees of tilt with 3D buildings. The 2D button flies to 0 degrees in 700 ms and changes to 3D. "Open the map in 2D" in settings keeps it |
| A HUD that gets out of the way | After 6 s without a touch, legend and map controls fade to 30%. The objective, the bar and the mic stay. Any touch, a new notice, or a mission becoming `overdue` brings them back |
| The world changes with the hour | Sunset colours from 5:30, day from 6:45, sunset again from 17:15, night from 19:00, in the user's timezone. Settings can fix one |
| Markers I can read at a glance | 44 px of art in a 56 px touch target. Kind is the shape: diamond, rounded square, notched circle. State is fill and badge: clock, lock, "!", check, white ring |
| One current objective | One panel at the top: title, time or "Open", distance, and an arrow that turns with the map and the phone |
| A waypoint | A coral line along the streets with a dark edge, a soft glow and the distance on it. It draws itself when a mission starts. Straight where no way is known. Off screen, an arrow sits at the edge and has the distance instead |
| Missions unlock | The new marker loses its lock and bounces once, and a notice says "Unlocked: ..." with Undo |
| A legend that filters | One strip with the count left for each kind. A tap hides that kind on the map and in lists, and the chip dims and its text is struck through |
| A mission-complete moment | A slanted sun banner across the map for 1.8 s, `pointer-events: none`, announced with `role="status"` |

### Chapters (ADR 0029)

| Moment | How |
|---|---|
| It begins | Its title over the darker map for 3.2 s: "Chapter 2", the name, its days. Once on a device. Then the map flies to its missions, and their areas unlock as for any mission |
| It is in focus | What is left of it stands first in the list, under its name and its progress. On the map all others step back: smaller and paler, and under the rest. Never one that is under way, begins today, is overdue or runs out today |
| An optional mission | "Optional" before its status. 10 points more |
| Packing | One tap for each item. The list says "2 left". A start says "Not ticked: ..." and starts all the same. So does the alert before it |
| It is over | A summary: missions, optional ones, places, the distance between them, points, and what was skipped or is still open. The page of the chapter keeps it |

### AI first

| Row | How |
|---|---|
| I open the app | The plain line shows at once from the engine. The brief replaces it when it arrives, within 6 s, or not at all |
| I say it | Push to talk (ADR 0030). Hold the mic, talk, let go: sent. Slide left: the bin, and letting go throws it away. Slide up, or a tap: hands-free, with a bin and "Send". My words are on the panel while I talk, under them how it ends, and the mic stays where the thumb is and glows with my voice. It is on only while I do this |
| I have something to do | The bar is the largest control, with the mic in it. On an answer, new markers drop in, the map flies to show them, and one notice offers Undo |
| Several things at once | One request, one `batch_id`, one notice, one Undo |
| I look for something nearby | "Find food nearby", "an ATM". Up to five white pins with numbers, and an answer with the same number and its distance for each. A tap gives the card: what it is, "Directions", "Google Maps" and "Add". The "?" of side missions wait. Closing the card or the answers takes the pins away |
| My week changes | `set_days` in one batch. The notice names the mission and how many days changed |
| "What now?" | The reply appears in the brief, and its mission opens on the map |
| When unsure | The question appears under the objective, with answers as chips above the bar |
| AI off, over budget, or offline | The bar is disabled, its placeholder stays, and the notice says what still works. "Add by form" is one tap away |

Changes that need a yes (`delete_*`, or an update to more than one mission) show a `ConfirmCard` that lists every mission affected. Nothing is written until the tap.

## Layout

| Width | Layout |
|---|---|
| Under 360 px | Legend chips show counts without words. Long titles step down to `--text-md` |
| 360 to 1023 px | Phone. Objective top left, list button top right, map controls on the right edge, bar at the bottom inside the safe area |
| 1024 px and up | A mission board docked on the left, 320 px wide. Card on the right. Forms dock over the board. The bar is centred, at most 560 px |

Space comes in 4 px steps: 10 px between floating panels and the screen edge on phones, 12 px on desktop, 14 to 16 px inside panels. The smallest target is 44 px, main actions and the mic 48 px, the bar 56 px high. Inputs are at least 16 px, or iOS zooms the page.

Only one large thing is open at a time: a card, a sheet, the voice panel or a confirmation. Opening one closes the last. "Who comes first" below has the order. A card is at most 62% of the height and scrolls inside, with its buttons pinned.

**Desktop keys:** `/` focuses the bar, `T` talks and `Enter` then sends, `Escape` closes the open panel or throws away what I say, `M` switches 2D and 3D, `L` goes to me, `S` starts the open mission, `D` marks it done, `1` `2` `3` show or hide a kind. Keys do nothing while typing, except `Escape`.

## Who comes first

Several parts can have something to say in the same moment. No part covers another one, and the first of these wins:

| | What | What gives way |
|---|---|---|
| 1 | A question in a dialog | Everything. It stands over the whole screen |
| 2 | A plan that waits for a yes | Any other card. It comes back after the answer |
| 3 | A sheet | A card, the bar and a conversation. On a wide screen only the card and the board |
| 4 | The voice panel | The bar, the filter and the pill. On a phone also a card, until an answer opens one |
| 5 | The card of a mission, of a "?" or of a place that was found | The other card, the filter and the pill |
| 6 | The summary of a chapter | The card of the mission that ended it. It waits for all of the above, and for the banner. The notice stays under it, because it has the way back |
| 7 | A notice | The pill. The map buttons step up. Above a high sheet or card also the objective |
| 8 | Answers and ideas above the bar | The pill, and on a phone the map buttons |
| 9 | The pill about areas | Nothing. It is there when nobody else needs the place |

- Of several notices the newest is seen. The others wait behind it, as long as their time runs. One that comes by itself and has no button, such as "Discovered", waits until there is no other.
- Blip offers a "?" by itself only when none of the first five is open, and no question of Blip.
- The mission-complete banner goes over all of it for 1.8 s and takes no tap.
- The title of a chapter goes over all of it too, and takes no tap: a tap goes to what is under it, and ends the title. It waits while a question, a plan, the voice, the banner or a form is open, and until somebody looks at the screen.
- Of the five sounds the newest is heard. Nothing is heard while Blip listens or talks.

`reachAtom` in `frontend/src/atoms/hud.ts` says how far the parts at the top and at the bottom come into the screen. Whatever stands on them asks there, and never counts pixels itself.

## Motion

| Moment | Motion | Reduced motion |
|---|---|---|
| Panel, notice or card appears | Rises 12 px and fades in, `--t-mid` | Appears |
| A marker lands or unlocks | Drops with `--ease-drop`, `--t-slow` | Appears |
| The camera moves | One flight, 700 to 1200 ms. A touch stops it | Jumps |
| Active ring | Slow pulse | Still ring |
| Banner | Sweeps in and out, 1.8 s in all | Holds, then disappears |
| Title of a chapter | Rises and fades, 3.2 s in all, and its line draws itself | Holds, then disappears |

Nothing else moves. No motion may delay a tap.

## States every screen handles

| State | Rule |
|---|---|
| Loading | Shapes of the real rows, never a spinner alone. The map shows its last known tiles |
| Empty | Says what to do next, with an example to tap |
| Error | Says what happened and what still works, with "Try again". Typed words are never lost |
| Offline | Reading works. Buttons that need the server are disabled, and one notice says so |
| Server unreachable | Different from offline: "Check that your private network is on." |
| Permission denied | Says how to turn it on and offers another way |
| Long text | Never cut off in a card or form. The objective tag and lists may shorten it, because a tap shows it in full |

## Wording

Use the text in `messages.en.json` as it is. New text follows the same style:

- Sentence case, short, no exclamation marks. A button says what it does: "Save mission", not "Submit".
- The same action keeps its name: "Skip" leads to "Skipped".
- Errors never blame and never say sorry. They say what to do.
- Say "mission", "objective" and "locked". Never "task" or "to-do". What stands on a checklist is an "item". No crime jokes.
- Times are "6:40 AM" or "tomorrow, 10:00 AM". Distances are "700 m", then "1.2 km".

## Known limits

- Smoothness was measured on a Mac only, not on a phone (S3 not run).
- The stills behind the mockups show the sample map area. The app's area is a deployment setting.
