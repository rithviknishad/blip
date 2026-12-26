"""Throwaway reference engine. Computes every expectation in engine-cases.json from the written rules.
Packet 1A writes the real engine in TypeScript without reading this file; two separate versions agreeing is the check."""
from calendar import monthrange
from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

BLOCKING = {"upcoming", "available", "active", "locked", "overdue"}
DAY = timedelta(days=1)
T = lambda s: time.fromisoformat(s) if s else None
D = lambda s: date.fromisoformat(s) if s else None
iso = lambda dt: dt.strftime("%Y-%m-%dT%H:%M") if dt else None


def override_for(m, d):
    return next((o for o in m["overrides"] if o["date"] == d.isoformat()), None)


def in_pattern(m, d):
    r, start, end = m["recurrence"], D(m["starts_on"]), D(m["ends_on"])
    if d < start or (end and d > end):
        return False
    every = r.get("every", 1)
    if r["type"] == "daily":
        return (d - start).days % every == 0
    if r["type"] == "weekly":
        weeks = ((d - timedelta(d.weekday())) - (start - timedelta(start.weekday()))).days // 7
        return d.isoweekday() in r["days"] and weeks % every == 0
    if r["type"] == "monthly":
        months = (d.year - start.year) * 12 + d.month - start.month
        return months % every == 0 and d.day == min(r["day_of_month"], monthrange(d.year, d.month)[1])
    return False  # roster: only overrides


def occurs(m, d):
    if m["recurrence"]["type"] == "once":
        return d == D(m["starts_on"])
    o = override_for(m, d)
    return not o["cancelled"] if o else in_pattern(m, d)


def window(m, d):
    """(start, end, has_end, crosses) as local naive datetimes for the occurrence on d."""
    o = None if m["recurrence"]["type"] == "once" else override_for(m, d)
    src = o or m
    s, e = T(src["window_start"]), T(src["window_end"])
    crosses = bool(e and e <= (s or time()))  # no start means midnight, so an end at 00:00 is tonight
    start = datetime.combine(d, s or time())
    end = datetime.combine(d + (DAY if crosses else timedelta()), e) if e else None
    return start, end, crosses, bool(s)


def live_events(events, mid, d):
    undone = {e["reverts"] for e in events if e["verb"] == "undone"}
    es = [e for e in events if e["mission"] == mid and e["occurrence_date"] == d.isoformat() and e["id"] not in undone and e["verb"] in ("started", "completed", "skipped")]
    return sorted(es, key=lambda e: (datetime.fromisoformat(e["occurred_at"].replace("Z", "+00:00")), e["id"]))


def open_at(place, t):
    rules = place["opening_rules"] if place else []
    if not rules:
        return True
    for r in rules:
        o, c = T(r["open"]), T(r["close"])
        for d in (t.date(), t.date() - DAY):
            if d.isoweekday() in r["days"]:
                a = datetime.combine(d, o); b = datetime.combine(d + (DAY if c <= o else timedelta()), c)
                if a <= t < b:
                    return True
    return False


def next_open(place, t):
    c = [datetime.combine(t.date() + timedelta(i), T(r["open"])) for i in range(8) for r in place["opening_rules"] if (t.date() + timedelta(i)).isoweekday() in r["days"]]
    return min((x for x in c if x > t), default=None)


def next_occurrence(m, after_date):
    for i in range(1, 400):
        d = after_date + timedelta(i)
        if occurs(m, d):
            return window(m, d)[0]
    return None


def derive(m, place, events, preds, now, tz):
    local = now.astimezone(ZoneInfo(tz)).replace(tzinfo=None)
    today, once = local.date(), m["recurrence"]["type"] == "once"
    res = lambda status, reason=None, d=None, s=None, e=None, u=None, w=None: {"status": status, "reason": reason, "occurrence_date": d.isoformat() if d else None, "starts_at": iso(s), "ends_at": iso(e), "unlocks_at": iso(u), "waiting_for": w or []}
    if once:
        d = D(m["starts_on"])
    else:
        d, y = None, today - DAY
        if occurs(m, y):
            es = live_events(events, m["id"], y)
            if es and es[-1]["verb"] == "started" and now - datetime.fromisoformat(es[-1]["occurred_at"].replace("Z", "+00:00")) < timedelta(hours=6):
                d = y
            else:
                _, e, crosses, _ = window(m, y)
                if crosses and local < e:
                    d = y
        if d is None and occurs(m, today):
            d = today
        if d is None:
            return res("dormant", u=next_occurrence(m, today))
    s, e, crosses, has_start = window(m, d)
    if once:
        due = D(m["due_on"])
        if due or e:
            last, t = due or d, T(m["window_end"])
            e = datetime.combine(last + (DAY if crosses or not t else timedelta()), t or time())
        else:
            e = None
    es = live_events(events, m["id"], d)
    if es:
        return res({"completed": "done", "skipped": "skipped", "started": "active"}[es[-1]["verb"]], d=d, s=s, e=e)
    if once and d > today:
        return res("dormant", d=d, s=s, e=e, u=s)
    if not once and e and local >= e:
        return res("missed", d=d, s=s, e=e)
    waiting = []
    for p in preds:
        blocks = p["status"] in BLOCKING or (p["status"] == "dormant" and p["recurrence_type"] == "once")
        if blocks and p["recurrence_type"] != "once" and e and p["starts_at"] and datetime.fromisoformat(p["starts_at"]) >= e:
            blocks = False
        if blocks:
            waiting.append(p["id"])
    if waiting:
        return res("locked", "waiting_for", d, s, e, None, waiting)
    if d == today and local < s:
        return res("upcoming", d=d, s=s, e=e, u=s)
    if not open_at(place, local):
        return res("locked", "place_closed", d, s, e, next_open(place, local))
    if once and e and local >= e:
        return res("overdue", d=d, s=s, e=e)
    return res("available", d=d, s=s, e=e)


def derive_world(world, events, now, tz):
    ms, ps, out = {m["key"]: m for m in world["missions"]}, {p["key"]: p for p in world["places"]}, {}
    def go(k):
        if k not in out:
            m = ms[k]
            preds = [{"id": q, "status": go(q)["status"], "starts_at": go(q)["starts_at"], "recurrence_type": ms[q]["recurrence"]["type"]} for q in m["after"] if q in ms]
            out[k] = derive({**m, "id": k}, ps.get(m["place"]), events, preds, now, tz)
        return out[k]
    for k in ms: go(k)
    return out
