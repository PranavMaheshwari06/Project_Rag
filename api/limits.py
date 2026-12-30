"""Abuse and cost limits for a public demo. In memory, one worker: a restart resets the counters and a
second worker would double the allowance (fine for one container; a shared store is the upgrade).

- Per-client request windows (per minute and per day), a stricter pair for the routes that call the LLM.
- Answers written by the model, per client: a few a day and one a minute. Checked before a question's first provider
  request and counted when the answer is given, so refused, cached and quoted replies are free.
- A global daily LLM-call cap: the cost ceiling in code, so spend stops whatever the provider budget alert does.
  It is enforced per provider request (see `Limits.take_call`), so a request that reaches it is cut off mid-way;
  each client may spend only `llm_calls_per_client` of it, so one client cannot use it up for everyone.
  On a question, either of these two or the answer count ends in quoted passages (generation.answer_generator), not
  in an error; `GET /quota` says what is left.
- Body-size cap: a POST must declare its length and stay under `serve.max_body_bytes`; chunked bodies are refused.
- Client address: the socket address, or the header named by `serve.client_ip_header` when a trusted edge
  (Cloudflare, a proxy) sets it. IPv6 is keyed by its /64. Counters hold only a salted hash of it; it is never logged.
All windows are fixed windows: a client can burst up to twice its allowance across a boundary."""

import hashlib
import ipaddress
import math
import secrets
import threading
import time
from typing import Literal

from fastapi import Request
from pydantic import BaseModel
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.responses import JSONResponse

from core.config import ServeCfg
from core.exceptions import TooManyRequestsError
from core.metrics import current_usage

_now = time.time  # module-level so tests can drive the clock
_SALT = secrets.token_bytes(16)  # per process: the hashes mean nothing outside it
MINUTE, DAY = 60, 86400
QUOTA_MSG = "demo quota reached for today, come back tomorrow (UTC)"
OVERFLOW = "~overflow"  # where new clients go once the table is full
QUESTION_PATHS = {"/answer", "/chat/stream"}  # the routes that give a written answer
MAX_CONTENT_LENGTH_DIGITS = 12  # about 1 TB: anything longer is malformed, and int() on thousands of digits raises


def _to_next(now: float, size: int) -> float:
    return size - now % size


