"""
One example response per route, built from docs/contracts/sample-world.json. The mock
server of the frontend serves them. The time in them is Monday 2026-12-28, 06:20 in the
sample world's timezone, twenty minutes before the first mission.
"""

import json
from uuid import UUID

from django.conf import settings

from blip.ai.spec import (
    AIBriefReadSpec,
    AICommandReadSpec,
    AIStatusReadSpec,
    AISuggestReadSpec,
)
from blip.alerts.spec import AlertSettingsReadSpec, SubscriptionReadSpec
from blip.area.spec import AreaFoundSpec, AreaReadSpec
from blip.place_search.spec import PlaceSearchReadSpec
from blip.users.spec import (
    AccessTokenCreatedSpec,
    AccessTokenReadSpec,
    TokenPairSpec,
    UserReadSpec,
)
from blip.voice.spec import VoiceSessionReadSpec
from blip.world.resources.base import ListSpec
from blip.world.resources.chapter.spec import ChapterReadSpec, MoveReadSpec
from blip.world.resources.event.spec import EventReadSpec, UndoResultSpec
from blip.world.resources.mission.spec import MissionReadSpec
from blip.world.resources.place.spec import PlaceReadSpec

CREATED = "2026-12-25T04:30:00Z"
MODIFIED = "2026-12-28T00:50:00Z"  # 06:20 in the sample world


def fixed_id(kind, number):
    """Places are kind 1 and missions kind 2, as in the sample world."""
    return UUID(f"{kind}0000000-0000-4000-8000-{number:012}")


class SampleWorld:
    def __init__(self, path):
        world = json.loads(path.read_text())
        self.timezone = world["timezone"]
        self.place_ids = {place["key"]: place["id"] for place in world["places"]}
        self.mission_ids = {item["key"]: item["id"] for item in world["missions"]}
        self.places = {
            place["key"]: PlaceReadSpec.model_validate(self.saved(place))
            for place in world["places"]
        }
        self.missions = {
            mission["key"]: MissionReadSpec.model_validate(
                {"checklist": []}
                | self.saved(mission)
                | {
                    "place": self.place_ids.get(mission["place"]),
                    "after": [self.mission_ids[key] for key in mission["after"]],
                }
            )
            for mission in world["missions"]
        }
        extra = json.loads(path.with_name("sample-chapter.json").read_text())
        self.chapter = ChapterReadSpec.model_validate(self.saved(extra["chapter"]))
        ids = {item["key"]: item["id"] for item in extra["missions"]}
        self.chapter_missions = [
            MissionReadSpec.model_validate(
                self.saved(mission)
                | {
                    "place": self.place_ids[mission["place"]],
                    "chapter": self.chapter.id,
                    "after": [ids[key] for key in mission["after"]],
                }
            )
            for mission in extra["missions"]
        ]

    def saved(self, item):
        """Sample items have a `key` that the API does not know, and no dates."""
        fields = {name: value for name, value in item.items() if name != "key"}
        return fields | {"created_date": CREATED, "modified_date": CREATED}


def newest_first(items):
    results = list(reversed(items.values()))
    return ListSpec[type(results[0])](count=len(results), results=results)


def changed(spec, **changes):
    data = spec.model_dump() | {"modified_date": MODIFIED} | changes
    return type(spec).model_validate(data)


def event(number, verb, occurred_at, **fields):
    return EventReadSpec.model_validate(
        {
            "id": fixed_id(3, number),
            "verb": verb,
            "mission": None,
            "place": None,
            "chapter": None,
            "occurrence_date": None,
            "occurred_at": occurred_at,
            "source": "form",
            "command_id": fixed_id(4, number),
            "batch_id": None,
            "reverts": None,
            "created_date": occurred_at,
        }
        | fields
    )


def area(number, **fields):
    return AreaReadSpec.model_validate(
        {
            "id": fixed_id(6, number),
            "name": "",
            "state": "waiting",
            "error": None,
            "bytes": 0,
            "file": None,
            "is_home": False,
            "created_date": CREATED,
            "modified_date": CREATED,
        }
        | fields
    )


