"""İstek logu (saf ASGI; `BaseHTTPMiddleware`'in gövde sürprizleri yok): istek başına bir `http.response` satırı."""

from __future__ import annotations

import time
from typing import TYPE_CHECKING

from ..http.client_ip import client_ip_from_scope
from .jsonl import append_line, log_line
from .sanitize import sanitize_url

if TYPE_CHECKING:
    from starlette.types import ASGIApp, Message, Receive, Scope, Send


class RequestLogMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http" or scope["method"] == "OPTIONS":
            await self.app(scope, receive, send)
            return
        started = time.perf_counter()
        status = 500

        async def send_wrapper(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            _write(scope, status, int((time.perf_counter() - started) * 1000))


def _write(scope: Scope, status: int, duration_ms: int) -> None:
    path: str = scope["path"]
    if status < 400 and path.endswith("/health"):
        return
    query = scope.get("query_string", b"").decode("latin-1")
    url = sanitize_url(f"{path}?{query}" if query else path, scope.get("path_params"))
    state = scope.get("state") or {}
    append_line(
        log_line(
            level="info",
            message=f"{scope['method']} {url}",
            category="app",
            event="http.response",
            requestId=state.get("trace_id"),
            userId=state.get("auth_user_id"),
            method=scope["method"],
            url=url,
            statusCode=status,
            durationMs=duration_ms,
            ip=client_ip_from_scope(scope),
        )
    )
