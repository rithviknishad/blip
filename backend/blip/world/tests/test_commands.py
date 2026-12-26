from datetime import UTC, datetime, timedelta
from threading import Barrier, Thread
from unittest.mock import patch
from uuid import uuid4

from django.db import connection
from django.test import TransactionTestCase
from django.urls import reverse
from django.utils import timezone
from rest_framework.test import APIClient

from blip.users.models import User
from blip.utils.tests.base import BlipAPITestBase
from blip.world.api.viewsets.place import PlaceViewSet
from blip.world.models import Event, Place

PLACE = {"name": "Garden", "latitude": 9.9707, "longitude": 76.27969, "source": "pin"}


class CommandTest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.list_url = reverse("place-list")

    def detail_url(self, place):
        return reverse("place-detail", kwargs={"id": place.external_id})

    def test_an_event_records_each_kind_of_write(self):
        created = self.command("post", self.list_url, PLACE).data
        place = Place.objects.get()
        updated = self.command("patch", self.detail_url(place), {"notes": "Hi"}).data
        self.command("delete", self.detail_url(place))

        create, update, delete = Event.objects.order_by("id")
        self.assertEqual(
            [event.verb for event in (create, update, delete)],
            ["created", "updated", "deleted"],
        )
        for event in (create, update, delete):
            self.assertEqual(event.owner, self.user)
            self.assertEqual(event.created_by, self.user)
            self.assertEqual(event.place_id, place.id)
            self.assertIsNone(event.mission)
        self.assertIsNone(create.before)
        self.assertEqual(update.before, {"place": created})
        self.assertEqual(delete.before, {"place": updated, "missions": []})
        self.assertEqual(create.result, {"status": 200, "body": created})
        self.assertEqual(delete.result, {"status": 204, "body": None})

    def test_headers_are_stored(self):
        command_id, batch_id = uuid4(), uuid4()
        self.command(
            "post",
            self.list_url,
            PLACE,
            command_id=command_id,
            batch_id=batch_id,
            source="voice",
            occurred_at="2026-12-28T06:40:00+05:30",
        )
        event = Event.objects.get()
        self.assertEqual(event.command_id, command_id)
        self.assertEqual(event.batch_id, batch_id)
        self.assertEqual(event.source, "voice")
        self.assertEqual(event.occurred_at, datetime(2026, 12, 28, 1, 10, tzinfo=UTC))

    def test_header_defaults(self):
        self.command("post", self.list_url, PLACE)
        event = Event.objects.get()
        self.assertEqual(event.source, "form")
        self.assertIsNone(event.batch_id)
        self.assertLess(timezone.now() - event.occurred_at, timedelta(minutes=1))

    def test_bad_headers(self):
        response = self.client.post(self.list_url, PLACE, format="json")
        self.assert_error(response, 400, "validation_error")
        self.assertIn("Blip-Command-Id", response.data["errors"][0]["msg"])
        for headers in (
            {"command_id": "one"},
            {"batch_id": "one"},
            {"source": "telepathy"},
            {"occurred_at": "2026-12-28T06:40:00"},  # no offset
            {"occurred_at": "1700000000"},
        ):
            with self.subTest(headers):
                response = self.command("post", self.list_url, PLACE, **headers)
                self.assert_error(response, 400, "validation_error")
        self.assertFalse(Event.objects.exists())

    def test_a_repeated_command_returns_the_first_response(self):
        command_id = uuid4()
        first = self.command("post", self.list_url, PLACE, command_id)
        place = Place.objects.get()
        self.command("patch", self.detail_url(place), {"name": "Renamed"})
        again = self.command(
            "post", self.list_url, {**PLACE, "name": "Ignored"}, command_id
        )
        self.assertEqual(again.status_code, 200)
        self.assertEqual(again.data, first.data)
        self.assertEqual(Place.objects.count(), 1)
        self.assertEqual(Event.objects.count(), 2)

    def test_a_repeated_delete_is_still_204(self):
        url, command_id = self.detail_url(self.create_place()), uuid4()
        for _ in range(2):
            response = self.command("delete", url, command_id=command_id)
            self.assertEqual(response.status_code, 204, response.data)
        self.assertEqual(Event.objects.count(), 1)
        self.assert_error(self.command("delete", url), 404, "object_not_found")

    def test_a_failed_command_can_be_sent_again(self):
        command_id = uuid4()
        bad = self.command("post", self.list_url, {**PLACE, "name": ""}, command_id)
        self.assert_error(bad, 400, "validation_error", ["name"])
        good = self.command("post", self.list_url, PLACE, command_id)
        self.assertEqual(good.status_code, 200, good.data)

    def test_two_users_can_use_the_same_command_id(self):
        command_id = uuid4()
        self.command("post", self.list_url, PLACE, command_id)
        self.client.force_authenticate(self.create_user(username="someone"))
        response = self.command("post", self.list_url, PLACE, command_id)
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Place.objects.count(), 2)

    def test_the_change_and_its_event_are_saved_together(self):
        self.client.raise_request_exception = False
        with (
            patch.object(PlaceViewSet, "serialize_retrieve", side_effect=RuntimeError),
            self.assertLogs("django.request", "ERROR"),
        ):
            response = self.command("post", self.list_url, PLACE)
        self.assertEqual(response.status_code, 500)
        self.assertEqual(response.json()["errors"][0]["type"], "server_error")
        self.assertFalse(Place.objects.exists())
        self.assertFalse(Event.objects.exists())


class ConcurrentCommandTest(TransactionTestCase):
    """Needs real transactions, one per thread."""

    def send_together(self, method, url, data, commands):
        user = User.objects.get()
        start = Barrier(len(commands))
        responses = []

        def send(command_id):
            client = APIClient()
            client.force_authenticate(user)
            try:
                start.wait(timeout=10)
                responses.append(
                    getattr(client, method)(
                        url,
                        data,
                        format="json",
                        headers={"blip-command-id": str(command_id)},
                    )
                )
            finally:
                connection.close()

        threads = [Thread(target=send, args=[command_id]) for command_id in commands]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join(timeout=30)
        self.assertEqual(len(responses), len(commands))
        return responses

    def setUp(self):
        self.user = User.objects.create(username="owner")

    def test_duplicates_at_the_same_moment_run_once(self):
        responses = self.send_together(
            "post", reverse("place-list"), PLACE, [uuid4()] * 6
        )
        self.assertEqual({response.status_code for response in responses}, {200})
        self.assertEqual(len({response.data["id"] for response in responses}), 1)
        self.assertEqual(Place.objects.count(), 1)
        self.assertEqual(Event.objects.count(), 1)

    def test_duplicate_deletes_at_the_same_moment_are_all_204(self):
        place = Place.objects.create(owner=self.user, **PLACE)
        url = reverse("place-detail", kwargs={"id": place.external_id})
        responses = self.send_together("delete", url, None, [uuid4()] * 6)
        self.assertEqual({response.status_code for response in responses}, {204})
        self.assertEqual(Event.objects.count(), 1)
