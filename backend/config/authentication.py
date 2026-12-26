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
        if AccessToken.sent_with(request) is None:
            return None
        token = request.agent_key  # found by AgentGate
        if token is None or not token.owner.is_active:
            raise AuthenticationFailed("This key is wrong, or it was ended.")
        if token.read_only and request.method != "GET":
            raise PermissionDenied("This key may only read.")
        token.owner.agent_key = token
        return token.owner, token

    def authenticate_header(self, request):
        return 'Bearer realm="api"'


class AgentKeyScheme(OpenApiAuthenticationExtension):
    target_class = "config.authentication.AgentKeyAuthentication"
    name = "agentKey"

    def get_security_definition(self, auto_schema):
        scheme = build_bearer_security_scheme_object(
            "Authorization", "Bearer", "blip_..."
        )
        about = (
            "An agent's key. It opens only some routes, and null stands for what it may "
            "not see: docs/contracts/README.md, Access token."
        )
        return scheme | {"description": about}
