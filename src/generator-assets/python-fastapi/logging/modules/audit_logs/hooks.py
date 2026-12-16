"""AuditLogs iş kuralları: `actorEmail` saklanmaz, sayfadaki aktörler tek sorguda `users`'tan okunur (silinmiş → `None`)."""

from __future__ import annotations

from typing import TYPE_CHECKING

from bson import ObjectId

from __app__.modules.audit_logs.service_generated import AuditLogsHooksBase

if TYPE_CHECKING:
    from __app__.core.db import Database
    from __app__.modules.audit_logs.schemas_generated import AuditLogsRow


class AuditLogsHooks(AuditLogsHooksBase):
    def __init__(self, db: Database) -> None:
        self._db = db

    async def map_rows(self, rows: list[AuditLogsRow]) -> list[AuditLogsRow]:
        ids = {ObjectId(row.actorUserId) for row in rows if ObjectId.is_valid(row.actorUserId)}
        emails: dict[str, str | None] = {}
        if ids:
            async for user in self._db["users"].find({"_id": {"$in": list(ids)}}, {"email": 1}):
                emails[str(user["_id"])] = user.get("email")
        return [row.model_copy(update={"actorEmail": emails.get(row.actorUserId or "")}) for row in rows]
