import re
import secrets
from datetime import timedelta
from hashlib import sha256
from hmac import compare_digest
from string import ascii_lowercase
from uuid import uuid4

from django.conf import settings
from django.contrib.auth.models import AbstractUser
from django.db import models
from django.utils import timezone


def default_timezone():
    """A function, so that the setting's value does not end up in the migration."""
    return settings.BLIP_DEFAULT_TIMEZONE


class User(AbstractUser):
    external_id = models.UUIDField(default=uuid4, unique=True, editable=False)
    timezone = models.CharField(max_length=64, default=default_timezone)
    # Part of every token. Raising it ends all sessions.
    token_version = models.PositiveIntegerField(default=0)
    # The AccessToken of an agent that acts for this user, during one request.
    agent_key = None


# `last_used_at` is written at most this often.
USED_EVERY = timedelta(minutes=1)
KEY = re.compile(r"(blip_[a-z]{8})_[A-Za-z0-9_-]{43}")


def digest_of(key):
    """The secret has 256 random bits, so a fast hash is enough: nobody can guess it."""
    return sha256(key.encode()).hexdigest()


class AccessToken(models.Model):
    """
    A key for one agent (ADR 0027). Only its hash is stored, so nobody can read a key
    back, from the database or from a backup. Ending a key deletes the row.
    """

    external_id = models.UUIDField(default=uuid4, unique=True, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="access_tokens",
    )
    name = models.CharField(max_length=60)
    # The visible start of the key: it finds the row, and tells keys apart in the list.
    prefix = models.CharField(max_length=16, unique=True)
    digest = models.CharField(max_length=64)
    read_only = models.BooleanField(default=False)
    last_used_at = models.DateTimeField(null=True, blank=True)
    created_date = models.DateTimeField(auto_now_add=True)

    def __str__(self):
        return self.prefix

    @classmethod
    def issue(cls, **fields):
        """A new key: the saved row, and the key itself, which is not kept anywhere."""
        letters = "".join(secrets.choice(ascii_lowercase) for _ in range(8))
        prefix = f"blip_{letters}"
        key = f"{prefix}_{secrets.token_urlsafe(32)}"
        token = cls.objects.create(prefix=prefix, digest=digest_of(key), **fields)
        return token, key

    @staticmethod
    def sent_with(request):
        """What an `Authorization: Bearer blip_...` header holds, right or wrong."""
        scheme, _, key = request.META.get("HTTP_AUTHORIZATION", "").partition(" ")
        key = key.strip()
        return key if scheme.lower() == "bearer" and key.startswith("blip_") else None

    @classmethod
    def find(cls, key):
        """The row of a key, or None when it is wrong or ended."""
        match = KEY.fullmatch(key)
        if match is None:
            return None
        token = cls.objects.select_related("owner").filter(prefix=match[1]).first()
        if token is None or not compare_digest(token.digest, digest_of(key)):
            return None
        return token

    def note_use(self):
        """The condition is in the query, so requests at the same moment write once."""
        now = timezone.now()
        AccessToken.objects.filter(
            models.Q(last_used_at=None) | models.Q(last_used_at__lt=now - USED_EVERY),
            pk=self.pk,
        ).update(last_used_at=now)
