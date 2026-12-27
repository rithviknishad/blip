"""
Adapted from ohcnetwork/care (care/utils/tests/base.py), MIT License,
Copyright (c) 2026 Open Healthcare Network Foundation.
"""

from uuid import uuid4

from django.utils import timezone
from model_bakery import baker
from rest_framework.test import APITestCase

from blip.users.models import User
from blip.world.models import Chapter, Event, Mission, Place


class BlipAPITestBase(APITestCase):
    """`self.user` is signed in. Pass `response.data` as the message of an assertion."""

    def setUp(self):
        super().setUp()
        self.user = self.create_user(username="owner")
        self.client.force_authenticate(self.user)

    def create_user(self, **kwargs):
        password = kwargs.pop("password", None)
        user = baker.prepare(User, **{"is_active": True, "timezone": "UTC"} | kwargs)
        user.set_password(password)
        user.save()
        return user

    def sign_out(self):
        self.client = self.client_class()

    def create_place(self, **kwargs):
        defaults = {
            "owner": self.user,
            "name": "Harbour ferry jetty",
            "latitude": 9.98388,
            "longitude": 76.27284,
            "source": "pin",
        }
        return Place.objects.create(**defaults | kwargs)

    def create_chapter(self, **kwargs):
        defaults = {
            "owner": self.user,
            "title": "Lantern weekend",
            "starts_on": "2027-01-01",
            "ends_on": "2027-01-03",
        }
        chapter = Chapter.objects.create(**defaults | kwargs)
        chapter.refresh_from_db()  # dates given as text become dates
        return chapter

    def create_mission(self, **kwargs):
        after = kwargs.pop("after", [])
        defaults = {
            "owner": self.user,
            "title": "Catch the ferry",
            "kind": "main",
            "starts_on": timezone.now().date(),
        }
        mission = Mission.objects.create(**defaults | kwargs)
        mission.after.set(after)
        mission.refresh_from_db()  # dates given as text become dates
        return mission

    def create_event(self, **kwargs):
        defaults = {"owner": self.user, "verb": "created", "command_id": uuid4()}
        return Event.objects.create(**defaults | kwargs)

    def command(self, method, url, data=None, command_id=None, **headers):
        """Send a write with its command headers: `batch_id=...` is `Blip-Batch-Id`."""
        headers = {"command_id": command_id or uuid4(), **headers}
        return getattr(self.client, method)(
            url,
            data,
            format="json",
            headers={
                f"blip-{name.replace('_', '-')}": str(value)
                for name, value in headers.items()
            },
        )

    def assert_error(self, response, status_code, error_type, loc=None):
        self.assertEqual(response.status_code, status_code, response.data)
        self.assertEqual(list(response.data), ["errors"], response.data)
        error = response.data["errors"][0]
        self.assertEqual(error["type"], error_type, response.data)
        self.assertIsInstance(error["msg"], str, response.data)
        self.assertEqual(error.get("loc"), loc, response.data)
