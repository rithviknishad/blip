from blip.security.authorization.base import (
    AuthorizationController,
    AuthorizationHandler,
)
from blip.world.models import Event


@AuthorizationController.register
class EventAccess(AuthorizationHandler):
    def get_events(self, user):
        return Event.objects.filter(owner=user)

    def can_undo_event(self, user, obj):
        return self.is_owner(user, obj)
