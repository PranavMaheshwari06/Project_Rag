# Engineering decisions

Dated log of the calls I made while building this, and why. Newest last.

## 2026-07-24 — custom modules over LangChain/LlamaIndex

Framework RAG hides exactly the things this project exists to show: where
candidates come from, how they're fused, why a chunk won. Writing the ~6
retrieval modules by hand cost maybe a day and means every score in the trace
is explainable. I'd reconsider for a team that needs 20 loaders, not for this.

## 2026-07-25 — structure-aware chunking, whitespace token proxy

Fixed-size chunking chops code examples in half, and half a code block is
worse than none — it looks authoritative and runs into a syntax error.
So: split on headings, pack to 512–1024 tokens, never break a fenced block,
carry ~12% word-level overlap. I count tokens by whitespace instead of BPE;
it's within ~25% on prose, and the budget doesn't need to be exact — it needs
to be consistent. Not worth a tiktoken dependency.

*Updated 2026-10-07: the proxy alone did not hold on this corpus. German text
and tables run up to 2.7 model tokens per word, so 16 of 398 chunks overflowed
bge-small's 512-token limit. The proxy still does the packing (current
settings: 256 target / 384 max whitespace words), and a second pass with the
embedder's own tokenizer re-splits any chunk over 510 tokens. See the
2026-10-07 entry below.*

## 2026-07-26 — RRF over weighted score fusion

Dense cosine lives in [0,1]-ish, BM25 is unbounded and corpus-dependent.
Weighted sums need per-corpus score normalization that quietly rots when the
corpus changes. RRF only consumes ranks, has one parameter (k=60, straight
from the Cormack et al. paper), and is deterministic with a lexical
tie-break. Slightly worse than a perfectly tuned weighted fusion in papers;
massively better than a badly tuned one in practice.

## 2026-07-27 — memory vector store first, Qdrant behind the same interface

Local-first constraint for this phase: no containers. Brute-force cosine over
a NumPy matrix is exact (not ANN-approximate), ~instant at this corpus size,
and persists as one .npz file. The Qdrant implementation sits behind the same
build/load/search interface and is selected by `vector_backend` in
settings.yaml, so the swap is config, not code. The interface is three
methods precisely so both backends stay honest.

## 2026-07-28 — bge-small for embeddings, bge-reranker-base for rerank

bge-small-en-v1.5: 384 dims, ~130MB, strong retrieval scores for its size,
tolerable on CPU. The reranker is the expensive piece (~1.1GB, cross-encodes
query×chunk), so it only sees the top rerank_n=10 fused candidates — that's
the latency budget: rerank cost is capped by a config knob, not by corpus
size. I force a sigmoid on the reranker logits so the refusal threshold in
config compares against a stable 0..1 scale regardless of library defaults.

Updated 2026-12-16: rerank_n 10 -> 15. Measured on CPU with no key: 10 gold facts
more in the top 10 (77 -> 87 of 108), recall@10 0.853 -> 0.877, p95 latency
+1.0 s (2.8 -> 3.8 s), refusals unchanged. 20 found 5 more facts but cost
+2.3 s p95, past the 1 s budget.

## 2026-07-29 — refuse on weak evidence, threshold on the rerank score

The refusal gate uses the *reranker's* top score, not cosine similarity —
cosine against an embedded query is always "somewhat high" for in-domain
vocabulary, while a cross-encoder actually reads the pair and scores garbage
near zero. Threshold 0.3 chosen by eyeballing scores for on-corpus questions
(consistently >0.9) vs off-corpus ones (<0.05). It's a config knob because
that gap will narrow on messier corpora.

*Updated 2026-10-26: those scores came from the earlier technical-documentation
corpus. The threshold is recalibrated on this corpus in Phase 4 (step 4) with
the 14 refusal and coverage probes in the gold set; not done yet.*

*Completed 2026-10-27: see the Phase 4 closure entry for the selected threshold and measured misses.*

## 2026-07-30 — doc-level gold labels, not chunk ids

First draft labeled relevant chunk_ids. Then I changed the chunker config and
every label rotted. Relevance is now judged at doc level with optional
section-path substrings to narrow it; labels survive re-chunking, which is
the thing you tune most. The tradeoff: recall against doc-level labels is
easier to saturate on a small corpus — noted in the README limitations.

