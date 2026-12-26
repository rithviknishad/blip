from io import StringIO
from unittest.mock import patch

from django.core.management import CommandError, call_command
from django.test import TestCase

from blip.users.models import User

PASSWORD = "a long test password"
GETPASS = "blip.users.management.commands.create_owner.getpass"


class CreateOwnerTest(TestCase):
    def create(self, username="owner", password=PASSWORD):
        output = StringIO()
        with patch.dict("os.environ", {"BLIP_OWNER_PASSWORD": password}):
            call_command("create_owner", username, stdout=output, stderr=output)
        return output.getvalue()

    def test_password_from_the_environment(self):
        output = self.create()
        self.assertTrue(User.objects.get(username="owner").check_password(PASSWORD))
        self.assertNotIn(PASSWORD, output)

    def test_password_from_a_prompt(self):
        with patch(GETPASS, return_value=PASSWORD):
            self.create(password="")
        self.assertTrue(User.objects.get().check_password(PASSWORD))
        with (
            patch(GETPASS, side_effect=[PASSWORD, "typo"]),
            self.assertRaisesMessage(CommandError, "different"),
        ):
            self.create(username="other", password="")

    def test_refusals(self):
        with self.assertRaisesMessage(CommandError, "too short") as raised:
            self.create(password="x7!")
        self.assertNotIn("x7!", str(raised.exception))
        with self.assertRaisesMessage(CommandError, "valid username"):
            self.create(username="two words")
        self.create()
        with self.assertRaisesMessage(CommandError, "already exists"):
            self.create()
        self.assertEqual(User.objects.count(), 1)
