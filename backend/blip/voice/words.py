"""Words the user is likely to say. They help speech-to-text to spell them right."""

import re
from zoneinfo import ZoneInfo

from django.db.models import Exists, OuterRef, Q
from django.utils import timezone

from blip.ai.checks import PUNCTUATION
from blip.security.authorization import AuthorizationController
from blip.world.resources.event.spec import EventVerb

MAX_WORDS = 50
MAX_LENGTH = 20
MIN_LETTERS = 4
# A place can be named after its position, and positions never go to a provider.
COORDINATE = re.compile(r"\d\.\d{3}|°")


def words_for(user) -> list[str]:
    """Names and aliases of places, then the longer words of open missions. Newest first."""
    words = {}
    for word in [*place_names(user), *title_words(user)]:
        if len(word) <= MAX_LENGTH and not COORDINATE.search(word):
            words.setdefault(word.casefold(), word)
    return list(words.values())[:MAX_WORDS]


def place_names(user):
    places = AuthorizationController.call("get_places", user).order_by("-id")
    for name, aliases in places.values_list("name", "aliases"):
        yield from (name, *aliases)


def title_words(user):
    for title in open_missions(user).values_list("title", flat=True):
        for word in title.split():
            if sum(letter.isalpha() for letter in word) >= MIN_LETTERS:
                yield word.strip(PUNCTUATION)


def open_missions(user):
    """
    Leaves out what is over for good. This only picks hints: what a mission's status is,
    the frontend's engine decides.
    """
    today = timezone.localdate(timezone=ZoneInfo(user.timezone))
    finished = AuthorizationController.call("get_events", user).filter(
        mission=OuterRef("pk"),
        occurrence_date=OuterRef("starts_on"),
        verb__in=(EventVerb.completed, EventVerb.skipped),
        reverted_by__isnull=True,
    )
    return (
        AuthorizationController.call("get_missions", user)
        .exclude(Q(recurrence__type="once") & Exists(finished))
        .exclude(ends_on__lt=today)
        .order_by("-id")
    )
