"""`audit_logs` yazıcısı. Üretilen modüle bağlı değildir (`core` → `modules` yok), koleksiyona adıyla yazar."""

from __future__ import annotations

import json
import logging
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from pymongo.errors import OperationFailure

from ..db import get_db
from ..logging.sanitize import sanitize_for_log
from ..logging.settings import audit_retention_days

if TYPE_CHECKING:
    from ..db import Database

log = logging.getLogger(__name__)

COLLECTION = "audit_logs"
_DETAILS_LIMIT = 8 * 1024
_TTL = "ttl_created_at"
_INDEX_CONFLICTS = {85, 86}


@dataclass(frozen=True, slots=True, kw_only=True)
class AuditRow:
    action: str
    actor_role: str
    method: str
    path: str
    status_code: int
    actor_user_id: str | None = None
    resource: str | None = None
    request_id: str | None = None
    ip: str | None = None
    fields: list[str] | None = None
    details: dict[str, Any] | None = None


def _clip(value: str | None, limit: int) -> str | None:
    return value[:limit] if value is not None else None


def _details(row: AuditRow) -> dict[str, Any] | None:
    details = sanitize_for_log(row.details or {})
    if row.fields:
        details["fields"] = row.fields
    if not details:
        return None
    # JSON'a çevrilemeyen değer (tarih, ObjectId) metin olur.
    text = json.dumps(details, ensure_ascii=False, default=str)
    return {"truncated": True} if len(text) > _DETAILS_LIMIT else json.loads(text)


async def write_audit(row: AuditRow) -> None:
    """Yazma hatası isteği etkilemez; içeriği olmadan loglanır."""
    try:
        now = datetime.now(UTC)
        await get_db()[COLLECTION].insert_one(
            {
                "action": _clip(row.action, 100),
                "actorUserId": _clip(row.actor_user_id, 64),
                "actorRole": row.actor_role,
                "resource": _clip(row.resource, 200),
                "method": _clip(row.method, 10),
                "path": _clip(row.path, 500),
                "statusCode": row.status_code,
                "requestId": _clip(row.request_id, 128),
                "ip": _clip(row.ip, 64),
                "details": _details(row),
                "createdAt": now,
                "updatedAt": now,
            }
        )
    except Exception as exc:
        log.error(
            "işlem kaydı yazılamadı",
            extra={"event": "audit.write-failed", "requestId": row.request_id, "reason": type(exc).__name__},
        )


async def ensure_audit_indexes(db: Database) -> None:
    """Saklama süresi (TTL), aktör ve eylem index'leri; her açılışta çağrılabilir. Süre değişince `collMod`."""
    collection = db[COLLECTION]
    days = audit_retention_days()
    if days == 0:
        names = {index["name"] async for index in await collection.list_indexes()}
        if _TTL in names:
            await collection.drop_index(_TTL)
    else:
        seconds = days * 24 * 60 * 60
        try:
            await collection.create_index([("createdAt", 1)], name=_TTL, expireAfterSeconds=seconds)
        except OperationFailure as exc:
            if exc.code not in _INDEX_CONFLICTS:
                raise
            await db.command("collMod", COLLECTION, index={"name": _TTL, "expireAfterSeconds": seconds})
    await collection.create_index([("actorUserId", 1), ("createdAt", -1)])
    await collection.create_index([("action", 1), ("createdAt", -1)])
