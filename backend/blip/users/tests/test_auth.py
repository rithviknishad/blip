from datetime import timedelta

from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.urls import reverse
from django.utils import timezone
from rest_framework_simplejwt.tokens import AccessToken

from blip.utils.tests.base import BlipAPITestBase
from config.auth_views import LoginThrottle
from config.authentication import BlipRefreshToken

PASSWORD = "a long test password"


class AuthTest(BlipAPITestBase):
    """Signs in for real, so nothing here uses `force_authenticate`."""

    def setUp(self):
        super().setUp()
        cache.clear()
        self.sign_out()
        self.owner = self.create_user(username="real-owner", password=PASSWORD)
        self.me_url = reverse("user-me")

    def login(self, **changes):
        credentials = {"username": "real-owner", "password": PASSWORD} | changes
        return self.client.post(reverse("auth-login"), credentials, format="json")

    def refresh(self, token):
        return self.client.post(
            reverse("auth-refresh"), {"refresh": token}, format="json"
        )

    def me(self, access):
        return self.client.get(
            self.me_url, headers={"authorization": f"Bearer {access}"}
        )

    def test_login_gives_tokens_that_work(self):
        response = self.login()
        self.assertEqual(response.status_code, 200, response.data)
        self.assertEqual(set(response.data), {"access", "refresh"})
        me = self.me(response.data["access"])
        self.assertEqual(me.status_code, 200, me.data)
        self.assertEqual(me.data["username"], "real-owner")

    def test_token_lifetimes(self):
        refresh = BlipRefreshToken(self.login().data["refresh"])
        now = timezone.now().timestamp()
        self.assertAlmostEqual(refresh["exp"] - now, 90 * 24 * 3600, delta=10)
        self.assertAlmostEqual(refresh.access_token["exp"] - now, 15 * 60, delta=10)

    def test_wrong_credentials(self):
        for change in ({"password": "wrong"}, {"username": "nobody"}):
            with self.subTest(change):
                self.assert_error(self.login(**change), 401, "not_authenticated")
        response = self.login(remember=True)
        self.assert_error(response, 400, "validation_error", ["remember"])

    def test_inactive_user(self):
        access = self.login().data["access"]
        get_user_model().objects.update(is_active=False)
        self.assert_error(self.login(), 401, "not_authenticated")
        self.assert_error(self.me(access), 401, "not_authenticated")

    def test_an_expired_token_does_not_block_a_login(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer nonsense")
        self.assertEqual(self.login().status_code, 200)

    def test_login_is_rate_limited_per_username(self):
        limit, _ = LoginThrottle().parse_rate(LoginThrottle.THROTTLE_RATES["login"])
        for _ in range(limit):
            self.assertEqual(self.login(password="wrong").status_code, 401)
        response = self.login()
        self.assert_error(response, 429, "rate_limited")
        self.assertGreater(int(response.headers["Retry-After"]), 0)
        self.assertEqual(self.login(username="nobody").status_code, 401)

    def test_refresh_returns_a_new_pair(self):
        first = self.login().data
        second = self.refresh(first["refresh"])
        self.assertEqual(second.status_code, 200, second.data)
        self.assertNotEqual(second.data["refresh"], first["refresh"])
        self.assertEqual(self.me(second.data["access"]).status_code, 200)
        self.assertEqual(self.refresh(second.data["refresh"]).status_code, 200)

    def test_refresh_refuses_other_tokens(self):
        tokens = self.login().data
        expired = BlipRefreshToken.for_user(self.owner)
        expired.set_exp(lifetime=-timedelta(seconds=1))
        for token in ("nonsense", tokens["access"], str(expired)):
            with self.subTest(token=token[:8]):
                self.assert_error(self.refresh(token), 401, "not_authenticated")

    def test_logout_ends_every_session(self):
        phone, laptop = self.login().data, self.login().data
        response = self.client.post(
            reverse("auth-logout"),
            headers={"authorization": f"Bearer {phone['access']}"},
        )
        self.assertEqual(response.status_code, 204, response.data)
        cache.clear()  # nothing may depend on the cache remembering this
        for tokens in (phone, laptop):
            self.assert_error(self.me(tokens["access"]), 401, "not_authenticated")
            self.assert_error(self.refresh(tokens["refresh"]), 401, "not_authenticated")
        self.assertEqual(self.me(self.login().data["access"]).status_code, 200)

    def test_a_new_password_ends_every_session(self):
        tokens = self.login().data
        self.owner.set_password("another long password")
        self.owner.save()
        self.assert_error(self.me(tokens["access"]), 401, "not_authenticated")
        self.assert_error(self.refresh(tokens["refresh"]), 401, "not_authenticated")

    def test_missing_expired_and_wrong_tokens_are_401(self):
        expired = AccessToken.for_user(self.owner)
        expired.set_exp(lifetime=-timedelta(seconds=1))
        without_version = AccessToken.for_user(self.owner)
        refresh = self.login().data["refresh"]
        self.assert_error(self.client.get(self.me_url), 401, "not_authenticated")
        for token in (expired, without_version, refresh, "nonsense"):
            with self.subTest(token=str(token)[:8]):
                response = self.me(token)
                self.assert_error(response, 401, "not_authenticated")
                self.assertIn("Bearer", response.headers["WWW-Authenticate"])
