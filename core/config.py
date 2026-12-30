"""Settings loader. Everything tunable lives in config/settings.yaml; a handful
of env vars (keys, service URLs, model overrides) win over the file so deploys
don't need to touch the yaml."""

import os
from functools import lru_cache
from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

import yaml
from pydantic import BaseModel, Field

REPO_ROOT = Path(__file__).resolve().parent.parent
DEFAULT_CONFIG = REPO_ROOT / "config" / "settings.yaml"

try:
    from dotenv import load_dotenv

    load_dotenv(REPO_ROOT / ".env")
except ImportError:
    pass


class PathsCfg(BaseModel):
    registry_path: str = "sources/registry.yaml"
    manifest_path: str = "sources/manifest.json"
    raw_dir: str = "data/raw"
    processed_path: str = "data/processed/chunks.jsonl"
    index_dir: str = "data/index"
    extracted_dir: str = "data/extracted"  # LLM drafts (committed)
    verified_dir: str = "data/verified"  # human-verified records (committed)
    checked_dir: str = "data/checked"  # second-model cross-check of each draft (committed)
    # reviewed rule catalogue (committed); not in settings.yaml, whose hash the rule inventory pins
    rules_dir: str = "data/eligibility/rules"
    country_groups_path: str = "data/eligibility/country_groups.json"
    finance_rules_path: str = "data/eligibility/finance.json"
    feedback_dir: str = "data/feedback"  # notes sent to /feedback (gitignored: never committed, never in the image)


class CrawlCfg(BaseModel):
    user_agent: str = "StudyAbroadRAG/0.1 (+https://github.com/PranavMaheshwari06/Project_Rag)"
    delay_seconds: float = 2.0
    timeout_seconds: float = 30.0
    max_bytes: int = 20_000_000
    max_pdf_pages: int = 80


class ChunkingCfg(BaseModel):
    target_tokens: int = 512
    max_tokens: int = 1024
    overlap_ratio: float = 0.12
    min_section_tokens: int = 40
    model_token_limit: int = 510  # embedder max_seq_length 512 minus [CLS]/[SEP]


class RetrievalCfg(BaseModel):
    vector_backend: str = "memory"
    qdrant_url: str = "http://localhost:6333"
    collection: str = "germany_masters_chunks"
    dense_top_k: int = 20
    bm25_top_k: int = 20
    rrf_k: int = 60
    rerank_n: int = 10
    final_top_k: int = 6
    max_chunks_per_doc: int = 2  # in the reranked result: neighbouring chunks of one page must not fill it


class ModelsCfg(BaseModel):
    embed_model: str = "BAAI/bge-small-en-v1.5"
    rerank_model: str = "BAAI/bge-reranker-base"
    embed_batch_size: int = 16
    llm_model: str = "gemini-3.8-flash"
    llm_fallback_models: list[str] = []  # tried in order when a model's quota is exhausted
    # code defaults (not in settings.yaml: that file is hash-locked as a baseline input)
    llm_timeout_s: float = 60.0  # one provider request; a hung connection must not hold a request open
    llm_backoff_s: float = 2.0  # wait before the single retry of a 5xx or timeout
    llm_cooldown_s: float = 120.0  # a 429 benches that model this long (the provider's Retry-After wins), then it is retried
    llm_deadline_s: float = 90.0  # one complete() call, retries and fallbacks included; no new attempt starts after it
    # how long the model thinks before it answers; None = the model's own default. On 8 questions `low` took 2.9 s
    # (median) against 5.0 s and lost no fact. Every model in use must accept the value: the provider answers 400 to
    # one it does not support ("minimal" on gemini-3.8-flash), and a 400 is not retried. "none" is for local models
    llm_reasoning_effort: Literal["none", "low", "medium", "high"] | None = "low"
    # any OpenAI-compatible endpoint; Gemini by default
    llm_base_url: str = "https://generativelanguage.googleapis.com/v1beta/openai/"


class ExtractionCfg(BaseModel):
    delay_seconds: float = 30.0
    min_quote_words: int = 2


class GenerationCfg(BaseModel):
    refusal_threshold: float = 0.3
    max_evidence_chunks: int = 6
    max_sentences_per_chunk: int = 3
    # pasted text per chat request; a code default, because settings.yaml is hash-locked
    user_source_max_chars: int = 8000


