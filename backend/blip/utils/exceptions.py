"""The errors of the API contract. Raise these; the exception handler shapes them."""

from rest_framework import status
from rest_framework.exceptions import APIException


class BlipError(APIException):
    """`type` is what clients check. `loc` names the field, for field errors only."""

    type = "validation_error"

    def __init__(self, msg=None, loc=None):
        super().__init__(msg)
        self.loc = loc


class InvalidFieldError(BlipError):
    status_code = status.HTTP_400_BAD_REQUEST
    default_detail = "This value is not valid."


class CycleError(BlipError):
    status_code = status.HTTP_409_CONFLICT
    type = "cycle"
    default_detail = "These missions would wait for each other."


class AlreadyUndoneError(BlipError):
    status_code = status.HTTP_409_CONFLICT
    type = "already_undone"
    default_detail = "This was already undone."


class SpendingLimitError(BlipError):
    status_code = status.HTTP_429_TOO_MANY_REQUESTS
    type = "spending_limit"
    default_detail = "The monthly spending limit is reached."


class ProviderUnavailableError(BlipError):
    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    type = "provider_unavailable"
    default_detail = "This service is not available right now."


class NotImplementedYetError(BlipError):
    status_code = status.HTTP_501_NOT_IMPLEMENTED
    type = "not_implemented"
    default_detail = "This is not built yet."
