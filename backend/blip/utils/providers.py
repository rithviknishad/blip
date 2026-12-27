"""
What every AI provider shares. A vendor may be named only inside a `providers/` folder.
"""

from dataclasses import dataclass
from decimal import Decimal

from django.conf import settings
from django.core.exceptions import ImproperlyConfigured
from django.utils.module_loading import import_string


@dataclass(frozen=True, kw_only=True)
class Usage:
    """What one call used. Units are what the provider bills, such as tokens."""

    provider: str
    model: str
    input_units: int = 0
    output_units: int = 0
    seconds: float = 0
    cost: Decimal = Decimal(0)  # US dollars, worked out by the adapter


class ProviderRegistry:
    """Finds the class for the name in a setting, and imports only that one."""

    def __init__(self, setting, classes):
        self.setting = setting
        self.classes = classes

    def get(self):
        name = getattr(settings, self.setting)
        if name not in self.classes:
            choices = ", ".join(sorted(self.classes))
            msg = f"{self.setting} is {name!r}. Choose one of: {choices}"
            raise ImproperlyConfigured(msg)
        return import_string(self.classes[name])()

    def preload(self):
        """Imports the class before anybody asks for it. Does nothing when it is off."""
        if path := self.classes.get(getattr(settings, self.setting)):
            import_string(path)