*Updated 2026-10-26: still in force. This corpus showed the opposite cost as
well: when the same fact is stated on two pages, a one-doc label undercounts
recall. Gold items with that problem were reworded or dropped (3 dropped).*

## 2026-07-31 — extractive fallback instead of a mocked LLM

No API key must still mean a working demo, but faking an LLM response would
poison the groundedness numbers. The fallback selects the most query-relevant
prose sentences from each evidence chunk and cites them — dumb, honest, and
grounded by construction. It shares evidence numbering with the LLM path so
the citation mapper and its tests cover both.

## 2026-08-01 — groundedness by token overlap, clearly labeled

An LLM-judge without a key is a mock, and inventing metrics is worse than
crude ones. The overlap heuristic (≥50% of a claim's content words present in
cited evidence) is labeled "token-overlap heuristic (not an LLM judge)" in
the benchmark JSON, the dashboard, and the README. When a key is available,
an LLM judge can slot into answer_eval.py without touching the harness.

## 2026-10-05 — crawl separate from ingest, robots.txt fails closed, bot walls dropped

The corpus is a few dozen official pages spread over DAAD, uni-assist, APS,
BAMF, embassies and university sites. `make crawl` is the only network step:
it downloads each registry URL once into `data/raw/` and writes a receipt per
page (hash, redirects, error) to `sources/manifest.json`. Parsing, chunking
and indexing are offline and re-run in seconds, which matters because they
are what I tune; downloading is slow, flaky and rude to repeat. If robots.txt
cannot be read (unreachable, 401/403, 5xx) the crawler treats the site as
disallowed, because a tool that cites official sources should not guess
permission. Sites behind a bot wall are dropped, not worked around: Make it in
Germany showed one, so BAMF and Service Berlin cover the same rules. No
per-site scrapers either; I keep the whole page as text so a redesign does not
break extraction. The cost: fail-closed skipped Deutschlandstipendium once on
a transient robots.txt error (fetched on retry), and I lost one well-written
source.

## 2026-10-06 — Germany only; batch 2 before the eval baseline; agent before deploy, MCP after

I dropped the UK and US. Germany is where I study, so I can check the sources
and edge cases myself, and its admission system (uni-assist, APS, grade
conversion, blocked account) is rule-based, which fits a deterministic rules
engine. Every programme record has to be verified, so one country done well
beats three done badly. The pilot is 5 universities; more universities land at
the end of Phase 3, before the evaluation baseline, so the gold set, the
ablations and the demo all run on the corpus that ships. The small agent stays
in Phase 7, before deploy, because the live demo needs it. The MCP server moves
to Phase 11, after deploy: it exposes the agent's tools, so it is a thin layer
once those exist, and nothing in the demo depends on it. The trade-off is
reach: students looking at other countries get a "Germany only" answer and a
portal link.

*Updated 2026-10-13: batch 2 was cut from about seven universities to three;
see the 2026-10-13 entry.*

## 2026-10-07 — chunk limit checked with the real tokenizer

After the first ingest, 16 of 398 chunks were longer than bge-small's
512-token limit and lost their tails silently at embedding time. German text
and tables run up to 2.7 model tokens per word, so the whitespace proxy from
2026-07-25 undercounts exactly where the facts are (fee tables, deadlines).
I kept the proxy for packing and added a second pass: every chunk is counted
with the embedder's own tokenizer and any chunk over
`chunking.model_token_limit` (510) is re-split. Result: 415 chunks, 0
truncated, with a test for it. The tokenizer comes with the embedding model
I already load, so it adds no dependency; ingest now has to load it.

## 2026-10-07 — Gemini free tier through its OpenAI-compatible endpoint

There is no paid LLM budget. I chose the Gemini free tier on 2026-10-05 and
wired it on 2026-10-07 through Gemini's OpenAI-compatible endpoint, using the
OpenAI SDK in one thin client (`generation/llm_client.py`), so the provider is
a `base_url` and a model name in `config/settings.yaml`, not code.
`gemini-2.5-flash` was closed to new keys, so the default is
`gemini-3.8-flash`; on 2026-10-13 I added a fallback list
(`gemini-3.6-flash`, `gemini-3.5-flash`) that a 429 moves through. The costs
are real: about 20 requests a day per model, about a minute per extraction
call and occasional 503s, so extraction is resumable and the deployed chat
will need caching. Free-tier prompts may be used by the provider, so no real
personal profiles go through it.

