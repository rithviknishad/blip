from copy import deepcopy

from django.core.exceptions import ImproperlyConfigured
from django.test import SimpleTestCase, override_settings
from pydantic import ValidationError

from blip.ai.providers import get_text_provider, text_providers
from blip.ai.providers.base import Message
from blip.ai.spec import (
    AIBriefReadSpec,
    AICommandReadSpec,
    AIStatusReadSpec,
    SnapshotSpec,
)

ID = "20000000-0000-4000-8000-000000000001"
# The snapshot in docs/contracts/README.md, with its blanks filled in.
SNAPSHOT = {
    "now": "2026-12-28T06:20",
    "weekday": "Monday",
    "timezone": "Asia/Kolkata",
    "missions": [
        {
            "id": ID,
            "title": "Catch the ferry",
            "kind": "main",
            "status": "upcoming",
            "reason": None,
            "waiting_for": [],
            "starts_at": "2026-12-28T06:40",
            "ends_at": "2026-12-28T07:10",
            "unlocks_at": None,
            "repeats": "roster",
            "next_days": [{"date": "2026-12-28", "start": "06:40", "end": "07:10"}],
            "place": "Harbour ferry jetty",
            "distance": "about 2 km",
            "estimate_minutes": 30,
            "chapter": None,
            "optional": False,
            "checklist": [{"text": "Ticket", "ticked": False}],
        }
    ],
    "places": [
        {
            "id": ID,
            "name": "Harbour ferry jetty",
            "aliases": [],
            "category": "transport",
            "distance": "about 2 km",
        }
    ],
    "chapters": [
        {
            "id": ID,
            "title": "Lantern festival",
            "status": "running",
            "in_focus": True,
            "starts_on": "2026-12-28",
            "ends_on": "2026-12-30",
            "to_do": 3,
            "checklist": [],
        }
    ],
}


class SnapshotTest(SimpleTestCase):
    def test_the_contracts_example_is_valid(self):
        spec = SnapshotSpec.model_validate(SNAPSHOT)
        self.assertEqual(spec.model_dump(mode="json"), SNAPSHOT)

    def test_an_app_from_before_there_were_chapters_is_understood(self):
        snapshot = deepcopy(SNAPSHOT)
        del snapshot["chapters"]
        for name in ("chapter", "optional", "checklist"):
            del snapshot["missions"][0][name]
        spec = SnapshotSpec.model_validate(snapshot)
        self.assertEqual((spec.chapters, spec.missions[0].checklist), ([], []))

    def test_anything_extra_is_refused(self):
        for path in (
            [],
            ["missions", 0],
            ["missions", 0, "next_days", 0],
            ["missions", 0, "checklist", 0],
            ["places", 0],
            ["chapters", 0],
        ):
            for name in ("latitude", "notes", "address"):
                snapshot = deepcopy(SNAPSHOT)
                target = snapshot
                for step in path:
                    target = target[step]
                target[name] = "x"
                with self.assertRaises(ValidationError) as raised:
                    SnapshotSpec.model_validate(snapshot)
                self.assertEqual(
                    raised.exception.errors()[0]["loc"], (*path, name), snapshot
                )


class TextProviderTest(SimpleTestCase):
    def complete(self, spec):
        return get_text_provider().complete(
            "Be brief.",
            [Message("user", "What now?")],
            spec.model_json_schema(),
            think=False,
        )

    def test_the_fake_fits_any_of_our_schemas_and_never_varies(self):
        for spec in (
            AICommandReadSpec,
            AIBriefReadSpec,
            AIStatusReadSpec,
            SnapshotSpec,
        ):
            with self.subTest(spec.__name__):
                result = self.complete(spec)
                self.assertEqual(result, self.complete(spec))
                if spec is not SnapshotSpec:  # its times are patterns, not values
                    spec.model_validate(result.data)

    def test_usage(self):
        usage = self.complete(AIBriefReadSpec).usage
        self.assertEqual((usage.provider, usage.model), ("fake", "fake-text"))
        self.assertEqual(usage.input_units, 4)
        self.assertGreater(usage.output_units, 0)

    @override_settings(BLIP_TEXT_PROVIDER="unknown")
    def test_an_unknown_name_says_what_to_choose(self):
        with self.assertRaises(ImproperlyConfigured) as raised:
            get_text_provider()
        message = str(raised.exception)
        self.assertIn("Choose one of: ", message)
        for name in text_providers.classes:
            self.assertIn(name, message)
