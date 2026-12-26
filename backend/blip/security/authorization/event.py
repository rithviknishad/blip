from blip.security.authorization.base import (
    AuthorizationController,
    AuthorizationHandler,
)
from blip.world.models import Event


@AuthorizationController.register
class EventAccess(AuthorizationHandler):
    def get_events(self, user):
        events = Event.objects.filter(owner=user)
        if user.agent_key:
            # When somebody got somewhere is not for agents (ADR 0027).
            return events.exclude(verb="arrived").exclude(reverts__verb="arrived")
        return events

    def can_undo_event(self, user, obj):
        return self.is_owner(user, obj)
