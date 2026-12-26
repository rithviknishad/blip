"""One error shape for the whole API: {"errors": [{"type", "msg", "loc"?}]}."""

from django.core.exceptions import PermissionDenied as DjangoPermissionDenied
from django.http import Http404, JsonResponse
from pydantic import ValidationError
from rest_framework import exceptions, status
from rest_framework.response import Response
from rest_framework.views import set_rollback

# Errors without a type of their own, such as 405, are mistakes in the request.
TYPES = {
    status.HTTP_401_UNAUTHORIZED: "not_authenticated",
    status.HTTP_403_FORBIDDEN: "permission_denied",
    status.HTTP_404_NOT_FOUND: "object_not_found",
    status.HTTP_429_TOO_MANY_REQUESTS: "rate_limited",
}

# Pydantic's own words for these are about Python, not about the request.
PLAIN_MESSAGES = {
    "extra_forbidden": "This field is not known.",
    "missing": "This field is required.",
    "model_type": "Send a JSON object.",
    "model_attributes_type": "Send a JSON object.",
}


def exception_handler(exc, context):
    if isinstance(exc, ValidationError):
        errors = [pydantic_error(error) for error in exc.errors(include_url=False)]
        return error_response(errors, status.HTTP_400_BAD_REQUEST)

    if isinstance(exc, Http404):
        exc = exceptions.NotFound()
    elif isinstance(exc, DjangoPermissionDenied):
        exc = exceptions.PermissionDenied()
    if not isinstance(exc, exceptions.APIException):
        return None  # A bug. Django logs it, rolls back and calls `server_error`.

    error = {
        "type": getattr(exc, "type", None)
        or TYPES.get(exc.status_code, "validation_error"),
        "msg": plain_message(exc),
    }
    if getattr(exc, "loc", None):
        error["loc"] = exc.loc
    headers = {}
    if getattr(exc, "auth_header", None):
        headers["WWW-Authenticate"] = exc.auth_header
    if getattr(exc, "wait", None):
        headers["Retry-After"] = str(int(exc.wait) + 1)
    return error_response([error], exc.status_code, headers)


def error_response(errors, status_code, headers=None):
    # Returning a response ends the exception, so the request's transaction would commit.
    # Care leaves this out for its own errors.
    set_rollback()
    return Response({"errors": errors}, status=status_code, headers=headers)


def pydantic_error(error):
    msg = PLAIN_MESSAGES.get(error["type"])
    if error["type"] == "value_error":
        msg = str(error["ctx"]["error"])
    result = {"type": "validation_error", "msg": msg or error["msg"]}
    if error["loc"]:
        result["loc"] = list(error["loc"])
    return result


def plain_message(exc):
    detail = exc.detail
    if isinstance(detail, dict):  # simplejwt adds codes and token classes
        detail = detail.get("detail", exc.default_detail)
    if isinstance(detail, list):
        detail = " ".join(str(item) for item in detail)
    return str(detail)


def _json_error(status_code, error_type, msg):
    return JsonResponse(
        {"errors": [{"type": error_type, "msg": msg}]}, status=status_code
    )


def bad_request(request, exception=None):
    return _json_error(400, "validation_error", "This request is not valid.")


def permission_denied(request, exception=None):
    return _json_error(403, "permission_denied", "This is not allowed.")


def page_not_found(request, exception=None):
    return _json_error(404, "object_not_found", "There is nothing at this address.")


def server_error(request):
    return _json_error(500, "server_error", "Something went wrong on the server.")
