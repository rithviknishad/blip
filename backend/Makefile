# Works on a fresh clone with only Docker and uv installed.
# There is no `types` target: mypy would need django-stubs and djangorestframework-stubs,
# and Pydantic already checks everything that enters or leaves the API.
.PHONY: help owner sample lint format test migrations-check contracts contracts-check check run

# Starts this worktree's own Postgres and Redis, and points the command at them. It never
# uses a DATABASE_URL that is already set, which could belong to another project.
SERVICES = $(if $(READY),,env=$$(../scripts/dev-env.sh) && eval "$$env" &&)
PYTHON = uv run --locked python
RUFF = uv run --locked ruff
PORT ?= 8000

help:
	@echo "check             everything below that checks, in parallel"
	@echo "lint              Ruff rules and formatting (format fixes them)"
	@echo "test              all tests, or one area: make test path=blip.world"
	@echo "migrations-check  models and migrations agree"
	@echo "contracts         write docs/contracts/openapi.json and examples/"
	@echo "contracts-check   they are up to date"
	@echo "run               migrate and serve on PORT (8000)"
	@echo "owner name=...    make the one account; it asks for the password"
	@echo "sample name=...   put the sample world into that account, while it is empty"

lint:
	$(RUFF) check .
	$(RUFF) format --check .

format:
	$(RUFF) check --fix .
	$(RUFF) format .

test:
	$(SERVICES) $(PYTHON) manage.py test $(path) --parallel --shuffle --noinput

migrations-check:
	$(SERVICES) $(PYTHON) manage.py makemigrations --check --dry-run

contracts:
	$(PYTHON) manage.py export_openapi
	$(PYTHON) manage.py export_examples

contracts-check:
	$(PYTHON) manage.py export_openapi --check
	$(PYTHON) manage.py export_examples --check

check:
	uv sync --locked
	$(SERVICES) $(MAKE) -j4 READY=1 lint migrations-check contracts-check test

run:
	$(SERVICES) export DJANGO_READ_DOT_ENV_FILE=1 && \
		$(PYTHON) manage.py migrate && $(PYTHON) manage.py runserver $(PORT)

owner:
	@test -n "$(name)" || { echo "Usage: make -C backend owner name=<username>"; exit 2; }
	$(SERVICES) $(PYTHON) manage.py migrate --verbosity 0 && $(PYTHON) manage.py create_owner $(name)

sample:
	@test -n "$(name)" || { echo "Usage: make -C backend sample name=<username>"; exit 2; }
	$(SERVICES) $(PYTHON) manage.py load_sample_world $(name) --starts $$(date +%Y-%m-%d)