## 2026-10-07 — every extracted field is Cited: a stated value with a quote, or not_published

Each field of `ProgramRequirements` (17 now) is either `stated` with a value,
a verbatim quote and the doc id it came from, or `not_published`. The quote
lets a person verify a field in seconds, and it lets code reject a value the
model invented: a field whose quote (word-normalised, at least 2 words) is not
in the cited page is dropped. `not_published` is a real answer that the rules
engine will turn into "unknown", never a guess. English scores stay as text
(6.5, 88, C1) because each test has its own scale; conversion belongs to the
engine. The limit: a passing quote check proves the words are on the page,
not that the value was read correctly (scope, conditions, who it applies to).
That is what the cross-check and review are for, and the schema still cannot
express some rules (the schema gaps in LEARNING.md).

## 2026-10-13 — second-model cross-check plus a human tick; cross-checks committed

A model from a different family reads each draft and the exact page text and
gives a verdict per field (correct, wrong, partial, missed, not_published_ok,
unsure), with an optional fix. Models from the same family tend to make the
same mistakes; a different family's errors overlap less. The checker can be
wrong too, so a suggested fix must pass the same schema and quote check or the
review screen marks it invalid. The screen shows each field green (checker
agrees, no warning) or amber, so reading time goes where the risk is, and a
person ticks every field before Save. On 2026-10-16 I decided to commit
`data/checked/` next to the drafts and verified records: together they are the
audit trail, and they are the inputs for the Phase 4 accuracy numbers. The
cross-check runs offline over local files, not through a paid API. Trade-offs:
the reviewer sees the checker's verdict, so checker precision is not measured
independently; and a check file does not record which draft it checked, so it
must be re-run after every re-extraction.

*Updated 2026-10-23: the hand tick held for six programmes; the other seven
were verified by a second pass (entry below).*

## 2026-10-13 — batch 2 is KIT, TU Darmstadt and Stuttgart; Phase 6 before Phase 5; plain UI before deploy

The goal is a deployed system soon, and each programme costs about 30 minutes
of verification plus free-tier quota. So batch 2 is three universities, five
programmes: KIT (CS, Computational and Data Science), TU Darmstadt (CS, AI and
Machine Learning) and Stuttgart (CS only; its AI / Data Science master's is
German-taught). LMU, Bonn, Tübingen and Mannheim were cut; adding them later
is data work, not code. The eligibility engine (Phase 6) moves before the
retrieval upgrades (Phase 5): the engine is the product and needs only the
verified records, while retrieval upgrades need the Phase 4 baseline to be
judged. Phase 9 becomes a plain, working UI with no animation, and visual
polish moves to Phase 12, after deploy, because a working live URL matters
more than motion. The cost: fewer programmes at launch, and fewer look-alike
programme pages to stress the retrieval filters.

## 2026-10-23 — the remaining seven programmes verified by a second pass, not a hand tick

Six programmes were ticked field by field in the review screen. To ship
sooner, the other seven (KIT CDS, Saarland CS, TU Darmstadt AIML, TU Dresden
CS, TUM DEA, TUM Informatics, Stuttgart CS) were verified by a second,
model-assisted pass that re-read every field against its cited pages, with no
outside knowledge, and saved through the review screen's Save path, so the
schema and quote-in-page checks still applied. The first record was checked
against its pages before the rest ran, and four calls were reverted after
re-reading the pages. Rules that came out of it: an example ("e.g. TOEFL 95")
is not a minimum; a list is stated only if the page gives the list; an
inference is not stated unless the page says it; a date is not tagged with an
applicant group the page does not name. This relaxes "every field is ticked by
hand" for these seven. The cost: for them, the verified record and the
cross-check are not independent, so the Phase 4 draft-vs-verified and checker
numbers are headlined on the six hand-verified programmes.

## 2026-10-26 — verification tiers and a sampled audit instead of hand-ticking all 13

