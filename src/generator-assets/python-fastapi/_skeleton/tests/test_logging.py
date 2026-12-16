"""Loglama kuralları: yazma sırası, thread havuzunda aynı nesne, yazma hatası yanıtı bozmaz."""

from __future__ import annotations

import contextvars
import json
import logging
import threading
from typing import TYPE_CHECKING, Any

import pytest
import structlog

from __app__.core.audit.auth_actions import decide_audit_write, route_action
from __app__.core.audit.context import begin_audit_state, reset_audit_state, set_audit
from __app__.core.audit.writer import AuditRow, write_audit
from __app__.core.crud.audit import crud_write
from __app__.core.logging import configure_logging, sanitize_url
from __app__.core.logging.jsonl import _DailyWriter, log_line

if TYPE_CHECKING:
    from pathlib import Path


def test_seven_steps() -> None:
    base = {
        "method": "POST",
        "path": "/api/v1/orders/create",
        "status_code": 200,
        "skipped": False,
        "reported_action": None,
        "user_id": None,
    }
    assert decide_audit_write(**base | {"method": "GET"}) is None
    assert decide_audit_write(**base | {"status_code": 500}) is None
    assert decide_audit_write(**base | {"skipped": True, "reported_action": "orders.create"}) is None
    assert decide_audit_write(**base | {"reported_action": "orders.create"}) == "orders.create"
    assert decide_audit_write(**base | {"method": "GET", "reported_action": "quotes.overview"}) == "quotes.overview"
    assert decide_audit_write(**base | {"method": "GET", "reported_action": "quotes.overview", "status_code": 404}) is None
    assert decide_audit_write(**base | {"path": "/api/v1/auth/login"}) == "auth.login"
    assert decide_audit_write(**base | {"path": "/api/v1/auth/refresh", "user_id": "u"}) is None
    assert decide_audit_write(**base | {"path": "/api/v1/orders/get-all", "user_id": "u"}) is None
    approve = base | {"path": "/api/v1/orders/1/approve", "user_id": "u"}
    assert decide_audit_write(**approve | {"route": "/api/v1/orders/{id}/approve"}) == "orders.approve"
    assert decide_audit_write(**approve) == "http.POST"
    assert decide_audit_write(**base) is None


@pytest.mark.parametrize(
    ("method", "route", "action"),
    [
        ("POST", "/api/users/device", "users.device"),
        ("POST", "/api/notifications/admin/{id}/actions/read-all", "notifications.readAll"),
        ("POST", "/api/v1/admin-crud/event_types/rebuild", "eventTypes.rebuild"),
        ("POST", "/api/symbols/claimMissing", "symbols.claimMissing"),
        ("PUT", "/api/favorites/{id}", "favorites.put"),
        ("POST", "/api/{id}", None),
    ],
)
def test_route_action(method: str, route: str, action: str | None) -> None:
    assert route_action(method, route) == action


def test_crud_comes_after_endpoint_and_auth_table() -> None:
    base: dict[str, Any] = {
        "method": "POST",
        "path": "/api/v1/stocks/update/1",
        "status_code": 200,
        "skipped": False,
        "reported_action": None,
        "user_id": "u",
        "crud_action": "stocks.update",
    }
    assert decide_audit_write(**base) == "stocks.update"
    assert decide_audit_write(**base | {"reported_action": "orders.approve"}) == "orders.approve"
    assert decide_audit_write(**base | {"path": "/api/v1/auth/register"}) == "auth.register"
    assert decide_audit_write(**base | {"method": "GET"}) is None
    assert decide_audit_write(**base | {"skipped": True}) is None


def test_crud_write_reports_the_outermost_success() -> None:
    state, token = begin_audit_state()
    with pytest.raises(ValueError, match="yok"), crud_write("orders", "update"):
        raise ValueError("yok")
    with crud_write(None, "create"):
        pass
    assert state.crud is None
    with crud_write("orders", "create") as outer:
        with crud_write("stocks", "update") as inner:
            inner.resource = "s"
        outer.resource = "o"
    with crud_write("stocks", "update"):
        pass
    assert state.crud is not None
    assert (state.crud.action, state.crud.resource) == ("orders.create", "o")
    reset_audit_state(token)


