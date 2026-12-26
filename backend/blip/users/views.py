from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.users.models import AccessToken, User
from blip.users.spec import (
    AccessTokenCreatedSpec,
    AccessTokenCreateSpec,
    AccessTokenReadSpec,
    UserReadSpec,
    UserUpdateSpec,
)
from blip.utils.exceptions import InvalidFieldError
from blip.world.api.viewsets.base import BaseViewSet, ListMixin
from config.authentication import BlipJWTAuthentication

MAX_KEYS = 20


class CurrentUserView(APIView):
    """Not a command: it changes no place or mission, so it writes no event."""

    @extend_schema(responses=UserReadSpec)
    def get(self, request):
        return self.user_response(request.user)

    @extend_schema(request=UserUpdateSpec, responses=UserReadSpec)
    def patch(self, request):
        """Only `timezone` can change."""
        user = UserUpdateSpec.model_validate(request.data).de_serialize(request.user)
        user.save(update_fields=["timezone"])
        return self.user_response(user)

    def user_response(self, user):
        return Response(UserReadSpec.serialize(user).model_dump(mode="json"))


class AccessTokenViewSet(ListMixin, BaseViewSet):
    """
    The keys of agents (ADR 0027). Not commands: a key is no place or mission, and
    ending one cannot be undone. Only a person who is signed in gets here.
    """

    authentication_classes = [BlipJWTAuthentication]
    database_model = AccessToken
    pydantic_model = AccessTokenCreateSpec
    pydantic_read_model = AccessTokenReadSpec

    def get_queryset(self):
        return AccessToken.objects.filter(owner=self.request.user).order_by("-id")

    @extend_schema(responses={200: AccessTokenCreatedSpec})
    def create(self, request, *args, **kwargs):
        """Make a key. `token` is the key itself, and is told only this once."""
        spec = AccessTokenCreateSpec.model_validate(request.data)
        # Two requests at once wait for each other here, so neither passes the limit.
        owner = User.objects.select_for_update().get(pk=request.user.pk)
        if owner.access_tokens.count() >= MAX_KEYS:
            msg = f"There are {MAX_KEYS} keys already. End one first."
            raise InvalidFieldError(msg)
        token, key = AccessToken.issue(owner=owner, **spec.model_dump())
        read = AccessTokenReadSpec.serialize(token)
        body = AccessTokenCreatedSpec(**read.model_dump(), token=key)
        return Response(body.model_dump(mode="json"))

    def destroy(self, request, *args, **kwargs):
        """End a key. It stops working at once."""
        self.get_object().delete()
        return Response(status=status.HTTP_204_NO_CONTENT)
