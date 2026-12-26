from drf_spectacular.contrib.rest_framework_simplejwt import SimpleJWTScheme
from rest_framework_simplejwt.authentication import JWTAuthentication
from rest_framework_simplejwt.exceptions import InvalidToken
from rest_framework_simplejwt.tokens import RefreshToken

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
