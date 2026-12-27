# Project plan: Germany admissions and eligibility assistant

Status: living document. Last updated 2026-12-27. Phases 1–8.5 are complete and merged. Phase 9 (product UI) is built except the tracker. Phase 10 (deploy) is prepared, with visitor limits and a container image, but nothing is deployed yet.

**Build order:** 1 → 2 → 3 → 4 → **6 → 5** → 7 → 8 → 8.5 → 9 → 10 → 11 → 12 → 13. Phase 6 (eligibility engine) runs before Phase 5 (retrieval upgrades) because the engine is the product and needs only the verified records (decided 2026-10-13).

The eligibility engine is specified in [the engine spec](eligibility-engine-spec.md), including the schema gaps carried from Phase 3, the API and CLI, and its evaluation.

**Goal of the build:** a deployed, working system, shipped as soon as possible without lowering data quality: a live URL, a README with real evaluation numbers and an architecture diagram, a CI eval gate, an agent and an MCP server. Visual polish comes after deploy (Phase 13).

This repository started as a hybrid RAG service over technical documentation. It is being turned into an admissions and eligibility assistant for international students applying to master's programmes in Germany. The hand-written retrieval core is kept; the corpus, extraction, eligibility logic, agent, UI and deployment are new. `DECISIONS.md` records the reasoning behind each major choice.

## 1. The product

A student enters a profile. For a shortlist of German programmes the system shows:

- which published requirements they **meet, miss, or have not provided**, each with a citation;
- what to fix;
- the visa and financial-proof rules and the scholarships that apply.

The student can also chat freely. Answers link to the official pages they cite. When a source does not cover a question, the system says so.

### Architecture (end state)

```mermaid
flowchart LR
    subgraph Offline["Offline, run by the maintainer"]
        REG[sources/registry.yaml] --> CR[crawler<br/>robots.txt, delay, cache]
        CR --> RAW[data/raw + manifest.json]
        RAW --> ING[parse, clean, chunk<br/>+ metadata]
        ING --> IDX[dense + BM25 indexes]
        ING --> EXT[LLM extraction<br/>quote check]
        EXT --> CHK[second-model<br/>cross-check]
        CHK --> REV[review<br/>human or second pass]
        REV --> REQ[verified requirements JSON]
    end
    subgraph Online["Online, per request"]
        P[profile form or<br/>pasted CV] --> RE[rules engine<br/>deterministic]
        REQ --> RE
        Q[chat question] --> AG[agent<br/>tool-use loop]
        AG --> RET[hybrid retrieval<br/>RRF + rerank + filters]
        IDX --> RET
        AG --> RE
        RE --> EXP[LLM explanation<br/>with citations]
        RET --> EXP
        EXP --> UI[report + process panel + chat]
    end
```

The LLM extracts and explains. The rules engine decides eligibility.

## 2. Key decisions

### 2.1 Why Germany only
This is a scope decision, stated once on the coverage page and in the README:

- The maintainer studies in Germany, so the sources and edge cases can be checked first-hand.
- The German system is rule-based (uni-assist, APS for some nationalities, a blocked account, grade conversion). It maps cleanly onto a deterministic rules engine, which is the core design choice of the project.
- Germany is one of the largest destinations for international master's students and most public universities charge little or no tuition (exceptions such as TUM and Baden-Württemberg's fees for non-EU students are exactly the kind of detail the report must cite).
- Depth beats breadth for a verified product: every programme record is verified against its official pages (by hand, or by a second pass with a sampled audit), so a few countries done badly would be worse than one done well.

A question about another country gets a coverage-aware refusal ("I only cover studying in Germany") and no foreign links: the product cannot vouch for another country's portals, so it names none (changed 2026-11-30 from "plus the official portal link"). The pointer is rule-based (`generation/coverage.py`) and evaluated in `evaluation/results/coverage_probe.json`. Adding a country later would mean new sources and a schema mapping; it is out of scope.

