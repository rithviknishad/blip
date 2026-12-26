from drf_spectacular.utils import extend_schema
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.users.spec import UserReadSpec, UserUpdateSpec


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
