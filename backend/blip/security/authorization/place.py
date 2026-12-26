from blip.security.authorization.base import (
    AuthorizationController,
    AuthorizationHandler,
)
from blip.world.models import Place


@AuthorizationController.register
class PlaceAccess(AuthorizationHandler):
    def get_places(self, user):
        return Place.objects.filter(owner=user)

    def can_create_place(self, user, obj=None):
        return user.is_active  # it will belong to them

    def can_read_place(self, user, obj):
        return self.is_owner(user, obj)

    def can_update_place(self, user, obj):
        return self.is_owner(user, obj)

    def can_delete_place(self, user, obj):
        return self.is_owner(user, obj)
