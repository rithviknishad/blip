from rest_framework.response import Response

from blip.world.resources.checklist import TickSpec, tick
from blip.world.resources.event.spec import EventVerb


class TickMixin:
    """For what has a checklist. Put it in front of `CommandMixin`."""

    def run_tick(self):
        return self.run_command(EventVerb.updated, self.handle_tick)

    def handle_tick(self):
        instance = self.get_object(for_update=True)
        self.authorize_update(None, instance)
        spec = TickSpec.model_validate(self.request.data)
        self.set_event_target(instance)
        self.event.before = self.snapshot(instance)
        tick(instance, spec)
        instance.updated_by = self.request.user
        instance.save()
        return Response(self.serialize_retrieve(instance))
