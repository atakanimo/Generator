"""Günlük JSONL: `{LOG_DIR}/{app|jobs}/YYYY-MM-DD.jsonl`. Yazma hatası süreci düşürmez, bir kez stderr'e yazılır."""

from __future__ import annotations

import json
import re
import sys
import threading
from datetime import UTC, datetime, timedelta
from typing import Any

from .settings import log_dir, log_retention_days, service_name

_DATE_FILE = re.compile(r"^(\d{4}-\d{2}-\d{2})\.jsonl$")
_FOLDERS = {"app": "app", "job": "jobs"}


def log_line(*, level: str, message: str, category: str, **fields: Any) -> dict[str, Any]:
    """Sözleşmedeki bütün alanlar (docs/backend/logging.md "Teknik log"); verilmeyen `None`."""
    return {
        "ts": datetime.now(UTC).isoformat(),
        "level": level,
        "category": category,
        "message": message,
        "service": service_name(),
        "event": None,
        "requestId": None,
        "userId": None,
        "method": None,
        "url": None,
        "statusCode": None,
        "durationMs": None,
        "ip": None,
        "job": None,
        "correlationId": None,
        "channel": None,
        **fields,
    }


class _DailyWriter:
    """Tek yazıcı. Eski dosyalar ilk yazmada ve gün değişince silinir, her satırda değil."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._day = ""
        self._reported = False

    def append(self, line: dict[str, Any]) -> None:
        try:
            text = json.dumps(line, ensure_ascii=False, default=str)
            with self._lock:
                now = datetime.now().astimezone()
                day = now.strftime("%Y-%m-%d")
                if day != self._day:
                    self._prune(now)
                    self._day = day
                path = log_dir() / _FOLDERS[line["category"]] / f"{day}.jsonl"
                path.parent.mkdir(parents=True, exist_ok=True)
                with path.open("a", encoding="utf-8") as handle:
                    handle.write(f"{text}\n")
        except Exception as exc:
            self._report(exc)

    def _prune(self, now: datetime) -> None:
        days = log_retention_days()
        if days == 0:
            return
        cutoff = (now - timedelta(days=days)).strftime("%Y-%m-%d")
        for folder in _FOLDERS.values():
            directory = log_dir() / folder
            for path in directory.iterdir() if directory.is_dir() else ():
                match = _DATE_FILE.match(path.name)
                if match and match.group(1) < cutoff:
                    path.unlink(missing_ok=True)

    def _report(self, error: Exception) -> None:
        if not self._reported:
            self._reported = True
            sys.stderr.write(f"log dosyasına yazılamadı: {error}\n")


_writer = _DailyWriter()


def append_line(line: dict[str, Any]) -> None:
    _writer.append(line)
