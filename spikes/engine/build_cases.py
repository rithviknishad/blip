"""Each expectation is written by hand; the script fails if the reference engine disagrees, then saves the full result."""
import copy, json, pathlib, sys
from datetime import datetime
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from reference import derive_world
root = pathlib.Path(__file__).resolve().parents[2] / "docs/contracts"
world = json.loads((root / "sample-world.json").read_text())
IST = "+05:30"
def ev(i, mission, verb, d, at, reverts=None): return {"id": f"e{i}", "mission": mission, "verb": verb, "occurrence_date": d, "occurred_at": at if at.endswith("Z") or "+" in at[10:] else at + IST, "reverts": reverts}
C = []
def case(rule, title, mission, now, want, events=(), patches=None, place_patches=None, tz="Asia/Kolkata"):
    C.append((rule, title, mission, now if now.endswith("Z") or "+" in now[10:] else now + IST, want, list(events), patches or {}, place_patches or {}, tz))
def solo(**kw): return {"after": [], "place": None, "overrides": [], "window_start": None, "window_end": None, "due_on": None, "ends_on": None, **kw}
sat, sun, mon, tue, wed, thu, fri = "2026-12-26", "2026-12-27", "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31", "2027-01-01"
# roster
case("roster", "One minute before today's rostered time", "ferry", f"{mon}T06:39:00", {"status": "upcoming", "occurrence_date": mon, "unlocks_at": f"{mon}T06:40"})
case("window-start", "The start minute is inside the window", "ferry", f"{mon}T06:40:00", {"status": "available", "occurrence_date": mon})
case("window-end", "The end minute is outside the window", "ferry", f"{mon}T07:10:00", {"status": "missed", "occurrence_date": mon})
case("roster", "A cancelled day is a day off, and the next turn is known", "ferry", f"{tue}T06:45:00", {"status": "dormant", "occurrence_date": None, "unlocks_at": f"{wed}T14:00"})
case("roster", "A day missing from the roster is also a day off", "ferry", f"{sun}T06:45:00", {"status": "dormant", "unlocks_at": f"{mon}T06:40"})
case("roster", "The same mission has a different time on another day", "ferry", f"{wed}T13:59:00", {"status": "upcoming", "unlocks_at": f"{wed}T14:00"})
case("roster", "An override without an end is never missed that day", "ferry", f"{thu}T23:50:00", {"status": "available", "occurrence_date": thu, "ends_at": None})
case("roster", "The roster has run out", "ferry", "2027-01-05T09:00:00", {"status": "dormant", "unlocks_at": None})
case("roster", "A late rostered turn crosses midnight for one night only", "ferry", "2027-01-02T00:10:00", {"status": "available", "occurrence_date": fri, "ends_at": "2027-01-02T00:15"})
# predecessors
case("waiting-for", "Locked while the ferry is still open to do", "stall", f"{sat}T07:00:00", {"status": "locked", "reason": "waiting_for", "waiting_for": ["ferry"]})
case("waiting-for", "Finishing the ferry unlocks the stall", "stall", f"{mon}T09:00:00", {"status": "available"}, [ev(1, "ferry", "completed", mon, f"{mon}T07:00:00")])
case("waiting-for", "Skipping the ferry also unlocks it", "stall", f"{mon}T09:30:00", {"status": "available"}, [ev(1, "ferry", "skipped", mon, f"{mon}T06:30:00")])
case("waiting-for", "A missed ferry stops blocking", "stall", f"{mon}T09:05:00", {"status": "available"})
case("waiting-for", "On the ferry's day off the stall opens normally", "stall", f"{tue}T09:00:00", {"status": "available"})
case("waiting-for", "A ferry at 14:00 cannot block a stall that closes at 13:00", "stall", f"{wed}T10:00:00", {"status": "available", "waiting_for": []})
case("waiting-for", "Unlocked but not yet time", "stall", f"{mon}T07:30:00", {"status": "upcoming", "unlocks_at": f"{mon}T09:00"}, [ev(1, "ferry", "completed", mon, f"{mon}T07:05:00")])
case("missed", "Missed wins over a predecessor that is still open", "stall", f"{thu}T13:00:00", {"status": "missed"})
case("waiting-for", "Chain of three: the last names only its direct blocker", "gallery", f"{mon}T06:45:00", {"status": "locked", "reason": "waiting_for", "waiting_for": ["stall"]}, patches={"gallery": {"after": ["stall"]}})
case("waiting-for", "Two predecessors, one settled: still locked by the other", "viewpoint", f"{mon}T10:30:00", {"status": "locked", "waiting_for": ["parcel"]}, [ev(1, "gallery", "completed", sat, f"{sun}T11:00:00")], {"viewpoint": {"after": ["gallery", "parcel"]}})
case("settled", "Skipped stays skipped for the rest of its window", "ferry", f"{mon}T06:50:00", {"status": "skipped", "occurrence_date": mon}, [ev(1, "ferry", "skipped", mon, f"{mon}T06:30:00")])
case("settled", "A skipped turn is not missed when its window ends", "ferry", f"{mon}T09:00:00", {"status": "skipped", "occurrence_date": mon}, [ev(1, "ferry", "skipped", mon, f"{mon}T06:30:00")])
case("settled", "A skipped errand never becomes overdue", "parcel", f"{thu}T12:00:00", {"status": "skipped"}, [ev(1, "parcel", "skipped", sat, f"{sun}T10:00:00")])
case("waiting-for", "Two predecessors, both settled", "viewpoint", f"{mon}T10:30:00", {"status": "available"}, [ev(1, "gallery", "completed", sat, f"{sun}T11:00:00"), ev(2, "parcel", "skipped", sat, f"{mon}T10:00:00")], {"viewpoint": {"after": ["gallery", "parcel"]}})
case("waiting-for", "A once predecessor that starts tomorrow blocks today", "viewpoint", f"{sat}T15:00:00", {"status": "locked", "reason": "waiting_for", "waiting_for": ["parcel"]}, patches={"viewpoint": {"after": ["parcel"]}, "parcel": {"starts_on": sun}})
case("waiting-for", "An overdue predecessor still blocks", "viewpoint", f"{tue}T10:30:00", {"status": "locked", "waiting_for": ["parcel"]}, patches={"viewpoint": {"after": ["parcel"]}})
# events
case("active", "Started and still going after the window ends", "stall", f"{mon}T13:05:00", {"status": "active"}, [ev(1, "ferry", "completed", mon, f"{mon}T07:00:00"), ev(2, "stall", "started", mon, f"{mon}T12:40:00")])
case("done", "Finished before its window opened", "ferry", f"{mon}T06:39:00", {"status": "done"}, [ev(1, "ferry", "completed", mon, f"{mon}T06:30:00")])
case("done", "A once mission finished before its start date is done, not dormant", "parcel", f"{sat}T12:00:00", {"status": "done"}, [ev(1, "parcel", "completed", mon, f"{sat}T11:00:00")], {"parcel": {"starts_on": mon}})
case("done", "Yesterday's completion does not count today", "stall", f"{tue}T09:15:00", {"status": "available", "occurrence_date": tue}, [ev(1, "stall", "completed", mon, f"{mon}T10:00:00")])
case("done", "A once mission stays done on later days", "parcel", f"{wed}T11:00:00", {"status": "done"}, [ev(1, "parcel", "completed", sat, f"{sat}T12:00:00")])
case("undo", "Completed, then undone", "parcel", f"{mon}T11:00:00", {"status": "available"}, [ev(1, "parcel", "completed", sat, f"{mon}T10:30:00"), ev(2, "parcel", "undone", sat, f"{mon}T10:31:00", "e1")])
case("undo", "Undoing the completion returns to started", "parcel", f"{mon}T11:00:00", {"status": "active"}, [ev(1, "parcel", "started", sat, f"{mon}T10:10:00"), ev(2, "parcel", "completed", sat, f"{mon}T10:30:00"), ev(3, "parcel", "undone", sat, f"{mon}T10:31:00", "e2")])
case("latest-event", "A late GPS arrival does not reopen a finished mission", "viewpoint", f"{sun}T17:00:00", {"status": "done"}, [ev(1, "viewpoint", "completed", sat, f"{sun}T16:30:00"), ev(2, "viewpoint", "arrived", sat, f"{sun}T16:31:00")])
case("latest-event", "Arriving without starting changes nothing", "viewpoint", f"{sun}T17:00:00", {"status": "available"}, [ev(1, "viewpoint", "arrived", sat, f"{sun}T16:31:00")])
case("latest-event", "Skipped, then started after all", "viewpoint", f"{sun}T17:00:00", {"status": "active"}, [ev(1, "viewpoint", "skipped", sat, f"{sun}T10:00:00"), ev(2, "viewpoint", "started", sat, f"{sun}T16:45:00")])
case("latest-event", "Events that synced out of order are read by when they happened", "viewpoint", f"{sun}T17:00:00", {"status": "done"}, [ev(9, "viewpoint", "completed", sat, f"{sun}T16:50:00"), ev(10, "viewpoint", "started", sat, f"{sun}T16:20:00")])
# midnight
case("midnight", "Before midnight, inside the window", "night-run", f"{sat}T23:30:00", {"status": "available", "occurrence_date": sat, "ends_at": f"{sun}T01:00"})
case("midnight", "After midnight it is still last night's mission", "night-run", f"{sun}T00:59:00", {"status": "available", "occurrence_date": sat})
case("midnight", "At the end it is over, and Sunday has no turn", "night-run", f"{sun}T01:00:00", {"status": "dormant", "unlocks_at": f"{fri}T22:00"})
case("midnight", "On Saturday at 01:00 Friday's turn ends and tonight's is next", "night-run", f"{sat}T01:00:00", {"status": "upcoming", "occurrence_date": sat, "unlocks_at": f"{sat}T22:00"})
case("midnight", "Done after midnight stays done until the window ends", "night-run", f"{sat}T00:40:00", {"status": "done", "occurrence_date": "2026-12-25"}, [ev(1, "night-run", "completed", "2026-12-25", f"{sat}T00:20:00")])
case("six-hours", "Started just before midnight stays active the next day", "plants", f"{sun}T00:20:00", {"status": "active", "occurrence_date": sat}, [ev(1, "plants", "started", sat, f"{sat}T23:50:00")], {"plants": {"window_end": None, "recurrence": {"type": "daily", "every": 1}}})
case("six-hours", "A start forgotten since yesterday morning does not hide today", "plants", f"{sun}T07:00:00", {"status": "available", "occurrence_date": sun}, [ev(1, "plants", "started", sat, f"{sat}T07:05:00")], {"plants": {"window_end": None, "recurrence": {"type": "daily", "every": 1}}})
# opening hours
case("place-closed", "Closed on Mondays, with the next opening", "gallery", f"{mon}T11:00:00", {"status": "locked", "reason": "place_closed", "unlocks_at": f"{tue}T10:00"})
case("place-closed", "Opens on the minute", "gallery", f"{tue}T10:00:00", {"status": "available"})
case("place-closed", "Closes on the minute", "gallery", f"{sun}T18:00:00", {"status": "locked", "reason": "place_closed", "unlocks_at": f"{tue}T10:00"})
case("place-closed", "A place open past midnight on its last night", "viewpoint", f"{sun}T01:59:00", {"status": "available"}, patches={"viewpoint": {"place": "promenade"}})
case("place-closed", "The same place a minute later", "viewpoint", f"{sun}T02:00:00", {"status": "locked", "reason": "place_closed", "unlocks_at": f"{fri}T18:00"}, patches={"viewpoint": {"place": "promenade"}})
case("place-closed", "00:00 to 00:00 means open all day", "gallery", f"{mon}T23:59:00", {"status": "available"}, place_patches={"gallery": {"opening_rules": [{"days": [1], "open": "00:00", "close": "00:00"}]}})
case("order", "Before its start a mission is upcoming, even if the place is closed", "stall", f"{tue}T06:00:00", {"status": "upcoming", "unlocks_at": f"{tue}T09:00"})
case("order", "Waiting is reported before a closed place", "gallery", f"{mon}T11:00:00", {"status": "locked", "reason": "waiting_for", "waiting_for": ["parcel"]}, patches={"gallery": {"after": ["parcel"]}})
# deadlines
case("overdue", "Due today is not overdue", "parcel", f"{mon}T16:59:00", {"status": "available", "ends_at": f"{tue}T00:00"})
case("overdue", "Overdue the next day, once the post office is open", "parcel", f"{tue}T10:00:00", {"status": "overdue"})
case("overdue", "Overdue but closed reads as locked", "parcel", f"{tue}T09:00:00", {"status": "locked", "reason": "place_closed", "unlocks_at": f"{tue}T10:00"})
case("overdue", "No due date and no window end: never overdue", "viewpoint", "2027-06-01T12:00:00", {"status": "available", "ends_at": None})
case("overdue", "A once window that crosses midnight is due the next day", "viewpoint", f"{sun}T00:30:00", {"status": "available", "ends_at": f"{sun}T01:00"}, patches={"viewpoint": {"window_start": "23:00", "window_end": "01:00"}})
case("overdue", "And overdue when it ends", "viewpoint", f"{sun}T01:00:00", {"status": "overdue"}, patches={"viewpoint": {"window_start": "23:00", "window_end": "01:00"}})
case("dormant", "A once mission that starts tomorrow", "viewpoint", f"{sat}T15:00:00", {"status": "dormant", "unlocks_at": f"{sun}T13:00"}, patches={"viewpoint": {"starts_on": sun, "window_start": "13:00"}})
case("window-start", "The window start applies only on the first day", "viewpoint", f"{mon}T09:00:00", {"status": "available"}, patches={"viewpoint": {"starts_on": sun, "window_start": "13:00"}})
# patterns
case("pattern", "Every third day: on", "plants", f"{sat}T12:00:00", {"status": "available", "occurrence_date": sat})
case("pattern", "Every third day: off", "plants", f"{sun}T12:00:00", {"status": "dormant", "unlocks_at": f"{tue}T00:00"})
case("pattern", "The 31st moves to the last day of a short month", "filter", "2027-02-28T09:00:00", {"status": "available", "occurrence_date": "2027-02-28"})
case("pattern", "The 30th of a long month is not the 31st", "filter", f"{wed}T09:00:00", {"status": "dormant", "unlocks_at": f"{thu}T00:00"})
fortnight = {"plants": solo(starts_on="2026-12-23", recurrence={"type": "weekly", "every": 2, "days": [1, 3]})}
case("pattern", "Every second week: the off week", "plants", f"{mon}T09:00:00", {"status": "dormant", "unlocks_at": "2027-01-04T00:00"}, patches=fortnight)
case("pattern", "Every second week: Monday of the on week", "plants", "2027-01-04T09:00:00", {"status": "available"}, patches=fortnight)
case("pattern", "A pattern stops after ends_on", "stall", f"{tue}T10:00:00", {"status": "dormant", "unlocks_at": None}, patches={"stall": {"ends_on": mon}})
extra = [{"date": sun, "window_start": "15:00", "window_end": "17:00", "cancelled": False}]
case("override", "An override adds a day the pattern does not have", "stall", f"{sun}T15:30:00", {"status": "available", "occurrence_date": sun}, patches={"stall": {"overrides": extra, "place": None}})
case("override", "An added day does not open a place that is closed that day", "stall", f"{sun}T15:30:00", {"status": "locked", "reason": "place_closed", "occurrence_date": sun, "unlocks_at": f"{mon}T08:00"}, patches={"stall": {"overrides": extra}})
case("override", "An override replaces both times", "stall", f"{tue}T09:30:00", {"status": "upcoming", "unlocks_at": f"{tue}T10:15"}, patches={"stall": {"overrides": [{"date": tue, "window_start": "10:15", "window_end": None, "cancelled": False}]}})
case("override", "An override cancels a pattern day", "stall", f"{tue}T09:30:00", {"status": "dormant", "unlocks_at": f"{wed}T09:00"}, patches={"stall": {"overrides": [{"date": tue, "window_start": None, "window_end": None, "cancelled": True}]}})
# time zones
case("timezone", "The date comes from the user's timezone, not UTC", "ferry", "2026-12-27T20:00:00Z", {"status": "upcoming", "occurrence_date": mon})
case("timezone", "The same instant is still Sunday in New York", "ferry", "2026-12-27T20:00:00Z", {"status": "dormant"}, tz="America/New_York")
dst = {"night-run": solo(starts_on="2027-03-01", window_start="22:00", window_end="02:30", recurrence={"type": "weekly", "every": 1, "days": [6]})}
case("timezone", "Clocks jump forward: 01:15Z reads 02:15 in London, still open", "night-run", "2027-03-28T01:15:00Z", {"status": "available", "occurrence_date": "2027-03-27"}, patches=dst, tz="Europe/London")
case("timezone", "Clocks jump forward: 01:30Z reads 02:30, over", "night-run", "2027-03-28T01:30:00Z", {"status": "dormant"}, patches=dst, tz="Europe/London")

