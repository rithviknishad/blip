# One command for everything: `make check`. Needs Docker, uv and Node.
.PHONY: help check check-fast check-repo check-backend check-frontend check-e2e-real check-mcp contracts check-live eval-director eval-voice setup

help:
	@echo "check                   everything, as CI runs it"
	@echo "check-fast path=...     one area, such as backend/blip/world or frontend/src/engine"
	@echo "check-repo              rules a linter cannot see (scripts/check_repo.py)"
	@echo "check-e2e-real          the frontend's checks, then a browser against the real API"
	@echo "check-mcp               the MCP server, and one agent against the real API"
	@echo "contracts               rewrite the generated files in docs/contracts/"
	@echo "check-live              the exit test with the real AI (costs about one cent)"
	@echo "eval-director provider=... how often the director is right (fake, or claude: costs money)"
	@echo "eval-voice provider=...    how often a spoken request is right (fake, or live: costs money)"
	@echo "setup                   install what the checks need, including test browsers"

# The four parts do not depend on each other. --output-sync would hide progress, so the
# lines are mixed; the exit code is right.
check: setup
	@# Three of the parts need the services. Started by all at once, they get in each other's way.
	scripts/dev-env.sh >/dev/null
	$(MAKE) -j4 check-repo check-backend check-e2e-real check-mcp
	$(MAKE) eval-director provider=fake ONLY=new-stamps && python3 -I -m unittest discover -s evals/director -p test_grade.py
	$(MAKE) eval-voice provider=fake ONLY=mix-ferry-done && python3 -I -m unittest discover -s evals/voice -p test_voice.py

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

# It uses the engine and the commands of the app, so a change there is checked here too.
check-mcp: mcp/node_modules/.blip-installed
	npm --prefix mcp run check
	mcp/scripts/check-real.sh

# The exit test of Phase 1 with the real AI. About one cent, so it is not in check.
# The key comes from .env in the root, which the backend reads by itself.
check-live:
	cd frontend && npm run build && npm run build:mock
	scripts/check-e2e-real.sh live

check-fast:
	@test -n "$(path)" || { echo "Usage: make check-fast path=backend/blip/world"; exit 2; }
	scripts/check-fast.sh "$(path)"

contracts:
	$(MAKE) -C backend contracts
	npm --prefix frontend run contracts

# Costs money with provider=claude, so it is not in check. ONLY=id,id runs some cases.
# Needs the key in the environment of the backend. The key is never read or printed here.
eval-director:
	@test -n "$(provider)" || { echo "Usage: make eval-director provider=fake|claude [ONLY=id,id] [ARGS=...]"; exit 2; }
	env=$$(scripts/dev-env.sh) && eval "$$env" && \
		cd frontend && npx tsx ../evals/director/snapshots.ts && \
		cd ../backend && uv run --locked python ../evals/director/run.py --provider $(provider) \
		$(if $(ONLY),--only $(ONLY),) $(ARGS)

# Costs money with provider=live: about 15 cents for the recordings, once, and then 8 cents
# for a run. set=clean|street, or set=own RECORDINGS=<folder outside of the repo>.
# Needs both keys in the environment. They are never read or printed here.
eval-voice:
	@test -n "$(provider)" || { echo "Usage: make eval-voice provider=fake|live [set=clean|street|own] [RECORDINGS=folder] [ONLY=id,id] [ARGS=...]"; exit 2; }
	env=$$(scripts/dev-env.sh) && eval "$$env" && \
		cd frontend && npx tsx ../evals/voice/snapshots.ts && cd ../backend && \
		python="uv run --locked $(if $(filter live,$(provider)),--with websockets==17.4) python" && \
		$(if $(filter own,$(set)),,$$python ../evals/voice/record.py --provider $(provider) $(if $(ONLY),--only $(ONLY)) &&) \
		$$python ../evals/voice/run.py --provider $(provider) --set $(or $(set),clean) \
		$(if $(RECORDINGS),--recordings "$(RECORDINGS)") $(if $(ONLY),--only $(ONLY)) $(ARGS)

# Skipped when a lockfile has not changed since the last install.
setup: frontend/node_modules/.blip-installed mcp/node_modules/.blip-installed

frontend/node_modules/.blip-installed: frontend/package-lock.json
	npm --prefix frontend ci --no-audit --no-fund
	cd frontend && npx playwright install chromium webkit
	touch $@

mcp/node_modules/.blip-installed: mcp/package-lock.json
	npm --prefix mcp ci --no-audit --no-fund
	touch $@