Hand-ticking the seven second-pass records would cost about 30 minutes each.
Instead each `data/verified/<slug>.json` now carries a `tier`: `human` (6
programmes, every field ticked in `make review`) or `second_pass` (the 7
above). A re-save keeps the existing tier; promoting `second_pass` to `human`
is a deliberate hand edit, so the label cannot drift upward by accident. To
put a number on second-pass quality, `scripts/audit_sample.py 35 4 --sheet`
draws a seeded sample of 35 of the 69 stated fields in second-pass records and
writes an audit sheet (value, quote, page excerpt, a model pre-check line, an
agree/disagree box). The pre-check agreed on 33 and disagreed on 2. The human
audit is pending; its result goes to `data/audit/second_pass_audit.json`, and
confirmed errors are fixed through the Save-path quote check while the tier
stays `second_pass`. Why: ship sooner and keep every claim about the data
honest. The trade-off is statistical: a sample gives an estimate with an
interval, and zero errors in 35 still allows an error rate up to about 10%
(Wilson 95%). Only stated fields are sampled, so missed fields are not
estimated.

*Completed 2026-10-27: the sampled audit and all six confirmed corrections are recorded; historical scores remain unchanged. See the closure entry.*

## 2026-10-26 — synthetic profiles move from Phase 4 to Phase 6

The ~40 synthetic profiles test eligibility verdicts, and the engine that
produces verdicts does not exist yet. Writing expected verdicts now would
mean guessing how open schema gaps (for example a conditional entrance exam)
will be modelled, then rewriting them. They move to Phase 6, next to the
engine they test. The cost: the Phase 4 baseline covers retrieval and
extraction only; eligibility accuracy is reported in Phase 6.

## 2026-10-26 — gold set: model-assisted, human-reviewed, with author and reviewed_by per item

The gold set (`evaluation/datasets/gold_qa.jsonl`, 104 items) was drafted by
a model as student-voice questions from the verified pages, then a separate
model review pass checked every item against its doc (107 drafted: 81
unchanged, 23 fixed, 3 dropped). `scripts/validate_gold.py` checks every label
mechanically and runs before `make eval`. Drafting is the cheap part; judging
whether the label is right and the only right answer is where a person adds
value, so the human pass is review, not writing from scratch. Each item
records `author` and `reviewed_by` (model or human). Today every item is
model/model; the human review is pending. Recording it per item means the
split is visible and metrics can be reported on the human-reviewed subset. The
risks are that model-written questions echo page wording (which flatters BM25)
and that a model reviewing a model shares its blind spots; the review
checklist looks for the first, and the human pass is there for the second.

*Accepted 2026-10-27: all 104 retained items now record human acceptance, including four explicitly approved updates. Authorship remains model-assisted; see the closure entry.*

*Updated 2026-11-20: the set has 122 items (multi-hop grew from 10 to 28, each with verbatim evidence quotes) and every item records `reviewed_by: human`. `author` stays `model`: the set is model-drafted and human-accepted, not blind-reviewed.*

## 2026-10-26 — extraction accuracy counts value, quote and doc_id

A field counts as "draft unchanged" only if status, value, quote and doc_id
are all identical between the LLM draft and the verified record. The product
promises a citation, so a right value with a wrong quote or page is still a
correction. The headline uses the human tier only: 0.794 of 102 fields across
6 programmes survived unchanged; second-pass records were verified with the
cross-check's help, so they say nothing independent. The cost: a cosmetic
quote trim counts as an edit, so the number is conservative, and the checker's
precision and recall mean "predicts what a person who could see its verdict
changed", not an independent score.

## 2026-10-27 — Phase 4 closure: preserve audit history and calibrate offline

The completed 35-field review is now recorded, with both rubrics: 29 strict passes and 32 snapshot passes from the original population of 69 stated fields. Six findings were corrected through Save without promoting the second-pass tiers or replacing the historical scores. The complete report and original field values remain the audit trail. Extra citations support cross-page fields; optional exam conditions and degree origin remove the two immediate representation errors. Accordion headings are retained as scope, while ordinary tab controls stay out of the text.

The maintainer accepted all 104 retained model-authored gold items and four targeted audit-related updates. Human acceptance is recorded per item; the model review and its uncertainty notes remain visible. The two added official sources bring the corpus to 74 sources and 600 chunks.

The selected score threshold is `0.13340958034137707`. It refuses 4/14 refusal/coverage probes while falsely refusing 3/90 answerable questions. The constraint is at most 5% false refusals; ties prefer fewer false refusals, then a lower threshold. These are calibration-set results, not held-out estimates. Actual answer refusals are reported separately in the calibration artifact.