# found while building Phase 1
case("window", "An end at midnight without a start is the end of today", "plants", f"{sat}T21:00:00", {"status": "available", "ends_at": f"{sun}T00:00"}, patches={"plants": {"window_end": "00:00"}})
late = {"gallery": solo(starts_on=sat, due_on=sat, place=None, after=["stall"])}
case("predecessors", "A late mission is overdue, not locked by something later today", "gallery", f"{mon}T08:30:00", {"status": "overdue"}, patches=late)

out, bad = [], 0
for n, (rule, title, key, now, want, events, patches, pp, tz) in enumerate(C, 1):
    w = copy.deepcopy(world)
    for m in w["missions"]: m.update(patches.get(m["key"], {}))
    for p in w["places"]: p.update(pp.get(p["key"], {}))
    got = derive_world(w, events, datetime.fromisoformat(now.replace("Z", "+00:00")), tz)[key]
    diff = {k: (v, got[k]) for k, v in want.items() if got[k] != v}
    if diff: bad += 1; print(f"#{n} {title}: (hand, engine) {diff}")
    out.append({"id": n, "rule": rule, "title": title, "mission": key, "now": now, "timezone": tz, "events": events, "mission_patches": patches, "place_patches": pp, "expect": got})
print(len(C), "cases,", bad, "disagreements; rules:", len({c[0] for c in C}))
if bad: sys.exit(1)
(root / "engine-cases.json").write_text(json.dumps({"note": "Each case applies mission_patches and place_patches to sample-world.json, keyed by `key`, then derives the status of `mission`. Mission and event IDs in a case are sample-world keys. Times in `expect` are local wall-clock.", "world": "sample-world.json", "cases": out}, indent=1, ensure_ascii=False) + "\n")
