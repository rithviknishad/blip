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
from blip.world.models import Place
from blip.world.resources.place.spec import (
    PlaceCreateSpec,
    PlaceReadSpec,
    PlaceUpdateSpec,
)
from blip.world.undo import clear_place_of_missions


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
        self.event.before["missions"] = clear_place_of_missions(
            instance, self.request.user
        )
