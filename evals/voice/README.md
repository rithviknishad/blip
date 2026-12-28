# Voice evaluation

One command says how many spoken requests end in the right command, in English, Malayalam and a mix, quiet and on a loud street. It also says how long that takes and what it costs. The exit test of Phase 2 asks for 90%.

## Run it

```
make eval-voice provider=fake                    # no key; proves the runner works, the score is not judged
make eval-voice provider=live                    # the real services, quiet recordings: costs money
make eval-voice provider=live set=street         # the same with a loud street
make eval-voice provider=live ONLY=en-chores,ml-what-now
make eval-voice provider=live ARGS="--limit 0.20 --workers 2"
```

`provider=live` needs the two keys of the app, for listening and for the text, in the environment of the command. Nothing here reads a key, a `.env` file or a secret. The first live run also makes the recordings, for about 15 cents. After that a run costs about 8 cents and takes about 4 minutes.

The target builds the snapshots (`snapshots.ts`, with the app's own `joinWorld` and `buildSnapshot`), makes the recordings that are missing (`record.py`), and then runs `run.py`. Each recording goes the way of the app:

1. The route `voice/session/` gives a token and `options`, as it does to the browser.
2. The sound goes to the listening service at real speed, 100 ms at a time.
3. The words go to the route `ai/command/`, with the server's prompt and checks.
4. The grader of `evals/director/` compares the answer with `expect`.

Options of `run.py`, for `ARGS`:

| Option | What it does |
|---|---|
| `--workers n` | Recordings at a time (default 4) |
| `--repeat n` | Plays each recording n times (default 1) |
| `--limit 0.50` | Stops before the next recording once the estimated cost passes this many dollars. What was not run counts as wrong |
| `--option NAME=VALUE` | Tries another value of the session's `options`, such as `filter_background_audio=true`. Can be given more than once |
| `--words a,b` | Gives the listening service more words to expect, before those of the app |
| `--street-db 10` | Puts the street further below the voice than the 3 dB of the recordings |
| `--heard FILE` | Plays nothing: asks the text model again with the words in this results file. Cheap, and the only fair way to compare two prompts |
| `--prompt FILE` | Tries other instructions than `backend/blip/ai/prompts/command.md` |
| `--label text` | Is added to the name of the results file, so that a try does not replace a real run |

Exit codes: 0 passed, 1 under 90 % right or stopped at the limit, 2 a file or an argument is wrong.

## Your own voice

The recordings here are computer voices. Only your own voice says how well it works for you.

1. Pick phrases. All 46 are best, but a few are fine: the others are left out. The English ones are in `phrases.json`. What the others mean is in the table below, so nobody has to read Malayalam. To hear one, play `.recordings/<ID>--v0.wav`.
2. Say each one in your own way, and record it on your phone. Voice Memos works. Leave half a second of silence at both ends. Keep the days, times and names as they are. For a `mix` one, use as much English as you would. If your words differ from ours, the share of wrong words says nothing, but right and wrong still do.
3. Name each file after the ID of its phrase: `ml-stamps-after-ten.m4a`. For a second try, add two dashes and anything: `ml-stamps-after-ten--bus-stop.m4a`.
4. Keep them in a folder **outside of the repo**, such as `~/blip-recordings`. The program refuses a folder that is inside of a repo.
5. Run `make eval-voice provider=live set=own RECORDINGS=$HOME/blip-recordings`. It needs `ffmpeg`, except for WAV files of 16 kHz.

The recordings go to the listening service, as your voice does when you use the app. The words that were heard, and the names in the answers, are never shown or saved: the output and the results only say which phrase was wrong, and in which field. With noise in the recording the waits are rough, because the last word is found by loudness.

| ID | What it says, in English |
|---|---|
| `ml-stamps-after-ten` | Buy stamps at the post office tomorrow morning after ten |
| `ml-seeds-before-six` | Go to the garden and plant seeds tomorrow evening before six |
| `ml-dentist-friday` | See the dentist on Friday at ten in the morning |
| `ml-stall-week` | This week the stall opens at ten on Tuesday and Wednesday, and Thursday is off |
| `ml-ferry-thursday-nine` | Thursday's ferry is at nine in the morning |
| `ml-no-ferry-wednesday` | No ferry on Wednesday |
| `ml-gallery-saturday` | Let's go to see the gallery on Saturday |
| `ml-skip-stall` | The market stall doesn't open today, skip it |
| `ml-parcel-sent` | The parcel is sent |
| `ml-take-me` | Take me to the viewpoint |
| `ml-delete-filter` | Delete the mission to change the water filter |
| `ml-take-that-back` | Not what you just did, make it as it was |
| `ml-what-now` | What should I do now? |
| `ml-festival-later` | The lantern festival is two days later |
| `mix-vegetables-tomorrow-six` | Buy vegetables from the night market tomorrow evening at six |
| `mix-envelopes-after-four` | Go to the post office tomorrow after four and buy envelopes |
| `mix-ferry-friday-nine` | Make Friday's ferry nine at night |
| `mix-ferry-week` | This week's ferry: Tuesday at a quarter past seven in the morning, Wednesday off, Thursday and Friday at two in the afternoon |
| `mix-parcel-then-gallery` | First post the parcel, and after that see the gallery |
| `mix-unknown-place` | Give the bike to Sunrise Cycles tomorrow |
| `mix-save-here` | Save this place as Tea Corner |
| `mix-delete-place` | Delete the place Community garden |
| `mix-ferry-done` | The ferry is over, mark it done |
| `mix-skip-garden` | I'm not watering the garden plot today, skip it |
| `mix-take-me` | Let's go to the gallery, show me directions |
| `mix-chores` | Show me all my chores |
| `mix-what-now-hour` | I have one hour free, what now? |
| `mix-festival-tea` | Tea has to go on the packing list for the festival too |

## The phrases

`phrases.json` holds 46 phrases: 18 English, 14 Malayalam and 14 mixed. Each has `id`, `language`, `spoken`, `now`, `events` and `expect`. With `"chapter": true` the sample chapter is in its world. `spoken` is what is said, so numbers are written in words. `now` is the local time in the sample world. `expect` has the form of `evals/director/README.md`. Every command is used at least once, and so is every kind of time: a clock time, "after", "before", tomorrow, a weekday and a whole week.

Everything is the invented sample world in `docs/contracts/sample-world.json`, or invented with its naming.

To add a phrase, add an object and run `python3 -I -m unittest discover -s evals/voice -p test_voice.py`. A wrong shape, an unknown mission or a digit stops the run with exit 2, and says what is wrong.

## What the table says

- **wrong words** counts the words that were changed, left out or added, for each word that was said. "2:00 PM" for "two p.m." is not wrong, and neither is "ഫെറി" for "ferry". Another spelling of a Malayalam word is, so the real share is lower. See `words.py`. It explains results and is not part of the pass mark.
- **text after** is the wait from the last word to the text, and **command after** from the last word to the command. The last word is found by loudness, to about 0.1 s. The sound of the reply is not in it.
- **cut by a pause** counts the sentences that came back in pieces. They are joined here, as the app does. Since ADR 0030 the app says where a sentence ends, so it should be 0: the service makes pieces only of more than 36 seconds.
- **cost** is worked out from the prices, for the time that the session was open and the words of the text model.

## The recordings

`record.py` makes two for each phrase, with two voices for each language, and a second copy of each with a street behind it: a low roar and hiss, 3 dB below the voice, which swells as cars pass and goes on after the last word. The street is made by the program, the same one each time. A phone's browser takes away some of the noise before it sends the sound. This does not, so it is harder than real life in that way.

They are in `.recordings/`, which is not in git. What exists is not made again: delete a file to get a new one.

Results are in `results/`, one file for each run, with the words that were heard. Runs with the fake provider are not in git.

## Last result

2026-12-26, with the settings of the app. Quiet: 80 of 80 right. Loud street: 59 of 80, and all the wrong ones were misheard. With the street 10 dB below the voice instead of 3: 73 of 80. No session option brought the loud street to 90%. See `docs/evidence/phase-2/2f.md`.

2026-12-27, only the five phrases about chapters, in a quiet room: 10 of 10 recordings right. See `results/2026-12-27-clean-chapters.json`.