### 2.2 Eligibility report, not an admission probability
- **Not offered: a probability of admission.** There is no public admissions-outcome data, and selection committees change their criteria from year to year. A number like "72% chance" would be invented.
- **Offered: an eligibility and gap report against published requirements.**
  1. **LLM structured extraction.** Each programme page becomes a `ProgramRequirements` record: minimum grade and scale, required degree or field, ECTS/credit prerequisites, IELTS/TOEFL/Duolingo minimums, GRE/GMAT, APS, work experience, deadlines, fees, documents. Each field cites its source span.
  2. **Automatic checks.** A field survives only if its verbatim quote is found in the page it cites. A second model from a different family then cross-checks every field (correct / wrong / partial / missed / not published / unsure) and may propose a fix; a proposed fix must pass the same schema and quote check, or it is shown as invalid.
  3. **Verification, in two tiers recorded on each record (`tier`).** `human`: a review screen shows each field next to its quote, the full page, the automatic warnings and the cross-check verdict, and every field is ticked by hand before Save (6 programmes). `second_pass`: every field is re-read against its cited pages in a second pass and saved through the same Save path, which re-runs the schema and quote check, without a hand tick (7 programmes); a seeded sample of its stated fields is audited by hand (35 of 69 fields audited; six strict findings corrected, with historical scores retained). A re-save keeps the tier; promotion to `human` is a deliberate hand edit. The verified records are both the product data and the gold evaluation set.
  4. **Deterministic rules engine.** It compares the profile with the requirements. Each requirement returns `meets`, `does_not_meet`, `unknown` (missing info) or `not_published`. The LLM never decides eligibility; it only extracts and explains.
  5. **Deterministic tools** for grade conversion (the modified Bavarian formula) and test-score equivalence where officially published.
  6. **Competitiveness is qualitative and cited.** If a page says "typically admitted students have…", we quote it.
- **Numbers in the report, with no invented weights:**
  - A count: "6 of 8 published requirements met · 1 not met · 1 missing info".
  - A margin on every numeric criterion: "IELTS 6.5 vs 7.0 required → short by 0.5".
  - A hard/soft flag per requirement ("must" vs "recommended"). One unmet hard requirement makes the headline "Not eligible as published", whatever the count.
  - No weighted single score.
- **Scope:** master's programmes in CS, Data Science and AI. Requirements are per programme, so a fixed field keeps the workload bounded. Adding fields later is data work, not code.

### 2.3 The whole journey, not only admission
Visa rules are national but connect to the university at specific points. Each stage comes from official sources.

| Stage (`stage` in the registry) | Germany | University-specific link |
|---|---|---|
| Before applying (`before_applying`) | APS (some nationalities), uni-assist or direct application, language tests | Programme requirements and deadlines |
| Admission → visa document (`visa_document`) | Admission letter, national D visa application | The university issues the letter the visa depends on |
| Visa and funds (`visa_funds`) | Blocked account, health insurance | Fees and cost of living differ by university and city |
| Arrival and during study (`arrival`) | City registration (Anmeldung), residence permit, work-hour limits | City of the university |
| After graduation (`after_graduation`) | 18-month job-seeker residence permit, EU Blue Card route | Some depend on the degree |

