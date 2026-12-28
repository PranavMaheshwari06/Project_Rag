# Blind test set

`blind_qa.jsonl` holds 60 questions typed by the maintainer, published before the system was ever run on them. It is
separate from the development set below: no setting, prompt or rule may be tuned on it. `scripts/blind_test.py` runs
it once, after the last change to search, prompts and model. The reviewed answers are added before that run. Pages
added to the corpus because of these questions are named in the result, and those questions are also counted
separately.

# Gold QA set

`gold_qa.jsonl` is the gold set used by `make eval`: 122 items,
one JSON object per line. `tests/fixtures/gold_qa.jsonl` is a separate, small
fixture for the test corpus only; the tests never read this file.

## Format

| field | required | default | meaning |
|---|---|---|---|
| `qid` | yes | | stable, unique id |
| `question` | yes | | the query as a student would type it, not copied from the page |
| `relevant_doc_ids` | yes | | registry doc ids that answer it; `[]` for refusal and coverage items. Relevance is judged at doc level so labels survive re-chunking |
| `relevant_sections` | no | `[]` | lowercase substrings that must appear in a chunk's `section_path`, to narrow relevance inside a doc |
| `answer_hint` | no | `""` | what a correct answer should say; for review, not used by the retrieval metrics |
| `kind` | no | `requirement` | one of the kinds below |
| `university` | no | `null` | university name as in the registry (e.g. `TUM`), for per-university splits |
| `programme` | no | `null` | programme name as in the registry (e.g. `M.Sc. Informatics`), for per-programme splits |
| `author` | no | `model` | who drafted the question; see Labels |
| `reviewed_by` | no | `model` | who last checked the label: `model` or `human` |
| `expect_refusal` | no | `false` | `true` when the system should decline (refusal and coverage items) |
| `evidence` | no | `[]` | `[{"doc_id", "quote"}]`: verbatim support for the hint; each quote must appear in its doc (whitespace-normalised) |

The defaults live in `GoldItem` in `evaluation/retrieval_eval.py`, so an older
file with only the first five fields still loads.

## Kinds

| kind | count | what it tests |
|---|---|---|
| `requirement` | 45 | a programme requirement stated on one page (grade, credits, tests, deadlines, fees, documents) |
| `country_rules` | 24 | national rules: APS, uni-assist, visa, blocked account, insurance, residence and work permits |
| `confusable` | 11 | two sibling programmes whose pages read alike; retrieval must find the right one |
| `multi_hop` | 28 | the answer needs two (or three) docs |
| `refusal` | 9 | the corpus does not answer it; the system should decline |
| `coverage` | 5 | an uncovered university or another country; the system should say it is not covered |

## Labels

- The questions were drafted with model assistance from the official pages and
  reviewed by the maintainer. This is a **development set**: retrieval settings
  were chosen on it, so its scores are not a held-out test.
- `expect_refusal: true` marks the 14 refusal and coverage items. They have
  `relevant_doc_ids: []`, so the retrieval metrics (Recall@k, MRR, nDCG) skip
  them; they are used to calibrate the refusal threshold.
- To add or change an item: check that the listed docs really answer it, that no
  other doc answers it too, that the hint is supported and that the question does
  not copy the page's wording.

## Validator

```bash
.venv/bin/python scripts/validate_gold.py [file]   # default: this file
```

`make eval` runs it first. It exits 1 on:

- a duplicate `qid`;
- an unknown `kind`;
- `author` or `reviewed_by` not `model` or `human`;
- a doc id not in `sources/registry.yaml`, or with no chunks (run `make ingest`);
- a `relevant_sections` substring that matches no `section_path` of its docs;
- a number in `answer_hint` that is not in the doc text;
- a refusal or coverage item with doc ids, or any other item without them.

## Phase 4 run

`make eval` uses the extractive answer path even if an API key is configured.
It warms the models, reports the four retrieval modes overall and by kind,
and sweeps cached top reranker scores over all items (122 since 2026-11-12). The selected
threshold maximizes refusal recall while falsely refusing at most 5% of the
answerable questions (108); ties prefer fewer false refusals, then a lower threshold.

The command persists a feasible selected threshold in `config/settings.yaml`.
`scripts/run_eval.py` without `--apply-threshold` generates results without
editing that configuration. Per-item scores, threshold candidates and actual
answer refusals are saved to `evaluation/results/refusal_calibration.json`.
These are calibration-set results, not held-out estimates. Latencies measure
actual searches after model warmup; the threshold sweep reuses scores.
The published CPU run used `OMP_NUM_THREADS=2` and `MKL_NUM_THREADS=2` with
`HF_HUB_OFFLINE=1 TRANSFORMERS_OFFLINE=1 make eval`. Latencies depend on the host.
