from django.db import models
from django.utils import timezone

from blip.utils.models.base import BaseModel


class AIUsage(BaseModel):
    """What one call to a provider used. Never a prompt, a transcript or audio."""

    kind = models.CharField(max_length=32)  # command, brief, stt or tts
    started_at = models.DateTimeField(default=timezone.now)
    seconds = models.FloatField(default=0)
    input_units = models.PositiveIntegerField(default=0)
    output_units = models.PositiveIntegerField(default=0)
    provider = models.CharField(max_length=64)
    model = models.CharField(max_length=128, default="", blank=True)
    estimated_cost = models.DecimalField(max_digits=12, decimal_places=6, default=0)

    class Meta:
        indexes = [models.Index(fields=["owner", "started_at"], name="usage_by_month")]

    def __str__(self):
        return f"{self.kind} {self.external_id}"
