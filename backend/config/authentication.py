from datetime import timedelta

from django.db.models import Q
from django.utils import timezone
from drf_spectacular.contrib.rest_framework_simplejwt import SimpleJWTScheme
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from drf_spectacular.plumbing import build_bearer_security_scheme_object
from rest_framework.authentication import BaseAuthentication
from rest_framework.exceptions import AuthenticationFailed, PermissionDenied
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.tokens import RefreshToken

from blip.users.models import AccessToken

TOKEN_VERSION_CLAIM = "token_version"
# `last_used_at` is written at most this often.
USED_EVERY = timedelta(minutes=1)


class BlipRefreshToken(RefreshToken):
    """Carries the user's `token_version`, which its access tokens copy."""

    @classmethod
    def for_user(cls, user):
        token = super().for_user(user)
        token[TOKEN_VERSION_CLAIM] = user.token_version
        return token


class BlipJWTAuthentication(JWTAuthentication):
    """
    Logging out raises the user's `token_version`, which ends every session at once.
    The version is in the database, so a logout survives a Redis restart.
    """

    def get_user(self, validated_token):
        user = super().get_user(validated_token)
        if validated_token.get(TOKEN_VERSION_CLAIM) != user.token_version:
            raise InvalidToken("This session has ended. Sign in again.")
        return user


class BlipJWTScheme(SimpleJWTScheme):
    target_class = "config.authentication.BlipJWTAuthentication"


class AgentKeyAuthentication(BaseAuthentication):
    """Comes before the one for sessions, which refuses every token it can't read."""

    def authenticate(self, request):
        key = AccessToken.sent_with(request)
        if key is None:
            return None
        token = AccessToken.find(key)
        if token is None or not token.owner.is_active:
            raise AuthenticationFailed("This key is wrong, or it was ended.")
        if token.read_only and request.method != "GET":
            raise PermissionDenied("This key may only read.")
        now = timezone.now()
        # The condition is in the query, so requests at the same moment write once.
        AccessToken.objects.filter(
            Q(last_used_at=None) | Q(last_used_at__lt=now - USED_EVERY), pk=token.pk
        ).update(last_used_at=now)
        return token.owner, token

    def authenticate_header(self, request):
        return 'Bearer realm="api"'


class AgentKeyScheme(OpenApiAuthenticationExtension):
    target_class = "config.authentication.AgentKeyAuthentication"
    name = "agentKey"

    def get_security_definition(self, auto_schema):
        return build_bearer_security_scheme_object(
            "Authorization", "Bearer", "blip_..."
        )
