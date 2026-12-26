"""gunicorn reads this file from the working directory. WEB_CONCURRENCY sets the workers."""

bind = "0.0.0.0:8000"
worker_class = "gthread"  # spoken replies stream, and must not block other requests
threads = 8
worker_tmp_dir = "/dev/shm"  # noqa: S108
accesslog = "-"
# %(U)s is the path without its query string, which can hold a position.
access_log_format = "%(m)s %(U)s %(s)s %(M)sms"
