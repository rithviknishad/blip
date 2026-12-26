from django.db import models

from blip.utils.models.base import BaseModel


class Area(BaseModel):
    """
    One cell of the world whose detail is unlocked, or on its way. The API writes the
    wishes, and the program `cut_areas` makes the files. The values of `state` and `error`
    are in `spec.py`.

    A removed area is really gone, unlike a place: `deleted` is never set. Undo can't bring
    an area back, and which areas there were says which cities matter to somebody.
    """

    cell = models.CharField(max_length=12)
    name = models.CharField(max_length=120, default="", blank=True)
    state = models.CharField(max_length=16, default="waiting")
    error = models.CharField(max_length=32, null=True, blank=True)
    bytes = models.PositiveBigIntegerField(default=0)
    file = models.CharField(max_length=80, null=True, blank=True)
    is_home = models.BooleanField(default=False)

    objects = models.Manager()

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["owner", "cell"], name="one_area_per_cell")
        ]

    def __str__(self):
        # Not the cell: this text can end up in a log.
        return f"{self.state} {self.external_id}"

    @classmethod
    def used_bytes(cls):
        """What all areas on this server take together."""
        return cls.objects.aggregate(total=models.Sum("bytes"))["total"] or 0

    def delete(self, *args, **kwargs):
        return models.Model.delete(self, *args, **kwargs)
