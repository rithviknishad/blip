from django.test import SimpleTestCase, override_settings

from blip.alerts import push
from blip.alerts.push import Outcome
from blip.alerts.tests.browser import Browser


class EncryptionTest(SimpleTestCase):
    """The example of RFC 8291, section 5, so that every browser understands it."""

    text = b"When I grow up, I want to be a watermelon"
    auth = "BTBZMqHH6r4Tts7J_aSIgg"
    browser_key = "q1dXpw3UpT5VOmu_cf_v6ih07Aems3njxI-JWgLcM94"
    browser_point = (
        "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNt"
        "oIAiw4"
    )
    server_key = "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"
    salt = "DGv6ra1nlYgDCS1FRnbzlw"
    body = (
        "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYL"
        "ocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyou"
        "BWLVWGNWQexSgSxsj_Qulcy4a-fN"
    )

    def test_it_writes_what_the_standard_writes(self):
        body = push.encrypt(
            self.text,
            self.browser_point,
            self.auth,
            size=0,
            salt=push.decode(self.salt),
            key=push.private_key(self.server_key),
        )
        self.assertEqual(push.encode(body), self.body)

    def test_the_browser_of_the_tests_reads_what_the_standard_writes(self):
        browser = Browser("https://push.example", self.browser_key, self.auth)
        self.assertEqual(browser.read(push.decode(self.body)), self.text)

    def test_the_length_says_nothing_about_the_text(self):
        browser = Browser("https://push.example")
        keys = browser.subscription()["keys"]
        texts = [b"", b"Ferry", b"x" * 1000]
        bodies = [push.encrypt(text, **keys) for text in texts]
        self.assertEqual({len(body) for body in bodies}, {86 + push.PADDED + 16})
        self.assertEqual([browser.read(body) for body in bodies], texts)
        long = b"x" * 3000
        self.assertEqual(browser.read(push.encrypt(long, **keys)), long)

    def test_a_new_key_is_another_one_and_opens_its_public_half(self):
        one, two = push.new_key(), push.new_key()
        self.assertNotEqual(one, two)
        self.assertEqual(len(one), 43)
        self.assertEqual(len(push.decode(push.public_key(one))), 65)
        push.read_point(push.public_key(one))


class PushServiceTest(SimpleTestCase):
    def test_only_the_services_of_the_browsers_are_known(self):
        for endpoint, known in (
            ("https://web.push.apple.com/QGk", True),
            ("https://fcm.googleapis.com/fcm/send/abc:def", True),
            ("https://updates.push.services.mozilla.com/wpush/v2/gA", True),
            ("https://db5p.notify.windows.com/w/?token=x", True),
            ("http://web.push.apple.com/QGk", False),
            ("https://push.apple.com.example.net/QGk", False),
            ("https://example.net/.push.apple.com/", False),
            ("https://example.net#.push.apple.com", False),
            ("https://example.net?.push.apple.com", False),
            ("https://example.net\\.push.apple.com", False),
            ("https://web.push.apple.com@example.net/", False),
            ("https://user@web.push.apple.com/", False),
            ("https://web.push.apple.com:8443/", False),
            ("https://xfcm.googleapis.com/", False),
            ("https://storage.googleapis.com/", False),
            ("https://fcmxgoogleapis.com/", False),
            ("https://127.0.0.1/", False),
            ("http://localhost:8000/", False),
            ("https://db:5432/", False),
            ("file:///etc/passwd", False),
            ("//web.push.apple.com/", False),
            ("", False),
        ):
            with self.subTest(endpoint):
                self.assertEqual(push.is_push_service(endpoint), known)

    @override_settings(BLIP_PUSH_SERVICES=["http://127.0.0.1:8099"])
    def test_a_setting_names_others(self):
        self.assertTrue(push.is_push_service("http://127.0.0.1:8099/one"))
        self.assertFalse(push.is_push_service("http://127.0.0.1:80990/one"))
        self.assertFalse(push.is_push_service("https://fcm.googleapis.com/one"))

    def test_what_an_answer_means(self):
        for status, outcome in (
            (200, Outcome.sent),
            (201, Outcome.sent),
            (202, Outcome.sent),
            (301, Outcome.refused),
            (400, Outcome.refused),
            (403, Outcome.refused),
            (404, Outcome.gone),
            (410, Outcome.gone),
            (413, Outcome.refused),
            (429, Outcome.not_yet),
            (500, Outcome.not_yet),
            (503, Outcome.not_yet),
        ):
            with self.subTest(status):
                self.assertEqual(push.outcome_of(status), outcome)
