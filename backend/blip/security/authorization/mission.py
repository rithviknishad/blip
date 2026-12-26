from blip.security.authorization.base import (
    AuthorizationController,
    AuthorizationHandler,
)
from blip.world.models import Mission


@AuthorizationController.register
class MissionAccess(AuthorizationHandler):
    def get_missions(self, user):
        return Mission.objects.filter(owner=user)

    def can_create_mission(self, user, obj=None):
        return user.is_active  # it will belong to them

    def can_read_mission(self, user, obj):
        return self.is_owner(user, obj)

    def can_update_mission(self, user, obj):
        return self.is_owner(user, obj)

    def can_delete_mission(self, user, obj):
        return self.is_owner(user, obj)
