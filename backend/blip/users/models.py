from uuid import uuid4

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models


def default_timezone():
    """A function, so that the setting's value does not end up in the migration."""
    return settings.BLIP_DEFAULT_TIMEZONE


class User(AbstractUser):
    external_id = models.UUIDField(default=uuid4, unique=True, editable=False)
    timezone = models.CharField(max_length=64, default=default_timezone)
    # Part of every token. Raising it ends all sessions.
    token_version = models.PositiveIntegerField(default=0)
