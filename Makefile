# Local-first targets: none of these need Docker. `up` is for the later
# containerization phase.

.DEFAULT_GOAL := install
VENV := .venv
ifeq ($(OS),Windows_NT)
PY ?= $(VENV)/Scripts/python.exe
else
PY ?= $(VENV)/bin/python
endif

venv:
	uv venv $(VENV) --python 3.12

$(PY):
	$(MAKE) venv

install: $(PY)
	uv pip sync --python $(PY) --torch-backend cpu requirements.lock
	uv pip install --python $(PY) --no-deps -e .

install-mcp:  # adds the MCP SDK; `make install` removes it again
	uv pip install --python $(PY) -r requirements-mcp.lock

crawl:
	$(PY) scripts/crawl.py $(ARGS)

ingest:
	$(PY) scripts/ingest.py

index:
	$(PY) scripts/build_indexes.py

extract:
	$(PY) scripts/extract.py $(ARGS)

review:
	$(PY) -m uvicorn extraction.review:app --port 8001

eval:
	$(PY) scripts/validate_gold.py
	$(PY) scripts/run_eval.py --apply-threshold

eligibility:
	$(PY) scripts/check_eligibility.py $(ARGS)

parse-profile:
	$(PY) scripts/parse_profile.py $(ARGS)

compare-agent:
	$(PY) scripts/compare_agent.py $(ARGS)

eval-llm-refusal:
	$(PY) scripts/llm_refusal.py $(ARGS)

eval-parse:
	$(PY) scripts/parse_eval.py $(ARGS)

ablation:
	$(PY) scripts/run_ablation.py

funnel:  # where retrieval loses the reviewed facts; local, no key
	$(PY) scripts/retrieval_funnel.py $(ARGS)

usefulness:  # quoted answers against the reviewed facts; local, no key
	$(PY) scripts/answer_usefulness.py

# every free score on the code of today, about an hour on a laptop CPU; then refresh the lock in
# data/eligibility/coverage_inventory.json. A change to search, answers or scoring code needs this before CI passes
scores:
	$(MAKE) ingest index
	$(MAKE) eval
	$(MAKE) ablation
	$(MAKE) funnel
	$(MAKE) usefulness
	$(MAKE) gate ARGS=--readme

check:  # what CI runs for the backend: ruff, tests, rule inventory, eligibility validate, gate
	PY=$(PY) bash scripts/check.sh

eval-eligibility:
	$(PY) scripts/eval_eligibility.py $(ARGS)

validate-rule-inventory:
	$(PY) scripts/validate_rule_inventory.py $(ARGS)

openapi:
	$(PY) scripts/export_openapi.py

transcripts:
	$(PY) scripts/record_chat_transcripts.py

# every generated file the UI reads; each has a freshness test in CI
ui-contract: openapi transcripts
	$(PY) scripts/export_ui_results.py
	$(PY) scripts/export_ui_demo.py
	$(PY) scripts/export_ui_answers.py
	$(PY) scripts/export_ui_home.py
	$(PY) scripts/export_ui_hosts.py
	$(PY) scripts/export_ui_sources.py
	$(PY) scripts/export_ui_countries.py
	$(PY) scripts/export_ui_rule_facts.py
	$(PY) scripts/export_ui_privacy.py
	cd frontend && npm run api-types

gate:
	$(PY) scripts/check_gate.py $(ARGS)

test:
	$(PY) -m pytest -q

# your own machine: load the models at start, and let one person use the whole daily cap of model calls
run:
	WARM_UP_MODELS=1 LOCAL_LIMITS=1 $(PY) -m uvicorn api.main:app --host 127.0.0.1 --port 8000 --no-server-header

# needs `make ingest index` first; runs the image with no key (no model calls, no cost) and smoke-tests it over HTTP
docker-smoke:
	docker build -f docker/api.Dockerfile -t germany-masters-api .
	-docker rm -f germany-masters-smoke >/dev/null 2>&1
	docker run -d --name germany-masters-smoke --memory 4g -p 127.0.0.1:8010:8000 germany-masters-api >/dev/null
	$(PY) scripts/smoke_http.py http://127.0.0.1:8010 --wait 180 --feedback; code=$$?; \
	  [ $$code = 0 ] || docker logs --tail 40 germany-masters-smoke; \
	  docker rm -f germany-masters-smoke >/dev/null; exit $$code
.PHONY: docker-smoke

fmt:
	$(PY) -m ruff format .

up:
	docker compose up --build

.PHONY: venv install crawl ingest index extract review eval ablation funnel usefulness scores compare-agent eval-llm-refusal eval-parse eval-eligibility eligibility parse-profile validate-rule-inventory openapi transcripts ui-contract gate check test run fmt up
