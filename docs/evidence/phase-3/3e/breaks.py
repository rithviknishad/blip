"""
Breaks one thing at a time in what packet 3E built, runs the tests, and puts it back.
Says which breaks no test noticed. The second part needs a browser: `together.spec.ts`.

    python3 docs/evidence/phase-3/3e/breaks.py
"""

import subprocess
import sys
from pathlib import Path

FRONTEND = Path(__file__).resolve().parents[4] / "frontend"
S = "src/sound/"
UNIT = [
    (S + "play.ts", "if (!tapped || ", "if (", "a sound before the first tap"),
    (S + "play.ts", " || store.get(isTalkingAtom)", "", "a sound while Blip listens"),
    (S + "play.ts", "    if (store.get(isTalkingAtom)) current?.stop.abort();\n", "", "a sound goes on when I start to talk"),
    (S + "play.ts", "current?.name === name || ", "", "the same sound begins twice"),
    (S + "play.ts", "  current?.stop.abort();\n  const mine", "  const mine", "two sounds at once"),
    (S + "play.ts", "  if (!store.get(soundOnAtom)) return;\n  current", "  current", "the switch for sound does nothing"),
    (S + "play.ts", "store.get(vibrationOnAtom) && ", "", "the switch for vibration does nothing"),
    (S + "play.ts", "    release();\n  }", "  }", "the device never rests"),
    (S + "play.ts", ".catch(() => undefined);\n  if (current === mine)", ";\n  if (current === mine)", "an error when there is no sound"),
    (S + "play.ts", "      after(LATE_MS),\n", "", "waits for ever for a browser that refuses"),
    (S + "play.ts", "context.state !== \"running\" && done()", "undefined", "a sound comes back after a call"),
    (S + "play.ts", "navigator.userActivation?.hasBeenActive === false", "false", "a tap that the browser doesn't count"),
    (S + "settings.ts", "STORAGE_KEYS.sound,\n  true,", "STORAGE_KEYS.sound,\n  false,", "sound is off at first"),
    (S + "soundOf.ts", "  if (!ok) return null;\n", "", "what failed sounds like a success"),
    (S + "soundOf.ts", '["create_mission", "added"]', '["create_mission", "started"]', "the wrong sound"),
    (S + "AppSounds.tsx", " || heard.current.has(id)", "", "an error is heard again and again"),
    ("src/commands/dispatch.ts", "    deps.onDone?.(batch);\n", "", "nobody hears of a request"),
    ("src/voice/audio/context.ts", "if (holders === 0) context", "context", "a sound that ends takes the microphone's context"),
    ("src/components/Area/useOpening.ts", '        void play("area");\n', "", "an area opens in silence"),
    ("src/components/Area/useOpening.ts", '"failed" && wasOnItsWay.has(cell)', '"failed"', "an old failure is heard at every start"),
    ("src/components/Area/AreaPill.tsx", "isTalking || toasts.length > 0", "false", "the pill doesn't wait"),
    ("src/components/Director/useDirector.ts", "if (done?.ok) store.set(completedTitleAtom, titleIn(before, done.data));", "", "no banner for a mission finished by sentence"),
    ("src/components/Director/useDirector.ts", "if (batch.results.length > 1) return i18n", "if (reply) return reply;\n  if (batch.results.length > 1) return i18n", "Blip's words stand on the screen twice"),
    ("src/components/Director/Brief.tsx", "isAsking ? null : ", "", "Blip thinks while it waits for my yes"),
    ("src/map/nav/EdgeArrow.tsx", "area.bottom + HALF > height - bottom", "false", "the arrow lies on a sheet"),
    ("src/map/nav/edge.ts", "docked && hasCard ? CARD_RIGHT : 0", "0", "the arrow lies on the card"),
]
B = "../docs/design/hud.css"
BROWSER = [
    (S + "sounds.ts", "  [3.9, 0.05],", "  [12, 0.6],", "a sharp tone", "five sounds"),
    (S + "sounds.ts", "level: 0.2, rise: 0.005, fall: 0.12", "level: 0.5, rise: 0.005, fall: 0.12", "a loud sound", "five sounds"),
    (S + "sounds.ts", "tone.stop(end);", "tone.stop(start + rise);", "a tone is cut off with a click", "five sounds"),
    (S + "sounds.ts", "fall: 0.8 }", "fall: 1.8 }", "a finish that is too long", "five sounds"),
    ("src/lib/storage.ts", '  sound: "blip.sound",', '  sound: "blip.vibration",', "one switch for two things", "vibrate"),
    ("src/components/ui/sonner.tsx", "Math.max(bottom, panel)", "74", "a notice counts its place itself", "no two parts"),
    ("src/map/nav/MapControls.tsx", "|| notice > 0", "", "the map buttons stay under a notice", "no two parts"),
    ("src/components/Hud/AppLayout.tsx", " lg:max-w-[calc(100%-256px)]", "", "the objective lies on the card at 1024 px", "no two parts"),
    ("src/ai/replan/replan.css", ".card:not(.replan)", "main > .card:not(.replan)", "a plan and the card of an offer", "no two parts"),
    ("src/components/Voice/voice.css", ".bar, ", "", "the bar stays beside the voice panel", "no two parts"),
    ("src/voice/conversation/useConversation.ts", "      setOffer(null);\n", "", "the card of an offer stays while I talk", "no two parts"),
    (B, " body:has([data-sonner-toast][data-y-position=top]) .top:has(.objective){visibility:hidden}\n", "", "a notice lies on the objective", "no two parts"),
    ("src/components/Hud/useReach.ts", "window.innerHeight - strip.getBoundingClientRect().top", "strip.offsetHeight + 18", "the bar of an iPhone is forgotten", "no two parts"),
    ("src/components/Area/useOpening.ts", '        void play("area");\n', '        void play("area");\n        setTimeout(() => void play("area"), 1000);\n', "an area is heard twice", "everything together"),
    ("src/commands/index.ts", "if (sound) void play(sound);", "if (sound) void play(\"added\");", "every sound is the same", "everything together"),
]


def run(command):
    return subprocess.run(command, shell=True, cwd=FRONTEND, capture_output=True, text=True).returncode  # noqa: S602


def broken(path, old, new, test):
    file = FRONTEND / path
    text = file.read_text()
    if text.count(old) != 1:
        return f"??       {text.count(old)} times"
    file.write_text(text.replace(old, new))
    try:
        return "noticed " if test() else "MISSED  "
    finally:
        file.write_text(text)


def main():
    folders = "src/sound src/voice src/commands src/components/Area src/components/Director src/map/nav"
    results = []
    for path, old, new, what in UNIT:
        results.append((broken(path, old, new, lambda: run(f"npx vitest run {folders}")), what))
        print(*results[-1], flush=True)
    print("In a browser:")
    for path, old, new, what, only in BROWSER:
        command = f"npm run --silent build:mock && npx playwright test together -g '{only}'"
        results.append((broken(path, old, new, lambda: run(command)), what))  # noqa: B023
        print(*results[-1], flush=True)
    run("npm run --silent build:mock")
    missed = sum(not result.startswith("noticed") for result, _ in results)
    print(f"{len(results)} breaks, {missed} not noticed")
    return 1 if missed else 0


if __name__ == "__main__":
    sys.exit(main())
