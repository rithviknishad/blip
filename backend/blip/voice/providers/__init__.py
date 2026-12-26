from blip.utils.providers import ProviderRegistry
from blip.voice.providers.base import SpeechToTextProvider, TextToSpeechProvider

speech_to_text_providers = ProviderRegistry(
    "BLIP_STT_PROVIDER",
    {
        "fake": "blip.voice.providers.fake.FakeSpeechToTextProvider",
        "elevenlabs": "blip.voice.providers.elevenlabs.ElevenLabsSpeechToTextProvider",
    },
)
text_to_speech_providers = ProviderRegistry(
    "BLIP_TTS_PROVIDER",
    {
        "fake": "blip.voice.providers.fake.FakeTextToSpeechProvider",
        "elevenlabs": "blip.voice.providers.elevenlabs.ElevenLabsTextToSpeechProvider",
    },
)


def get_speech_to_text_provider() -> SpeechToTextProvider:
    return speech_to_text_providers.get()


def get_text_to_speech_provider() -> TextToSpeechProvider:
    return text_to_speech_providers.get()
