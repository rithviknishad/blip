from datetime import timedelta
from unittest.mock import patch
from uuid import uuid4

from django.core.cache import cache
from django.db import transaction
from django.urls import reverse
from django.utils import timezone

from blip.users.models import AccessToken, digest_of
from blip.users.views import MAX_KEYS
from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Event, Place

PASSWORD = "a long test password"


class AccessTokenTestBase(BlipAPITestBase):
    """Keys are sent for real, so `self.agent` does not use `force_authenticate`."""

    def setUp(self):
        super().setUp()
        cache.clear()
        self.list_url = reverse("user_token-list")
        self.agent = self.client_class()

    def make(self, **fields):
        body = {"name": "Laptop agent"} | fields
        response = self.client.post(self.list_url, body, format="json")
        self.assertEqual(response.status_code, 200, response.data)
        return response.data

    def end(self, token_id):
        return self.client.delete(reverse("user_token-detail", args=[token_id]))

    def ask(self, key, method="get", url=None, data=None, **headers):
        headers = {"authorization": f"Bearer {key}", **headers}
        send = getattr(self.agent, method)
        # Its own transaction, as in production: an error rolls back this request only.
        with transaction.atomic():
            return send(url or reverse("user-me"), data, format="json", headers=headers)

    def refuse(self, response):
        self.assert_error(response, 401, "not_authenticated")
        self.assertIn("Bearer", response.headers["WWW-Authenticate"])


class KeysTest(AccessTokenTestBase):
    def test_a_new_key_is_told_once_and_stored_as_a_hash(self):
        made = self.make(name="  Laptop agent  ", read_only=True)
        key = made.pop("token")
        self.assertRegex(key, r"^blip_[a-z]{8}_[A-Za-z0-9_-]{43}$")
        self.assertTrue(key.startswith(f"{made['prefix']}_"))
        self.assertEqual(made["name"], "Laptop agent")
        self.assertTrue(made["read_only"])
        self.assertIsNone(made["last_used_at"])

        listed = self.client.get(self.list_url).data
        self.assertEqual(listed, {"count": 1, "results": [made]})
        row = AccessToken.objects.values().get()
        self.assertEqual(row["digest"], digest_of(key))
        # The secret itself can have a "_" too.
        self.assertNotIn(key.split("_", 2)[2], str(row))

    def test_wrong_requests(self):
        for body, loc in (
            ({}, ["name"]),
            ({"name": "  "}, ["name"]),
            ({"name": "a" * 61}, ["name"]),
            ({"name": "a", "read_only": None}, ["read_only"]),
            ({"name": "a", "prefix": "blip_aaaaaaaa"}, ["prefix"]),
        ):
            with self.subTest(body):
                response = self.client.post(self.list_url, body, format="json")
                self.assert_error(response, 400, "validation_error", loc)

    def test_there_is_a_limit(self):
        for number in range(MAX_KEYS):
            AccessToken.issue(owner=self.user, name=str(number))
        response = self.client.post(self.list_url, {"name": "more"}, format="json")
        self.assert_error(response, 400, "validation_error")
        self.assertEqual(AccessToken.objects.count(), MAX_KEYS)

    def test_the_keys_of_another_owner(self):
        other, key = AccessToken.issue(
            owner=self.create_user(username="other"), name="Theirs"
        )
        self.assertEqual(self.client.get(self.list_url).data["count"], 0)
        self.assert_error(self.end(other.external_id), 404, "object_not_found")
        self.assertEqual(self.ask(key).data["username"], "other")


