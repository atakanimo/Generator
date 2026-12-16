"""İşlem kaydı (saf ASGI): kurallar docs/backend/logging.md "Ne zaman yazılır". Yanıt gönderildikten sonra yazar."""

from __future__ import annotations

from typing import TYPE_CHECKING

from ..http.client_ip import client_ip_from_scope
from ..logging.sanitize import sanitize_path
from .auth_actions import decide_audit_write
from .context import begin_audit_state, reset_audit_state
from .writer import AuditRow, write_audit

if TYPE_CHECKING:
    from starlette.types import ASGIApp, Message, Receive, Scope, Send

    from .context import AuditState


class AuditMiddleware:
    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return
        state, token = begin_audit_state()
        status = 500

        async def send_wrapper(message: Message) -> None:
            nonlocal status
            if message["type"] == "http.response.start":
                status = message["status"]
            await send(message)

        # İstisna 5xx'tir, kayıt gerektirmez: yazma yalnız normal dönüşte.
        try:
            await self.app(scope, receive, send_wrapper)
        finally:
            reset_audit_state(token)
        row = _row(scope, status, state)
        if row is not None:
            await write_audit(row)


def _actor(scope: Scope, state: AuditState) -> tuple[str | None, str]:
    """Ucun bildirdiği aktör (oturum açma / kapama), yoksa isteğin doğrulanmış kullanıcısı."""
    if state.actor_user_id:
        return state.actor_user_id, state.actor_role or "user"
    request_state = scope.get("state") or {}
    user_id = request_state.get("auth_user_id")
    if not user_id:
        return None, "anonymous"
    return str(user_id), "admin" if request_state.get("auth_role") == "admin" else "user"


def _row(scope: Scope, status: int, state: AuditState) -> AuditRow | None:
    user_id, role = _actor(scope, state)
    action = decide_audit_write(
        method=scope["method"],
        path=scope["path"],
        status_code=status,
        skipped=state.skipped,
        reported_action=state.action,
        crud_action=state.crud.action if state.crud else None,
        user_id=user_id,
        route=getattr(scope.get("route"), "path", None),
    )
    if action is None:
        return None
    crud = state.crud if state.crud and not state.action and action == state.crud.action else None
    return AuditRow(
        action=action,
        actor_user_id=user_id,
        actor_role=role,
        resource=state.resource or (crud.resource if crud else None),
        method=scope["method"],
        path=sanitize_path(scope["path"], scope.get("path_params")),
        status_code=status,
        request_id=(scope.get("state") or {}).get("trace_id"),
        ip=client_ip_from_scope(scope),
        fields=state.fields if state.fields is not None else (crud.fields if crud else None),
        details=state.details,
    )
