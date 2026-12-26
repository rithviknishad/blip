"""Ten invented sentences on the sample world, and the check from S5 that says if the answer is right."""
import sys
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "s5-text"))
import cases as c
from world import MID, PID
def skip_stall(a): c.nottoday(a)
def seeds(a): c.only(a, "create_mission"); m = c.one(a, "create_mission"); c.title(m, "seed", "plant"); c.has(m, place_id=PID["garden"], starts_on=c.TUE, window_end="18:00"); c.unset(m, "window_start")
PHRASES = [
    ("en-stamps", "en", "Buy stamps at the post office tomorrow after two.", c.MON, c.stamps),
    ("en-roster", "en", "Ferry this week: Tuesday seven fifteen in the morning, Wednesday off, Thursday and Friday two p.m.", c.MON, c.roster),
    ("en-three", "en", "Post the parcel after four, then see the gallery, and move Friday's ferry to seven fifteen in the morning.", c.MON, c.three),
    ("en-what-now", "en", "I have an hour free. What now?", c.SAT, c.whatnow),
    ("ml-stamps", "ml", "നാളെ രാവിലെ പത്തു മണിക്ക് ശേഷം പോസ്റ്റ് ഓഫീസിൽ നിന്ന് സ്റ്റാമ്പ് വാങ്ങണം.", c.MON, c.ml_stamps),
    ("ml-skip", "ml", "ഇന്ന് മാർക്കറ്റിലെ സ്റ്റാൾ തുറക്കുന്നില്ല, അത് ഒഴിവാക്കിക്കോ.", c.MON, skip_stall),
    ("ml-seeds", "ml", "നാളെ വൈകുന്നേരം ആറു മണിക്ക് മുൻപ് ഗാർഡനിൽ പോയി വിത്ത് നടണം.", c.MON, seeds),
    ("mix-ferry", "ml", "Friday-ലെ ferry രാത്രി ഒൻപത് മണിക്ക് ആക്കണം.", c.MON, c.ml_ferry),
    ("mix-veg", "ml", "നാളെ evening ആറു മണിക്ക് night market-ൽ നിന്ന് vegetables മേടിക്കണം.", c.MON, c.ml_latin),
    ("mix-done", "ml", "Ferry കഴിഞ്ഞു, done ആക്കിക്കോ.", c.MON, c.done),
]
