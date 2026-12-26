from blip.ai.providers.base import TextProvider
from blip.utils.providers import ProviderRegistry

text_providers = ProviderRegistry(
    "BLIP_TEXT_PROVIDER",
    {
        "fake": "blip.ai.providers.fake.FakeTextProvider",
        "claude": "blip.ai.providers.claude.ClaudeTextProvider",
    },
)


def get_text_provider() -> TextProvider:
    return text_providers.get()