The benchmark disables live LLM calls even when a key exists, so the baseline spends no free-tier quota. It reports extractive token-overlap answer metrics, four retrieval modes overall and by kind, the human-tier extraction headline, and the original audit scores. The threshold sweep reuses scores; timings use real searches after model warmup. Input hashes and per-item diagnostics are committed for comparison. Personal rewrites of these entries remain a maintainer task and do not gate Phase 6.

## 2026-10-27 — Phase 6 Step 0: separate source verification from rule interpretation

Phase 6 starts on `phase-6-eligibility-engine` from `b85ae75`, stacked on the still-unmerged Phase 4 work. Its first deliverable is a 13-programme, 17-field inventory rather than eligibility verdicts. Every field has a proposed automation boundary, original source references and any relevant pending interpretation. Forty-four supplemental cached excerpts expose exceptional branches and missed prerequisites without modifying the Phase 4 records or promoting verification tiers. Hashes bind the inventory to its records, cached sources and 51 preserved baseline inputs.

Why: extracting the right words and deciding how conditions combine are different tasks. KIT alternatives, RWTH exemption bases and conditional Darmstadt exams can change a decision even when each quoted value is correct. The cost is a separate semantic review and explicit unknowns for unresolved evidence, including KIT CDS overlap policy and incomplete language-proof coverage. A successful quote/hash check proves consistency with a snapshot, not current university policy or correctness of the interpretation.

The five maintainer-authored profiles and expected labels remain blank until authored independently; the model must not supply them and claim human provenance. The LLM extracts information, while deterministic code will compare confirmed facts under reviewed rules. No engine accuracy or completed Phase 6 claim follows from this inventory.

Outcome (recorded 2026-11-20). The 17 interpretation reviews (R01-R17) in `data/eligibility/coverage_inventory.json` stayed `pending` while the rules were written, because the file is the hash-locked baseline and the validator refuses a draft that claims acceptance. On 2026-11-20 I accepted all 17 (`reviewed_by: human`) after a second pass that mapped each one to the rule or boundary that settled it: 13 are resolved outright in the rules. Four carry a boundary that stays open on purpose and resolves to "the university decides", never to a false pass: R04 (the GRE and GATE age limits are review-only), R08 (the GATE 750 exemption is not a machine branch), R14 (the TUM interview or second-stage test) and R07 (the RWTH score lists rest on a visual PDF check that a second pass cannot repeat from text). The acceptance is recorded without touching the locked baseline hashes. All 114 rules in 13 files are `reviewed_by: human`. The evidence that the split worked is the evaluation: on 40 frozen cases the engine agrees on 40/40 headlines and 213/213 criteria with 0 false-positive headlines (`evaluation/results/eligibility_baseline.json`). Two limits are reported next to that result: only 17 of the 40 cases are marked independent of how the rules were written, and the automatic checks decide 211 of 334 applicable criteria (63.2%). The rest are 74 "the university decides", 48 missing profile facts and 1 funds route that cannot be compared.

## 2026-11-02 — Step 3 rule decisions: closed versus open proof lists, units, equivalence

The 70 rules in the 11 new rule files were accepted (`reviewed_by: human`), with these cross-cutting answers. X2: the 2026 TOEFL 1-6 scale is a separate test name wherever a page publishes a new-scale minimum, so a new-scale score passes or fails on its own and is never converted. X3: a credit total in a unit other than ECTS is "the university decides" everywhere, because the engine does not convert units. X4: where a page gives a closed list of English proofs, failing every listed proof is "does not meet"; where the page says other proof may count, the rule falls back to "the university decides". D14 overrides X4 for TU Darmstadt, because the programme pages ask for C1 while the admission guide lists only three proofs; two official pages disagree, so any other proof is the university's call. D05 builds the RWTH Data Science GRE exemption from citizenship and schooling facts; unknown facts never exempt.

X1 (a profile fact for a reported university equivalence assessment) was accepted but not built, because it changes the degree rule in all 13 files and does not by itself unlock a positive headline where a hard selection or aptitude step remains.

Why: each answer keeps a verdict tied to what a page actually says. The cost is more "the university decides" outcomes, which the coverage breakdown in the evaluation makes visible.