def test_crud_write_inside_an_unnamed_crud_reports() -> None:
    state, token = begin_audit_state()
    with crud_write(None, "create"), crud_write("stocks", "update") as inner:
        inner.resource = "s"
    reset_audit_state(token)
    assert state.crud is not None
    assert state.crud.action == "stocks.update"


def test_crud_write_outside_a_request_is_silent() -> None:
    state, token = begin_audit_state()
    reset_audit_state(token)
    with crud_write("orders", "create") as write:
        write.resource = "1"
    assert state.crud is None


def test_set_audit_mutates_the_object_seen_by_another_thread() -> None:
    state, _token = begin_audit_state()
    copied = contextvars.copy_context()

    def worker() -> None:
        def inner() -> None:
            set_audit("orders.create", resource="abc")

        copied.run(inner)

    thread = threading.Thread(target=worker)
    thread.start()
    thread.join()
    assert state.action == "orders.create"
    assert state.resource == "abc"


async def test_writer_error_does_not_raise(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    def broken() -> None:
        raise RuntimeError("db down")

    monkeypatch.setattr("__app__.core.audit.writer.get_db", broken)
    monkeypatch.setenv("LOG_DIR", str(tmp_path))
    configure_logging()
    await write_audit(
        AuditRow(action="orders.create", actor_role="anonymous", method="POST", path="/x", status_code=200, request_id="r1")
    )
    line = _lines(tmp_path)[-1]
    assert (line["event"], line["level"], line["requestId"]) == ("audit.write-failed", "error", "r1")
    assert "db down" not in json.dumps(line)


def test_app_log_follows_the_contract(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("LOG_DIR", str(tmp_path))
    configure_logging()
    with structlog.contextvars.bound_contextvars(trace_id="req-1"):
        logging.getLogger("orders").warning("stok az", extra={"apiKey": "gizli", "kalan": 2})
        try:
            raise ValueError("bozuk")
        except ValueError:
            logging.getLogger("orders").exception("hata")
    warn, error = _lines(tmp_path)[-2:]
    assert (warn["level"], warn["requestId"]) == ("warn", "req-1")
    assert warn["meta"] == {"logger": "orders", "apiKey": "[redacted]", "kalan": 2}
    assert error["level"] == "error"
    assert "ValueError: bozuk" in error["meta"]["exception"]


def test_old_files_are_removed_on_first_write(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    (tmp_path / "app").mkdir()
    for name in ("2020-01-01.jsonl", "notlar.txt"):
        (tmp_path / "app" / name).write_text("x", encoding="utf-8")
    monkeypatch.setenv("LOG_DIR", str(tmp_path))
    _DailyWriter().append(log_line(level="info", message="ilk", category="app"))
    names = {path.name for path in (tmp_path / "app").iterdir()}
    assert "2020-01-01.jsonl" not in names
    assert "notlar.txt" in names


def test_bad_retention_fails_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("AUDIT_RETENTION_DAYS", "abc")
    with pytest.raises(RuntimeError, match="AUDIT_RETENTION_DAYS"):
        configure_logging()


def test_url_masking() -> None:
    assert sanitize_url("/x?token=abc&page=1&%zz=1") == "/x?token=[redacted]&page=1&%zz=1"
    assert sanitize_url("/rsvp/abc", {"token": "abc"}) == "/rsvp/[redacted]"
    assert sanitize_url("/orders/abc", {"id": "abc"}) == "/orders/abc"


def _lines(log_dir: Path) -> list[dict[str, Any]]:
    file = next((log_dir / "app").glob("*.jsonl"))
    return [json.loads(line) for line in file.read_text(encoding="utf-8").splitlines()]
