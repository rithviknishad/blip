"""
Sends what is due. `manage.py send_alerts` runs it beside the API.

An alert goes out at most once: it is marked as sent before anything leaves, so a program
that is stopped in between loses it and never repeats it.

No line of the log holds a title, the time of an alert, or the address of a device.
"""

import logging
from collections import Counter
from datetime import timedelta

from django.db import transaction
from django.utils import timezone

from blip.alerts import push
from blip.alerts.models import Alert, PushKey, Subscription
from blip.alerts.push import Outcome

logger = logging.getLogger(__name__)

# Until the next try, after a push service could not take one.
PAUSE = timedelta(seconds=20)


class Sender:
    def __init__(self):
        self.key = PushKey.current()
        # (when, alert, subscription) of those that surely did not arrive. They are only
        # here, so a restart forgets them.
        self.again = []

    def step(self):
        outcomes = Counter(
            self.deliver(alert, subscription)
            for alert in take_due()
            for subscription in devices_of(alert)
        )
        now = timezone.now()
        ready = [row for row in self.again if row[0] <= now]
        self.again = [row for row in self.again if row[0] > now]
        outcomes.update(self.try_again(alert, device) for _, alert, device in ready)
        if outcomes:
            words = ", ".join(f"{count} {name}" for name, count in outcomes.items())
            logger.info("Alerts to devices: %s", words)

    def deliver(self, alert, subscription):
        now = timezone.now()
        seconds = int((alert.last_moment() - now).total_seconds())
        if seconds <= 0:
            return "too late"
        outcome = push.send(subscription, alert.message(), self.key, seconds)
        if outcome == Outcome.gone:
            Subscription.objects.filter(pk=subscription.pk).delete()
        if outcome == Outcome.not_yet:
            self.again.append((now + PAUSE, alert.pk, subscription.pk))
        return outcome

    def try_again(self, alert_id, subscription_id):
        """The same as before, if everything is still as it was."""
        alert = Alert.objects.select_related("mission__chapter", "owner").filter(
            pk=alert_id
        )
        subscription = Subscription.objects.signed_in().filter(pk=subscription_id)
        alert, subscription = alert.first(), subscription.first()
        if alert is None or subscription is None or alert.is_stale():
            return "dropped"
        return self.deliver(alert, subscription)


def devices_of(alert):
    if alert.subscription:
        return [alert.subscription]
    return list(alert.owner.alert_subscriptions.signed_in())


@transaction.atomic
def take_due():
    """
    What is due and still true, marked as sent. The rest of what is due is removed. Two of
    these programs at once never take the same one.
    """
    now = timezone.now()
    due = (
        Alert.objects.select_for_update(skip_locked=True, of=("self",))
        .filter(sent_at=None, at__lte=now)
        .select_related("mission__chapter", "owner", "subscription")
        .order_by("at", "pk")
    )
    taken = []
    for alert in due:
        if now >= alert.last_moment() or alert.is_stale():
            alert.delete()
            continue
        alert.sent_at = now
        alert.save(update_fields=["sent_at"])
        taken.append(alert)
    return taken