Updated 2026-11-06: X1 is built for TU Berlin and KIT CDS as `university_assessments`. The other 11 programmes still leave equivalence to the university.

Updated 2026-11-20: the rule set is now 114 rules in 13 files, all `human`. The cost named above is measurable: of 334 applicable criteria in the 40 evaluation cases, 74 end as "the university decides" (`unknown_reasons` in `evaluation/results/eligibility_baseline.json`). That is the price of X2-X4: a verdict never claims more than a page says.

## 2026-11-06 — profile facts, date checks, funds and the API

- **No GRE or GATE is an explicit answer.** `"none"` means no such test and `null` means not supplied, so a blank can never read as an exemption.
- **Credit unit is a closed choice, ECTS or other.** Free text sent "LP" to "the university decides" by accident. Units are still never converted.
- **"No minimum published" is an explicit info rule.** A silent page is not the same as "not required". The rule shows in the trace, is never counted, and is tied to the verified record's field.
- **Degree equivalence stays the university's decision**, resolved only by an assessment the student reports. Softening the rules would give more positive headlines but claim something the pages do not say. The cost: four accepted rules went back to pending review.
- **Deadlines and funds have their own summaries.** A missed window or a funding gap is not an academic failure.
- **Only a lone blocked account is compared with the visa amount.** No page publishes how proofs combine, so any other route or combination stays "ask the embassy".
- **Evaluation labels are frozen before the first run.** The commit date shows they were not derived from engine output.
- **Paste-to-fill only drafts.** Every field needs a literal span of the text, and the check endpoint accepts confirmed profiles only.

## 2026-11-13 — Phase 7: the agent and how it is compared

- **The agent speaks JSON, not native function calling.** Each step returns one JSON object: a tool call or the answer. The thin LLM client stays the only module that touches the SDK and works on any OpenAI-compatible endpoint, and a scripted fake replaces it in tests.
- **The step budget counts LLM calls and is hard.** Six calls per question, the answer included; a tool call on the last call is not run. A slow or confused model cannot spend the daily quota on one question.
- **Every tool result joins one numbered evidence list.** Record fields and rule citations carry their real page id, so the answer's markers are checked by the same citation mapping as one-shot RAG, and an answer with no valid marker is replaced by the refusal.
- **The agent can ask the engine, never decide.** The profile comes from the caller as a typed object, the model sees verdicts and requirements but not the student's values, and it is told to report the engine's headline as is.
- **Agent vs one-shot is scored without a judge.** Cited-document recall and answer-hint number recall on the human-reviewed multi-hop items, paired bootstrap on the difference. It costs no extra quota and every number traces to a reviewed label; it misses facts stated only in words.

Result (recorded 2026-11-20, 28 paired questions, one model, no fallback). The agent cites more of the right pages: `doc_recall` 0.786 against 0.125 for one-shot, difference +0.661 [+0.482, +0.821]; `fact_recall` 0.813 against 0.116, +0.697 [+0.551, +0.848] (`evaluation/results/agent_comparison.json`). The interval is above zero, which was the "done when" line. The first run, before the parser fix below, gave 0.589 against 0.143 with the interval also above zero; the model is not deterministic at temperature 0, so point estimates move between runs and only the interval is the claim.

What the number does and does not say. One-shot refused 22 of 28 questions, and none of them at the score gate: all 28 pass it. The model replied "not enough evidence" because one retrieval rarely brings in both pages a two-part question needs (18 of the 22 had a relevant page missing from the top 5; mean recall@5 0.50 against 0.67 for the 6 it answered). On those 6, the gap is small: `doc_recall` 0.75 against 0.58. So the honest claim is that the agent can gather two pages for a two-part question, not that it writes better answers. It costs 4.4 calls instead of 1 and 44 s instead of 16 s, and it still refused 4 of 28.

