import os
from getpass import getpass

from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError

from blip.users.models import User


class Command(BaseCommand):
    help = (
        "Creates the account that owns the map. The password comes from "
        "BLIP_OWNER_PASSWORD or a prompt, and is never printed. "
        "Use `changepassword` to change it later."
    )

    def add_arguments(self, parser):
        parser.add_argument("username")

    def handle(self, *args, username, **options):
        if User.objects.filter(username=username).exists():
            msg = f"The user {username} already exists."
            raise CommandError(msg)

        user = User(username=username)
        password = os.environ.get("BLIP_OWNER_PASSWORD") or self.ask_password()
        try:
            user.full_clean(exclude=["password"])
            validate_password(password, user)
        except ValidationError as exc:
            raise CommandError(" ".join(exc.messages)) from None
        user.set_password(password)
        user.save()
        self.stdout.write(f"Created {username}.")

    def ask_password(self):
        password = getpass("Password: ")
        if password != getpass("Password again: "):
            msg = "The two passwords are different."
            raise CommandError(msg)
        return password