class EvalCfg(BaseModel):
    gold_path: str = "evaluation/datasets/gold_qa.jsonl"
    k_values: list[int] = [5, 10]
    benchmark_out: str = "frontend/public/benchmark.json"
    readme_path: str = "README.md"
    calibration_out: str = "evaluation/results/refusal_calibration.json"
    audit_path: str = "data/audit/second_pass_audit.json"
    max_false_refusal_rate: float = 0.05
    # code defaults, like paths.rules_dir: settings.yaml is hash-locked
    # as a baseline input (data/eligibility/coverage_inventory.json)
    eligibility_cases_path: str = "evaluation/datasets/eligibility_cases.jsonl"
    eligibility_results_out: str = "evaluation/results/eligibility_baseline.json"
    bootstrap_resamples: int = 2000  # 0 turns the retrieval intervals off
    bootstrap_seed: int = 0
    ablation_out: str = "evaluation/results/ablation.json"
    llm_refusal_rows_out: str = "evaluation/results/llm_refusal.jsonl"  # one line per gold item
    llm_refusal_out: str = "evaluation/results/llm_refusal.json"
    auto_refusal_rows_out: str = "evaluation/results/auto_refusal.jsonl"  # `auto`, on top of the rows above
    auto_refusal_out: str = "evaluation/results/auto_refusal.json"
    injection_probe_out: str = "evaluation/results/injection_probe.json"  # live probe, recorded, not gated


class EligibilityCfg(BaseModel):
    # code defaults, like paths.rules_dir: settings.yaml is hash-locked as a baseline input
    max_targets: int = 13  # programmes per /eligibility/check request (plan section 5)
    parse_max_chars: int = 16000  # pasted text per /profile/parse request (plan section 5)


class AgentCfg(BaseModel):
    # code defaults, like EligibilityCfg: settings.yaml is hash-locked as a baseline input
    max_steps: int = Field(default=6, ge=1)  # LLM calls per question, the final answer included
    search_top_k: int = 3  # passages per search_sources call
    comparison_out: str = "evaluation/results/agent_comparison.jsonl"  # one line per (item, arm)
    summary_out: str = "evaluation/results/agent_comparison.json"


class ServeCfg(BaseModel):
    # code defaults, like EligibilityCfg: settings.yaml is hash-locked as a baseline input
    cors_origins: list[str] = ["http://localhost:5173", "http://127.0.0.1:5173"]  # env CORS_ORIGINS, comma-separated
    # requests per client address, 429 above them; the routes that search or call the LLM (/answer, /chat/stream,
    # /profile/parse) also have their own, stricter pair, because one search costs seconds of processor time
    rate_per_minute: int = 30
    rate_per_day: int = 500
    llm_per_minute: int = 6
    llm_per_day: int = 60
    # /search: no model writes, but one call keeps the search models busy for seconds and returns whole passages
    search_per_minute: int = 6
    search_per_day: int = 60
    # answers written by the model, per client; above them a question gets quoted passages, not an error
    written_per_minute: int = 1
    written_per_day: int = 3
    daily_llm_calls: int = 100  # global cost ceiling per UTC day, provider requests; env DAILY_LLM_CALL_CAP
    # one client's share of daily_llm_calls, in provider requests: a refused answer is not counted as written, and
    # an agent question can make 8 calls, so the answer count alone does not bound what one client spends
    llm_calls_per_client: int = 16
    max_body_bytes: int = 102_400  # a pasted text is at most eligibility.parse_max_chars (16,000)
    # searches running or waiting at once; the models serve one at a time, so each place is a few seconds of waiting.
    # Above it a question gets "busy, try again" at once. Checks, quota and cached answers do not search
    search_queue: int = Field(default=4, ge=1)
    request_deadline_s: float = 120.0  # no LLM attempt starts after this, per request
    # name of the header the trusted edge sets with the client address (CF-Connecting-IP, X-Forwarded-For);
    # unset = the socket address. Env CLIENT_IP_HEADER. Never trust a forwarded header you do not control.
    client_ip_header: str | None = None
    # /answer response cache (api/cache.py); 0 entries turns it off
    answer_cache_entries: int = 1000
    answer_cache_ttl_s: float = 86_400.0  # the corpus changes at most weekly, and a rebuild empties the cache
    # /feedback notes: kept this long (stated in docs/privacy-notice.md), and at most this many at once
    feedback_retention_days: int = 90
    feedback_max_entries: int = 1000
    feedback_per_day: int = 5  # per client, so one visitor cannot fill the store
    # load both retrieval models and run one search at startup, so /ready means the first answer is fast.
    # Off by default (tests); env WARM_UP_MODELS=1 turns it on (`make run` and the API image set it)
    warm_up_models: bool = False


class Settings(BaseModel):
    paths: PathsCfg = PathsCfg()
    serve: ServeCfg = ServeCfg()
    eligibility: EligibilityCfg = EligibilityCfg()
    agent: AgentCfg = AgentCfg()
    crawl: CrawlCfg = CrawlCfg()
    chunking: ChunkingCfg = ChunkingCfg()
    retrieval: RetrievalCfg = RetrievalCfg()
    models: ModelsCfg = ModelsCfg()
    generation: GenerationCfg = GenerationCfg()
    extraction: ExtractionCfg = ExtractionCfg()
    evaluation: EvalCfg = EvalCfg()
    llm_api_key: str | None = None

    def resolve(self, rel: str) -> Path:
        """Turn a repo-relative path from the yaml into an absolute one."""
        return REPO_ROOT / rel


