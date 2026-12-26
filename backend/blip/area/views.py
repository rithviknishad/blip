from django.conf import settings
from rest_framework import status
from rest_framework.response import Response

import blip.area.authorization  # noqa: F401 (registers it)
from blip.area.models import Area
from blip.area.spec import AreaCreateSpec, AreaReadSpec, AreaState, AreaUpdateSpec
from blip.security.authorization import AuthorizationController
from blip.users.models import User
from blip.utils.exceptions import BlipError, InvalidFieldError
from blip.world.api.viewsets.base import (
    BaseViewSet,
    DestroyMixin,
    ListMixin,
    UpdateMixin,
)


class AreaLimitError(BlipError):
    status_code = status.HTTP_409_CONFLICT
    type = "area_limit"


class AreaViewSet(UpdateMixin, DestroyMixin, ListMixin, BaseViewSet):
    """
    Which areas somebody wants. The program `cut_areas` makes their files, and removes the
    file of an area that is gone: only that program can write to the folder of the map.
    """

    database_model = Area
    pydantic_model = AreaCreateSpec
    pydantic_update_model = AreaUpdateSpec
    pydantic_read_model = AreaReadSpec

    def run_command(self, verb, action):
        """An area is no command: it has no headers, no event and no undo."""
        return action()

    def get_queryset(self):
        areas = AuthorizationController.call("get_areas", self.request.user)
        return areas.order_by("-id")

    def authorize_update(self, spec, instance):
        self.authorize("can_update_area", instance)

    def authorize_destroy(self, instance):
        self.authorize("can_delete_area", instance)

    def create(self, request, *args, **kwargs):
        """
        Ask for an area. One that is there already is returned as it is, and one that
        failed is tried again.
        """
        spec = AreaCreateSpec.model_validate(request.data)
        self.authorize("can_create_area")
        # Two requests at once wait for each other here, until the first has its row.
        User.objects.select_for_update(no_key=True).get(pk=request.user.pk)
        area = self.get_queryset().select_for_update().filter(cell=spec.cell).first()
        if area is None:
            check_limits()
            area = Area(owner=request.user, created_by=request.user)
            spec.de_serialize(area)
        elif area.state == AreaState.failed:
            area.state, area.error = AreaState.waiting, None
        else:
            return Response(self.serialize_retrieve(area))
        self.perform_update(area)
        return Response(self.serialize_retrieve(area))

    def perform_destroy(self, instance):
        if instance.is_home:
            raise InvalidFieldError("Choose another home area first.")
        instance.delete()


def check_limits():
    """They count for the whole server, because its disk is what they protect."""
    if Area.objects.count() >= settings.BLIP_AREA_MAX_COUNT:
        msg = f"This server keeps at most {settings.BLIP_AREA_MAX_COUNT} areas. Remove one first."
        raise AreaLimitError(msg)
    if Area.used_bytes() >= settings.BLIP_AREA_TOTAL_MB * 1_000_000:
        raise AreaLimitError("No space is left for one more area. Remove one first.")
