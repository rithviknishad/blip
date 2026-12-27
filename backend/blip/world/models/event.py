from django.db import models
from django.utils import timezone

from blip.utils.models.base import BaseModel


class Event(BaseModel):
    """
    What happened. Append-only: undo adds an `undone` event and changes nothing here.

    Every command writes one event. `command_id` is unique per owner, so a repeated
    command finds the first event and returns its `result`. A batch undo writes several
    events for one command: the first takes the command's ID, and the others take one
    derived from it with `uuid5`.
    """

    verb = models.CharField(max_length=32)
    mission = models.ForeignKey(
        "world.Mission",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="events",
    )
    place = models.ForeignKey(
        "world.Place",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="events",
    )
    chapter = models.ForeignKey(
        "world.Chapter",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="events",
    )
    occurrence_date = models.DateField(null=True, blank=True)
    # When it happened on the device. `created_date` is when the server heard of it.
    occurred_at = models.DateTimeField(default=timezone.now)
    source = models.CharField(max_length=32, default="form")
    command_id = models.UUIDField()
    batch_id = models.UUIDField(null=True, blank=True)
    # How things were before the change, for undo. Never returned by the API.
    before = models.JSONField(null=True, blank=True)
    # The first response, {"status", "body"}. Never returned as part of an event.
    result = models.JSONField(null=True, blank=True)
    # One to one, so that two undos at the same moment cannot both succeed.
    reverts = models.OneToOneField(
        "self",
        on_delete=models.CASCADE,
        null=True,
        blank=True,
        related_name="reverted_by",
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["owner", "command_id"], name="event_command_once_per_owner"
            )
        ]
        indexes = [
            models.Index(fields=["owner", "-occurred_at"], name="event_newest_first"),
            models.Index(fields=["mission", "-occurred_at"], name="event_of_mission"),
            models.Index(fields=["owner", "batch_id"], name="event_batch"),
        ]

    def __str__(self):
        return f"{self.verb} {self.external_id}"