- **The loop reads the first JSON object and ignores what follows.** A 20-call probe that logged raw replies showed the model often appending stray braces or words after a valid object (`{...}}}`); `json.loads` rejected those, each cost a repair call, and 5 of the 20 calls were wasted that way. Two in a row ended a question as `bad_output`. The probe is the evidence; the regression test `test_stray_text_after_the_json_object_is_ignored` is the guard.
- **Spend was capped and metered.** The two comparison runs used 159 and 152 calls, about 0.40 and 0.38 USD at the published Flash price, against a 1.00 USD limit set before the first run.
- **Known remaining failures, left unfixed on purpose.** One unparseable reply and one uncited answer in 28. The Phase 8 answer contract (reject uncited output, bounded retry) is where they belong, not a second patch to the loop.
- **The refusal number that matters is end to end, and it is high.** The calibration measured the score gate only (4 of 108 answerable questions refused). With the LLM on, the one-shot path refuses 23 of 80 answerable single-hop questions (28.7%, interval [18.8%, 38.8%]), 19 of them by the model itself, while refusing all 14 probes it should (`evaluation/results/llm_refusal.json`, 85 calls, about 0.21 USD). The safe direction is intact; the cost is usefulness. I chose to report it next to the calibrated figure rather than quietly keep the better-looking one, and to make it the Phase 8 target: the answer contract and passage selection, not the threshold.

## 2026-11-12 — Phase 5: fix the parser narrowly, put intervals on every number, keep filters off

- **Parse only the raw `<main>` slice instead of switching parser.** A stray end tag made `html.parser` close `<main>` early, so the TUM language page lost its English requirements. Parsing the `<main>...</main>` slice changed one of 68 pages; a different parser would have moved every page and the whole baseline at once.
- **Every retrieval number carries a seeded paired bootstrap interval.** An upgrade counts as a win only if the interval of its per-question gain lies above zero. Without intervals, any positive point estimate would look like progress.
- **Metadata filters stay off.** The rule-based detector matches the oracle upper bound and lifts MRR by +0.037 with an interval just above zero, but false refusals rise from 4 to 6 of 108, past the 5% limit, because the refusal threshold was calibrated without filters. Filters can return only together with a threshold recalibrated on filtered scores.
- **Query rewriting and parent-child chunking were not built.** Each costs quota or a re-index, and nothing measured showed retrieval scope as the bottleneck; the agent attacks multi-hop questions directly.

Updated 2026-11-16: re-run with all 108 answerable items human-reviewed. The gain is now above zero on the human-reviewed group too; the decision stands on the refusal limit alone.

Updated 2026-11-20: the agent comparison supports leaving rewriting unbuilt for now. For 17 of the 21 multi-hop questions that one-shot RAG refused, the top 5 passages missed at least one relevant page (mean recall@5 0.50, against 0.64 for the 7 it answered; `retrieval_per_query` in `evaluation/results/refusal_calibration.json`). The gap is retrieval breadth, which a second search fixes, and a tool loop that searches again is already built.

Updated 2026-12-21: metadata filters stay off, although the refusal limit no longer blocks them (threshold calibrated on filtered scores: 2 of 108 false refusals against 3, MRR +0.024). The ranking gain put no more gold facts in front of the model (91 of 108 either way), and without a model the quoted answer held the reviewed fact less often (60 of 108 gold against 62, 29 of 57 walk against 32). Reverses the choice of 2026-12-18 to switch them on.

## 2026-12-04 — DRAFT: paste-to-fill leaves the UI, and the launch uses no LLM key

The Gemini terms allow only paid use for an app offered to users in the EEA, Switzerland or the UK, and that covers every call, not only the parsing of a pasted CV. So the app launches without a key: the eligibility check needs no model, chat answers with the extractive fallback, and `/profile/parse` returns 503. The paste-and-PDF screen is dropped from Phase 9 with it. The parser and its accuracy numbers stay in the repository. A paid key can come later; a PDF would then be read in the browser, text only, and never uploaded.

What it costs: the deployed app does not show model-written answers or the agent. Those are shown by the code and the committed evaluation results.

## 2026-12-04 — DRAFT: the German-grade estimate is shown and never decides

The report shows the modified Bavarian estimate with the formula and the student's own numbers, rounded to two decimals toward the worse grade, and says the university's conversion counts. No rule reads it: no covered programme publishes a German-scale minimum, and the official conversion is the university's. No ECTS conversion exists, shown or used.

## 2026-12-04 — DRAFT: a number the engine cannot read correctly is not compared

