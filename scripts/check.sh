#!/usr/bin/env bash
# The backend checks, in one place: CI and `make check` both run this, so they cannot drift.
# PY picks the interpreter (CI: python on PATH; make: .venv/bin/python). Needs no key and no network.
set -euo pipefail
cd "$(dirname "$0")/.."
PY="${PY:-python}"

"$PY" -m ruff check .

# pure-logic tests only; the model-backed ones (~1.2GB) run in the CI job `retrieval`
"$PY" -m pytest -q \
  tests/test_rrf.py tests/test_chunker.py tests/test_citation_mapper.py \
  tests/test_parser.py tests/test_extraction.py tests/test_extraction_schemas.py \
  tests/test_extraction_eval.py tests/test_review.py tests/test_validate_gold.py \
  tests/test_refusal_eval.py tests/test_eval_runner.py tests/test_llm_client.py \
  tests/test_rule_inventory.py tests/test_retrieval_filters.py tests/test_ablation.py tests/test_eligibility_*.py \
  tests/test_agent.py tests/test_agent_eval.py tests/test_answer_usefulness.py tests/test_retrieval_funnel.py \
  tests/test_bm25_tokenize.py tests/test_cap_per_doc.py tests/test_llm_refusal_eval.py tests/test_publish_rule.py \
  tests/test_prod_*.py tests/test_coverage.py tests/test_conversation.py tests/test_verdict_guard.py tests/test_model_load.py \
  tests/test_parse_eval.py tests/test_compare_models.py tests/test_api_programmes.py tests/test_api_next_steps.py tests/test_openapi.py \
  tests/test_api_contract.py tests/test_chat_transcripts.py tests/test_ui_results.py tests/test_ui_demo.py \
  tests/test_ui_answers.py tests/test_ui_home.py tests/test_ui_hosts.py tests/test_ui_sources.py tests/test_ui_countries.py tests/test_ui_rule_facts.py tests/test_ui_privacy.py \
  tests/test_crawler.py tests/test_cleaner.py tests/test_registry.py tests/test_blind_test.py tests/test_fingerprint.py \
  tests/test_mcp_server.py tests/test_citation_support.py

"$PY" scripts/validate_rule_inventory.py
"$PY" scripts/check_eligibility.py --validate
# the committed eval numbers must stay inside evaluation/gate_floors.json
"$PY" scripts/check_gate.py
