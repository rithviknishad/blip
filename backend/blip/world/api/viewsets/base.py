"""
Viewsets are built from these mixins. Each action runs its hooks in the same order:
validate the spec, `validate_data`, `authorize_*`, `de_serialize`, `perform_*`, serialize.
The three that write need `CommandMixin` in front of them, for `run_command`.

Adapted from ohcnetwork/care (care/emr/api/viewsets/base.py), MIT License,
Copyright (c) 2026 Open Healthcare Network Foundation.
"""

from rest_framework import status
from rest_framework.exceptions import NotFound, PermissionDenied
from rest_framework.response import Response
from rest_framework.viewsets import GenericViewSet

from blip.security.agents import check_unseen
from blip.security.authorization import AuthorizationController
from blip.utils.exceptions import InvalidFieldError, NotImplementedYetError
from blip.world.resources.event.spec import EventVerb


class RetrieveMixin:
    def authorize_retrieve(self, instance):
        pass

    def retrieve(self, request, *args, **kwargs):
        instance = self.get_object()
        self.authorize_retrieve(instance)
        return Response(self.serialize_retrieve(instance))


class ListMixin:
    def list(self, request, *args, **kwargs):
        page = self.paginate_queryset(self.get_queryset())
        return self.get_paginated_response([self.serialize_list(obj) for obj in page])


class CreateMixin:
    def authorize_create(self, spec):
        pass

    def perform_create(self, instance):
        instance.created_by = self.request.user
        instance.updated_by = self.request.user
        instance.save()

    def create(self, request, *args, **kwargs):
        return self.run_command(
            EventVerb.created, lambda: Response(self.handle_create(request.data))
        )

    def handle_create(self, request_data):
        spec = self.pydantic_model.model_validate(request_data)
        # Deleted rows count too, because undo can bring them back.
        if self.database_model.all_objects.filter(external_id=spec.id).exists():
            raise InvalidFieldError("This id is already in use.", loc=["id"])
        self.validate_data(spec, None)
        self.authorize_create(spec)
        instance = spec.de_serialize(owner=self.request.user)
        self.perform_create(instance)
        return self.serialize_retrieve(instance)


class UpdateMixin:
    """PATCH only. We do not offer PUT."""

    def authorize_update(self, spec, instance):
        pass

    def perform_update(self, instance):
        instance.updated_by = self.request.user
        instance.save()

    def partial_update(self, request, *args, **kwargs):
        def update():
            instance = self.get_object(for_update=True)
            return Response(self.handle_update(instance, request.data))

        return self.run_command(EventVerb.updated, update)

    def handle_update(self, instance, request_data):
        spec = self.pydantic_update_model.model_validate(request_data)
        self.validate_data(spec, instance)
        self.authorize_update(spec, instance)
        check_unseen(self.request.user, instance, spec.model_fields_set)
        spec.de_serialize(instance)
        self.perform_update(instance)
        return self.serialize_retrieve(instance)


class DestroyMixin:
    def authorize_destroy(self, instance):
        pass

    def perform_destroy(self, instance):
        instance.updated_by = self.request.user
        instance.delete()

    def destroy(self, request, *args, **kwargs):
        def destroy():
            instance = self.get_object(for_update=True)
            self.authorize_destroy(instance)
            self.perform_destroy(instance)
            return Response(status=status.HTTP_204_NO_CONTENT)

        return self.run_command(EventVerb.deleted, destroy)


class BaseViewSet(GenericViewSet):
    pydantic_model = None  # create
    pydantic_update_model = None
    pydantic_read_model = None
    database_model = None
    lookup_field = "external_id"
    lookup_url_kwarg = "id"
    lookup_value_converter = "uuid"

    def get_queryset(self):
        """Limit this to what the user may see, with a `get_*` authorization query."""
        raise NotImplementedError

    def get_object(self, for_update=False):
        queryset = self.get_queryset()
        if for_update:
            # Two updates at once wait for each other, so neither loses its change.
            queryset = queryset.select_for_update(of=("self",))
        instance = queryset.filter(external_id=self.kwargs["id"]).first()
        if instance is None:
            name = self.database_model._meta.verbose_name  # noqa: SLF001
            msg = f"There is no such {name}."
            raise NotFound(msg)
        return instance

    def authorize(self, action, *args):
        if not AuthorizationController.call(action, self.request.user, *args):
            raise PermissionDenied("You are not allowed to do this.")

    def validate_data(self, spec, instance=None):
        """
        Checks that need the database or the stored object. `instance` is None on create.
        """

    def serialize_retrieve(self, instance):
        return self.pydantic_read_model.serialize(instance).model_dump(mode="json")

    def serialize_list(self, instance):
        return self.serialize_retrieve(instance)


class StubMixin:
    """
    Answers 501 to every signed-in request. The packet that builds the route removes it.
    """

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        raise NotImplementedYetError
