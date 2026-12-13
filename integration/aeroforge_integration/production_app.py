"""Fail-closed production API entrypoint.

This entrypoint is intentionally separate from `server.py`, which remains the
loopback integration harness. It validates deployment configuration and exposes
health semantics, but it does not silently fall back to SQLite or the shared
bearer token. The durable API adapter is enabled only after the PostgreSQL,
object-store, OIDC, and worker implementation are wired and reviewed.
"""
from __future__ import annotations

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from .config import Settings, readiness_report
from .http_security import FixedWindowRateLimiter, RateLimitMiddleware, RequestSizeLimitMiddleware, SecurityHeadersMiddleware

settings = Settings.from_env()
app = FastAPI(title="AeroForge production API foundation", version="1.0.0", docs_url=None, redoc_url=None)
app.add_middleware(SecurityHeadersMiddleware)
app.add_middleware(RequestSizeLimitMiddleware, max_bytes=settings.request_max_bytes)
app.add_middleware(RateLimitMiddleware, limiter=FixedWindowRateLimiter(limit=settings.rate_limit_per_minute, window_seconds=60))
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.public_origin] if settings.public_origin.startswith("https://") else [],
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Authorization", "Content-Type", "Idempotency-Key", "Last-Event-ID"],
)


@app.get("/health/live")
def live() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/health/ready")
def ready() -> JSONResponse:
    report = readiness_report(settings)
    if not report["ready"]:
        return JSONResponse(status_code=503, content=report)
    # Deliberately do not claim readiness merely because environment variables
    # are present. The durable repository/queue adapter and operator trial must
    # explicitly enable this entrypoint after review.
    return JSONResponse(
        status_code=503,
        content={
            **report,
            "ready": False,
            "findings": ["durable API adapter is not enabled; local harness cannot serve production traffic"],
        },
    )


@app.get("/health")
def health() -> JSONResponse:
    return ready()


@app.api_route("/v1/{path:path}", methods=["GET", "POST", "PUT", "PATCH", "DELETE"])
def unavailable(path: str) -> None:
    # Do not echo arbitrary body/query data into an error response.
    raise HTTPException(
        status_code=503,
        detail={
            "code": "production_adapter_not_enabled",
            "path": path[:128],
            "message": "The production service boundary is fail-closed until its durable repository, OIDC authorization, artifact store, and worker are enabled and reviewed.",
        },
    )


def main() -> None:
    import uvicorn

    uvicorn.run(app, host="0.0.0.0", port=8000, access_log=False, server_header=False)


if __name__ == "__main__":
    main()