- The **funds check** is a deterministic rule: the funds the student enters per proof route are compared with the cited required amount, with a margin and a citation. Only a lone blocked account is compared; any other route or a combination is left to the embassy, because no rule for combining proofs is published.
- **Extensions and status changes** are answered as cited official procedure only, never as personal advice.
- **City-level offices** (for example foreigners' offices) are covered only for the cities of covered universities.

### 2.4 Profiles: no accounts, privacy by design
- The profile form covers nationality, degree, grade and scale, field, credits, language tests, GRE, work experience, budget and intake.
- Filling the form from a pasted CV is built and measured in the backend, but it is not in the UI: it was dropped on 2026-12-04, when the launch was planned without a model key. A model on the user's own machine is being tested for it, so a CV would not have to leave that machine.
- The profile lives only in the browser tab (session storage) and is sent when a check runs, or with a question if the user ticks that box. The server is stateless: no auth, no database of personal data, no profile fields in logs.

### 2.5 "Show the whole process" view
Each request streams its steps (SSE) into a process panel with a "simple / show the work" toggle:

1. **Input understood**: each extracted profile field next to the literal span of text it came from, and a list of the fields that were dropped because no span supported them (no model confidence score: a span either is in the text or is not).
2. **Sources retrieved**: documents found, crawl dates, retrieval scores (the existing score trace on `RetrievedChunk`).
3. **Rules checked**: per criterion, your value → required value → verdict → citation.
4. **Explanation**: written answer pointing back to the rows above.

The form skips step 1; a chat question goes through the agent's tool calls, each shown as a step.

### 2.6 User-typed text
Three kinds of user text, never mixed:

1. **Extra facts about themselves**: extracted into profile fields, confirmed, then checked.
2. **A source for a programme we do not cover: pasted text only, no URL fetching.** Used for that request only, never added to the corpus or cached, labelled "user-provided, not verified", and treated strictly as data (prompt-injection guardrails apply). This removes the SSRF surface and any dynamic scraper.
3. **"This answer is wrong" feedback**: stored only with explicit consent and without the profile (answer id, source id, note). It goes into a review queue; the maintainer checks it against the official page and fixes the verified data or the gold set.

## 3. LLM provider and deployment

### 3.1 LLM
Development uses the **Gemini free tier** (Google AI Studio key, no billing); the public launch uses a **paid key with a hard spending cap**, because the provider allows only its paid tier for apps offered in the EEA, Switzerland and the UK. Both go through Gemini's OpenAI-compatible endpoint. `generation/llm_client.py` is the only module that touches the SDK, so the provider stays swappable. The endpoint (`models.llm_base_url`), model (`models.llm_model`) and the `GEMINI_API_KEY` variable were wired in Phase 3; with no key the app uses the extractive fallback.

- The key goes in `.env` as `GEMINI_API_KEY`. It is never committed or pasted into chat.
- Free-tier rate limits and model names change; re-check them at build and deploy time rather than hard-coding assumptions. Measured in October 2026: about 20 requests per day **per model**, about 1 minute per extraction call, and occasional 503 overloads. A fallback list (`models.llm_fallback_models`) moves to the next model on a 429. The deployed chat therefore needs response caching and the fallback list (Phase 8).
- Free-tier prompts may be used by the provider to improve its products. Public university pages are fine. **Do not send real personal profiles through it during development**, and say so in the privacy notice for the hosted demo.
- Cost control is request-based: 3 written answers a day and 1 a minute per visitor, 16 provider calls a day per visitor, and 100 a day for everyone. Above a limit the visitor still gets the official passages, quoted and cited (`GET /quota` says what is left).
- One model writes the answers, with a low thinking level because the questions need reading, not long reasoning. Answers are cached. No model grades another model: evaluation uses reviewed facts and plain code.
- Extraction runs once locally and its results are committed as JSON. Deploys never re-run it.
- A small open-weight model on a local machine is being compared with Gemini as an offline option. It is not planned for the public site.

### 3.2 Hosting (decided 2026-12-09)

| Part | Option | Notes |
|---|---|---|
| Frontend | Cloudflare Pages | Static hosting with a free subdomain. |
| Backend + models | Google Cloud Run (container, scales to zero) | Sleeps when idle, so the first request is slow; the UI shows a start-up screen. A paid Hugging Face Space is the fallback. |
| Vector store | In-process NumPy (or Qdrant local mode) | A few thousand chunks fit in memory. |
| LLM | Gemini, paid key with a cap | See 3.1. |

The reranker size is an evaluation decision: bge-reranker-base is measured against a smaller cross-encoder, partly for cold-start time. Allowed browser origins are set with `CORS_ORIGINS`; a wildcard is refused.

### 3.3 After launch
The app runs on the hosts and does not need a laptop. Updates are automated with one deliberate human step:

1. A weekly scheduled GitHub Action re-crawls every source and detects changes by content hash.
2. For changed pages it re-runs extraction and opens a pull request showing the page diff and changed fields.
3. The maintainer reviews and merges (about 10–20 minutes a week). Publishing an extracted visa or fee change without a human check is how a trusted tool starts giving wrong answers.
4. The merge triggers CI (tests, evaluation-regression gate, index rebuild) and, if green, auto-deploys.
5. Answers built on pages that failed to re-crawl or are older than N days are shown as "may be outdated".
6. Dependabot opens dependency PRs and a free uptime check pings the backend.

## 4. Security, privacy and EU considerations
Engineering due diligence, not legal advice; have a lawyer review it before any commercial use.

- **Data minimisation:** profiles stay in the browser; the server is stateless.
- **IP addresses are personal data under GDPR.** Rate limiting keeps hashed IPs in memory only (24 h or less), never on disk. Logs carry a request id, latency and usage, not IPs or profile fields.
- **No tracking cookies or analytics.** The browser tab holds what the user entered and forgets it when it closes. A plain-language privacy notice page is included.
- **Third-party processors are disclosed:** request content is sent to the LLM provider; the hosting region is stated.
- **Feedback storage** is opt-in, contains no profile, can be deleted on request, and has a retention limit.
- **EU AI Act:** AI systems that determine access or admission to education are high-risk. This tool is a self-service information aid and makes no decision for any institution; the UI and README say so. Transparency duties are met: clearly labelled as AI, answers cite sources, and every report carries a "not official advice; confirm with the university or embassy" note.
- **Application security:** secrets only in host environment variables, secret scanning and dependency audit in CI, CORS locked to the frontend domain, input size limits, agent tools read-only (so injected text cannot trigger actions), PDF parsing size and page limits.
- **Content and licensing:** respect robots.txt and site terms. Sites that block bots (for example a "verify your browser" wall) are dropped, not worked around. Text is stored for retrieval but only short excerpts are shown, always with a link to the source.

## 5. Scope

**One milestone: Germany, taken end to end and deployed.** Country rules and journey stages, DAAD, uni-assist and APS, through all phases.

- **Pilot universities (5), Phase 2:** TUM, RWTH Aachen, TU Berlin, Saarland University, TU Dresden. The pipeline is built and checked on these first.
- **Pilot programmes (8):** TUM M.Sc. Informatics and M.Sc. Data Engineering and Analytics; RWTH M.Sc. Computer Science and M.Sc. Data Science; TU Berlin M.Sc. Computer Science; Saarland M.Sc. Computer Science and M.Sc. Data Science and Artificial Intelligence; TU Dresden M.Sc. Computer Science. `sources/registry.yaml` is the authoritative list.
- **Batch 2 (3 universities, 5 programmes), end of Phase 3:** KIT (M.Sc. Computer Science, M.Sc. Computational and Data Science), TU Darmstadt (M.Sc. Computer Science, M.Sc. Artificial Intelligence and Machine Learning), University of Stuttgart (M.Sc. Computer Science; its AI / Data Science master's is German-taught). Each was checked against the live site and robots.txt. The earlier candidates LMU, Bonn, Tübingen and Mannheim were cut on 2026-10-13 to reach deployment sooner; they are long-tail work.
- **Registry gap pages (Phase 3):** pages the pilot programmes link to but did not have: RWTH deadlines, international master's application, language rules and the per-programme language PDF; TUM language certificates.
- **Total after Phase 3:** 8 universities, 13 programmes, 72 sources. Phase 4 adds the Dresden contribution page and Stuttgart English-proof PDF: 74 sources, 600 chunks.
  - **Why the end of Phase 3:** extraction and the review screen are proven on the pilots first, so adding a university is cheap. Batch 2 lands before the Phase 4 evaluation baseline, so the gold set, the Phase 5 ablations and the deployed demo all run on the corpus that ships. More universities also means more programme pages that read alike, which is where metadata filters and reranking have to prove their value.
- **Long tail:** further universities are data-only work after deployment (registry entries, crawl, extract, verify). No code changes.
- **Coverage tiers (what a user sees):**
  1. **Country rules** (APS, uni-assist, visa, blocked account, health insurance, residence permit, job-seeker permit) answer for any German university.
  2. **The full eligibility report** covers only verified programmes.
  3. **An uncovered programme or university** (for example Passau or Regensburg) gets a "not covered yet" notice, the tier-1 rules, a DAAD programme-database link and the paste-text unverified check. Its requirements are never invented.
  4. **Another country** gets "I only cover studying in Germany" and no foreign links (see 2.1).
  - Built 2026-11-30 for refused questions: tiers 3 and 4 are a fixed note with registry links attached to the refusal (`coverage` in the answer event), detected by rules, never by the LLM; the answer stays refused and `auto` does not escalate it. Updated 2026-12-07: a note stops the agent only when the stricter rule agrees.
- **No fragile scrapers.** Fetch registry URLs, cache raw HTML/PDF, convert to text, run LLM extraction over the text. Tables use pdfplumber. No per-site CSS selectors.

**Demo reliability:** the frontend pings `/health` on load and shows an honest wake-up status. 2–3 precomputed demo profiles ship as static JSON so a full report renders even when the backend is asleep or the quota is hit.

**UI:** plain CSS with design tokens and self-hosted fonts, no component library. A 3D stage (three.js) is decoration only: the page is complete without it. Accessibility checks run in CI.

## 6. Target structure

Each folder is tagged with the phase that builds or changes it.

```
sources/registry.yaml   every source URL + country, layer (rules|scholarship|university), stage, uni,
                        programme (2); manifest.json records each crawl (2)
ingestion/              registry loader, polite crawler (robots.txt, per-host delay, cache, crawl date,
                        content hash), HTML+PDF parsing, cleaner, chunker, metadata on every chunk (2)
extraction/             LLM -> ProgramRequirements (pydantic, every field cited), quote check,
                        review screen; drafts, cross-checks and verified JSON committed (3).
                        Scholarship schema deferred until the agent needs it (7)
eligibility/            profile schema, rules engine, grade conversion, funds check
                        (pure Python, fully unit-tested) (6)
retrieval/              hybrid core kept (dense + BM25 + RRF + rerank); add metadata filters,
                        chunk headers, page cap (5, 9)
agent/                  hand-rolled tool-use loop, step budget, refusal (7)
generation/             LLM client (OpenAI-compatible, Gemini base_url) (3), structured answers,
                        citations, guardrails (8)
evaluation/             retrieval gold set + validator, extraction accuracy, refusal/coverage probes (4),
                        eligibility verdict accuracy on synthetic profiles (6), answer
                        usefulness on reviewed facts, cost/latency (8, 9)
api/                    SSE streaming, rate limit + request cap, cache, tracing, usage per request (8)
frontend/               home, profile form, eligibility report, chat with sources and process
                        panel, example report, privacy page (9)
ops/                    Dockerfile, docker-compose (local), GitHub Actions (lint, tests, build, eval
                        gate) (8), deploy to Cloud Run + Cloudflare Pages, weekly re-crawl (10)
mcp_server/             MCP server exposing the agent's tools (search_sources, get_requirements,
                        check_eligibility, convert_grade, find_scholarships) (11, after deploy)
data/extracted/         LLM drafts, one per programme (3)
data/checked/           second-model cross-check per draft: the audit trail (3)
data/verified/          verified records with a tier (human | second_pass): product data and gold
                        data (3, tier added in 4)
data/audit/             sampled audit sheet and result for the second_pass tier (4)
```

## 7. Phases

Each phase ends runnable and measured. A phase starts only when the previous one meets its "Done when" line and is committed. Rows are in build order (Phase 6 before 5).

| # | Phase | What gets built | Done when |
|---|---|---|---|
| 1 | Clean base | Done: reranker normalisation, test isolation, `vite-env.d.ts`, CI workflow, stale docs removed | Merged |
| 2 | Sources and ingestion | Source registry checked against live sites; polite crawler (robots.txt, cache, crawl date); HTML/PDF parsing; chunks with metadata; journey-stage sources, on the 5 pilot universities | `make crawl/ingest/index` run clean; tests green. Merged |
| 3 | Extraction + batch 2 | Done: Gemini `base_url` + model fallback, `ProgramRequirements` with cited fields, `make extract` with quote check, second-model cross-check (`data/checked/`), review screen (`make review`). Registry gap pages and batch 2 (KIT, TU Darmstadt, Stuttgart) crawled, extracted, cross-checked and verified | `ls data/verified \| wc -l` = 13 (all registry programmes) and committed. Merged |
| 4 | Eval baseline | Verification tiers (`human` / `second_pass`) and a seeded sampled audit of the `second_pass` tier; extraction accuracy (LLM draft vs verified, cross-check precision and recall); a model-drafted gold set (104 items) with refusal and coverage probes, `author` / `reviewed_by` recorded per item, and a label validator; first benchmark numbers with the four retrieval modes split by kind; refusal calibration on the probes. Synthetic profiles moved to Phase 6 | Complete locally: `make eval` prints overall/per-kind numbers for all four modes, extraction accuracy and calibrated refusal counts. Merged |
| 6 | Eligibility engine | Profile schema, rules engine, grade conversion, funds check, hard/soft flags, margins, entrance-test country conditions, paste-to-fill; ~40 synthetic profiles with expected verdicts (moved from Phase 4) | Verdicts correct on the 5 profiles; engine fully unit-tested. Progress 2026-11-06: merged: engine primitives, grade conversion, the CLI, rule files for all 13 programmes, area summaries, an explicit "no GRE/GATE" answer, deadline and test-age checks, a cited visa funds rule, no-minimum-published info rules, a reported university assessment for TU Berlin and KIT CDS, the evaluation harness, the API and paste-to-fill. All 19 pending rules are now human-reviewed. 2026-11-12: the 40 frozen cases (5 maintainer, 35 assisted) agree 40/40 headlines, 213/213 criteria, 0 false-positive headlines; the TUM `english` field was corrected after the `<main>` parser fix and saved through the Save path, the rule hashes rebound and the inventory lock refreshed. 2026-11-13: deadline rules for ten more programmes reviewed by hand (TU Berlin has no deadline page in the registry). Done |
| 5 | Retrieval upgrades | Metadata filters; query rewriting and parent-child only if time allows; ablation table; each kept only if the benchmark improves | Ablation table committed; only upgrades that beat the baseline remain. Done 2026-11-12: `<main>` parser fix, bootstrap intervals, metadata filters with a rule-based detector, multi-hop gold grown to 28, ablation committed; filters stay off (see the README ablation section); query rewriting and parent-child not built |
| 7 | Small agent | Tool-use loop over the existing functions (search, get_requirements, check_eligibility, convert_grade; find_scholarships optional) with a step budget; compared with one-shot RAG on multi-hop questions | Agent beats one-shot RAG on the multi-hop eval subset. Progress 2026-11-13: tool loop with a six-call budget, four read-only tools and cited answers merged; `make compare-agent` scores both on the 28 human-reviewed multi-hop items (cited-document recall, paired bootstrap). Done 2026-11-20: real run on 28 pairs (second run, after the loop fix), doc_recall agent 0.786 vs one-shot 0.125, difference +0.661 [+0.482, +0.821]; most of the gap is one-shot refusals (22/28, made by the model rather than the score gate, mostly because the retrieval missed a page), see the README |
| 8 | Production layer | SSE streaming of the process; answer contract (uncited output refused, one bounded repair); injection guardrails; response cache; rate and request caps including a global daily LLM-call cap; tracing as structured logs (no vendor); model fallback that recovers after a quota reset; chat mode `auto` (one-shot first, the agent only when one-shot refuses); user-source path; feedback queue; privacy notice; Docker; CI eval gate | Docker run verified; injection attempts handled; CI gate green. Done 2026-11-25 (#53-#65): `make docker-smoke` 7/7; live injection probe 0/10 obeyed; `auto` default: 0 of 80 answerable refused as the script counts (12 of the 14 recovered replies give the fact), probes 13 refused plus d25 answered without a chance estimate |
| 8.5 | Stabilization | Test-isolation fix; coverage pointer for out-of-scope questions; Docker and live-key check on main; paste-to-fill span fix; three data gaps closed; security and FastAPI review of the backend with fixes; load test; README rewrite | Done 2026-11-30 (#66-#70): full suite 913 passed; probes 9/9 pointers; gate 40 checks incl. `auto` and coverage blocks; eligibility 40/40; load test 5 clients 0 errors, 25 clients no crash (CPU queue recorded) |
| 9 | Product UI | On the maintainer's templates and design system (not a throwaway plain UI): profile form (paste-to-fill and CV PDF upload dropped 2026-12-04, when the launch was planned without a model key), eligibility report, live process panel (SSE steps), chat with citations, coverage page, dashboard. A local-first tracker (shortlist, saved reports, saved answers in the browser, export/import) with a next-step planner (deterministic: steps from the report's gaps, the cited deadlines and the stage pages; a date only when a source publishes one) and an `.ics` export of the deadlines, with a typed schema that Phase 12 can sync unchanged. Demo profiles as static JSON. Wireframes approved before code; needs the product name | Wireframes approved; every screen works against the real API; the tracker survives a reload and round-trips through export/import. Progress 2026-12-27: home, check, report, example, ask and privacy work against the real API; the tracker, coverage page and dashboard are not built, and evaluation numbers are on the home page and in the README |
| 10 | Deploy and showcase | Cloud Run and Cloudflare Pages, weekly re-crawl, a paid key with a spending cap and strict visitor limits (above them, quoted passages instead of an error), a blind test set run once after all tuning, model warm-up with `/ready` gated on it, hosted data delivery, Cloudflare security check (client-IP header only behind the edge), load test against the live URL | Public URL serves a cited answer and an eligibility report; load test re-run live; the README leads with the blind result. Progress 2026-12-27: limits, `/quota`, the image and security scans merged; not deployed |
| 11 | MCP server (after deploy) | MCP server exposing the agent's tools | Same tools usable from an MCP client |
| 12 | Accounts and tracker sync | Spec and threat model first. Managed auth (EU region, email magic link), Postgres with row-level security, the tracker synced from the Phase 9 schema, deadline reminder emails, "paste an email" status updates (paid tier, every extracted field quoted from the pasted text, confirmed by the student before it changes anything); reading the student's inbox is out of scope (privacy, restricted-scope review, a missed email means a missed deadline); GDPR export and delete, retention, privacy notice rewrite, data-processing agreements. The rules engine stays stateless | Threat model reviewed; a user's data is reachable only by that user (tested); export and delete work |
| 13 | UI polish (after deploy) | Animation and UX pass | Polished UI deployed; no regression in the eval gate |

## 8. Carried over from the earlier review
Items from the October review that still apply and are folded into the phases above:

- Reranker: explicit activation (done in Phase 1); recalibrate the refusal threshold with real scores (Phases 4–5).
- Cleaner: do not strip comments or collapse blank lines inside fenced code (Phase 2).
- Chunking: respect model token limits (bge-small: 512 tokens); keep parent context for display (Phases 2 and 5).
- Answer contract: reject or repair empty, uncited or invalid-citation LLM output; add refusal reasons (Phases 3 and 8).
- Evaluation: validate gold labels and add refusal probes (done in Phase 4: `scripts/validate_gold.py`, 9 refusal and 5 coverage items); warm models before timing and report sample counts (done in Phase 4).
- Serving: readiness vs liveness on `/health`; rate limits and request deadlines; `/ingest` and `/evaluate` become admin or job-only (Phase 8).
- Tests: no test may write real data, README or benchmark files, or call a paid provider (Phase 1 started this).
- Deployment: same-origin or configurable API base and CORS; benchmark published as a build artifact, not an API write (Phase 10).

## 9. Constraints
- No LangChain or LlamaIndex; the LLM SDK is used directly through the thin client.
- Settings stay in `config/settings.yaml`.
- Each feature leaves a runnable check or test behind.
- The LLM never makes the eligibility decision.

## 10. Verification (end state)
- `make test` and CI are green.
- `make crawl ingest index eval` produces non-PENDING numbers that the dashboard renders.
- Extraction accuracy and eligibility-verdict accuracy are reported against the verified gold data.
- The deployed URL serves a streamed, cited answer and an eligibility report for a typed profile.
- After deploy (Phase 11): the MCP server works from an MCP client.

## 11. Open items
- Long tail of further German universities (LMU, Bonn, Tübingen, Mannheim first): after deploy.
- Content-hash noise: some pages change their raw hash without a text change; hash the cleaned text before the Phase 10 re-crawl relies on it.
- A cross-check file records no link to the draft it checked; it must be re-run after every re-extraction.
- Hosted data: the corpus and indexes are gitignored, so they travel inside the container image, which is built locally.
- Cloudflare security check (headers, WAF and rate rules, TLS, origin lockdown) after the full platform is deployed in Phase 10.
- LLM concurrency cap (Phase 10, sized by the live load test): all sync routes share one worker thread pool, and an LLM or streamed request can hold a thread up to `request_deadline_s` (120 s). A stalled provider could then queue every other route. Add a bounded number of LLM slots that answers 503 with `Retry-After` when full, and test it under the load test. Found in the Phase 9 API security pass.
- Origin lockdown before setting `CLIENT_IP_HEADER` (Phase 10): the header is trusted only if the API is reachable through the edge alone; otherwise a client can choose its own rate-limit key. Since the Phase 9 security pass, a value that is not an address falls back to the socket address.
- Dependency advisories: Pillow 13 and soupsieve 4 are in and the base image is pinned by digest (2026-12-14). transformers 5 and sentence-transformers 5 wait until after launch, with a benchmark re-run; the ignored advisories are listed with reasons in the CI workflow.
