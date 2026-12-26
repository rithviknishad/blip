from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework.views import APIView

from blip.place_search.spec import PlaceSearchReadSpec
from blip.world.api.viewsets.base import StubMixin


class PlaceSearchView(StubMixin, APIView):
    @extend_schema(
        parameters=[
            OpenApiParameter("q", str, required=True),
            OpenApiParameter(
                "near",
                str,
                description="Centre of the map as `latitude,longitude`, one decimal each",
            ),
        ],
        responses=PlaceSearchReadSpec,
    )
    def get(self, request):
        """Search public places. Call it on submit, never on each key press."""
