from django.urls import include, path
from rest_framework.routers import SimpleRouter

from blip.ai.views import AIBriefView, AICommandView, AIStatusView, AISuggestView
from blip.alerts.views import AlertPlanView, AlertSettingsView, SubscriptionViewSet
from blip.area.views import AreaViewSet
from blip.place_search.views import PlaceSearchView
from blip.users.views import AccessTokenViewSet, CurrentUserView
from blip.voice.views import VoiceSessionView, VoiceSpeakView
from blip.world.api.viewsets.chapter import ChapterViewSet
from blip.world.api.viewsets.event import EventViewSet
from blip.world.api.viewsets.mission import MissionViewSet
from blip.world.api.viewsets.place import PlaceViewSet

router = SimpleRouter(use_regex_path=False)
router.register("place", PlaceViewSet, basename="place")
router.register("mission", MissionViewSet, basename="mission")
router.register("chapter", ChapterViewSet, basename="chapter")
router.register("event", EventViewSet, basename="event")
router.register("user/token", AccessTokenViewSet, basename="user_token")
router.register("area", AreaViewSet, basename="area")
router.register(
    "alert/subscription", SubscriptionViewSet, basename="alert_subscription"
)

urlpatterns = [
    path("user/me/", CurrentUserView.as_view(), name="user-me"),
    path(
        "place/search_external/",
        PlaceSearchView.as_view(),
        name="place-search-external",
    ),
    path("ai/command/", AICommandView.as_view(), name="ai-command"),
    path("ai/brief/", AIBriefView.as_view(), name="ai-brief"),
    path("ai/suggest/", AISuggestView.as_view(), name="ai-suggest"),
    path("ai/status/", AIStatusView.as_view(), name="ai-status"),
    path("voice/session/", VoiceSessionView.as_view(), name="voice-session"),
    path("voice/speak/", VoiceSpeakView.as_view(), name="voice-speak"),
    path("alert/settings/", AlertSettingsView.as_view(), name="alert-settings"),
    path("alert/plan/", AlertPlanView.as_view(), name="alert-plan"),
    path("", include(router.urls)),
]
