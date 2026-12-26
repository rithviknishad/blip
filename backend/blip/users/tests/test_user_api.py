from django.test import override_settings
from django.urls import reverse

from blip.users.models import User
from blip.utils.tests.base import BlipAPITestBase


class CurrentUserTest(BlipAPITestBase):
    def setUp(self):
        super().setUp()
        self.url = reverse("user-me")

    def patch(self, data):
        return self.client.patch(self.url, data, format="json")

    def test_read(self):
        self.assertEqual(
            self.client.get(self.url).data,
            {
                "id": str(self.user.external_id),
                "username": "owner",
                "timezone": "UTC",
            },
        )

    def test_change_the_timezone(self):
        response = self.patch({"timezone": "Asia/Kolkata"})
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(response.data["timezone"], "Asia/Kolkata")
        self.assertEqual(self.client.get(self.url).data, response.data)

    def test_nothing_else_can_change(self):
        for change, loc in (
            ({"timezone": "Mars/Olympus"}, ["timezone"]),
            ({"timezone": None}, ["timezone"]),
            ({"username": "boss"}, ["username"]),
            ({"token_version": 5}, ["token_version"]),
        ):
            with self.subTest(change):
                self.assert_error(self.patch(change), 400, "validation_error", loc)

    @override_settings(BLIP_DEFAULT_TIMEZONE="Asia/Kolkata")
    def test_default_timezone_comes_from_the_setting(self):
        self.assertEqual(User(username="new").timezone, "Asia/Kolkata")
