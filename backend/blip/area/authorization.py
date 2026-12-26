"""Importing this registers it. `views.py` does."""

from blip.area.models import Area
from blip.security.authorization import AuthorizationController
from blip.security.authorization.base import AuthorizationHandler


@AuthorizationController.register
class AreaAccess(AuthorizationHandler):
    def get_areas(self, user):
        return Area.objects.filter(owner=user)

    def can_create_area(self, user, obj=None):
        return user.is_active  # it will belong to them

    def can_update_area(self, user, obj):
        return self.is_owner(user, obj)

    def can_delete_area(self, user, obj):
        return self.is_owner(user, obj)