class UseTest(AccessTokenTestBase):
    def test_a_key_opens_the_world_of_its_owner(self):
        key = self.make()["token"]
        self.assertEqual(self.ask(key).data["username"], "owner")
        response = self.ask(
            key,
            "post",
            reverse("place-list"),
            {"name": "Jetty", "latitude": 1, "longitude": 2, "source": "osm"},
            **{
                "blip-command-id": "00000000-0000-4000-8000-000000000001",
                "blip-source": "agent",
            },
        )
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(Place.objects.get().owner, self.user)
        self.assertEqual(Event.objects.get().source, "agent")

    def test_wrong_keys(self):
        key = self.make()["token"]
        start, secret = key[:14], key[14:]
        for wrong in (
            "blip_",
            "blip_aaaaaaaa_short",
            start + secret[::-1],
            f"blip_zzzzzzzz_{secret}",
            f"{key}x",
            f"{key}\u00e9",
        ):
            with self.subTest(wrong[:6]):
                self.refuse(self.ask(wrong))

    def test_an_ended_key_fails_at_once(self):
        made = self.make()
        self.assertEqual(self.ask(made["token"]).status_code, 200)
        self.assertEqual(self.end(made["id"]).status_code, 204)
        self.refuse(self.ask(made["token"]))
        self.assert_error(self.end(made["id"]), 404, "object_not_found")

    def test_the_key_of_an_inactive_owner(self):
        key = self.make()["token"]
        self.user.is_active = False
        self.user.save()
        self.refuse(self.ask(key))

    def test_signing_out_does_not_end_a_key(self):
        key = self.make()["token"]
        self.client.post(reverse("auth-logout"))
        self.assertEqual(self.ask(key).status_code, 200)

    def test_a_read_only_key_only_reads(self):
        key = self.make(read_only=True)["token"]
        for url in (reverse("mission-list"), reverse("event-list")):
            self.assertEqual(self.ask(key, url=url).status_code, 200)
        for method, url in (
            ("post", reverse("mission-list")),
            ("patch", reverse("user-me")),
            ("delete", reverse("place-detail", args=[self.create_place().external_id])),
            ("post", reverse("ai-command")),
        ):
            with self.subTest(method=method, url=url):
                response = self.ask(key, method, url, {})
                self.assertEqual(response.status_code, 403)
                error = response.json()["errors"][0]
                self.assertEqual(error["type"], "permission_denied")
        self.assertEqual(Place.objects.count(), 1)

    def test_a_key_cant_sign_in_sign_out_or_manage_keys(self):
        self.user.set_password(PASSWORD)
        self.user.save()
        made = self.make()
        login = {"username": "owner", "password": PASSWORD}
        token_url = reverse("user_token-detail", args=[made["id"]])
        for method, url, body in (
            ("post", reverse("auth-login"), login),
            ("post", reverse("auth-refresh"), {"refresh": "any"}),
            ("post", reverse("auth-logout"), None),
            ("get", self.list_url, None),
            ("post", self.list_url, {"name": "Another"}),
            ("delete", token_url, None),
        ):
            for scheme in ("Bearer", "bearer", "Bearer "):
                with self.subTest(method=method, url=url, scheme=scheme):
                    response = getattr(self.agent, method)(
                        url,
                        body,
                        format="json",
                        headers={"authorization": f"{scheme} {made['token']}"},
                    )
                    self.assertEqual(response.status_code, 403)
                    error = response.json()["errors"][0]
                    self.assertEqual(error["type"], "permission_denied")
        self.user.refresh_from_db()
        self.assertEqual(self.user.token_version, 0)
        self.assertEqual(AccessToken.objects.count(), 1)

    def test_last_used_is_noted_at_most_once_a_minute(self):
        key = self.make()["token"]
        start = timezone.now()
        used = []
        for seconds in (0, 59, 61, 90):
            now = start + timedelta(seconds=seconds)
            with patch("blip.users.models.timezone.now", return_value=now):
                self.ask(key)
            used.append(AccessToken.objects.get().last_used_at)
        later = start + timedelta(seconds=61)
        self.assertEqual(used, [start, start, later, later])

    def test_a_use_that_failed_is_noted_too(self):
        for read_only, method, url, status in (
            (False, "get", reverse("mission-detail", args=[uuid4()]), 404),
            (True, "post", reverse("mission-list"), 403),
        ):
            with self.subTest(status):
                made = self.make(read_only=read_only)
                response = self.ask(made["token"], method, url, {})
                self.assertEqual(response.status_code, status)
                token = AccessToken.objects.get(external_id=made["id"])
                self.assertIsNotNone(token.last_used_at)

    def test_a_changed_password_does_not_end_a_key(self):
        """As the ADR says. Ending one is a tap in the settings."""
        key = self.make()["token"]
        self.user.set_password(PASSWORD)
        self.user.save()
        self.assertEqual(self.ask(key).status_code, 200)

    def test_a_refused_key_is_in_no_log(self):
        key = f"blip_abcdefgh_{'s' * 43}"
        with self.assertLogs("django", "WARNING") as logs:
            self.ask(key)
        self.assertNotIn("sss", str(logs.output) + str(logs.records[0].__dict__))
