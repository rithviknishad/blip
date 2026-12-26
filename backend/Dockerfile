# The API for production. Starting it does not migrate. Do that first, as its own step:
#   python manage.py migrate --noinput
FROM python:3.13-slim-bookworm AS base
WORKDIR /app
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    DJANGO_SETTINGS_MODULE=config.settings.production \
    PATH=/app/.venv/bin:$PATH

FROM base AS builder
RUN pip install --no-cache-dir uv==0.12.5
COPY pyproject.toml uv.lock ./
RUN uv sync --locked --no-dev --no-cache --no-python-downloads

# Cuts the map, see `manage.py cut_areas`. v1.31.2, for amd64 and arm64.
FROM protomaps/go-pmtiles@sha256:06574f01f55a78f78f887bc7ebf729a5c093c0d6e17d9876300cfcb0758b59d3 AS pmtiles

FROM base AS runtime
RUN useradd --system --no-create-home blip
COPY --from=builder /app/.venv .venv
COPY --from=pmtiles /go-pmtiles /usr/local/bin/pmtiles
COPY . .
# Collecting files needs settings, but none of their values.
RUN DJANGO_SECRET_KEY=build DJANGO_ALLOWED_HOSTS=build DATABASE_URL=postgres:///build \
    REDIS_URL=redis://build python manage.py collectstatic --noinput
USER blip
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD ["python", "-c", "import urllib.request as r; r.urlopen('http://127.0.0.1:8000/health/', timeout=4)"]
CMD ["gunicorn", "config.wsgi"]