Two faults gave a false "meets". A grade outside its own scale was accepted (120 of 100), and subject credits in another unit were compared as if they were ECTS, so 160 non-ECTS credits passed a hard 60 ECTS rule. A grade must now lie between the lowest passing and the best grade, and subject credits are compared only when the unit is ECTS; otherwise the result is "unknown" and the university converts. I changed the expected results of H01, H02, H05 and A35 to match: the earlier labels agreed with the fault, which is why 40/40 did not show it.

I did not build per-programme subject-area boxes. The same area name is defined differently between universities, and the guard removes the false pass at a fraction of the work.

## 2026-12-05 — DRAFT: countries are picked from one list

The engine compares a rule's country names literally, so a typed "Indian" matched no rule and said nothing. The five country boxes are dropdowns from `data/eligibility/countries.json` (ISO 3166-1 short names in the engine's spellings, plus Kosovo), and a test requires every country named in the groups, finance and rule files to be selectable. Fuzzy matching was the alternative; a wrong match would be just as silent. The API itself still accepts any string.

## 2026-12-16 — DRAFT: retrieval is fixed in the index, measured by a funnel, at zero model calls

Four evaluation rounds with the model kept landing on the same answer: the model writes what retrieval gives it. So `make funnel` names, for each reviewed question, the first stage that loses its facts (candidates, rerank pool, gate, evidence). Four changes were kept, each measured on it alone. Gold facts that reach the passages the answer is written from went from 67 to 91 of 108.

- **Each chunk is indexed and reranked with a header** (university, programme, page title, section) in front of its text. 59% of university chunks never named their university, so a TUM fee and a Stuttgart fee looked the same to BM25, the embedder and the reranker. Only retrieval sees the header; the shown and quoted text is unchanged. The chunker counts header plus text against the model's 510-token limit, so nothing is truncated (627 -> 680 chunks). Gain: +7.
- **BM25 tokenizes prose, not code.** It drops question and function words and folds plurals ("fees" matches "fee"). The stopword list is hand-picked because library lists drop words that carry meaning here ("part", "full", "first"). BM25 holds the facts for 99 gold items instead of 86. Gain: +2.
- **At most two chunks from one page in the reranked result.** Neighbouring chunks of one page took slots a second page needed. Gain: +1, with fewer single-page answers.
- **Six evidence passages instead of four.** 17 items had the fact in the reranker's top 15 but not in the top 4. Gain: +14, none lost, at no extra call (longer prompts only).

Not done: query rewriting and per-part splitting (+1 when measured in PR C), a multilingual embedder for German-only pages (a deploy-size decision).

Updated 2026-12-30: eight passages instead of six, and search returns eight (the app asks for no number, so both settings must move together; a test holds them). Gold facts in the evidence went from 89 to 93 of 108 and walk facts from 43 to 44 of 57, none lost, ranking and refusals unchanged. It costs about a third more text per question. Seven passages would have given 91. Whether the written answers improve is not measured yet.

## 2026-12-26 — DRAFT: the 3D becomes a stage behind the page, driven by scrolling

The first 3D home page showed one detailed model town in a box, and scrolling did nothing to it. It is replaced, one pull request at a time, by a fixed stage of plain blocks that rebuilds for each section, with one long scene that checks a stored example application requirement by requirement. The results shown are calculated beforehand by the rules engine; the browser never decides anything. The page stays complete without 3D.

What it costs: the town, merged one day earlier, is deleted.

## 2026-12-27 — DRAFT: one accent colour, and it never means a result

The look is dark ink on a cool white page with gold as the only accent, Playfair Display for headings and Lato for text, all self-hosted. Gold marks what can be pressed or is chosen, and the sentence quoted from an official page. Green, red, blue and grey belong to the four results and always come with a word and an icon. I chose it from three colour sets and three font pairs on a clickable mock.

Gold on white is too pale for text (1.8 to 1), so it is only a fill with dark letters there; focus rings use a darker shade. `tokens.test.ts` checks every pair by day and by night.

## 2026-12-27 — DRAFT: nDCG counts a page once

The gold labels say which pages answer a question, but nDCG counted every relevant chunk. With at most two chunks per page in the result, a perfect ranking for a question answered by one long page could reach only 0.553, so the reranked mode looked worse than plain hybrid (0.527 against 0.586). Each page now counts once, at its first relevant chunk. Rankings, recall and MRR did not change; nDCG@5 is 0.852 with the reranker and 0.777 for hybrid.
