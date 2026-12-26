"""
Answers in the order they were given, and remembers what it was asked. Only tests use
it, so it is not registered.
"""

from decimal import Decimal

from blip.ai.providers.base import TextProvider, TextResult
from blip.utils.providers import Usage


class ScriptedTextProvider(TextProvider):
    def __init__(self, answers, *, cost=Decimal(0)):
        self.answers = list(answers)
        self.cost = cost
        self.calls = []

    def complete(self, system, messages, schema, *, think):
        self.calls.append(
            {"system": system, "messages": list(messages), "think": think}
        )
        if not self.answers:
            msg = "The test asked for more answers than it gave."
            raise AssertionError(msg)
        usage = Usage(
            provider="scripted",
            model="scripted",
            input_units=10,
            output_units=5,
            cost=self.cost,
        )
        answer = self.answers.pop(0)
        if isinstance(answer, BaseException):
            raise answer
        return TextResult(data=answer, usage=usage)