def build_examples():
    """Every JSON response as {operation ID: spec}."""
    world = SampleWorld(settings.CONTRACTS_DIR / "sample-world.json")
    places, missions = world.places, world.missions
    ferry, stall, parcel = (missions[key].id for key in ("ferry", "stall", "parcel"))
    tokens = TokenPairSpec(access="example-access", refresh="example-refresh")
    user = UserReadSpec(id=fixed_id(9, 1), username="owner", timezone=world.timezone)
    agent = AccessTokenReadSpec(
        id=fixed_id(8, 1),
        name="Laptop agent",
        prefix="blip_examplea",
        read_only=False,
        last_used_at=MODIFIED,
        created_date=CREATED,
    )

    batch = fixed_id(5, 1)
    ferry_day = {"mission": ferry, "occurrence_date": "2026-12-26"}
    events = [
        event(1, "created", "2026-12-25T04:30:00Z", place=places["jetty"].id),
        event(2, "created", "2026-12-25T04:31:00Z", mission=ferry),
        event(3, "started", "2026-12-26T00:55:00Z", source="map", **ferry_day),
        event(4, "arrived", "2026-12-26T01:12:00Z", source="gps", **ferry_day),
        event(5, "completed", "2026-12-26T01:35:00Z", source="voice", **ferry_day),
        event(6, "updated", MODIFIED, mission=parcel, source="text", batch_id=batch),
    ]
    undone = event(
        7, "undone", "2026-12-28T00:51:00Z", mission=parcel, reverts=events[-1].id
    )

    # The cell that holds the places of the sample world.
    city = area(
        1,
        cell="10/728/483",
        name="Harbour city",
        state="ready",
        bytes=14_680_064,
        file="areas/10-728-483-20261224.pmtiles",
        is_home=True,
    )
    lagoon = area(2, cell="10/728/484")

    alerts = AlertSettingsReadSpec(
        minutes_before=15,
        quiet_from="22:00",
        quiet_to="07:00",
        devices=1,
        public_key="example-public-key",
    )

    chapter = world.chapter
    ticked = [
        item.model_dump() | {"ticked_for": "2026-12-28"} for item in chapter.checklist
    ]
    pier = world.chapter_missions[1]
    packed = [
        item.model_dump() | {"ticked_for": "2026-12-28"} for item in pier.checklist
    ]

    friday = {"window_start": "07:15", "window_end": "07:45"}
    ferry_days = [
        day.model_dump() | (friday if day.date.isoweekday() == 5 else {})  # noqa: PLR2004
        for day in missions["ferry"].overrides
    ]

    return {
        "auth_login": tokens,
        "auth_token_refresh": tokens,
        "user_me": user,
        "user_me_update": user,
        "user_token_list": newest_first({"agent": agent}),
        "user_token_create": AccessTokenCreatedSpec(
            **agent.model_dump() | {"last_used_at": None},
            token="blip_examplea_shown-once",
        ),
        "place_list": newest_first(places),
        "place_create": places["market"],
        "place_retrieve": places["jetty"],
        "place_partial_update": changed(places["jetty"], arrival_radius_m=150),
        "place_search_external": PlaceSearchReadSpec.model_validate(
            {
                "results": [
                    {
                        "name": place.name,
                        "address": "Harbour side, Old town",
                        "latitude": place.latitude,
                        "longitude": place.longitude,
                        "category": place.category,
                        "osm_id": f"node/{number}",
                    }
                    for number, place in enumerate(
                        [places["market"], places["promenade"]], start=1
                    )
                ]
            }
        ),
        "mission_list": newest_first(missions),
        "mission_create": missions["parcel"],
        "mission_retrieve": missions["stall"],
        "mission_partial_update": changed(missions["parcel"], window_start="16:00"),
        "mission_set_days": changed(missions["ferry"], overrides=ferry_days),
        "mission_record": event(
            8,
            "started",
            MODIFIED,
            mission=ferry,
            occurrence_date="2026-12-28",
            source="map",
        ),
        "mission_tick": changed(pier, checklist=packed),
        "chapter_list": newest_first({"festival": chapter}),
        "chapter_create": chapter,
        "chapter_retrieve": chapter,
        "chapter_partial_update": changed(chapter, focused_at=MODIFIED),
        "chapter_tick": changed(chapter, checklist=ticked),
        "chapter_move": MoveReadSpec(
            chapter=changed(chapter, starts_on="2026-12-29", ends_on="2026-12-31"),
            missions=[changed(pier, starts_on="2026-12-29")],
        ),
        "event_list": newest_first(dict(enumerate(events))),
        "event_undo": UndoResultSpec(events=[undone]),
        "area_list": newest_first({"city": city}),
        "area_create": lagoon,
        "area_partial_update": changed(lagoon, name="Lagoon town"),
        "area_by_name": AreaFoundSpec(name="Lagoon town", address="Sample country"),
        "alert_settings": alerts,
        "alert_settings_update": alerts,
        "alert_plan": alerts,
        "alert_subscription_create": SubscriptionReadSpec(
            id=fixed_id(7, 1), created_date=CREATED
        ),
        "ai_command": AICommandReadSpec.model_validate(
            {
                "commands": [
                    {
                        "name": "update_mission",
                        "args": {
                            "mission_id": str(parcel),
                            "window_start": "16:00",
                        },
                    },
                    {
                        "name": "set_days",
                        "args": {
                            "mission_id": str(ferry),
                            "days": [
                                {"date": "2027-01-01", **friday, "cancelled": False}
                            ],
                        },
                    },
                ],
                "reply": "Parcel after 4 PM. Friday's ferry is at 7:15 AM.",
                "question": None,
                "options": [],
                "mission_id": None,
                "free_minutes": None,
            }
        ),
        "ai_brief": AIBriefReadSpec(
            headline="Ferry at 6:40 AM, then the stall unlocks.",
            next_mission_id=ferry,
            reason="It leaves in 20 minutes and the stall waits for it.",
            order=[ferry, stall, parcel],
        ),
        "ai_suggest": AISuggestReadSpec.model_validate(
            {
                "suggestions": [
                    {
                        "ref": "c1",
                        "title": "Walk through Tamarind Park",
                        "reason": "Some green, and a short way there.",
                    },
                    {
                        "ref": "c2",
                        "title": "Have a coffee at Paper Boat Cafe",
                        "reason": "An hour is plenty for a cup.",
                    },
                ]
            }
        ),
        "ai_status": AIStatusReadSpec(
            text="ready",
            stt="ready",
            tts="off",
            spent_this_month=1.25,
            monthly_limit=10,
        ),
        "voice_session": VoiceSessionReadSpec(
            provider="fake",
            token="example-token",
            expires_at="2026-12-28T00:53:00Z",
            max_seconds=180,
            options={},
        ),
    }