_ENV_OVERRIDES = {
    ("retrieval", "qdrant_url"): "QDRANT_URL",
    ("retrieval", "vector_backend"): "VECTOR_BACKEND",
    ("models", "embed_model"): "EMBED_MODEL",
    ("models", "rerank_model"): "RERANK_MODEL",
    ("models", "llm_model"): "LLM_MODEL",
}


def _env_flag(name: str) -> bool | None:
    """None when unset. A typo fails at startup instead of silently leaving the flag off."""
    value = os.environ.get(name)
    if value not in (None, "0", "1"):
        raise ValueError(f"{name} must be 0 or 1")
    return None if value is None else value == "1"


def _lift_visitor_limits(serve: ServeCfg) -> None:
    """LOCAL_LIMITS=1, set only by `make run`: one developer may use the whole daily cap. Refused when the settings
    look like a public server, where it would let one visitor spend everyone's budget."""
    if os.environ.get("K_SERVICE"):  # Cloud Run sets it in every container
        raise ValueError("LOCAL_LIMITS is for your own machine: unset it on Cloud Run")
    if serve.client_ip_header:
        raise ValueError("LOCAL_LIMITS is for your own machine: unset it, or unset CLIENT_IP_HEADER")
    if any(urlsplit(o).hostname not in ("localhost", "127.0.0.1", "::1") for o in serve.cors_origins):
        raise ValueError("LOCAL_LIMITS is for your own machine: unset it, or keep CORS_ORIGINS to local addresses")
    serve.written_per_minute = serve.written_per_day = serve.llm_calls_per_client = serve.daily_llm_calls
    serve.llm_per_day = max(serve.llm_per_day, serve.daily_llm_calls)


def _use_own_llm_server(settings: Settings, url: str) -> None:
    """LLM_BASE_URL: another OpenAI-compatible server, such as a model on this machine. The Gemini key and the Gemini
    fallback models belong to Google's address and are never used here."""
    parts = urlsplit(url)
    local = parts.hostname in ("localhost", "127.0.0.1", "::1")
    if not parts.hostname or parts.scheme != "https" and not (local and parts.scheme == "http"):
        raise ValueError("LLM_BASE_URL must be an https address, or http on this machine")
    if not os.environ.get("LLM_MODEL"):
        raise ValueError("LLM_BASE_URL needs LLM_MODEL: that server does not know the default model")
    settings.models.llm_base_url = url
    settings.models.llm_fallback_models = []
    settings.llm_api_key = os.environ.get("LLM_API_KEY") or "none"  # the SDK wants a value; a local server ignores it


def load_settings(config_path: Path | None = None) -> Settings:
    path = config_path or DEFAULT_CONFIG
    raw = yaml.safe_load(path.read_text(encoding="utf-8")) or {}
    settings = Settings(**raw)
    for (section, field), env_name in _ENV_OVERRIDES.items():
        value = os.environ.get(env_name)
        if value:
            setattr(getattr(settings, section), field, value)
    origins = [o.strip() for o in os.environ.get("CORS_ORIGINS", "").split(",") if o.strip()]
    if origins:
        settings.serve.cors_origins = origins
    if any("*" in o for o in settings.serve.cors_origins):  # a deploy typo must not open the API to every site
        raise ValueError("CORS_ORIGINS must list exact origins; a wildcard is refused")
    if cap := os.environ.get("DAILY_LLM_CALL_CAP"):
        settings.serve.daily_llm_calls = int(cap)  # a typo fails at startup, not at the first request
    if (warm := _env_flag("WARM_UP_MODELS")) is not None:
        settings.serve.warm_up_models = warm
    settings.serve.client_ip_header = os.environ.get("CLIENT_IP_HEADER") or settings.serve.client_ip_header
    if _env_flag("LOCAL_LIMITS"):  # after the cap, the origins and the header, which it reads
        _lift_visitor_limits(settings.serve)
    settings.llm_api_key = os.environ.get("GEMINI_API_KEY") or None
    if effort := os.environ.get("LLM_REASONING_EFFORT"):
        if effort not in ("none", "low", "medium", "high"):
            raise ValueError("LLM_REASONING_EFFORT must be none, low, medium or high")
        settings.models.llm_reasoning_effort = effort
    if url := os.environ.get("LLM_BASE_URL"):  # last: it replaces the key set above
        _use_own_llm_server(settings, url)
    return settings


@lru_cache
def get_settings() -> Settings:
    return load_settings()
