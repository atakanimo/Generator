"""Admin log ve metrik uçları (docs/backend/logging.md §7): teknik log günleri / satırları, trafik, kullanıcı sayıları.

Hepsi yalnız admin ve okuma: `skip_audit()` çağırır, `audit_logs`'a yazılmaz. `api/main.py` `API_PREFIX` altında bağlar.
Projeye özgü metrikler projenin kendi router'ında aynı `/admin/metrics/...` altına eklenir.
"""

from __future__ import annotations

import asyncio
from datetime import UTC, datetime, timedelta
from typing import Annotated, Any

from fastapi import APIRouter, Query
from fastapi.exceptions import RequestValidationError
from pydantic import BaseModel

from __app__.api.deps import AdminDep, DbDep
from __app__.core.audit import skip_audit
from __app__.core.http.contract import ContractResponse, ContractRoute, contract_ok
from __app__.core.logging.reader import (
    LOG_CATEGORIES,
    log_dates,
    read_log_page,
    traffic,
)

router = APIRouter(prefix="/admin", tags=["admin"], route_class=ContractRoute)

_DATE = r"^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$"
_USERS = "users"


class LogPage(BaseModel):
    items: list[dict[str, Any]]
    total: int
    currentPage: int
    currentLimit: int


class TrafficPoint(BaseModel):
    label: str
    count: int
    errors: int
    slow: int


class SlowRequest(BaseModel):
    ts: str | None
    method: str | None
    url: str | None
    statusCode: int | None
    durationMs: int | float | None


class TrafficMetrics(BaseModel):
    range: str
    points: list[TrafficPoint]
    todayTotal: int
    todayErrors: int
    todaySlow: int
    errorRate: int | float
    p95Ms: int | float | None
    slowThresholdMs: int
    slowest: list[SlowRequest]
    generatedAt: str


class UserProviderCounts(BaseModel):
    password: int = 0
    google: int = 0
    apple: int = 0


class UserMetrics(BaseModel):
    total: int
    active: int
    verified: int
    new7d: int
    new30d: int
    byProvider: UserProviderCounts
    generatedAt: str


def _category(raw: str | None) -> str:
    """Boşsa `app`; `app` / `jobs` dışı 400."""
    category = raw or "app"
    if category not in LOG_CATEGORIES:
        raise RequestValidationError(
            [{"loc": ("query", "category"), "msg": "category: app | jobs", "type": "value_error"}]
        )
    return category


def _number(raw: str | None, fallback: int) -> int:
    """Sayı değilse varsayılan; aralık dışı değer `read_log_page`'de sınıra çekilir (page ≥ 1, limit 1–500)."""
    try:
        return int(raw) if raw else fallback
    except ValueError:
        return fallback


@router.get("/logs/dates", response_model=ContractResponse[list[str]])
async def admin_log_dates(_admin: AdminDep, category: str | None = None) -> ContractResponse[list[str]]:
    skip_audit()
    return contract_ok(await asyncio.to_thread(log_dates, _category(category)))


@router.get("/logs", response_model=ContractResponse[LogPage])
async def admin_logs(
    _admin: AdminDep,
    date: Annotated[str, Query(pattern=_DATE)],
    category: str | None = None,
    page: str | None = None,
    limit: str | None = None,
    level: str | None = None,
    event: str | None = None,
    q: str | None = None,
) -> ContractResponse[LogPage]:
    skip_audit()
    result = await asyncio.to_thread(
        read_log_page,
        _category(category),
        date,
        page=_number(page, 1),
        limit=_number(limit, 100),
        level=level or None,
        event=event or None,
        q=q or None,
    )
    return contract_ok(LogPage(**result))


@router.get("/metrics/traffic", response_model=ContractResponse[TrafficMetrics])
async def admin_metrics_traffic(
    _admin: AdminDep,
    range_: Annotated[str, Query(alias="range", description="1h | 2h | 7d | 1mo")] = "7d",
) -> ContractResponse[TrafficMetrics]:
    skip_audit()
    return contract_ok(TrafficMetrics(**await asyncio.to_thread(traffic, range_)))


@router.get("/metrics/users", response_model=ContractResponse[UserMetrics])
async def admin_metrics_users(_admin: AdminDep, db: DbDep) -> ContractResponse[UserMetrics]:
    skip_audit()
    now = datetime.now(UTC)
    users = db[_USERS]
    by_provider = UserProviderCounts()
    async for row in await users.aggregate([{"$group": {"_id": "$provider", "count": {"$sum": 1}}}]):
        key = row["_id"].lower() if isinstance(row["_id"], str) else ""
        if key in ("password", "google", "apple"):
            setattr(by_provider, key, getattr(by_provider, key) + int(row["count"]))
    return contract_ok(
        UserMetrics(
            total=await users.count_documents({}),
            active=await users.count_documents({"status": "active"}),
            verified=await users.count_documents({"emailVerified": True}),
            new7d=await users.count_documents({"createdAt": {"$gte": now - timedelta(days=7)}}),
            new30d=await users.count_documents({"createdAt": {"$gte": now - timedelta(days=30)}}),
            byProvider=by_provider,
            generatedAt=now.isoformat(),
        )
    )
