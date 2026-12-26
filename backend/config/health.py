from django.db import connection
from django.http import JsonResponse


class HealthMiddleware:
    """
    Answers `/health/` for the container and the proxy. It is not part of the API, and it
    comes before the check of the host name, because a probe calls an IP address.
    """

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        if request.path != "/health/":
            return self.get_response(request)
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
        return JsonResponse({"status": "ok"})
