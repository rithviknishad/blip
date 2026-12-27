"""gunicorn reads this file from the working directory. WEB_CONCURRENCY sets the workers."""

import threading

bind = "0.0.0.0:8000"
worker_class = "gthread"  # spoken replies stream, and must not block other requests
threads = 8
worker_tmp_dir = "/dev/shm"  # noqa: S108
accesslog = "-"
# %(U)s is the path without its query string, which can hold a position.
access_log_format = "%(m)s %(U)s %(s)s %(M)sms"


def post_worker_init(worker):
    """
    The library of the text provider takes one or two seconds to load. It is loaded now,
    beside the first requests, so that my first question does not wait for it.
    """
    from blip.ai.providers import text_providers

    threading.Thread(target=text_providers.preload, daemon=True).start()
