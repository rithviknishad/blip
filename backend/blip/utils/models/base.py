"""
Adapted from ohcnetwork/care (care/utils/models/base.py, care/emr/models/base.py),
MIT License, Copyright (c) 2026 Open Healthcare Network Foundation.
"""

from uuid import uuid4

from django.conf import settings
from django.db import models
from django.utils import timezone


class SoftDeleteQuerySet(models.QuerySet):
    def delete(self):
        # Django would remove the rows here, without calling the model's delete().
        return self.update(deleted=True, modified_date=timezone.now())


class BaseManager(models.Manager.from_queryset(SoftDeleteQuerySet)):
    def get_queryset(self):
        return super().get_queryset().filter(deleted=False)


class BaseModel(models.Model):
    """The integer key stays internal. The API shows `external_id`, as `id`."""

    external_id = models.UUIDField(default=uuid4, unique=True)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="%(app_label)s_%(class)s_owned",
    )
    created_date = models.DateTimeField(auto_now_add=True)
    modified_date = models.DateTimeField(auto_now=True)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="%(app_label)s_%(class)s_created_by",
    )
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="%(app_label)s_%(class)s_updated_by",
    )
    deleted = models.BooleanField(default=False)

    # `objects` comes first, so links between models also skip deleted rows.
    objects = BaseManager()
    all_objects = models.Manager()  # noqa: DJ012 (ruff takes it for a field)

    class Meta:
        abstract = True

    def delete(self, *args, **kwargs):
        self.deleted = True
        self.save(update_fields=["deleted", "updated_by", "modified_date"])
