from datetime import timedelta

from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.views import APIView

from blip.alerts import push
from blip.alerts.models import Alert, AlertSettings, PushKey, Subscription
from blip.alerts.spec import (
    MAX_ALERTS,
    AlertSettingsReadSpec,
    AlertSettingsUpdateSpec,
    AlertSpec,
    AlertTestSpec,
    Plan,
    SubscriptionCreateSpec,
    SubscriptionReadSpec,
)
from blip.users.models import User
from blip.utils.openapi import WithoutTitles
from blip.world.api.viewsets.base import BaseViewSet
from blip.world.models import Mission
from config.authentication import BlipJWTAuthentication

# Sent alerts are kept this long, so that a new plan can't send one again.
KEEP_SENT = timedelta(days=2)


def settings_response(user):
    settings = AlertSettings.of(user)
    spec = AlertSettingsReadSpec(
        minutes_before=settings.minutes_before,
        quiet_from=settings.quiet_from,
        quiet_to=settings.quiet_to,
        devices=user.alert_subscriptions.signed_in().count(),
        public_key=push.public_key(PushKey.current()),
    )
    return Response(spec.model_dump(mode="json"))


class AlertSettingsView(APIView):
    """Not a command: it changes no place or mission, so it writes no event."""

    @extend_schema(responses=AlertSettingsReadSpec)
    def get(self, request):
        """What a plan has to follow, and what a browser needs to subscribe."""
        return settings_response(request.user)

    @extend_schema(request=AlertSettingsUpdateSpec, responses=AlertSettingsReadSpec)
    def patch(self, request):
        spec = AlertSettingsUpdateSpec.model_validate(request.data)
        spec.de_serialize(AlertSettings.of(request.user)).save()
        return settings_response(request.user)


class AlertPlanView(APIView):
    """
    The one route here that a key opens (`blip.security.agents`): whoever changes the day
    sends the plan again.
    """

    @extend_schema(
        request={
            "application/json": {
                "type": "array",
                "maxItems": MAX_ALERTS,
                "items": AlertSpec.model_json_schema(schema_generator=WithoutTitles),
            }
        },
        responses=AlertSettingsReadSpec,
    )
    def put(self, request):
        """
        Replace the plan: what to send in the next 7 days, at most 60. A mission that is
        not there any more is left out. The answer has the settings that a plan has to
        follow, so whoever made it with others sends it again.
        """
        specs = Plan.validate_python(request.data)
        user = request.user
        # Two plans at once wait for each other here.
        User.objects.select_for_update(no_key=True).get(pk=user.pk)
        missions = {
            mission.external_id: mission
            for mission in Mission.objects.filter(
                owner=user, external_id__in={spec.mission_id for spec in specs}
            )
        }
        replace_plan(
            user,
            [
                Alert(
                    owner=user,
                    mission=missions[spec.mission_id],
                    occurrence_date=spec.occurrence_date,
                    kind=spec.kind,
                    at=spec.at,
                    about=spec.about,
                )
                for spec in specs
                if spec.mission_id in missions
            ],
        )
        return settings_response(user)


def replace_plan(user, alerts):
    """Call it inside a transaction that holds the user's row."""
    now = timezone.now()
    new = {alert.key: alert for alert in alerts}
    rows = Alert.objects.filter(owner=user, subscription=None)
    rows.filter(sent_at__lt=now - KEEP_SENT).delete()
    # The program that sends them holds a row while it marks it as sent. So first the rows
    # that are not sent are taken, and only then it is clear which ones were.
    waiting = list(rows.filter(sent_at=None).select_for_update(of=("self",)))
    # One that is due goes out any second now, unless the new plan says it in another way.
    old = [row.pk for row in waiting if row.at > now or row.key in new]
    rows.filter(pk__in=old).delete()
    sent = {row.key for row in rows.exclude(sent_at=None)}
    Alert.objects.bulk_create(alert for key, alert in new.items() if key not in sent)


class SubscriptionViewSet(BaseViewSet):
    """
    The browsers that show alerts. Only a person who is signed in gets here: a key of an
    agent could make alerts go somewhere else.
    """

    authentication_classes = [BlipJWTAuthentication]
    database_model = Subscription
    pydantic_model = SubscriptionCreateSpec
    pydantic_read_model = SubscriptionReadSpec

    def get_queryset(self):
        return Subscription.objects.filter(owner=self.request.user)

    def create(self, request, *args, **kwargs):
        """
        Show alerts in this browser: send what `PushSubscription.toJSON()` gives. The app
        does it each time it opens, and gets the same row back.
        """
        spec = SubscriptionCreateSpec.model_validate(request.data)
        subscription, _ = Subscription.objects.update_or_create(
            endpoint=spec.endpoint,
            defaults={
                "owner": request.user,
                "token_version": request.user.token_version,
                **spec.keys.model_dump(),
            },
        )
        return Response(self.serialize_retrieve(subscription))

    def destroy(self, request, *args, **kwargs):
        """Show no more alerts there."""
        self.get_object().delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(request=AlertTestSpec, responses={204: None})
    @action(detail=True, methods=["post"])
    def test(self, request, *args, **kwargs):
        """
        Send an alert there now. It takes the way of every other alert, so it also shows
        that the program that sends them runs.
        """
        spec = AlertTestSpec.model_validate(request.data)
        subscription = self.get_object()
        subscription.tests.all().delete()
        missions = Mission.objects.filter(owner=request.user)
        Alert.objects.create(
            owner=request.user,
            mission=missions.filter(external_id=spec.mission_id).first(),
            kind="test",
            at=timezone.now(),
            subscription=subscription,
        )
        return Response(status=status.HTTP_204_NO_CONTENT)
