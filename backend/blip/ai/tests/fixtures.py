"""Snapshots and answers for the AI tests. All of it is the invented sample world."""

from copy import deepcopy

FERRY = "20000000-0000-4000-8000-000000000001"  # upcoming, starts 06:40 on Monday
GALLERY = "20000000-0000-4000-8000-000000000002"  # available, no times
DONE = "20000000-0000-4000-8000-000000000003"
SKIPPED = "20000000-0000-4000-8000-000000000004"
PLACE = "20000000-0000-4000-8000-000000000101"
MARKET = "20000000-0000-4000-8000-000000000102"  # a name in Malayalam script
FESTIVAL = "a0000000-0000-4000-8000-000000000001"  # a chapter, running and in focus


def mission(mission_id, title, status, starts_at=None, ends_at=None):
    return {
        "id": mission_id,
        "title": title,
        "kind": "main",
        "status": status,
        "reason": None,
        "waiting_for": [],
        "starts_at": starts_at,
        "ends_at": ends_at,
        "unlocks_at": None,
        "repeats": "once",
        "next_days": [],
        "place": None,
        "distance": None,
        "estimate_minutes": None,
    }


def snapshot(**changes):
    """The contract's example, with three missions in several states, unless changed."""
    value = {
        "now": "2026-12-28T06:20",
        "weekday": "Monday",
        "timezone": "Asia/Kolkata",
        "missions": [
            {
                **mission(
                    FERRY,
                    "Catch the ferry",
                    "upcoming",
                    "2026-12-28T06:40",
                    "2026-12-28T07:10",
                ),
                "repeats": "roster",
                "next_days": [{"date": "2026-12-28", "start": "06:40", "end": "07:10"}],
                "place": "Harbour ferry jetty",
                "distance": "about 2 km",
                "estimate_minutes": 30,
            },
            mission(GALLERY, "Post the parcel", "available"),
            mission(DONE, "Buy tea", "done"),
            mission(SKIPPED, "Visit the museum", "skipped"),
        ],
        "places": [
            {
                "id": PLACE,
                "name": "Harbour ferry jetty",
                "aliases": [],
                "category": "transport",
                "distance": "about 2 km",
            },
            {
                "id": MARKET,
                "name": "ചന്ത",
                "aliases": [],
                "category": "shop",
                "distance": "about 1 km",
            },
        ],
        "chapters": [
            {
                "id": FESTIVAL,
                "title": "Lantern festival",
                "status": "running",
                "in_focus": True,
                "starts_on": "2026-12-28",
                "ends_on": "2026-12-30",
                "to_do": 3,
                "checklist": [
                    {"text": "Warm jacket", "ticked": False},
                    {"text": "Paper lanterns", "ticked": True},
                ],
            }
        ],
    }
    value.update(changes)
    return deepcopy(value)


def command(verb, /, **args):
    return {"name": verb, "args": args}


def answer(commands=(), reply="Done.", question=None, options=(), mission_id=None):
    return {
        "commands": list(commands),
        "reply": reply,
        "question": question,
        "options": list(options),
        "mission_id": mission_id,
    }


def brief(
    next_mission_id=FERRY,
    headline="Ferry at 6:40 AM, then the parcel.",
    reason="It leaves in 20 minutes.",
    order=None,
):
    return {
        "headline": headline,
        "next_mission_id": next_mission_id,
        "reason": reason,
        "order": [FERRY, GALLERY] if order is None else order,
    }
