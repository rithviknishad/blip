from .base import *  # noqa: F403
from .base import BASE_DIR, MIDDLEWARE, env

# These have no fallback. The process refuses to start without them.
SECRET_KEY = env("DJANGO_SECRET_KEY")
ALLOWED_HOSTS = env.list("DJANGO_ALLOWED_HOSTS")
env("DATABASE_URL")
env("REDIS_URL")

# Serves what `collectstatic` gathers while the image is built. WhiteNoise asks to come
# right after SecurityMiddleware.
STATIC_ROOT = str(BASE_DIR / "staticfiles")
MIDDLEWARE.insert(
    MIDDLEWARE.index("django.middleware.security.SecurityMiddleware") + 1,
    "whitenoise.middleware.WhiteNoiseMiddleware",
)
STORAGES = {
    "staticfiles": {
        "BACKEND": "whitenoise.storage.CompressedManifestStaticFilesStorage"
    }
}