class Window:
    """Fixed-window counters per key, for a per-minute and a per-day limit."""

    def __init__(self, per_minute: int, per_day: int, max_keys: int = 100_000):
        self.per_minute, self.per_day, self.max_keys = per_minute, per_day, max_keys
        self._hits: dict[str, list[int]] = {}  # key -> [minute id, hits, day id, hits]
        self._lock = threading.Lock()  # sync routes run in a thread pool
        self._calls = 0

    def _record(self, key: str, now: float) -> list[int]:
        """This key's counters, rolled over to the current minute and day. Call it with the lock held."""
        minute, day = int(now // MINUTE), int(now // DAY)
        self._calls += 1
        if self._calls % 1000 == 0:  # drop yesterday's keys now and then
            self._hits = {k: v for k, v in self._hits.items() if v[2] == day}
        rec = self._hits.get(key)
        if rec is None and len(self._hits) >= self.max_keys:
            # a flood of distinct addresses must not grow memory without bound: late newcomers share one
            # bucket, so under attack they are limited together (fail safe) while known clients are unaffected
            key = OVERFLOW
            rec = self._hits.get(key)
        if rec is None or rec[2] != day:
            rec = self._hits[key] = [minute, 0, day, 0]
        if rec[0] != minute:
            rec[0], rec[1] = minute, 0
        return rec

    def hit(self, key: str, n: int = 1) -> None:
        """Count `n`, or raise if the key is at a limit; n=0 only checks."""
        now = _now()
        with self._lock:
            rec = self._record(key, now)
            if rec[3] >= self.per_day:
                raise TooManyRequestsError(QUOTA_MSG, _to_next(now, DAY))
            if rec[1] >= self.per_minute:
                raise TooManyRequestsError("too many requests, wait a minute and try again", _to_next(now, MINUTE))
            rec[1] += n
            rec[3] += n

    def count(self, key: str) -> None:
        """Count one that has already happened: never raises, even past the limit."""
        with self._lock:
            rec = self._record(key, _now())
            rec[1] += 1
            rec[3] += 1

    def left(self, key: str) -> tuple[int, int]:
        """(this minute, today)"""
        with self._lock:
            rec = self._record(key, _now())
            return max(0, self.per_minute - rec[1]), max(0, self.per_day - rec[3])


class DailyCap:
    """Provider requests sent today (UTC), all clients together. `check` refuses an LLM request that has not
    started; `take` is called before every provider request it sends (core.metrics.record_call), so a request that
    reaches the cap is stopped at the next call. Overshoot is at most one call per request in flight."""

    def __init__(self, limit: int):
        self.limit, self.used, self._day = limit, 0, int(_now() // DAY)
        self._lock = threading.Lock()

    def _gate(self, spend: int) -> None:
        with self._lock:
            day = int(_now() // DAY)
            if day != self._day:
                self._day, self.used = day, 0
            if self.used >= self.limit:
                raise TooManyRequestsError(QUOTA_MSG, _to_next(_now(), DAY))
            self.used += spend

    def check(self) -> None:
        self._gate(0)

    def spent(self) -> bool:
        try:
            self.check()
        except TooManyRequestsError:
            return True
        return False

    def take(self) -> None:
        self._gate(1)


class Quota(BaseModel):
    """What is left of this client's written answers today, for the Ask screen."""

    # ok: the next question can get a written answer; minute: one was given this minute; used_up: this client's are
    # spent for today; everyone: the cap shared by all visitors is; off: no language model is configured
    state: Literal["ok", "minute", "used_up", "everyone", "off"]
    left: int
    limit: int
    retry_after_s: int  # until written answers are back; 0 when they are not gone, or never come


class Limits:
    def __init__(self, cfg: ServeCfg):
        self.any = Window(cfg.rate_per_minute, cfg.rate_per_day)
        self.llm = Window(cfg.llm_per_minute, cfg.llm_per_day)
        self.search = Window(cfg.search_per_minute, cfg.search_per_day)
        self.written = Window(cfg.written_per_minute, cfg.written_per_day)
        self.feedback = Window(cfg.feedback_per_day, cfg.feedback_per_day)
        self.cap = DailyCap(cfg.daily_llm_calls)
        self.client_calls = Window(cfg.llm_calls_per_client, cfg.llm_calls_per_client)  # a per-day share only
        self.ip_header = cfg.client_ip_header
        self.deadline_s = cfg.request_deadline_s

    def take_call(self, key: str, new_question: bool = False) -> None:
        """Before every provider request: the client's written answers if a question starts here, the global cap, then
        this client's share of it, then spend the last two."""
        # Limit: checked here, counted when the answer is given (count_written), so questions sent in parallel can
        # pass the check together. llm_per_minute and llm_calls_per_client still bound how many, and what they cost
        if new_question:
            self.written.hit(key, 0)
        self.cap.check()
        self.client_calls.hit(key)
        self.cap.take()

    def quota(self, key: str) -> Quota:
        minute, day = self.written.left(key)
        state, wait = "ok", 0.0
        if not day or not self.client_calls.left(key)[1]:
            state, day, wait = "used_up", 0, _to_next(_now(), DAY)
        elif self.cap.spent():
            state, day, wait = "everyone", 0, _to_next(_now(), DAY)
        elif not minute:
            state, wait = "minute", _to_next(_now(), MINUTE)
        return Quota(state=state, left=day, limit=self.written.per_day, retry_after_s=math.ceil(wait))


def client_ip(request: Request) -> str:
    header = request.app.state.limits.ip_header
    lines = request.headers.getlist(header) if header else []
    # behind one trusted edge the LAST header line, and the last non-empty entry of it, is what the edge
    # appended; everything to its left is written by the client
    entries = [e.strip() for e in lines[-1].split(",") if e.strip()] if lines else []
    return entries[-1] if entries else (request.client.host if request.client else "-")


def client_key(request: Request) -> str:
    ip = client_ip(request)
    try:
        addr = ipaddress.ip_address(ip)
        if addr.version == 6:
            addr = addr.ipv4_mapped or ipaddress.ip_network((addr, 64), strict=False)  # one household, one budget
        ip = str(addr)
    except ValueError:
        ip = request.client.host if request.client else "-"  # junk in a forwarded header must not pick a new budget
    return hashlib.blake2b(ip.encode(), key=_SALT, digest_size=8).hexdigest()


def limit_any(request: Request) -> None:
    """Dependency for the public routes that do not call the LLM."""
    request.app.state.limits.any.hit(client_key(request))


def limit_search(request: Request) -> None:
    """Dependency for /search: every client's search time comes out of the same processor."""
    limits, key = request.app.state.limits, client_key(request)
    limits.any.hit(key)
    limits.search.hit(key)


def spend_feedback(request: Request) -> None:
    """For /feedback, inside the route: a small daily allowance of notes, spent only by a note that passed
    validation (the route's dependency, limit_any, has already counted the request)."""
    request.app.state.limits.feedback.hit(client_key(request))


def limit_llm(request: Request) -> None:
    """Dependency for the routes that search or call the LLM. The daily cap is not checked here: a question over it is
    answered with quoted passages, and /profile/parse gets its 429 at the first provider request."""
    limits, key = request.app.state.limits, client_key(request)
    limits.any.hit(key)
    limits.llm.hit(key)


def count_written(request: Request, *, refused: bool, quoted: bool, cached: bool) -> None:
    """Spend one written answer of this client if the model wrote this reply for this request."""
    if current_usage().calls and not (refused or quoted or cached):
        request.app.state.limits.written.count(client_key(request))


class BodyLimitMiddleware(BaseHTTPMiddleware):
    """Chunked bodies are refused (411) because their framing ignores Content-Length under some HTTP parsers;
    a POST must declare a well-formed Content-Length (411 absent, 400 malformed) under the cap (413)."""

    def __init__(self, app, max_bytes: int):
        super().__init__(app)
        self.max_bytes = max_bytes

    async def dispatch(self, request, call_next):
        if "transfer-encoding" in request.headers:
            return self._reject(request, 411, "chunked request bodies are not accepted; send a Content-Length")
        if request.method in ("POST", "PUT", "PATCH"):
            declared = request.headers.get("content-length")
            if declared is None:
                return self._reject(request, 411, "a Content-Length header is required")
            if not (declared.isascii() and declared.isdigit() and len(declared) <= MAX_CONTENT_LENGTH_DIGITS):
                return self._reject(request, 400, "invalid Content-Length")
            if int(declared) > self.max_bytes:
                return self._reject(request, 413, f"the request body is larger than {self.max_bytes} bytes")
        return await call_next(request)

    @staticmethod
    def _reject(request, status: int, detail: str) -> JSONResponse:
        return JSONResponse(status_code=status, content={
            "detail": detail, "request_id": getattr(request.state, "request_id", "-")})
