from hashlib import sha256

from django.contrib.auth import authenticate
from django.contrib.auth.models import update_last_login
from django.db.models import F
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.exceptions import AuthenticationFailed
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.throttling import SimpleRateThrottle
from rest_framework.views import APIView
from rest_framework_simplejwt.exceptions import InvalidToken, TokenError

from blip.users.models import User
from blip.users.spec import LoginSpec, RefreshSpec, TokenPairSpec
from config.authentication import BlipJWTAuthentication, BlipRefreshToken


class LoginThrottle(SimpleRateThrottle):
    """Counts attempts per username, since a proxy can hide who is calling."""

    scope = "login"

    def get_cache_key(self, request, view):
        data = request.data if isinstance(request.data, dict) else {}
        username = sha256(str(data.get("username")).encode()).hexdigest()
        return self.cache_format % {"scope": self.scope, "ident": username}


class PublicAuthView(APIView):
    """Ignores the Authorization header, so an expired token cannot block a login."""

    authentication_classes = []
    permission_classes = [AllowAny]

    def get_authenticate_header(self, request):
        # Without this, DRF turns 401 into 403 on a view with no authentication.
        return BlipJWTAuthentication().authenticate_header(request)

    def token_pair_response(self, user):
        refresh = BlipRefreshToken.for_user(user)
        pair = TokenPairSpec(access=str(refresh.access_token), refresh=str(refresh))
        return Response(pair.model_dump(mode="json"))


class LoginView(PublicAuthView):
    throttle_classes = [LoginThrottle]

    @extend_schema(request=LoginSpec, responses=TokenPairSpec)
    def post(self, request):
        """Sign in and get an access and a refresh token."""
        spec = LoginSpec.model_validate(request.data)
        user = authenticate(request, username=spec.username, password=spec.password)
        if user is None:
            raise AuthenticationFailed("Wrong username or password.")
        update_last_login(None, user)
        return self.token_pair_response(user)


class TokenRefreshView(PublicAuthView):
    @extend_schema(request=RefreshSpec, responses=TokenPairSpec)
    def post(self, request):
        """Swap a refresh token for a new pair."""
        spec = RefreshSpec.model_validate(request.data)
        try:
            token = BlipRefreshToken(spec.refresh)
        except TokenError as exc:
            raise InvalidToken("This session has ended. Sign in again.") from exc
        return self.token_pair_response(BlipJWTAuthentication().get_user(token))


class LogoutView(APIView):
    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        """End every session of this user, on every device."""
        User.objects.filter(pk=request.user.pk).update(
            token_version=F("token_version") + 1
        )
        return Response(status=status.HTTP_204_NO_CONTENT)
