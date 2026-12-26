"""Builds the snapshot of docs/contracts/README.md from the sample world, with the throwaway reference engine."""
import json, math, sys
from datetime import datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "spikes/engine"))
import reference as eng
W = json.loads((ROOT / "docs/contracts/sample-world.json").read_text())
TZ = W["timezone"]
PID = {p["key"]: p["id"] for p in W["places"]}
MID = {m["key"]: m["id"] for m in W["missions"]}
KEY = {v: k for k, v in {**PID, **MID}.items()}

def rough(p):
    a, b = W["position"], p
    dy = (b["latitude"] - a["latitude"]) * 111320
    dx = (b["longitude"] - a["longitude"]) * 111320 * math.cos(math.radians(a["latitude"]))
    d = math.hypot(dx, dy)
    return f"about {round(d, -2):.0f} m" if d < 950 else f"about {d / 1000:.0f} km"

def end(t):
    """Midnight is written as the last minute of the day before. Otherwise "until Tuesday 00:00" is read as Tuesday."""
    return (datetime.fromisoformat(t) - timedelta(minutes=1)).strftime("%Y-%m-%dT%H:%M") if t and t.endswith("T00:00") else t

def snapshot(now, events=(), extra=()):
    """now: local 'YYYY-MM-DDTHH:MM'. events: (mission key, verb, date, local time). extra: missions to add."""
    world = {**W, "missions": W["missions"] + list(extra)}
    at = datetime.fromisoformat(now).replace(tzinfo=ZoneInfo(TZ))
    evs = [{"id": str(i), "mission": k, "verb": v, "occurrence_date": d, "occurred_at": f"{d}T{t}:00+05:30", "reverts": None} for i, (k, v, d, t) in enumerate(events)]
    st, places, ids = eng.derive_world(world, evs, at, TZ), {p["key"]: p for p in world["places"]}, {m["key"]: m["id"] for m in world["missions"]}
    out = []
    for m in world["missions"]:
        s, p, days = st[m["key"]], places.get(m["place"]), []
        if m["recurrence"]["type"] != "once":
            for i in range(7):
                d = at.date() + timedelta(i)
                if eng.occurs(m, d):
                    o = eng.override_for(m, d) or m
                    days.append({"date": d.isoformat(), "start": o["window_start"], "end": o["window_end"]})
        out.append({"id": m["id"], "title": m["title"], "kind": m["kind"], "status": s["status"], "reason": s["reason"], "waiting_for": [ids[k] for k in s["waiting_for"]], "starts_at": s["starts_at"], "ends_at": end(s["ends_at"]), "unlocks_at": s["unlocks_at"], "repeats": m["recurrence"]["type"], "next_days": days, "place": p and p["name"], "distance": p and rough(p), "estimate_minutes": m["estimate_minutes"]})
    return {"now": now, "weekday": f"{at:%A}", "timezone": TZ, "missions": out, "places": [{"id": p["id"], "name": p["name"], "aliases": p["aliases"], "category": p["category"], "distance": rough(p)} for p in world["places"]]}

def calendar(now):
    d = datetime.fromisoformat(now)
    return "\n".join(f"{d + timedelta(i):%A %Y-%m-%d}" + (" (today)" if i == 0 else " (tomorrow)" if i == 1 else "") for i in range(14))

if __name__ == "__main__":
    s = snapshot(sys.argv[1]); print(calendar(s["now"]))
    for m in s["missions"]: print(m["title"], m["status"], m["reason"], m["starts_at"], m["ends_at"], m["distance"], m["next_days"][:2])
