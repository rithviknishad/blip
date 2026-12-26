from .base import *  # noqa: F403

SECRET_KEY = "test-only-not-a-secret-test-only-not-a-secret"
ALLOWED_HOSTS = ["testserver"]
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]
# In memory, so that parallel test processes do not share a rate limit.
CACHES = {"default": {"BACKEND": "django.core.cache.backends.locmem.LocMemCache"}}
CORS_ALLOWED_ORIGINS = ["https://web.example"]
# Fixed, so that a developer's own environment cannot change a test result.
BLIP_DEFAULT_TIMEZONE = "UTC"
BLIP_TEXT_PROVIDER = BLIP_STT_PROVIDER = BLIP_TTS_PROVIDER = "fake"
BLIP_SEARCH_PROVIDER = "fake"
BLIP_TEXT_MODEL = BLIP_VOICE = ""
BLIP_SPEECH_LANGUAGES = ["en", "ml"]
BLIP_MONTHLY_LIMIT = 10.0
# Quiet: many tests ask for an error. A real bug still raises in the test client.
LOGGING["loggers"]["django"]["level"] = "CRITICAL"  # noqa: F405
