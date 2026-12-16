"""İstek başına tek, değiştirilebilir nesne: senkron uç thread havuzunda kopya bağlamla çalışır ama aynı nesneyi görür."""

from __future__ import annotations

from contextvars import ContextVar, Token
from typing import Any

from ..crud.audit import CrudWrite, on_crud_write


class AuditState:
    def __init__(self) -> None:
        self.skipped = False
        self.action: str | None = None
        self.resource: str | None = None
        self.fields: list[str] | None = None
        self.details: dict[str, Any] | None = None
        # Ortak CRUD tabanının bildirdiği işlem; ucun açık bildirimi ve auth tablosu ondan üstündür.
        self.crud: CrudWrite | None = None
        self.actor_user_id: str | None = None
        self.actor_role: str | None = None


_current: ContextVar[AuditState | None] = ContextVar("audit_state", default=None)


def begin_audit_state() -> tuple[AuditState, Token[AuditState | None]]:
    state = AuditState()
    return state, _current.set(state)


def reset_audit_state(token: Token[AuditState | None]) -> None:
    _current.reset(token)


def _keep_first(write: CrudWrite) -> None:
    """Aynı istekte art arda CRUD: ilk başarılı olan kalır."""
    current = _current.get()
    if current is not None and current.crud is None:
        current.crud = write


on_crud_write(_keep_first)


def set_audit(
    action: str | None = None,
    *,
    resource: str | None = None,
    fields: list[str] | None = None,
    details: dict[str, Any] | None = None,
) -> None:
    current = _current.get()
    if current is None:
        return
    if action:
        current.action = action
    if resource:
        current.resource = resource
    if fields is not None:
        current.fields = list(fields)
    if details:
        current.details = {**(current.details or {}), **details}


def set_audit_actor(user_id: str, role: str) -> None:
    current = _current.get()
    if current is None or not user_id:
        return
    current.actor_user_id = user_id
    current.actor_role = "admin" if role == "admin" else "user"


def skip_audit() -> None:
    current = _current.get()
    if current is not None:
        current.skipped = True
