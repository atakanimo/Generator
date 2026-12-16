"""Admin log ve metrik uçları (docs/backend/logging.md §7): okuma kuralları, trafik hesabı, yetki, işlem kaydı yok."""

from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any

import pytest

from __app__.core.logging import configure_logging
from __app__.core.logging.reader import log_dates, read_log_page, traffic

if TYPE_CHECKING:
    from collections.abc import Callable
    from pathlib import Path

    from httpx import AsyncClient


def _write(log_dir: Path, folder: str, day: str, lines: list[Any]) -> None:
    path = log_dir / folder / f"{day}.jsonl"
    path.parent.mkdir(parents=True, exist_ok=True)
    text = "".join(f"{line}\n" if isinstance(line, str) else f"{json.dumps(line)}\n" for line in lines)
    path.write_text(text, encoding="utf-8")


def _http(
    moment: datetime, *, status: int = 200, duration: int = 10, url: str = "/api/v1/x"
) -> dict[str, Any]:
    return {
        "ts": moment.astimezone(UTC).isoformat(),
        "level": "info",
        "category": "app",
        "message": f"GET {url}",
        "event": "http.response",
        "method": "GET",
        "url": url,
        "statusCode": status,
        "durationMs": duration,
    }


@pytest.fixture
def log_dir(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> Path:
    monkeypatch.setenv("LOG_DIR", str(tmp_path))
    monkeypatch.delenv("SLOW_REQUEST_MS", raising=False)
    return tmp_path


def test_dates_newest_first_and_only_day_files(log_dir: Path) -> None:
    for day in ("2026-01-02", "2026-01-03", "2026-01-01"):
        _write(log_dir, "jobs", day, [])
    (log_dir / "jobs" / "notlar.txt").write_text("x", encoding="utf-8")
    assert log_dates("jobs") == ["2026-01-03", "2026-01-02", "2026-01-01"]
    assert log_dates("app") == []


def test_log_page_newest_first_filters_and_skips_broken_lines(log_dir: Path) -> None:
    rows = [
        {"level": "info", "message": "ilk", "event": "http.response", "url": "/api/v1/orders"},
        "{bozuk",
        {"level": "error", "message": "Ödeme HATASI", "event": "payment.failed", "url": None},
        {"level": "info", "message": "son", "event": "job.end", "url": "/x"},
    ]
    _write(log_dir, "app", "2026-01-01", rows)
    page = read_log_page("app", "2026-01-01")
    assert [item["message"] for item in page["items"]] == ["son", "Ödeme HATASI", "ilk"]
    assert (page["total"], page["currentPage"], page["currentLimit"]) == (3, 1, 100)
    assert read_log_page("app", "2026-01-01", level="error")["total"] == 1
    assert read_log_page("app", "2026-01-01", level="err")["total"] == 0
    assert read_log_page("app", "2026-01-01", event="PAYMENT")["items"][0]["level"] == "error"
    assert read_log_page("app", "2026-01-01", q="hata")["total"] == 1
    assert read_log_page("app", "2026-01-01", q="ORDERS")["items"][0]["message"] == "ilk"
    second = read_log_page("app", "2026-01-01", page=2, limit=2)
    assert [item["message"] for item in second["items"]] == ["ilk"]
    assert read_log_page("app", "2026-01-01", limit=10_000)["currentLimit"] == 500
    assert read_log_page("jobs", "2026-01-01") == {
        "items": [],
        "total": 0,
        "currentPage": 1,
        "currentLimit": 100,
    }


def test_traffic_today_errors_slow_p95_and_slowest(log_dir: Path) -> None:
    now = datetime.now().astimezone().replace(hour=12, minute=7, second=0, microsecond=0)
    today = now.strftime("%Y-%m-%d")
    rows = [_http(now - timedelta(minutes=1), duration=d) for d in range(1, 21)]
    rows += [
        _http(now - timedelta(minutes=2), status=500, duration=1500, url="/api/v1/slow?token=x"),
        _http(now - timedelta(minutes=61), status=503),
        {"event": "app.started", "ts": now.isoformat(), "durationMs": 99999},
    ]
    _write(log_dir, "app", today, rows)
    _write(log_dir, "jobs", today, [_http(now)])
    data = traffic("1h", now=now)
    assert data["range"] == "1h"
    assert len(data["points"]) == 12
    assert data["points"][-1]["label"] == "12:05"
    assert data["points"][0]["label"] == "11:10"
    assert data["points"][-1] == {"label": "12:05", "count": 21, "errors": 1, "slow": 1}
    assert sum(point["count"] for point in data["points"]) == 21
    assert (data["todayTotal"], data["todayErrors"], data["todaySlow"]) == (22, 2, 1)
    assert data["errorRate"] == pytest.approx(2 / 22)
    assert data["p95Ms"] == 20
    assert data["slowThresholdMs"] == 1000
    assert len(data["slowest"]) == 10
    assert data["slowest"][0] == {
        "ts": rows[20]["ts"],
        "method": "GET",
        "url": "/api/v1/slow",
        "statusCode": 500,
        "durationMs": 1500,
    }


def test_traffic_ranges(log_dir: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    now = datetime.now().astimezone().replace(hour=12, minute=0, second=0, microsecond=0)
    yesterday = now - timedelta(days=1)
    _write(log_dir, "app", yesterday.strftime("%Y-%m-%d"), [_http(yesterday, duration=300)] * 3)
    assert len(traffic("2h", now=now)["points"]) == 24
    week = traffic("bilinmeyen", now=now)
    assert week["range"] == "7d"
    assert [point["label"] for point in week["points"]][-2:] == [
        yesterday.strftime("%Y-%m-%d"),
        now.strftime("%Y-%m-%d"),
    ]
    assert week["points"][-2]["count"] == 3
    assert (week["todayTotal"], week["errorRate"], week["p95Ms"], week["slowest"]) == (0, 0, None, [])
    assert len(traffic("1mo", now=now)["points"]) == 30
    monkeypatch.setenv("SLOW_REQUEST_MS", "200")
    assert traffic("7d", now=now)["points"][-2]["slow"] == 3


def test_bad_slow_request_ms_fails_startup(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("SLOW_REQUEST_MS", "-5")
    with pytest.raises(RuntimeError, match="SLOW_REQUEST_MS"):
        configure_logging()


_ENDPOINTS = (
    "/admin/logs/dates",
    "/admin/logs?date=2026-01-01",
    "/admin/metrics/traffic",
    "/admin/metrics/users",
)


async def test_endpoints_are_admin_only_and_not_audited(
    client: AsyncClient, make_token: Callable[..., str], api_prefix: str, mock_db: Any, log_dir: Path
) -> None:
    user = {"Authorization": f"Bearer {make_token('user-1')}"}
    admin = {"Authorization": f"Bearer {make_token('admin-1', role='admin')}"}
    for path in _ENDPOINTS:
        assert (await client.get(f"{api_prefix}{path}", headers=user)).status_code == 403
        response = await client.get(f"{api_prefix}{path}", headers=admin)
        assert response.status_code == 200, path
    assert await mock_db["audit_logs"].count_documents({}) == 0


async def test_logs_endpoint_reads_the_day_file(
    client: AsyncClient, make_token: Callable[..., str], api_prefix: str, log_dir: Path
) -> None:
    _write(log_dir, "jobs", "2026-01-01", [{"level": "info", "message": "iş bitti", "event": "job.end"}])
    admin = {"Authorization": f"Bearer {make_token('admin-1', role='admin')}"}
    dates = await client.get(f"{api_prefix}/admin/logs/dates?category=jobs", headers=admin)
    assert dates.json()["data"] == ["2026-01-01"]
    page = await client.get(f"{api_prefix}/admin/logs?category=jobs&date=2026-01-01&q=BITTI", headers=admin)
    data = page.json()["data"]
    assert data["total"] == 1
    assert data["items"][0]["message"] == "iş bitti"
    loose = await client.get(
        f"{api_prefix}/admin/logs?category=jobs&date=2026-01-01&page=x&limit=y", headers=admin
    )
    assert (loose.json()["data"]["currentPage"], loose.json()["data"]["currentLimit"]) == (1, 100)
    clamped = await client.get(f"{api_prefix}/admin/logs?date=2026-01-01&page=0&limit=9999", headers=admin)
    assert (clamped.json()["data"]["currentPage"], clamped.json()["data"]["currentLimit"]) == (1, 500)
    low = await client.get(f"{api_prefix}/admin/logs?date=2026-01-01&limit=-3", headers=admin)
    assert low.json()["data"]["currentLimit"] == 1
    empty = await client.get(f"{api_prefix}/admin/logs/dates?category=", headers=admin)
    # Boş kategori `app`: bu istekler `app` dosyasına yazıldı, `jobs` günü orada yok.
    assert (empty.status_code, empty.json()["data"]) == (200, log_dates("app"))
    bad = (
        "category=jobs",
        "category=job&date=2026-01-01",
        "category=other&date=2026-01-01",
        "date=2026-13-01",
        "date=01-01-2026",
    )
    for query in bad:
        response = await client.get(f"{api_prefix}/admin/logs?{query}", headers=admin)
        assert response.status_code == 400, query
    assert (await client.get(f"{api_prefix}/admin/logs/dates?category=job", headers=admin)).status_code == 400


async def test_traffic_endpoint_counts_requests(
    client: AsyncClient, make_token: Callable[..., str], api_prefix: str, log_dir: Path
) -> None:
    admin = {"Authorization": f"Bearer {make_token('admin-1', role='admin')}"}
    await client.get(f"{api_prefix}/auth/me", headers=admin)
    response = await client.get(f"{api_prefix}/admin/metrics/traffic?range=1h", headers=admin)
    data = response.json()["data"]
    assert data["range"] == "1h"
    assert data["todayTotal"] >= 1
    assert data["points"][-1]["count"] >= 1


async def test_user_metrics(
    client: AsyncClient, make_token: Callable[..., str], api_prefix: str, mock_db: Any, log_dir: Path
) -> None:
    """Açılışta seed edilen admin ve token kullanıcısı da sayılır; iki yeni kaydın farkına bakılır."""
    admin = {"Authorization": f"Bearer {make_token('admin-1', role='admin')}"}
    keys = ("total", "active", "verified", "new7d", "new30d")

    async def counts() -> dict[str, Any]:
        data = (await client.get(f"{api_prefix}/admin/metrics/users", headers=admin)).json()["data"]
        assert data["generatedAt"]
        assert set(data["byProvider"]) == {"password", "google", "apple"}
        return data

    before = await counts()
    now = datetime.now(UTC)
    await mock_db["users"].insert_many(
        [
            {
                "email": "a@x.com",
                "status": "active",
                "provider": "google",
                "emailVerified": False,
                "createdAt": now - timedelta(days=10),
            },
            {
                "email": "b@x.com",
                "status": "suspended",
                "provider": "apple",
                "emailVerified": True,
                "createdAt": now - timedelta(days=40),
            },
        ]
    )
    after = await counts()
    assert {key: after[key] - before[key] for key in keys} == {
        "total": 2,
        "active": 1,
        "verified": 1,
        "new7d": 0,
        "new30d": 1,
    }
    providers = ("password", "google", "apple")
    assert {key: after["byProvider"][key] - before["byProvider"][key] for key in providers} == {
        "password": 0,
        "google": 1,
        "apple": 1,
    }
