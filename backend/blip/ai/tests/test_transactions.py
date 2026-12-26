"""
Through the URL, with real transactions. A request that ends in an error rolls back
its transaction, so a paid call must be saved before the error is raised.
"""

from decimal import Decimal
from unittest.mock import patch

from django.test import TransactionTestCase
from django.urls import reverse
from rest_framework.test import APIClient

from blip.ai.models import AIUsage
from blip.ai.providers.scripted import ScriptedTextProvider
from blip.ai.tests.fixtures import answer, command, snapshot
from blip.users.models import User
from blip.utils.exceptions import ProviderUnavailableError


class PaidCallsSurviveErrorsTest(TransactionTestCase):
    def setUp(self):
        self.user = User.objects.create(
            username="owner", timezone="UTC", is_active=True
        )
        self.client = APIClient()
        self.client.force_authenticate(self.user)

    def post(self, provider):
        body = {"text": "Complete the ferry", "snapshot": snapshot(), "source": "text"}
        with patch("blip.ai.service.get_text_provider", return_value=provider):
            return self.client.post(reverse("ai-command"), body, format="json")

    def refused(self):
        return answer(
            [command("complete", mission_id="20000000-0000-4000-8000-0000000000ff")]
        )

    def test_two_refusals_give_503_and_keep_both_rows(self):
        response = self.post(ScriptedTextProvider([self.refused(), self.refused()]))
        self.assertEqual(response.status_code, 503, response.data)
        self.assertEqual(AIUsage.objects.filter(owner=self.user).count(), 2)

    def test_a_refusal_then_a_failing_provider_keeps_one_row(self):
        provider = ScriptedTextProvider(
            [self.refused(), ProviderUnavailableError()], cost=Decimal("0.01")
        )
        response = self.post(provider)
        self.assertEqual(response.status_code, 503, response.data)
        self.assertEqual(AIUsage.objects.filter(owner=self.user).count(), 1)
