# One command for everything: `make check`. Needs Docker, uv and Node.
.PHONY: help check check-fast check-repo check-backend check-frontend check-e2e-real contracts setup

help:
	@echo "check                   everything, as CI runs it"
	@echo "check-fast path=...     one area, such as backend/blip/world or frontend/src/engine"
	@echo "check-repo              rules a linter cannot see (scripts/check_repo.py)"
	@echo "check-e2e-real          the frontend's checks, then a browser against the real API"
	@echo "contracts               rewrite the generated files in docs/contracts/"
	@echo "setup                   install what the checks need, including test browsers"

# The three parts do not depend on each other. --output-sync would hide progress, so the
# lines are mixed; the exit code is right.
check: setup
	$(MAKE) -j3 check-repo check-backend check-e2e-real

check-repo:
	python3 -I scripts/check_repo.py
	python3 -I scripts/check_packets.py

check-backend:
	$(MAKE) -C backend check

check-frontend:
	npm --prefix frontend run check

# The Place journey against the real API. Uses the build that check-frontend makes.
check-e2e-real: check-frontend
	scripts/check-e2e-real.sh

check-fast:
	@test -n "$(path)" || { echo "Usage: make check-fast path=backend/blip/world"; exit 2; }
	scripts/check-fast.sh "$(path)"

contracts:
	$(MAKE) -C backend contracts
	npm --prefix frontend run contracts

# Skipped when the lockfile has not changed since the last install.
setup: frontend/node_modules/.blip-installed

frontend/node_modules/.blip-installed: frontend/package-lock.json
	npm --prefix frontend ci --no-audit --no-fund
	cd frontend && npx playwright install chromium webkit
	touch $@
