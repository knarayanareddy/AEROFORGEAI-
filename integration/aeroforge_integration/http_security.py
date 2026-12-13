"""Small, explicit HTTP hardening components for the production adapter."""
from __future__ import annotations

from collections import defaultdict, deque
import time

from starlette.responses import JSONResponse
from starlette.types import ASGIApp, Message, Receive, Scope, Send


class SecurityHeadersMiddleware:
    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        async def send_with_headers(message: Message):
            if message["type"] == "http.response.start":
                headers = list(message.get("headers", []))
                additions = {
                    b"x-content-type-options": b"nosniff",
                    b"x-frame-options": b"DENY",
                    b"referrer-policy": b"no-referrer",
                    b"permissions-policy": b"camera=(), microphone=(), geolocation=()",
                    b"cache-control": b"no-store",
                }
                if scope.get("scheme") == "https":
                    additions[b"strict-transport-security"] = b"max-age=31536000; includeSubDomains"
                present = {key.lower() for key, _ in headers}
                headers.extend((key, value) for key, value in additions.items() if key not in present)
                message["headers"] = headers
            await send(message)

        await self.app(scope, receive, send_with_headers)


class RequestTooLarge(Exception):
    pass


class RequestSizeLimitMiddleware:
    """Bound both declared and streamed request bodies before application parsing."""

    def __init__(self, app: ASGIApp, max_bytes: int):
        if max_bytes < 1:
            raise ValueError("max_bytes must be positive")
        self.app = app
        self.max_bytes = max_bytes

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        content_length = next((value for key, value in scope.get("headers", []) if key.lower() == b"content-length"), None)
        if content_length is not None:
            try:
                if int(content_length) > self.max_bytes:
                    response = JSONResponse({"detail": "request body too large"}, status_code=413)
                    await response(scope, receive, send)
                    return
            except ValueError:
                response = JSONResponse({"detail": "invalid content-length"}, status_code=400)
                await response(scope, receive, send)
                return

        seen = 0

        async def limited_receive() -> Message:
            nonlocal seen
            message = await receive()
            if message["type"] == "http.request":
                seen += len(message.get("body", b""))
                if seen > self.max_bytes:
                    raise RequestTooLarge
            return message

        try:
            await self.app(scope, limited_receive, send)
        except RequestTooLarge:
            response = JSONResponse({"detail": "request body too large"}, status_code=413)
            await response(scope, receive, send)
        except (BrokenPipeError, ConnectionResetError):
            return


class FixedWindowRateLimiter:
    """In-process safety net; use an ingress/distributed limiter in production."""

    def __init__(self, *, limit: int, window_seconds: int, max_keys: int = 10_000):
        if limit < 1 or window_seconds < 1 or max_keys < 1:
            raise ValueError("rate-limit values must be positive")
        self.limit = limit
        self.window_seconds = window_seconds
        self.max_keys = max_keys
        self._hits: defaultdict[str, deque[float]] = defaultdict(deque)

    def allow(self, key: str, now: float | None = None) -> bool:
        current = time.monotonic() if now is None else now
        if key not in self._hits and len(self._hits) >= self.max_keys:
            expired = [candidate for candidate, values in self._hits.items() if not values or current - values[-1] >= self.window_seconds]
            for candidate in expired:
                self._hits.pop(candidate, None)
            if len(self._hits) >= self.max_keys:
                oldest = min(self._hits, key=lambda candidate: self._hits[candidate][-1])
                self._hits.pop(oldest, None)
        hits = self._hits[key]
        while hits and current - hits[0] >= self.window_seconds:
            hits.popleft()
        if len(hits) >= self.limit:
            return False
        hits.append(current)
        return True


class RateLimitMiddleware:
    def __init__(self, app: ASGIApp, limiter: FixedWindowRateLimiter):
        self.app = app
        self.limiter = limiter

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        client = scope.get("client")
        client_key = client[0] if client else "unknown"
        if not self.limiter.allow(client_key):
            response = JSONResponse({"detail": "rate limit exceeded"}, status_code=429, headers={"Retry-After": str(self.limiter.window_seconds)})
            await response(scope, receive, send)
            return
        await self.app(scope, receive, send)
