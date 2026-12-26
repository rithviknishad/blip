"""Needs no key and no network. It hears exactly what was said."""

import math
from array import array
from decimal import Decimal

import providers


class Voice(providers.Voice):
    def hear(self, session, sound):
        return providers.Heard([(sound.said, 0.0)], len(sound.pcm) / providers.SECOND)

    def say(self, text, language, take):
        """A hum, not a voice, about as long as the first words would take."""
        length = min(len(text), 20) * providers.RATE // 20
        hum = array("h", (int(8000 * math.sin(i * 0.05 * (take + 1))) for i in range(length)))
        return hum.tobytes(), Decimal(0)
