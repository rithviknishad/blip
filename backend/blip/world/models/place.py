from django.db import models

from blip.utils.models.base import BaseModel


class Place(BaseModel):
    """Allowed values are in `resources/place/spec.py`, so a new one needs no migration."""

    name = models.CharField(max_length=120)
    aliases = models.JSONField(default=list, blank=True)
    latitude = models.FloatField()
    longitude = models.FloatField()
    arrival_radius_m = models.PositiveSmallIntegerField(default=100)
    category = models.CharField(max_length=32, default="other")
    opening_rules = models.JSONField(default=list, blank=True)
    source = models.CharField(max_length=32)
    notes = models.TextField(default="", blank=True)

    def __str__(self):
        return self.name
