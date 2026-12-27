import json
from datetime import date, timedelta
from pathlib import Path
from uuid import uuid4

from django.conf import settings
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from blip.users.models import User
from blip.world.models import Chapter, Event, Mission, Place

# The sample's Monday. `--starts` moves every date by the same number of days.
SAMPLE_MONDAY = date(2026, 12, 28)
SAMPLE_FILE = Path(__file__).resolve().parents[5] / "docs/contracts/sample-world.json"
CHAPTER_FILE = SAMPLE_FILE.with_name("sample-chapter.json")


def shift(value, days):
    return (
        (date.fromisoformat(value) + timedelta(days=days)).isoformat()
        if value
        else None
    )


def shift_ticks(items, days):
    return [item | {"ticked_for": shift(item["ticked_for"], days)} for item in items]


class Command(BaseCommand):
    help = (
        "Puts the sample world from docs/contracts/sample-world.json into an account "
        "that has no places, missions or events. Only for test accounts. "
        "`--starts` moves every date, so that the sample's Monday becomes that date."
    )

    def add_arguments(self, parser):
        parser.add_argument("username")
        parser.add_argument(
            "--starts",
            type=date.fromisoformat,
            default=SAMPLE_MONDAY,
            help="The date that stands for the sample's Monday, 2026-12-28.",
        )
        parser.add_argument(
            "--new-ids",
            action="store_true",
            help="For one more account in a database that has the sample's own IDs.",
        )

        parser.add_argument(
            "--chapter",
            action="store_true",
            help="With the chapter of sample-chapter.json and its missions too.",
        )

    def handle(self, *args, username, starts, new_ids, chapter=False, **options):
        if settings.SETTINGS_MODULE == "config.settings.production":
            msg = "The sample world is never loaded in production."
            raise CommandError(msg)
        user = User.objects.filter(username=username).first()
        if user is None:
            msg = f"There is no user {username}."
            raise CommandError(msg)
        if (
            Place.all_objects.filter(owner=user).exists()
            or Mission.all_objects.filter(owner=user).exists()
            or Event.all_objects.filter(owner=user).exists()
        ):
            msg = f"{username} already has places, missions or events."
            raise CommandError(msg)

        sample = json.loads(SAMPLE_FILE.read_text(encoding="utf-8"))
        days = (starts - SAMPLE_MONDAY).days
        chapters = {}
        if chapter:
            extra = json.loads(CHAPTER_FILE.read_text(encoding="utf-8"))
            chapters = {extra["chapter"]["key"]: extra["chapter"]}
            for item in extra["missions"]:
                sample["missions"].append(item | {"chapter": extra["chapter"]["key"]})
        if new_ids:
            for item in [
                *sample["places"],
                *sample["missions"],
                *chapters.values(),
            ]:
                item["id"] = uuid4()
        with transaction.atomic():
            user.timezone = sample["timezone"]
            user.save(update_fields=["timezone"])
            places = {}
            for item in sample["places"]:
                places[item["key"]] = Place.objects.create(
                    owner=user,
                    external_id=item["id"],
                    created_by=user,
                    name=item["name"],
                    aliases=item["aliases"],
                    latitude=item["latitude"],
                    longitude=item["longitude"],
                    arrival_radius_m=item["arrival_radius_m"],
                    category=item["category"],
                    opening_rules=item["opening_rules"],
                    source=item["source"],
                    notes=item["notes"],
                )
            for key, item in chapters.items():
                chapters[key] = Chapter.objects.create(
                    owner=user,
                    external_id=item["id"],
                    created_by=user,
                    title=item["title"],
                    starts_on=shift(item["starts_on"], days),
                    ends_on=shift(item["ends_on"], days),
                    checklist=shift_ticks(item["checklist"], days),
                )
            missions = {}
            for item in sample["missions"]:
                missions[item["key"]] = Mission.objects.create(
                    owner=user,
                    external_id=item["id"],
                    created_by=user,
                    title=item["title"],
                    kind=item["kind"],
                    place=places.get(item["place"]),
                    starts_on=shift(item["starts_on"], days),
                    ends_on=shift(item["ends_on"], days),
                    due_on=shift(item["due_on"], days),
                    window_start=item["window_start"],
                    window_end=item["window_end"],
                    recurrence=item["recurrence"],
                    overrides=[
                        {**day, "date": shift(day["date"], days)}
                        for day in item["overrides"]
                    ],
                    estimate_minutes=item["estimate_minutes"],
                    notes=item["notes"],
                    chapter=chapters.get(item.get("chapter")),
                    optional=item.get("optional", False),
                    checklist=shift_ticks(item.get("checklist", []), days),
                )
            for item in sample["missions"]:
                missions[item["key"]].after.set(
                    [missions[key] for key in item["after"]]
                )
        self.stdout.write(
            f"Loaded {len(places)} places and {len(missions)} missions into {username}."
        )
