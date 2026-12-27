"""
Breaks one thing at a time in the code of side missions, runs the tests, and puts it back.
Says which breaks no test noticed.

    python3 docs/evidence/phase-3/3f-breaks.py
"""
import subprocess, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[3]
S = "frontend/src/ai/side-missions/"
B = "backend/blip/"
CASES = [
 (S+"offers.ts", "if (!candidate) return [];", "if (!candidate) return [offerOf([...candidates.values()][0]!, time, suggestion)];", "an unknown ref is given a real place"),
 (S+"offers.ts", "if (!` ${words(suggestion.title)} `.includes(name)) return [];", "", "a title may name another place"),
 (S+"offers.ts", "left.delete(suggestion.ref);", "", "a place may be offered twice"),
 (S+"offers.ts", "store.set(openOfferAtom, null);\n  remember(({ noticed })", "void accept(offers[0]!);\n  remember(({ noticed })", "showing an offer adds it"),
 (S+"offers.ts", '{ source: "suggestion" }', '{ source: "form" }', "the wrong source"),
 (S+"offers.ts", "distance: isMeasured ? roughDistance(metres) : null", "distance: isMeasured ? `${Math.round(metres)} m` : null", "the AI gets the exact distance"),
 (S+"offers.ts", "const still = hidden.filter(({ until }) => until > world.local_now);", "const still: typeof hidden = [];", "Not now is forgotten"),
 (S+"candidates.ts", "!visited.has(place.id) &&", "", "places of last week are offered"),
 (S+"candidates.ts", "!taken.has(place.id) &&", "", "places with a mission are offered"),
 (S+"offers.ts", "free_minutes: time.minutes,", "free_minutes: time.minutes, near: JSON.stringify(world.position),", "the AI's route gets my position"),
 (S+"offers.ts", "name: found.name,\n  category", "name: `${found.name} ${found.latitude.toFixed(2)}`,\n  category", "a rounded position in a name"),
 (S+"fits.ts", "if (metres > reachOf(minutes)) return null;", "", "nothing is too far"),
 (S+"fits.ts", "if (closes === null) return null;", "if (closes === null) return { closes };", "closed places are offered"),
 (S+"freeTime.ts", "time < DAY_STARTS || time >= DAY_ENDS || ", "", "offers in the night"),
 (S+"freeTime.ts", 'status === "overdue" ||', "", "offers while something is overdue"),
 (S+"freeTime.ts", "minutes < ENOUGH_MINUTES", "minutes < 44", "44 minutes are enough"),
 (S+"freeTime.ts", "if (at <= now && !isOpen) continue;", "", "a mission that waits blocks for ever"),
 (S+"memory.ts", "today.length >= MOST_A_DAY", "today.length > MOST_A_DAY", "four offers a day"),
 (S+"memory.ts", "ago >= QUIET_MINUTES", "ago >= 60", "an hour of silence only"),
 (S+"useNoticing.ts", "    isOn &&\n", "", "the switch does nothing"),
 ("frontend/src/ai/director.ts", "if (mayRun && !(await mayRun(line))) return { type: \"cancelled\" };\n  if (count", "if (count", "spoken: offers before I have finished"),
 (B+"ai/checks.py", "if len(set(refs)) < len(refs) or not candidates.keys() >= set(refs):", "if False:", "server: any ref"),
 (B+"ai/checks.py", "if _plain(candidate.name) not in _plain(suggestion.title):", "if False:", "server: any name"),
 (B+"ai/checks.py", "if not known.issuperset(DIGITS.findall(without_clocks)):", "if False:", "server: any number"),
 (B+"ai/side_missions.py", "if candidate.name not in planned and fits(candidate, request)", "if candidate.name not in planned", "server: closed and far places reach the AI"),
 (B+"security/agents.py", '    "ai-status": Door(),', '    "ai-status": Door(),\n    "ai-suggest": Door(WRITE),', "the route is open to agents"),
]
missed = 0
for path, old, new, what in CASES:
    file = ROOT / path
    text = file.read_text()
    if text.count(old) != 1:
        print(f"?? {text.count(old)} times: {what}"); missed += 1; continue
    file.write_text(text.replace(old, new))
    try:
        if path.startswith("frontend"):
            run = subprocess.run("npx vitest run src/ai", shell=True, cwd=ROOT/"frontend", capture_output=True, text=True)
        else:
            run = subprocess.run('make test path="blip.ai blip.place_search blip.security"', shell=True, cwd=ROOT/"backend", capture_output=True, text=True)
    finally:
        file.write_text(text)
    print(("noticed " if run.returncode else "MISSED  ") + what); missed += not run.returncode
print(f"{len(CASES)} breaks, {missed} not noticed")
sys.exit(1 if missed else 0)
