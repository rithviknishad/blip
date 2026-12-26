"""What the AI costs, by month, in each user's own timezone."""

from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

from django.conf import settings
from django.db.models import Sum
from django.utils import timezone

from blip.ai.models import AIUsage
from blip.utils.exceptions import SpendingLimitError


def monthly_limit():
    return Decimal(str(settings.BLIP_MONTHLY_LIMIT))


def spent_this_month(user) -> Decimal:
    local_now = timezone.now().astimezone(ZoneInfo(user.timezone))
    month_start = datetime(local_now.year, local_now.month, 1, tzinfo=local_now.tzinfo)
    total = AIUsage.objects.filter(owner=user, started_at__gte=month_start).aggregate(
        total=Sum("estimated_cost")
    )["total"]
    return total or Decimal(0)


def at_limit(user) -> bool:
    return spent_this_month(user) >= monthly_limit()


def check_limit(user):
    if at_limit(user):
        raise SpendingLimitError


def record_usage(user, kind, usage, started_at):
    """Saved for every call, including one whose answer is refused."""
    AIUsage.objects.create(
        owner=user,
        kind=kind,
        started_at=started_at,
        seconds=(timezone.now() - started_at).total_seconds(),
        input_units=usage.input_units,
        output_units=usage.output_units,
        provider=usage.provider,
        model=usage.model,
        estimated_cost=usage.cost,
    )
