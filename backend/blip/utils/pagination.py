from rest_framework.pagination import LimitOffsetPagination
from rest_framework.response import Response


class BlipLimitOffsetPagination(LimitOffsetPagination):
    default_limit = 100
    max_limit = 500

    def get_paginated_response(self, data):
        return Response({"count": self.count, "results": data})
