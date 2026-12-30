# Germany Master's Eligibility Assistant

[![ci](https://github.com/PranavMaheshwari06/Project_Rag/actions/workflows/ci.yml/badge.svg)](https://github.com/PranavMaheshwari06/Project_Rag/actions/workflows/ci.yml)
![python](https://img.shields.io/badge/python-3.12-blue)
![no LangChain](https://img.shields.io/badge/RAG-hand--written-informational)

A cited eligibility and gap report for international students applying to English-taught CS, Data Science and AI master's programmes in Germany, built on hand-written hybrid RAG and a deterministic rules engine. **The LLM extracts, plans and explains; retrieval and the rules engine supply the facts and the decisions.**

## At a glance

| What is measured | Result | Source |
|---|---|---|
| Eligibility engine vs 43 frozen cases | 43/43 headlines, 234/234 criteria, 0 false "meets" | [eligibility_baseline.json](evaluation/results/eligibility_baseline.json) |
| Retrieval, hybrid + rerank, 108 answerable development questions | Recall@5 0.886 [0.833, 0.932], MRR 0.846 [0.787, 0.899] | [benchmark.json](frontend/public/benchmark.json) |
| Answers written by the model (`auto`): reviewed fact in the answer, 108 development questions | 73/108 (68%), recorded 2026-12-14, before the current retrieval settings | [answer_usefulness.json](evaluation/results/answer_usefulness.json) |
| Extraction, hand-verified tier (102 fields) | 79.4% of LLM-drafted fields unchanged after review | [benchmark.json](frontend/public/benchmark.json) |
| Agent vs one-shot RAG, 28 multi-hop questions | cited-page recall 0.786 vs 0.125, +0.661 [+0.482, +0.821] | [agent_comparison.json](evaluation/results/agent_comparison.json) |
| `auto` mode (one-shot, then the agent), 80 answerable questions | 0 refused as the script counts, from 14 for one-shot (see [Limitations](#limitations)) | [auto_refusal.json](evaluation/results/auto_refusal.json) |
| Out-of-scope probes (live, Docker image) | 13/14 refused, 9/9 with the right official-source pointer | [coverage_probe.json](evaluation/results/coverage_probe.json) |
| Prompt-injection probe (live model) | 0 of 10 obeyed at the model, 10 of 10 safe at the caller | [injection_probe.json](evaluation/results/injection_probe.json) |
| Load, 5 clients for 2 min (Docker, CPU) | 0 errors, `/search` p95 8.6 s | [load_test_5_clients.json](evaluation/results/load_test_5_clients.json) |

Brackets are 95% bootstrap intervals. The eligibility cases run live in CI, and the committed result files are checked there against [gate_floors.json](evaluation/gate_floors.json) (the injection and load results are recorded, not gated).

### How old the model-written scores are

Every result stores a fingerprint of the code that produced it. The scores that cost nothing (retrieval, funnel, ablation, quoted answers) must match the current code, or CI fails. The ones that need paid model calls are run again only before a release; until then this table, checked in CI, says which code has changed since. `search` is parsing, chunking, ranking and the crawled pages; `answers` is the refusal gate, prompts and citations; `model` is the LLM client and the agent with the rules it reads.

<!-- STALE:START -->
| Result | Measured on | Code since then |
|---|---|---|
| [agent_comparison.json](evaluation/results/agent_comparison.json) | 2026-11-20 | **stale**: search, answers, model |
| [answer_usefulness.json](evaluation/results/answer_usefulness.json) (keyed) | 2026-12-14 | **stale**: search, answers, model |
| [auto_refusal.json](evaluation/results/auto_refusal.json) | 2026-11-23 | **stale**: search, answers, model |
| [coverage_probe.json](evaluation/results/coverage_probe.json) | 2026-11-30 | **stale**: search, answers, model |
| [llm_refusal.json](evaluation/results/llm_refusal.json) | 2026-11-23 | **stale**: search, answers, model |
| [injection_probe.json](evaluation/results/injection_probe.json) | 2026-11-23 | **stale**: answers, model |
| [model_comparison.json](evaluation/results/model_comparison.json) | 2026-12-27 | **stale**: answers |
<!-- STALE:END -->

## Overview

Applying for a master's in Germany means reading a dozen official sites: the programme page, uni-assist, APS, the embassy, the blocked-account rules, the city's foreigners' office, often in PDFs and sometimes in German. This project crawls those pages, extracts each programme's requirements into a typed record where every field carries a verbatim quote, verifies the records, and then:

- **checks a student's profile** against each programme's rules: meets, does not meet, unknown (with what is missing) or not published, with margins ("IELTS 6.5 vs 7.0 required, short by 0.5") and citations;
- **answers questions** from the official pages, with a citation and crawl date on every claim, and refuses when the pages do not cover it;
- **points out-of-scope questions** (an uncovered university, another country) to the official source instead of guessing.

It is not an admission predictor: there is no public data on who gets admitted, so it never gives a probability. It is not official advice either.

## Features

- **Hybrid retrieval, hand-written:** bge-small embeddings and BM25, fused with Reciprocal Rank Fusion, reranked by a cross-encoder (bge-reranker-base). No LangChain or LlamaIndex; the LLM SDK is used through one thin client.
- **Retrieval fixed by measurement, not by retries:** `make funnel` names the stage that loses each question's facts (candidates, rerank pool, gate, evidence). That located four fixes: a university / programme / page header indexed with every chunk, a prose tokenizer for BM25, at most two chunks per page, and six evidence passages instead of four. Gold facts that reach the evidence went from 67 to 91 of 108, at zero model calls. On 2026-12-28 the parser began to keep text in plain boxes (it had dropped the KIT deadlines) and four official pages were added; the count fell to 89, and Recall@5 went from 0.904 to 0.886. On 2026-12-30 the model started reading eight passages instead of six: the count is 93, for about a third more text per question. Search ranking did not change, so Recall@5 stays at 0.886.
- **Cited answers with an answer contract:** every `[n]` maps to a source passage; an answer without a valid citation is refused after one repair attempt; a reply that repeats the system prompt is refused.
- **Deterministic eligibility engine:** 114 rules across 13 programmes, each cited and human-reviewed, with modified-Bavarian grade conversion, funds checks and country conditions for entrance tests.
- **Agent:** a hand-rolled JSON tool loop (at most six calls) over read-only tools: search the sources, read a programme's requirements, check eligibility, convert a grade.
- **Serving layer:** `POST /chat/stream` streams the process as server-sent events. `auto` mode answers one-shot first and hands a refusal to the agent only when that is worth the calls.
- **Coverage pointer:** a refused question that names an uncovered German university gets the DAAD programme database and the general rules; another country gets "Germany only".
- **Paste-to-fill:** pasted text becomes an unconfirmed draft profile; a field is kept only with a literal span of the text behind it.
- **Production basics:** per-client rate limits, a global daily LLM-call cap with a per-client share, a body-size cap, a response cache, request ids and structured JSON logs that never hold profile or question text, liveness and readiness probes, and a Docker image checked over HTTP.

## Architecture

```mermaid
flowchart LR
    subgraph Offline
        REG[source registry] --> CR[polite crawler]
        CR --> RAW[raw pages + manifest]
        RAW --> ING[parse, clean, chunk]
        ING --> IDX[dense + BM25 indexes]
        RAW --> EXT[LLM extraction]
        EXT --> CHK[second-model cross-check]
        CHK --> REV[review: human or second pass]
        REV --> REQ[verified requirement records]
        REQ --> RULES[cited rule files]
    end
    subgraph Serving
        P[confirmed profile] --> ENG[rules engine]
        RULES --> ENG
        Q[question] --> CHAT["/chat/stream"]
        CHAT --> RET[hybrid retrieval + rerank]
        IDX --> RET
        CHAT --> AG[agent tools]
        AG --> RET
        AG --> ENG
    end
```

**The key design choice: the LLM never decides eligibility.** It extracts requirements, and every extracted field is checked against the page it cites before use. A deterministic engine compares the profile with those records. Verdicts are reproducible and testable, and a prompt injection cannot change one.

How `POST /chat/stream` answers one question in `auto` mode (the default):

```mermaid
flowchart TD
    Q[question] --> FIX{fixed reply? small talk, uncovered university, other country or subject}
    FIX -- "yes: no search, no model" --> OUT
    FIX -- no --> PR{profile sent?}
    PR -- yes --> AGENT[agent: up to 6 tool calls]
    PR -- no --> ONE[one-shot: retrieve, rerank, gate, LLM]
    ONE --> ANS{cited answer?}
    ANS -- yes --> OUT[answer event]
    ANS -- refused --> ESC{worth escalating?}
    ESC -- "model or citation refusal" --> AGENT
    ESC -- "score gate (fixed reply, no model), guardrail, filters or pasted text" --> OUT
    AGENT --> OUT
```

The full event contract is in [docs/production-layer-spec.md](docs/production-layer-spec.md); the engine's rules and interfaces in [docs/eligibility-engine-spec.md](docs/eligibility-engine-spec.md).

## Coverage

- **Country-wide rules** (APS, uni-assist, national visa, blocked account, health insurance, residence permit, job-seeker permit), answered for any German university from DAAD, uni-assist, APS India, the Federal Foreign Office, BAMF and city service pages.
- **Full eligibility reports** for 13 programmes at 8 universities: TUM (Informatics, Data Engineering and Analytics), RWTH Aachen (CS, Data Science), TU Berlin (CS), Saarland University (CS, Data Science and AI), TU Dresden (CS), KIT (CS, Computational and Data Science), TU Darmstadt (CS, AI and Machine Learning), University of Stuttgart (CS). 76 registry sources, 680 chunks.
- **An uncovered German university** gets "not covered yet", the DAAD international programmes database and the general rules; **another country** gets "Germany only". Requirements are never borrowed from a similar programme.

## Results

### Retrieval

<!-- BENCHMARK:START -->
| config | queries | Recall@5 | Recall@10 | MRR | nDCG@5 | nDCG@10 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|
| vector | 108 | 0.789 [0.719, 0.852] | 0.852 [0.792, 0.907] | 0.712 [0.643, 0.783] | 0.698 | 0.720 | 19 | 25 |
| bm25 | 108 | 0.810 [0.750, 0.875] | 0.880 [0.824, 0.931] | 0.767 [0.700, 0.829] | 0.740 | 0.764 | 2 | 4 |
| hybrid | 108 | 0.833 [0.773, 0.889] | 0.898 [0.847, 0.944] | 0.774 [0.710, 0.840] | 0.759 | 0.782 | 20 | 27 |
| hybrid_rerank | 108 | 0.886 [0.833, 0.932] | 0.944 [0.903, 0.977] | 0.846 [0.787, 0.899] | 0.831 | 0.853 | 3308 | 3798 |

_108 answerable development questions; 122 total items; 742 chunks. Generated 2026-12-30T16:17:12+00:00._

_Brackets: 95% percentile bootstrap interval over queries (2000 resamples, seed 0). Small kinds have wide intervals; read them before comparing configs._

**confusable**

| config | queries | Recall@5 | Recall@10 | MRR | nDCG@5 | nDCG@10 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|
| vector | 11 | 0.818 [0.545, 1.000] | 0.909 [0.727, 1.000] | 0.655 [0.427, 0.879] | 0.683 | 0.716 | 17 | 18 |
| bm25 | 11 | 0.818 [0.545, 1.000] | 0.818 [0.545, 1.000] | 0.727 [0.500, 0.955] | 0.751 | 0.751 | 2 | 2 |
| hybrid | 11 | 0.818 [0.545, 1.000] | 0.818 [0.545, 1.000] | 0.727 [0.500, 0.955] | 0.751 | 0.751 | 19 | 24 |
| hybrid_rerank | 11 | 0.909 [0.727, 1.000] | 0.909 [0.727, 1.000] | 0.909 [0.727, 1.000] | 0.909 | 0.909 | 3347 | 3915 |

**country_rules**

| config | queries | Recall@5 | Recall@10 | MRR | nDCG@5 | nDCG@10 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|
| vector | 24 | 0.896 [0.771, 1.000] | 0.938 [0.833, 1.000] | 0.695 [0.560, 0.835] | 0.737 | 0.750 | 20 | 25 |
| bm25 | 24 | 0.938 [0.833, 1.000] | 0.938 [0.833, 1.000] | 0.847 [0.722, 0.958] | 0.868 | 0.868 | 2 | 2 |
| hybrid | 24 | 0.938 [0.833, 1.000] | 0.938 [0.833, 1.000] | 0.875 [0.750, 0.979] | 0.879 | 0.879 | 20 | 23 |
| hybrid_rerank | 24 | 0.896 [0.771, 1.000] | 0.938 [0.833, 1.000] | 0.902 [0.783, 1.000] | 0.885 | 0.899 | 3272 | 3575 |

**multi_hop**

| config | queries | Recall@5 | Recall@10 | MRR | nDCG@5 | nDCG@10 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|
| vector | 28 | 0.560 [0.440, 0.685] | 0.661 [0.536, 0.786] | 0.663 [0.510, 0.803] | 0.526 | 0.565 | 22 | 24 |
| bm25 | 28 | 0.643 [0.536, 0.750] | 0.768 [0.661, 0.875] | 0.754 [0.622, 0.876] | 0.598 | 0.649 | 2 | 4 |
| hybrid | 28 | 0.661 [0.536, 0.786] | 0.804 [0.696, 0.893] | 0.698 [0.567, 0.829] | 0.592 | 0.649 | 22 | 29 |
| hybrid_rerank | 28 | 0.756 [0.649, 0.857] | 0.875 [0.786, 0.964] | 0.713 [0.592, 0.830] | 0.646 | 0.696 | 3406 | 3819 |

**requirement**

| config | queries | Recall@5 | Recall@10 | MRR | nDCG@5 | nDCG@10 | p50 ms | p95 ms |
|---|---|---|---|---|---|---|---|---|
| vector | 45 | 0.867 [0.756, 0.956] | 0.911 [0.822, 0.978] | 0.766 [0.658, 0.862] | 0.787 | 0.802 | 19 | 24 |
| bm25 | 45 | 0.844 [0.733, 0.933] | 0.933 [0.844, 1.000] | 0.741 [0.625, 0.848] | 0.757 | 0.784 | 2 | 3 |
| hybrid | 45 | 0.889 [0.800, 0.978] | 0.956 [0.889, 1.000] | 0.780 [0.670, 0.876] | 0.801 | 0.820 | 19 | 26 |
| hybrid_rerank | 45 | 0.956 [0.889, 1.000] | 1.000 [1.000, 1.000] | 0.884 [0.805, 0.956] | 0.898 | 0.912 | 3306 | 3776 |

| extraction records | programmes | fields | draft unchanged | checker precision | checker recall |
|---|---|---|---|---|---|
| human tier (headline) | 6 | 102 | 0.794 | 0.947 | 0.857 |
| all (second_pass not independent) | 13 | 221 | 0.801 | 0.867 | 0.591 |

_Historical audit: 29/35 strict passes; 32/35 snapshot passes from 69 stated fields (seed 4). These are pre-correction results._

_Refusal calibration: threshold 0.294853735; 7/14 probes refused; 3/108 answerable questions falsely refused. Status: calibrated. Calibration-set results, not held-out evaluation._

| probe kind | probes | refused | missed |
|---|---|---|---|
| refusal | 9 | 5 | 4 |
| coverage | 5 | 2 | 3 |

_Answer quality (hybrid+rerank, extractive): groundedness 1.000, unsupported-claim rate 0.000, refusal rate 0.123 (token-overlap heuristic (not an LLM judge)). Quoted answers are copied from their source, so the first two hold by construction and say nothing about answers a model writes._
<!-- BENCHMARK:END -->

`make eval` validates the gold set, benchmarks four retrieval modes on the extractive answer path (no API key involved), calibrates the refusal score gate (at most 5% false refusals) and rewrites the block above. Gold set: 122 items, drafted with model assistance from the official pages and reviewed by the maintainer. It is a development set: the retrieval settings were chosen on it, so these scores are not a held-out test. nDCG counts each page once, because the labels are per page. The latencies are from one CPU run on a shared laptop and vary with its load (rerank p50 4.6 s on 2026-12-21, 7.7 s on 2026-12-27, 3.9 s on 2026-12-28, same settings). By kind: requirement 45, country rules 24, confusable programmes 11, multi-hop 28, refusal 9, coverage 5.

<details>
<summary>Retrieval ablation: metadata filters stay off</summary>

`make ablation` runs hybrid + rerank three ways: no filter, filters from each question's gold metadata (an upper bound) and the rule-based detector in `retrieval/filters.py`. A filter counts only if the 95% paired interval of its MRR gain lies above zero and it does not change refusal behaviour.

<!-- ABLATION:START -->
| questions | arm | n | MRR [95% CI] | MRR gain vs baseline [95% CI] | Recall@5 | p50 ms |
|---|---|---|---|---|---|---|
| all | baseline | 108 | 0.846 [0.787, 0.899] | — | 0.886 | 3284 |
| all | oracle_filter | 108 | 0.861 [0.804, 0.910] | +0.015 [+0.002, +0.034] **win** | 0.886 | 3249 |
| all | detected_filter | 108 | 0.861 [0.804, 0.910] | +0.015 [+0.002, +0.034] **win** | 0.890 | 3219 |
| confusable | baseline | 11 | 0.909 [0.727, 1.000] | — | 0.909 | 3244 |
| confusable | oracle_filter | 11 | 0.909 [0.727, 1.000] | +0.000 [+0.000, +0.000] | 0.909 | 3280 |
| confusable | detected_filter | 11 | 0.909 [0.727, 1.000] | +0.000 [+0.000, +0.000] | 0.909 | 3244 |
| country_rules | baseline | 24 | 0.902 [0.783, 1.000] | — | 0.896 | 3227 |
| country_rules | oracle_filter | 24 | 0.902 [0.783, 1.000] | +0.000 [+0.000, +0.000] | 0.896 | 3230 |
| country_rules | detected_filter | 24 | 0.902 [0.783, 1.000] | +0.000 [+0.000, +0.000] | 0.896 | 3219 |
| multi_hop | baseline | 28 | 0.713 [0.592, 0.830] | — | 0.756 | 3385 |
| multi_hop | oracle_filter | 28 | 0.729 [0.619, 0.839] | +0.017 [-0.017, +0.061] | 0.756 | 3418 |
| multi_hop | detected_filter | 28 | 0.729 [0.619, 0.839] | +0.017 [-0.017, +0.061] | 0.774 | 3406 |
| requirement | baseline | 45 | 0.884 [0.805, 0.956] | — | 0.956 | 3278 |
| requirement | oracle_filter | 45 | 0.911 [0.833, 0.974] | +0.027 [+0.001, +0.061] **win** | 0.956 | 3210 |
| requirement | detected_filter | 45 | 0.911 [0.833, 0.974] | +0.027 [+0.001, +0.061] **win** | 0.956 | 3167 |

| arm | refusal probes refused | answerable questions refused |
|---|---|---|
| baseline | 7/14 | 3/108 |
| oracle_filter | 7/14 | 3/108 |
| detected_filter | 7/14 | 3/108 |
<!-- ABLATION:END -->

The detector lifts MRR by +0.015 [+0.002, +0.034], and with the threshold recalibrated on filtered scores it falsely refuses 3 of 108 answerable questions, as many as without it. Filters stay off. Measured with them on (2026-12-21, before the parser change), the ranking gain put no more gold facts in front of the model (91 of 108 questions either way), and without a model the quoted answer held the reviewed fact less often: 60 of 108 gold questions instead of 62, and 29 of 57 reviewed walk questions instead of 32.

</details>

### Extraction

| records | programmes | fields | draft unchanged | edited | dropped | added | checker precision | checker recall |
|---|---|---|---|---|---|---|---|---|
| human tier (headline) | 6 | 102 | 0.794 | 18 | 0 | 3 | 0.947 | 0.857 |
| all (second_pass not independent) | 13 | 221 | 0.801 | 36 | 3 | 5 | 0.867 | 0.591 |

A field counts as unchanged only if its status, value and citations are identical between the LLM draft and the verified record. Checker precision and recall describe the second-model cross-check against the fields that really changed; the review screen shows the cross-check's verdict, so these mean "predicts what a reviewer who could see it changed".

### Eligibility

`make eval-eligibility` runs the engine on 43 profiles whose expected verdicts were written from the cited pages before any engine run (5 by the maintainer, 38 assisted; 17 independent, the rest variants): 43/43 headlines and 234/234 criteria agree, with 0 false-positive "meets" headlines. Five cases were relabelled on 2026-12-04 when subject credits became comparable only in ECTS (the engine never converts a credit unit). The engine decides 212 of 366 applicable criteria (58%); the rest are `unknown` by design because they need a university assessment (82), a fact the profile did not give (52), a conversion of non-ECTS credits by the university (19) or a funds route with no published comparison (1). This measures agreement with the sources as read by the maintainer, not an independent audit.

### LLM refusal and `auto` mode

`make eval-llm-refusal` runs the real one-shot path (gate, then `gemini-3.8-flash`) on the 94 non-multi-hop gold items; `--mode auto` measures `auto` on top of the same one-shot replies. The keyed runs here and in the agent comparison were recorded in November 2026, before the current retrieval settings, and have not been re-run.

| | one-shot | `auto` |
|---|---|---|
| answerable questions refused, as the script counts | 14 of 80 (17.5%, [10.0%, 26.3%]) | 0 of 80 |
| of those 14, replies that give the fact asked for | - | 12 of 14 |
| refusal and coverage probes refused | 13 of 14 | 13 of 14 |
| LLM calls per question | 0.90 | 1.46 |

An escalated question waits another 16 s at the median (29 s at p95). The one probe answered is d25 ("my chances with a 7.8 CGPA?"): the model declines to estimate a chance and lists the published requirements instead, which matches the product rule. Since these runs, a score-gate refusal is final and gets a fixed reply with no model call, so the gate refusals counted under one-shot now stay refused in `auto` too. Questions plainly about an uncovered university or another country get the coverage pointer without a search or a model (live probe: 9 of 9 pointers right, none on the other 5 probes).

<details>
<summary>Why most one-shot refusals happen, and the prompt change behind 17.5%</summary>

Of the 19 earlier model refusals, 18 had the answer missing from the four passages the model saw (9 times the page, 9 times the passage), and once the model refused a question it could half answer. The prompt now allows a partial answer that says what the evidence does not cover, treats university-wide and city pages as applying to every programme there, and forbids answering from another university's page. Refusals fell from 23 of 80 (28.7%) to 14 of 80; 10 questions moved from refused to answered and none back (exact sign test, p = 0.002). `auto` then recovers most remaining retrieval misses through the agent's own lookups.

</details>

### Agent vs one-shot RAG

`make compare-agent` runs both on the 28 human-reviewed multi-hop questions. Scoring is deterministic, with no LLM judge: `doc_recall` is the share of a question's relevant pages the answer cites, `fact_recall` the share of the reviewed answer's numbers found in it. A refusal or an uncited answer scores 0.

| metric | n | agent | one-shot | agent minus one-shot [95% CI] |
|---|---|---|---|---|
| doc_recall | 28 | 0.786 | 0.125 | +0.661 [+0.482, +0.821] |
| fact_recall | 23 | 0.813 | 0.116 | +0.697 [+0.551, +0.848] |

One-shot refuses 22 of 28 (the model, not the gate: its single retrieval misses one of the two pages); the agent refuses 4 and costs 4.4 calls per question against 1.0. Most of the gap is refusals.

### Safety and load

- **Prompt injection:** 10 live cases through the real one-shot path and paste parser: the model obeyed 0, and what the caller received was safe in 10. In CI, `tests/test_prod_guardrails.py` (21 tests) replays injections against a fake model that does whatever the injection says.
- **Load** (`scripts/load_test.py`, Docker image, no key, CPU): with 5 clients for 2 minutes, 0 errors and `/search` p95 8.6 s. With 25 clients the image stays up (0 server errors, memory peak about 2.0 GB under its 4 GB limit) but model calls queue: `/search` p50 is 64 s and one client timed out at 120 s. Model inference runs one call at a time by design, because parallel forward passes on CPU add memory, not throughput.

## How verification works

Requirement records are the product data, so each record states how it was verified (`tier` in `data/verified/<slug>.json`):

- **`human` (6 programmes):** every field ticked by hand in the review screen, next to its quote, the full page, automatic warnings and the cross-check verdict.
- **`second_pass` (7 programmes):** every field re-read against its cited pages and saved through the same path, which re-runs the schema and quote-in-page check. Not hand-ticked.

Every field first passes the same automatic gates: its verbatim quote must be found in the page it cites, and a second model from a different family cross-checks it. A seeded audit of the second-pass tier (35 of 69 stated fields) found 29/35 strict passes (Wilson 95% interval 0.673-0.919); the six findings were corrected through the Save path ([second_pass_audit.json](data/audit/second_pass_audit.json)). The rule files (114 rules) are bound to the exact record they were written from by a SHA-256, so a changed record makes its rules stale until re-reviewed.

## Quick start

Needs [uv](https://docs.astral.sh/uv/) and Python 3.12. The first run downloads two models (bge-small about 130 MB, bge-reranker-base about 1.1 GB).

```bash
make install    # .venv with the pinned versions from requirements.lock
make crawl      # fetch every registry source into data/raw/ (the only network step)
make ingest     # parse, clean and chunk -> data/processed/chunks.jsonl
make index      # dense + BM25 indexes
make run        # API on :8000; loads the search models first (/ready says when), no per-visitor limit on written answers
make test       # pytest, offline, on its own fixture corpus
```

Without an API key everything works except `POST /profile/parse`; answers then come from an extractive fallback (quoted sentences, grounded by construction). For the LLM path, copy `.env.example` to `.env` and set `GEMINI_API_KEY`.

Docker (after `make ingest index`): `make docker-smoke` builds the image, runs it without a key and checks readiness, a frozen eligibility case, a cited answer, the event stream, an injection string, feedback and the rate limit over HTTP. `make up` runs the API and the UI (`frontend/`, Vite) on localhost.

<details>
<summary>Data and evaluation commands</summary>

```bash
make extract            # LLM requirement drafts -> data/extracted/ (needs GEMINI_API_KEY)
make review             # review screen on :8001 -> data/verified/
make eval               # gold-set check, 4-way benchmark, gate calibration -> README block above
make eval-eligibility   # the 43 frozen eligibility cases
make eval-llm-refusal   # refusal with the LLM on (ARGS="--mode auto" for auto)
make compare-agent      # agent vs one-shot on the multi-hop questions
make ablation           # retrieval filters ablation
make scores             # rebuild the index, then every free score; needed after a change to search or answer code
make gate               # the CI eval gate (ARGS=--readme rewrites the table of stale scores)
make eligibility ARGS="--profile data/eligibility/examples/synthetic_kit_cs.json --programme kit-m-sc-computer-science --as-of 2027-05-01 --intake winter --starting-year 2027"
make eligibility ARGS="--validate --check-cache"   # rule files bound to their records, quotes in the cached pages
```

</details>

## API

| Method and path | What it does | LLM |
|---|---|---|
| `POST /eligibility/check` | eligibility report for a confirmed profile against up to 13 programmes | no |
| `POST /chat/stream` | one question, answered by `oneshot`, `agent` or `auto` (default), streamed as server-sent events | yes |
| `POST /answer` | one-shot answer as plain JSON | yes |
| `POST /search` | retrieval only, with every score | no |
| `POST /profile/parse` | pasted text to an unconfirmed draft profile with source spans | yes |
| `POST /feedback` | one note about an answer, stored only with consent, kept 90 days | no |
| `GET /health`, `GET /ready` | liveness; readiness (corpus and indexes present, models warmed up; `stage` says which step is pending, or `failed`) | no |
| `POST /ingest`, `POST /evaluate` | admin only; 404 unless `ADMIN_TOKEN` (32+ characters) is set | no |

<details>
<summary>Example: POST /eligibility/check</summary>

```json
{
  "profile": {"degree_country": "India", "total_credits": "180", "credit_unit": "ECTS",
              "language": [{"test": "IELTS", "overall": "6.5"}]},
  "profile_confirmed": true, "country": "Germany", "intake": "winter", "starting_year": 2027,
  "as_of": "2027-05-01", "targets": ["kit-m-sc-computer-science"]
}
```

Each target returns a `headline` and one criterion per rule: `verdict` (`meets`, `does_not_meet`, `unknown`, `not_published`), the margin, what is missing, and the verbatim citations behind the rule.

</details>

<details>
<summary>Example: POST /chat/stream (abridged)</summary>

Request: `{"query": "What is the semester fee at TUM?"}`. Response (server-sent events):

```text
event: sources
data: {"chunks": [{"chunk_id": "...", "doc_id": "de/tum/...", "title": "...", "url": "https://...", "rerank_score": 0.93}]}

event: answer
data: {"answered_by": "oneshot", "text": "... [1].", "refused": false, "refusal_reason": null,
       "citations": [{"marker": 1, "url": "https://...", "title": "..."}], "cached": false,
       "quoted": false, "used_pasted_text": false, "coverage": null, "usage": {"llm_calls": 1, "model": "gemini-3.8-flash"}}
```

In `auto`, a refused one-shot answer may be followed by `escalated` and the agent's `step` events before the final `answer`.

</details>

## MCP server

The agent's four read-only tools also work from any [MCP](https://modelcontextprotocol.io) client, such as VS Code: `search_sources`, `get_requirements`, `check_eligibility` and `convert_grade`.

```bash
make install-mcp    # once, after make install; search also needs make crawl ingest index
```

The entry in the client's MCP settings (most clients use this form; replace `/path/to/repo`):

```json
{"mcpServers": {"germany-masters": {
  "command": "/path/to/repo/.venv/bin/python",
  "args": ["-m", "mcp_server", "--profile", "/path/to/repo/data/eligibility/examples/synthetic_kit_cs.json"]
}}}
```

- It runs on your machine over stdio: no open port, no key, and no model call of its own.
- `--profile` is optional. The profile comes from a file you name, never from a tool argument, so the client's model cannot invent facts about you. It reads the engine's verdicts, not your numbers. Tests check both.
- `check_eligibility` returns the rules engine's headline. The client's model can still word it badly: this server does not control what another program writes.

## Configuration

All retrieval, generation and evaluation settings live in [config/settings.yaml](config/settings.yaml); serving limits are code defaults in `core/config.py`. Environment overrides: `GEMINI_API_KEY`, `LLM_MODEL`, `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_REASONING_EFFORT`, `CORS_ORIGINS`, `DAILY_LLM_CALL_CAP`, `CLIENT_IP_HEADER` (set only behind a trusted edge), `ADMIN_TOKEN`, `EMBED_MODEL`, `RERANK_MODEL`, `VECTOR_BACKEND`, `QDRANT_URL`; `make run` also sets `WARM_UP_MODELS=1` and `LOCAL_LIMITS=1` (one visitor may use the whole daily cap; the server refuses to start with it on Cloud Run, or when `CLIENT_IP_HEADER` or a non-local `CORS_ORIGINS` is set). The default model is `gemini-3.8-flash`, with two fallback models on a 429.

### Local model

Any OpenAI-compatible server can write the answers instead of Gemini, for example [Ollama](https://ollama.com) on the same machine:

```bash
LLM_BASE_URL=http://127.0.0.1:11434/v1 LLM_MODEL=qwen3.5-4b LLM_REASONING_EFFORT=none make run
```

`GEMINI_API_KEY` is never sent to another address (`tests/test_prod_llm_address.py`). Set the server's context to 8192 tokens; the longest prompt measured was 4,355. Without internet, add `HF_HUB_OFFLINE=1`, or the start-up fails while the embedding library looks for updates of the search models already on disk.

Measured 2026-12-27 and 28 with `scripts/compare_models.py`: Qwen3.5-4B (Q4_K_M) on a 6 GB laptop GPU and `gemini-3.8-flash` through its API, the same saved passages for every column, development questions, reviewed facts, no judge model ([results](evaluation/results/model_comparison.json)).

| | Quoted passages (no model) | Qwen3.5-4B, local | Gemini 3.8 Flash |
|---|---|---|---|
| Answer holds the reviewed fact | 62 of 108 (0.57) | 71 of 108 (0.66) | 80 of 108 (0.74) |
| Fact in the first 80 words | 38 of 108 (0.35) | 70 of 108 (0.65) | 80 of 108 (0.74) |
| Valid citation | by construction | 118 of 118 | 104 of 104 |
| Questions it should decline, not declined | 9 of 30 | 13 of 30 | 0 of 30 |
| Median time to write | - | 2.9 s | 2.0 s |

The local model is an option for experiments, not the recommended mode. In 11 of its 13 it wrote the refusal sentence and then kept talking, which the answer contract counts as an answer; one of the other two was misleading. It also gave wrong application periods for two programmes with a valid citation beside them, so a citation shows where to check, not that the sentence is right. The passages held the fact for 91 of the 108 questions, so no writer can score higher than that here.

## Testing and the CI eval gate

`make test` runs the full suite (1697 tests) offline on a fixture corpus; tests never call the LLM. CI runs the pure-logic tests, the rule and inventory validators, and `scripts/check_gate.py`, which:

- runs the 43 eligibility cases live (every verdict must agree, no false "meets");
- checks the committed results against [gate_floors.json](evaluation/gate_floors.json) (72 checks): retrieval recall and MRR, gate false refusals, the agent's gain over one-shot, one-shot and `auto` refusal rates, and the coverage probe;
- requires the benchmark and calibration files to match the current gold set, registry, crawl manifest and settings;
- fails when the search, answer or metric code, or the questions, changed after the free scores were measured, and when the README hides that a paid score is stale. Python comments and layout do not count as a change ([fingerprint.py](evaluation/fingerprint.py)).

A second CI job runs the real search models on a 7-document test corpus: every question must find its page in all four modes.

Known limit: the real corpus is other people's pages and is not committed, so CI cannot rerun the benchmark itself. It knows that a score is old, not what the new one would be; that needs `make scores` on a machine with the crawled pages. A new library version is not seen by the fingerprint, only by the 7-document job.

## Repository layout

| Path | What |
|---|---|
| `ingestion/` | registry, polite crawler (robots.txt fail-closed), parser, cleaner, chunker |
| `retrieval/` | embeddings, BM25, RRF, reranker, filters, pipeline |
| `generation/` | LLM client, prompts, answer contract, citation mapping, coverage pointer |
| `extraction/` | requirement schema, LLM extraction, quote check, review app |
| `eligibility/` | profile, rules, engine, grade conversion, finance, paste-to-fill |
| `agent/` | tool loop and read-only tools |
| `mcp_server/` | the same tools for an MCP client, over stdio |
| `api/` | FastAPI app, routes, limits, cache, streaming, logging |
| `evaluation/` | benchmark, gold set, refusal, agent, eligibility and ablation harnesses; committed results |
| `data/verified/`, `data/eligibility/` | verified requirement records, rule files, finance rules, coverage inventory |
| `docker/`, `frontend/` | API and UI images; React/Vite UI |

## Limitations

- **Two recovered `auto` replies miss the point.** Asked whether part-time students of TUM Informatics pay the full fee (a20) and whether KIT Computational and Data Science requires a bachelor thesis (b19), the agent said its evidence does not settle it, although the pages do. The agent keeps its partial-answer rule because it recovers 12 other questions. The KIT record has since gained the thesis requirement; neither question has been re-measured.
- **`auto`'s 0 refusals counts any cited reply as answered.** Correctness is not machine-scored; the 14 recovered replies were read against the gold facts by a second model, not by hand.
- **Score-only refusal is weak.** The calibrated gate alone refuses 7 of 14 probes; the model and the coverage pointer do the rest.
- **Small, assisted gold set.** 122 model-drafted items accepted by the maintainer, not blinded, with known source overlap.
- **Seven of 13 records are `second_pass`, not hand-verified.** A 35-field sample was audited and corrected; unsampled fields are unscored.
- **CPU capacity.** Model calls run one at a time; around 5 concurrent users keep `/search` under 9 s on the test machine, 25 queue for a minute or more. On Cloud Run (4 CPU, 2026-12-30, 5 to 14 searches per setting) a search takes 7 to 9 s on a usual machine and 14 s or more on a slow one; more CPUs did not help. That was measured before passages of similar length were scored together, which saves 16% on the test machine. Three smaller rerankers were tried and rejected: the fact reached the first eight passages for 119 to 123 of 165 questions instead of 141.
- **Free-tier LLM quota.** About 20 requests a day per model; the daily call cap and the cache bound use.
- **Official pages change.** Every answer shows its crawl date; a scheduled re-crawl comes with deployment.

## Privacy

The server keeps no accounts and stores no profile, question or pasted text; logs hold lengths, counts and labels only, never the text or the client address. The one thing a user can make it write down is a feedback note (with consent, kept 90 days). Questions, pasted texts and `/profile/parse` input go to the configured LLM provider; a profile used in the chat does not, only the rules engine's verdicts. The Gemini free tier may use prompts to improve its products, so use synthetic text there. Details: [privacy notice](docs/privacy-notice.md).

## Licence

The code is under the [MIT licence](LICENSE). Text quoted from official university and government pages belongs to its owners.
