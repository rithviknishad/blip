from uuid import UUID

from django.db import transaction
from pydantic import BaseModel, Field, ValidationError
from rest_framework.response import Response

from blip.utils.exceptions import InvalidFieldError
from blip.world.models import Event
from blip.world.resources.types import CommandSource, Instant


class CommandHeaders(BaseModel):
    command_id: UUID = Field(alias="Blip-Command-Id")
    batch_id: UUID | None = Field(None, alias="Blip-Batch-Id")
    source: CommandSource = Field(CommandSource.form, alias="Blip-Source")
    occurred_at: Instant | None = Field(None, alias="Blip-Occurred-At")

    @classmethod
    def read(cls, headers):
        names = [field.alias for field in cls.model_fields.values()]
        try:
            return cls.model_validate(
                {name: headers[name] for name in names if name in headers}
            )
        except ValidationError as exc:
            # No `loc`: a form would look for a field of this name.
            header = exc.errors()[0]["loc"][0]
            problem = "not valid" if header in headers else "required"
            msg = f"The {header} header is {problem}."
            raise InvalidFieldError(msg) from None


class CommandMixin:
    """
    Makes every write a command: it happens once per `Blip-Command-Id`, and it writes one
    event in the same transaction. Put this first in the list of base classes.

    Create, update and destroy already use it. Any other action that writes calls
    `self.run_command(verb, action)`, where `action` does the work and returns the
    response. Inside `action`, `self.event` is the event being written.
    """

    command_target = None  # the event's link to what changed: "place" or "mission"

    def run_command(self, verb, action):
        headers = CommandHeaders.read(self.request.headers)
        user = self.request.user
        # Whoever holds a key is an agent, whatever the header says.
        source = CommandSource.agent if user.agent_key else headers.source
        with transaction.atomic():
            # The event claims the ID before any work is done. If the same command is
            # running right now, the unique constraint makes this insert wait for it, and
            # get_or_create then turns the violation into a read of the finished event.
            self.event, is_new = Event.objects.get_or_create(
                owner=user,
                command_id=headers.command_id,
                defaults={
                    "verb": verb,
                    "source": source,
                    "batch_id": headers.batch_id,
                    "created_by": user,
                    "updated_by": user,
                }
                | ({"occurred_at": headers.occurred_at} if headers.occurred_at else {}),
            )
            if is_new:
                response = action()
                self.event.result = {
                    "status": response.status_code,
                    "body": response.data,
                }
                self.event.save()
                return response
        first = self.event.result
        return Response(first["body"], status=first["status"])

    def perform_create(self, instance):
        super().perform_create(instance)
        self.set_event_target(instance)

    def handle_update(self, instance, request_data):
        self.set_event_target(instance)
        self.event.before = self.snapshot(instance)
        return super().handle_update(instance, request_data)

    def perform_destroy(self, instance):
        self.set_event_target(instance)
        self.event.before = self.snapshot(instance)
        super().perform_destroy(instance)

    def set_event_target(self, instance):
        setattr(self.event, self.command_target, instance)

    def snapshot(self, instance):
        """What undo needs to put `instance` back, as {"place": {...}}."""
        return {self.command_target: self.serialize_retrieve(instance)}
