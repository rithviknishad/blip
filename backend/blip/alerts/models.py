from datetime import datetime, time, timedelta
from uuid import uuid4
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db import models
from django.db.models import F

from blip.alerts import push
from blip.world.models import Event

# An alert that is later than this is not sent any more.
MAX_LATE = timedelta(minutes=10)
# So many open items of a checklist are named. Of the others, only the number is told.
NAMED_ITEMS = 3


class PushKey(models.Model):
    """
    The key that says to the push services who sends (VAPID). There is one, made when it
    is first needed. The browsers are told its public half when they subscribe, so a new
    key would end every subscription.
    """

    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    private = models.CharField(max_length=43)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=models.Q(id=1), name="one_push_key")
        ]

    def __str__(self):
        return "push key"

    @classmethod
    def current(cls):
        key, _ = cls.objects.get_or_create(pk=1, defaults={"private": push.new_key()})
        return key.private


class AlertSettings(models.Model):
    """What a plan has to follow. The app and the MCP server make it, with the engine."""

    owner = models.OneToOneField(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, primary_key=True
    )
    minutes_before = models.PositiveSmallIntegerField(default=15)
    quiet_from = models.TimeField(default=time(22))
    quiet_to = models.TimeField(default=time(7))

    def __str__(self):
        return f"alert settings {self.pk}"

    @classmethod
    def of(cls, user):
        """What was saved, or the defaults."""
        return cls.objects.filter(owner=user).first() or cls(owner=user)


class SubscriptionQuerySet(models.QuerySet):
    def signed_in(self):
        """Signing out ends every session, and with them the alerts of every device."""
        return self.filter(token_version=F("owner__token_version"))


class Subscription(models.Model):
    """
    One browser that shows alerts, as it described itself. Whoever has the address can
    send something there, so it is never returned or logged.
    """

    external_id = models.UUIDField(default=uuid4, unique=True, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="alert_subscriptions",
    )
    endpoint = models.CharField(max_length=1000, unique=True)
    p256dh = models.CharField(max_length=100)
    auth = models.CharField(max_length=30)
    # The user's, when the browser subscribed.
    token_version = models.PositiveIntegerField()
    created_date = models.DateTimeField(auto_now_add=True)

    objects = SubscriptionQuerySet.as_manager()

    def __str__(self):
        return f"subscription {self.external_id}"


class Alert(models.Model):
    """
    One line of the plan. The program `send_alerts` sends it at its minute. A sent one
    stays for two days, so that a new plan can't send it again.
    """

    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="alerts"
    )
    # Null only for a test, while there is no mission to show.
    mission = models.ForeignKey(
        "world.Mission", on_delete=models.CASCADE, null=True, related_name="alerts"
    )
    occurrence_date = models.DateField(null=True)
    kind = models.CharField(max_length=16)
    at = models.DateTimeField(db_index=True)
    # The moment it tells about, on the user's clock: "2026-12-28T06:40".
    about = models.CharField(max_length=16)
    # Only for a test: the one browser that asked.
    subscription = models.ForeignKey(
        Subscription, on_delete=models.CASCADE, null=True, related_name="tests"
    )
    # When the plan came.
    created_date = models.DateTimeField(auto_now_add=True)
    sent_at = models.DateTimeField(null=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["mission", "kind", "about"],
                condition=models.Q(subscription=None),
                name="each_alert_once",
            )
        ]

    def __str__(self):
        # Not the mission or the time: this text can end up in a log.
        return f"{self.kind} {self.pk}"

    @property
    def key(self):
        """There is at most one alert for each mission and kind on a day."""
        return (self.mission_id, self.kind, self.about[:10])

    def last_moment(self):
        """After this it is too late, or not true any more: it says when something starts."""
        latest = self.at + MAX_LATE
        if self.kind in ("starts", "opens"):
            zone = ZoneInfo(self.owner.timezone)
            about = datetime.fromisoformat(self.about).replace(tzinfo=zone)
            return min(latest, about)
        return latest

    def is_stale(self):
        """Whether its mission was changed, finished or deleted after the plan came."""
        if self.kind == "test":
            return False
        return (
            self.mission.deleted
            # A place that is deleted leaves its missions without an event of their own.
            or self.mission.modified_date > self.created_date
            or Event.objects.filter(
                mission=self.mission, created_date__gt=self.created_date
            )
            .exclude(verb="arrived")
            .exists()
        )

    def message(self):
        """What the browser gets. The app has the words for it."""
        open_items = self.not_ticked()
        return {
            "kind": self.kind,
            "title": self.mission.title if self.mission else "",
            "about": self.about,
            "mission_id": str(self.mission.external_id) if self.mission else None,
            "occurrence_date": self.occurrence_date
            and self.occurrence_date.isoformat(),
            **(
                {
                    "not_ticked": open_items[:NAMED_ITEMS],
                    "not_ticked_count": len(open_items),
                }
                if open_items
                else {}
            ),
        }

    def not_ticked(self):
        """What is still open before it begins: of its own list, and its chapter's."""
        if self.mission is None or self.kind not in ("starts", "opens"):
            return []
        repeats = self.mission.recurrence["type"] != "once"
        turn = self.occurrence_date and self.occurrence_date.isoformat()
        own = [
            item["text"]
            for item in self.mission.checklist
            # On a repeating mission, a tick counts for one turn only.
            if (item["ticked_for"] != turn if repeats else item["ticked_for"] is None)
        ]
        chapter = self.mission.chapter
        return own + [
            item["text"]
            for item in (chapter.checklist if chapter else [])
            if item["ticked_for"] is None
        ]
