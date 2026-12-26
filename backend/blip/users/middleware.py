from blip.security.agents import DOORS, without_private
from blip.users.models import AccessToken
from config.exception_handler import permission_denied


class AgentGate:
    """
    Everything that is different for a request with an agent's key: which routes it opens,
    and what is left out of the answer. The rules are in `blip.security.agents`.

    A middleware, because it has to see every route, also one that looks at no header, such
    as signing in.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        key = AccessToken.sent_with(request)
        # `AgentKeyAuthentication` reads it, and refuses a key that was not found.
        request.agent_key = AccessToken.find(key) if key else None
        if request.agent_key:
            # Before the view, whose transaction is rolled back when it refuses something.
            request.agent_key.note_use()
        return self.get_response(request)

    def process_view(self, request, view, args, kwargs):
        if AccessToken.sent_with(request) is None:
            return None
        door = DOORS.get(request.resolver_match.url_name)
        if door is None or request.method not in door.methods:
            return permission_denied(request)
        return None

    def process_template_response(self, request, response):
        """Runs for every answer of the API, before it becomes text."""
        if AccessToken.sent_with(request):
            door = DOORS.get(request.resolver_match.url_name)
            if door is None or not door.public:
                response.data = without_private(response.data)
        return response
