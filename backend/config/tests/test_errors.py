import logging
from unittest.mock import patch

from django.db import connection
from django.test import override_settings
from django.urls import path, reverse
from rest_framework.exceptions import PermissionDenied
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.utils.exceptions import CycleError
from blip.utils.logging import WithoutQueryString
from blip.utils.tests.base import BlipAPITestBase
from blip.world.models import Place
from blip.world.resources.place.spec import PlaceCreateSpec


class WriteThenFailView(APIView):
    permission_classes = [AllowAny]

    def post(self, request, kind):
        Place.objects.create(owner_id=request.data["owner"], latitude=0, longitude=0)
        if kind == "pydantic":
            PlaceCreateSpec.model_validate({})
        if kind == "blip":
            raise CycleError
        if kind == "drf":
            raise PermissionDenied
        return Response()


urlpatterns = [path("fail/<str:kind>/", WriteThenFailView.as_view())]
handler404 = "config.exception_handler.page_not_found"


class ErrorShapeTest(BlipAPITestBase):
    def test_malformed_json(self):
        response = self.client.post(
            reverse("place-list"), "{", content_type="application/json"
        )
        self.assert_error(response, 400, "validation_error")

    def test_a_body_that_is_not_an_object(self):
        for body in ([], "text", 1, None):
            with self.subTest(body=body):
                response = self.command("post", reverse("place-list"), body)
                if body is None:  # an empty body reads as {}
                    self.assert_error(response, 400, "validation_error", ["name"])
                else:
                    self.assert_error(response, 400, "validation_error")

    def test_only_json_is_read(self):
        response = self.client.post(reverse("auth-login"), {"username": "x"})
        self.assert_error(response, 415, "validation_error")

    def test_unknown_address(self):
        response = self.client.get("/api/v1/nowhere/")
        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["errors"][0]["type"], "object_not_found")

    def test_an_id_that_is_not_a_uuid(self):
        self.assertEqual(self.client.get("/api/v1/place/one/").status_code, 404)

    @override_settings(ROOT_URLCONF="config.tests.test_errors")
    def test_every_handled_error_rolls_back(self):
        self.assertTrue(connection.settings_dict["ATOMIC_REQUESTS"])
        for kind, status in (("pydantic", 400), ("blip", 409), ("drf", 403)):
            with self.subTest(kind):
                response = self.client.post(
                    f"/fail/{kind}/", {"owner": self.user.id}, format="json"
                )
                self.assertEqual(response.status_code, status, response.data)
                self.assertFalse(Place.objects.exists())
        self.client.post("/fail/not/", {"owner": self.user.id}, format="json")
        self.assertTrue(Place.objects.exists())


class PrivacyTest(BlipAPITestBase):
    def logged_by(self, send):
        """Everything that a request logs, with its traceback."""
        with self.assertLogs("django", "INFO") as logs:
            send()
        return "\n".join(logging.Formatter().format(record) for record in logs.records)

    def test_a_refused_or_failed_write_logs_no_body(self):
        self.client.raise_request_exception = False
        body = {"name": "x", "latitude": 12.345678, "longitude": 1, "source": "pin"}
        url = reverse("place-list")
        refused = self.logged_by(
            lambda: self.command("post", url, {**body, "longitude": 999})
        )
        with patch.object(Place, "save", side_effect=RuntimeError("bug")):
            failed = self.logged_by(lambda: self.command("post", url, body))
        self.assertIn("Bad Request", refused)
        self.assertIn("RuntimeError: bug", failed)
        self.assertNotIn("12.345678", refused + failed)

    def test_validation_errors_do_not_hold_the_input(self):
        try:
            PlaceCreateSpec.model_validate({"latitude": 912.345678})
        except ValueError as exc:
            self.assertNotIn("912.345678", str(exc))
        else:
            self.fail("This place is not valid.")

    def test_logged_request_lines_have_no_query(self):
        record = logging.makeLogRecord(
            {
                "msg": '"%s" %s %s',
                "args": ("GET /api/v1/place/?near=9.98,76.27 HTTP/1.1", "200", "2"),
            }
        )
        WithoutQueryString().filter(record)
        self.assertEqual(record.getMessage(), '"GET /api/v1/place/ HTTP/1.1" 200 2')


class CorsTest(BlipAPITestBase):
    def preflight(self, origin):
        return self.client.options(
            reverse("place-list"),
            headers={
                "origin": origin,
                "access-control-request-method": "POST",
                "access-control-request-headers": "authorization,blip-command-id",
                "access-control-request-private-network": "true",
            },
        )

    def test_our_page_may_send_command_headers(self):
        response = self.preflight("https://web.example")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Access-Control-Allow-Origin"], "https://web.example")
        allowed = response["Access-Control-Allow-Headers"]
        for header in ("command-id", "batch-id", "source", "occurred-at"):
            self.assertIn(f"blip-{header}", allowed)
        self.assertEqual(response["Access-Control-Allow-Private-Network"], "true")

    def test_other_pages_may_not(self):
        response = self.preflight("https://other.example")
        self.assertNotIn("Access-Control-Allow-Origin", response)


class HealthTest(BlipAPITestBase):
    def test_a_probe_may_use_any_host_name(self):
        response = self.client.get("/health/", headers={"host": "10.0.0.1:8000"})
        self.assertEqual(response.json(), {"status": "ok"})
        response = self.client.get(
            reverse("place-list"), headers={"host": "10.0.0.1:8000"}
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["errors"][0]["type"], "validation_error")
