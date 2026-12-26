"""Settings for work on this machine. The key and hosts here are worthless elsewhere."""

from .base import *  # noqa: F403
from .base import CORS_ALLOWED_ORIGINS, env

DEBUG = True
SECRET_KEY = env(
    "DJANGO_SECRET_KEY", default="local-only-not-a-secret-local-only-not-a-secret"
)
ALLOWED_HOSTS = ["*"]
# Dev servers of parallel worktrees each take their own port.
CORS_ALLOWED_ORIGIN_REGEXES = (
    [] if CORS_ALLOWED_ORIGINS else [r"^http://(localhost|127\.0\.0\.1):\d+$"]
)
