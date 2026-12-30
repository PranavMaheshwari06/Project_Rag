import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from api.cache import TTLCache
from api.dependencies import ADMIN_PATHS, admin_token
from api.limits import BodyLimitMiddleware, Limits
from api.middleware.logging_mw import RequestLoggingMiddleware
from api.middleware.request_id import RequestIdMiddleware
from api.middleware.security_headers import SecurityHeadersMiddleware
from api.routes import answer, chat, eligibility, evaluate, feedback, health, ingest, next_steps, programmes, quota, search
from core.config import get_settings
from core.exceptions import AppError
from core.logging import setup_logging


@asynccontextmanager
async def lifespan(app: FastAPI):
    if not app.state.models_warm:  # in the background: /health answers at once while the models load
        threading.Thread(target=health.warm_up, args=(app,), name="model-warm-up", daemon=True).start()
    yield


MAX_ERRORS = 20  # a body of 50,000 wrong values must not become a 4 MB reply


def create_app() -> FastAPI:
    setup_logging()
    # no /docs, /redoc or /openapi.json on a public demo: the schema would list the admin routes, which are meant
    # not to exist without ADMIN_TOKEN (docs/production-layer-spec.md documents the API instead)
    app = FastAPI(title="Germany Masters Eligibility Assistant", version="0.1.0",
                  docs_url=None, redoc_url=None, openapi_url=None, lifespan=lifespan)

    cfg = get_settings().serve
    # warm-up off = nothing to wait for: the models load on the first search, as before
    # Limit: /ingest swaps in a fresh pipeline whose models load lazily again; admin-only, so /ready ignores it
    app.state.models_warm = not cfg.warm_up_models
    app.state.warm_up_failed = False
    app.state.limits = Limits(cfg)  # counters live per app, so every test app starts at zero
    app.state.answer_cache = TTLCache(cfg.answer_cache_entries, cfg.answer_cache_ttl_s)

    # added last runs first: request_id must wrap the logging middleware, which wraps the body cap
    app.add_middleware(BodyLimitMiddleware, max_bytes=cfg.max_body_bytes)
    app.add_middleware(RequestLoggingMiddleware)
    app.add_middleware(RequestIdMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=get_settings().serve.cors_origins,  # never a wildcard: core.config refuses one at startup
        allow_methods=["GET", "POST"],  # what the UI sends; no credentials, so no cookie rides along
        allow_headers=["content-type"],
        # x-request-id: the UI needs an answer's id to send or delete feedback about it.
        # Retry-After: the UI shows how long to wait after a 429; browsers hide it from a page unless exposed
        expose_headers=["x-request-id", "Retry-After"],
    )
    app.add_middleware(SecurityHeadersMiddleware)  # outermost: preflights and middleware rejections get them too

    @app.exception_handler(AppError)
    async def app_error_handler(request: Request, exc: AppError):
        return JSONResponse(
            status_code=exc.status_code,
            content={"detail": exc.message, "request_id": getattr(request.state, "request_id", "-")},
            headers=exc.headers,
        )

    @app.exception_handler(405)
    async def method_not_allowed_handler(request: Request, exc: StarletteHTTPException):
        # routing answers a wrong method before require_admin runs: without a token an admin route must not exist
        if request.url.path in ADMIN_PATHS and admin_token() is None:
            return JSONResponse(status_code=404, content={"detail": "Not Found"})
        return JSONResponse(status_code=405, content={"detail": exc.detail}, headers=exc.headers)

    @app.exception_handler(RequestValidationError)
    async def validation_error_handler(request: Request, exc: RequestValidationError):
        # FastAPI's default echoes the request body: a profile must never come back in an error
        # loc stops at the field, and keeps only our own field names: any other key (an extra field, a
        # subject_credits area, a slug used as a dict key) was typed by the client and becomes "*"
        errors = [{"loc": [p if isinstance(p, int) or p in app.state.field_names else "*" for p in e["loc"][:3]],
                   "msg": e["msg"], "type": e["type"]} for e in exc.errors()[:MAX_ERRORS]]
        return JSONResponse(
            status_code=422,
            content={"detail": errors, "request_id": getattr(request.state, "request_id", "-")},
        )

    feedback.purge()  # a restart removes feedback notes past their retention period
    modules = (health, search, answer, chat, ingest, evaluate, eligibility, feedback, next_steps, programmes, quota)
    for module in modules:
        app.include_router(module.router)
    # the access log names a path only if it is one of ours; anything else was chosen by the client
    app.state.known_paths = {route.path for module in modules for route in module.router.routes}
    # every field name our request and response models declare: the only words a 422 loc may repeat
    schemas = app.openapi()["components"]["schemas"].values()
    app.state.field_names = {"body", "query", "path", "header"} | {k for s in schemas for k in s.get("properties", {})}
    return app


app = create_app()
