from django.utils import timezone

from blip.security.authorization import AuthorizationController
from blip.world.api.viewsets.base import (
    BaseViewSet,
    CreateMixin,
    DestroyMixin,
    ListMixin,
    RetrieveMixin,
    UpdateMixin,
)
from blip.world.api.viewsets.command import CommandMixin
from blip.world.models import Mission, Place
from blip.world.resources.place.spec import (
    PlaceCreateSpec,
    PlaceReadSpec,
    PlaceUpdateSpec,
)


class PlaceViewSet(
    CommandMixin,
    CreateMixin,
    RetrieveMixin,
    UpdateMixin,
    DestroyMixin,
    ListMixin,
    BaseViewSet,
):
    database_model = Place
    pydantic_model = PlaceCreateSpec
    pydantic_update_model = PlaceUpdateSpec
    pydantic_read_model = PlaceReadSpec
    command_target = "place"

    def get_queryset(self):
        places = AuthorizationController.call("get_places", self.request.user)
        return places.order_by("-id")

    def authorize_create(self, spec):
        self.authorize("can_create_place")

    def authorize_retrieve(self, instance):
        self.authorize("can_read_place", instance)

    def authorize_update(self, spec, instance):
        self.authorize("can_update_place", instance)

    def authorize_destroy(self, instance):
        self.authorize("can_delete_place", instance)

    def perform_destroy(self, instance):
        """Missions here lose their place. The event lists them, so undo can restore it."""
        super().perform_destroy(instance)
        missions = Mission.objects.filter(owner=instance.owner, place=instance)
        self.event.before["missions"] = [
            {"id": str(mission.external_id), "place": str(instance.external_id)}
            for mission in missions.select_for_update().order_by("id")
        ]
        missions.update(
            place=None, updated_by=self.request.user, modified_date=timezone.now()
        )
