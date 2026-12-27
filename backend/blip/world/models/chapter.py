from django.db import models

from blip.utils.models.base import BaseModel


class Chapter(BaseModel):
    """
    A part of life with a beginning and an end, such as a trip (ADR 0029). Missions point
    to it. It has no status: the frontend engine works out whether it is running, and
    which one is in focus.
    """

    title = models.CharField(max_length=120)
    starts_on = models.DateField()
    ends_on = models.DateField(null=True, blank=True)
    focused_at = models.DateTimeField(null=True, blank=True)
    ended_at = models.DateTimeField(null=True, blank=True)
    checklist = models.JSONField(default=list, blank=True)

    def __str__(self):
        return self.title
