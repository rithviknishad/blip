from django.conf import settings
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound
from rest_framework.response import Response

import blip.area.authorization  # noqa: F401 (registers it)
from blip.area.cells import cells_within
from blip.area.models import Area
from blip.area.spec import (
    NAME_LENGTH,
    AreaByNameSpec,
    AreaCreateSpec,
    AreaFoundSpec,
    AreaReadSpec,
    AreaState,
    AreaUpdateSpec,
)
from blip.place_search.providers import get_place_search_provider
from blip.security.authorization import AuthorizationController
from blip.users.models import User
from blip.utils.exceptions import BlipError, InvalidFieldError
from blip.world.api.viewsets.base import (
    BaseViewSet,
    DestroyMixin,
    ListMixin,
    UpdateMixin,
)

# A city goes on for about so far from its middle, and has at most so many cells. The app
# has the same numbers in frontend/src/commands/areas.ts.
CITY_METRES = 12_000
MOST_CELLS = 4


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
        area = self.ask_for(AreaCreateSpec.model_validate(request.data))
        return Response(self.serialize_retrieve(area))

    @extend_schema(request=AreaByNameSpec, responses=AreaFoundSpec)
    @action(detail=False, methods=["post"], url_path="by_name")
    def by_name(self, request):
        """
        For an agent, which never sees a cell. Only the public map knows the name, so that
        nobody learns this way where a saved place is. The first place found counts.
        """
        wanted = AreaByNameSpec.model_validate(request.data)
        self.authorize("can_create_area")
        # No middle to look around: it can be anywhere in the world.
        found = get_place_search_provider().search(wanted.name, None).results
        if not found:
            raise NotFound("The map knows no place with this name.")
        city = found[0]
        name = city.name[:NAME_LENGTH]
        cells = cells_within(city.latitude, city.longitude, CITY_METRES)
        for index, cell in enumerate(cells[:MOST_CELLS]):
            try:
                self.ask_for(AreaCreateSpec(cell=cell, name=name))
            except AreaLimitError:
                # The middle is what counts. Without its neighbours it is still a map.
                if index == 0:
                    raise
                break
        return Response(AreaFoundSpec(name=name, address=city.address).model_dump())

    def ask_for(self, spec):
        self.authorize("can_create_area")
        request = self.request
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
            return area
        self.perform_update(area)
        return area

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
