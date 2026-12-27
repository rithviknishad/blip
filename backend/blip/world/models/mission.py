from django.db import models

from blip.utils.models.base import BaseModel


def once():
    return {"type": "once"}


class Mission(BaseModel):
    """
    Allowed values are in `resources/mission/spec.py`. A mission has no status: the
    frontend engine works it out from the mission and its events.
    """

    title = models.CharField(max_length=120)
    kind = models.CharField(max_length=32)
    place = models.ForeignKey(
        "world.Place",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="missions",
    )
    starts_on = models.DateField()
    ends_on = models.DateField(null=True, blank=True)
    due_on = models.DateField(null=True, blank=True)
    window_start = models.TimeField(null=True, blank=True)
    window_end = models.TimeField(null=True, blank=True)
    recurrence = models.JSONField(default=once)
    overrides = models.JSONField(default=list, blank=True)
    after = models.ManyToManyField(
        "self", symmetrical=False, blank=True, related_name="unlocks"
    )
    estimate_minutes = models.PositiveSmallIntegerField(null=True, blank=True)
    notes = models.TextField(default="", blank=True)
    chapter = models.ForeignKey(
        "world.Chapter",
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="missions",
    )
    # The chapter is complete without it. Means nothing outside of a chapter.
    optional = models.BooleanField(default=False)
    checklist = models.JSONField(default=list, blank=True)

    def __str__(self):
        return self.title
