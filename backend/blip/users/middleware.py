from blip.users.models import AccessToken
from config.exception_handler import permission_denied


class AgentKeyGate:
    """
    An agent's key opens every route but these: it can't sign in, sign out, or make and
    end keys (ADR 0027). A middleware, because signing in looks at no header at all.
    """

    CLOSED = ("/api/v1/auth/", "/api/v1/user/token/")

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path.startswith(self.CLOSED) and AccessToken.sent_with(request):
            return permission_denied(request)
        return self.get_response(request)
