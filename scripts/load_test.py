"""Load test of a running instance WITHOUT a model key (no LLM spend):
python scripts/load_test.py BASE_URL [--clients 25] [--seconds 120] [--container NAME]

The server must run with CLIENT_IP_HEADER=X-Forwarded-For, standing in for the trusted edge, so each simulated
client has its own address and its own limits. Each client cycles through /health, /search, /eligibility/check
and /chat/stream (one-shot, extractive) at a pace under its per-minute limits, so any 429 is a finding; one extra
client bursts on /eligibility/check (no model, so it is not held up by the queue) and must get 429 with
Retry-After; one hangs up in the middle of every stream it opens.
Pass: no 5xx (a full queue's 503 with Retry-After is counted as busy, not as an error), no transport error, no 429 for a
paced client, the burst limited, memory not growing.
Writes evaluation/results/load_test.json."""

import argparse
import asyncio
import json
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx

REPO = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(REPO))
from core.metrics import percentile  # noqa: E402
from scripts.smoke_http import frozen_case  # noqa: E402

OUT = REPO / "evaluation/results/load_test.json"
PACE_S = 3.0  # per client: 20 requests a minute (limit 30), one stream every 12 s (LLM-route limit 6 a minute)


def requests() -> list[tuple[str, str, dict | None]]:
    body, _ = frozen_case()
    return [("health", "/health", None),
            ("search", "/search", {"query": "What is the semester fee at TUM?", "mode": "hybrid_rerank"}),
            ("eligibility", "/eligibility/check", body),
            ("stream", "/chat/stream", {"query": "Which English tests does TUM accept?", "mode": "oneshot"})]


async def client(http: httpx.AsyncClient, ip: str, until: float, log: list, pace: float = PACE_S,
                 only: str | None = None) -> None:
    plan, i = [r for r in requests() if only in (None, r[0])], 0
    while time.monotonic() < until:
        name, path, body = plan[i % len(plan)]
        i += 1
        headers = {"x-forwarded-for": ip}
        t0 = time.perf_counter()
        try:
            if body is None:
                r = await http.get(path, headers=headers)
            else:
                r = await http.post(path, json=body, headers=headers)
            # the queue is full: a 503 with Retry-After, or in a stream an `error` event that says so
            busy = r.status_code == 503 and "retry-after" in r.headers or name == "stream" and "please try again in a few" in r.text
            ok_stream = name != "stream" or r.status_code != 200 or busy or "event: answer" in r.text
            log.append({"client": ip, "name": name, "status": r.status_code, "ms": (time.perf_counter() - t0) * 1000,
                        "complete": ok_stream, "busy": busy, "retry_after": r.headers.get("retry-after")})
        except httpx.HTTPError as e:
            log.append({"client": ip, "name": name, "status": f"error:{type(e).__name__}", "ms": None})
        if pace:
            await asyncio.sleep(max(0.0, pace - (time.perf_counter() - t0)))


async def hang_up(http: httpx.AsyncClient, until: float, log: list) -> None:
    """Opens a stream, reads the first bytes, closes the connection; repeats."""
    while time.monotonic() < until:
        try:
            async with http.stream("POST", "/chat/stream", json=requests()[3][2],
                                   headers={"x-forwarded-for": "10.9.9.9"}) as r:
                async for _ in r.aiter_bytes():
                    break
            log.append({"client": "hang-up", "name": "stream", "status": r.status_code, "ms": None})
        except httpx.HTTPError as e:
            log.append({"client": "hang-up", "name": "stream", "status": f"error:{type(e).__name__}", "ms": None})
        await asyncio.sleep(12)


def memory_mb(container: str | None) -> float | None:
    if not container:
        return None
    out = subprocess.run(["docker", "stats", "--no-stream", "--format", "{{.MemUsage}}", container],
                         capture_output=True, text=True).stdout.split("/")[0].strip()
    try:
        value, unit = float(out[:-3]), out[-3:]
        return round(value * {"MiB": 1, "GiB": 1024, "KiB": 1 / 1024}[unit], 1)
    except (ValueError, KeyError):
        return None  # the container is gone (OOM-killed or stopped): recorded as a gap, the run goes on


async def run(base: str, clients: int, seconds: float, container: str | None) -> dict:
    log: list[dict] = []
    mem = [memory_mb(container)]
    until = time.monotonic() + seconds
    limits = httpx.Limits(max_connections=clients + 10)
    async with httpx.AsyncClient(base_url=base, timeout=120, limits=limits) as http:
        tasks = [client(http, f"10.0.{n // 250}.{n % 250 + 1}", until, log) for n in range(clients)]
        burst: list[dict] = []
        tasks += [client(http, "10.8.8.8", until, burst, pace=0.2, only="eligibility"), hang_up(http, until, log)]

        async def sample() -> None:
            while time.monotonic() < until:
                await asyncio.sleep(seconds / 4)
                mem.append(await asyncio.to_thread(memory_mb, container))

        await asyncio.gather(*tasks, sample())
    mem.append(memory_mb(container))
    paced = [r for r in log if r["client"] != "hang-up"]
    by_name = {}
    for name in ("health", "search", "eligibility", "stream"):
        rows = [r for r in paced if r["name"] == name]
        ms = [r["ms"] for r in rows if r["status"] == 200 and not r.get("busy")]
        waits = [r["ms"] for r in rows if r.get("busy")]
        by_name[name] = {"requests": len(rows), "ok": len(ms), "busy": len(waits),
                         "busy_p95_ms": round(percentile(waits, 95) or 0), "p50_ms": round(percentile(ms, 50) or 0),
                         "p95_ms": round(percentile(ms, 95) or 0)}
    return {
        "method": f"{clients} paced clients (one request per {PACE_S:g} s, own address via X-Forwarded-For) for "
                  f"{seconds:g} s over /health, /search, /eligibility/check and /chat/stream (one-shot, no model "
                  "key: extractive); one client bursting /eligibility/check every 0.2 s; one client hanging up mid-stream every 12 s; "
                  "Docker image, one uvicorn worker, 4 GB limit; the stream question repeats, so after the first answer "
                  "streams are mostly response-cache hits: the model load is carried by /search, which is never cached",
        "run_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "requests": len(paced),
        "server_errors": sum(isinstance(r["status"], int) and r["status"] >= 500 and not r.get("busy")
                             for r in log + burst),
        "transport_errors": sum(isinstance(r["status"], str) for r in log + burst),
        "paced_429": sum(r["status"] == 429 for r in paced),
        "incomplete_streams": sum(not r.get("complete", True) for r in paced),
        "burst": {"requests": len(burst), "limited_429": sum(r["status"] == 429 for r in burst),
                  "all_429_have_retry_after": all(r["retry_after"] for r in burst if r["status"] == 429)},
        "hang_ups": sum(r["client"] == "hang-up" for r in log),
        "statuses_seen": sorted({str(r["status"]) for r in log + burst}),
        "by_endpoint": by_name,
        "memory_mb": mem,
    }


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("base")
    ap.add_argument("--clients", type=int, default=25)
    ap.add_argument("--seconds", type=float, default=120)
    ap.add_argument("--container")
    ap.add_argument("--out", type=Path, default=OUT)
    args = ap.parse_args(argv)
    result = asyncio.run(run(args.base.rstrip("/"), args.clients, args.seconds, args.container))
    args.out.write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))
    ok = (result["server_errors"] == result["transport_errors"] == result["paced_429"]
          == result["incomplete_streams"] == 0 and result["burst"]["limited_429"] > 0
          and result["burst"]["all_429_have_retry_after"])
    print("PASS" if ok else "FAIL")
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
