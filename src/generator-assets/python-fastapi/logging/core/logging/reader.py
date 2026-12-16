"""Admin log ve metrik uçlarının okuduğu yer (docs/backend/logging.md §7): günler, satır listesi, trafik.

Kaynak yalnız §1'deki günlük dosyalar (`{LOG_DIR}/{app|jobs}/YYYY-MM-DD.jsonl`). Dosya yoksa boş sonuç; bozuk satır
atlanır. Gün sürecin yerel günüdür (`TZ`), yazan taraf da dosyayı böyle adlandırır.
"""

from __future__ import annotations

import json
import math
import re
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, Any

from .settings import log_dir, slow_request_ms

if TYPE_CHECKING:
    from collections.abc import Iterator
    from pathlib import Path

LOG_CATEGORIES = ("app", "jobs")
TRAFFIC_RANGES = ("1h", "2h", "7d", "1mo")
DEFAULT_TRAFFIC_RANGE = "7d"
MAX_PAGE_LIMIT = 500
HTTP_RESPONSE_EVENT = "http.response"

_DATE_FILE = re.compile(r"^(\d{4}-\d{2}-\d{2})\.jsonl$")
# Dakikalık aralıklar: (kova sayısı, kova dakikası). Günlük aralıklar: gün sayısı.
_MINUTE_RANGES = {"1h": (12, 5), "2h": (24, 5)}
_DAY_RANGES = {"7d": 7, "1mo": 30}
_SLOWEST = 10


def _file(category: str, day: str) -> Path:
    return log_dir() / category / f"{day}.jsonl"


def _lines(path: Path) -> Iterator[dict[str, Any]]:
    """Dosyanın JSON nesnesi olan satırları, sırayla; dosya yoksa ya da okunamazsa hiçbiri."""
    if not path.is_file():
        return
    try:
        with path.open(encoding="utf-8") as handle:
            for raw in handle:
                text = raw.strip()
                if not text:
                    continue
                try:
                    line = json.loads(text)
                except ValueError:
                    continue
                if isinstance(line, dict):
                    yield line
    except OSError:
        return


def log_dates(category: str) -> list[str]:
    """Dosyası olan günler, yeniden eskiye."""
    directory = log_dir() / category
    if not directory.is_dir():
        return []
    days = {
        m.group(1) for path in directory.iterdir() if path.is_file() and (m := _DATE_FILE.match(path.name))
    }
    return sorted(days, reverse=True)


def _contains(value: object, needle: str) -> bool:
    return isinstance(value, str) and needle in value.lower()


def read_log_page(
    category: str,
    day: str,
    *,
    page: int = 1,
    limit: int = 100,
    level: str | None = None,
    event: str | None = None,
    q: str | None = None,
) -> dict[str, Any]:
    """Bir günün satırları, en yeni önce: `{ items, total, currentPage, currentLimit }`.

    `level` tam eşleşme; `event` ve `q` büyük/küçük harf duyarsız içerir (`q`: `message` ve `url`).
    """
    page = max(1, page)
    limit = min(max(1, limit), MAX_PAGE_LIMIT)
    event_needle = event.lower() if event else None
    q_needle = q.lower() if q else None
    matched: list[dict[str, Any]] = []
    for line in _lines(_file(category, day)):
        if level and line.get("level") != level:
            continue
        if event_needle and not _contains(line.get("event"), event_needle):
            continue
        if q_needle and not (
            _contains(line.get("message"), q_needle) or _contains(line.get("url"), q_needle)
        ):
            continue
        matched.append(line)
    matched.reverse()
    start = (page - 1) * limit
    return {
        "items": matched[start : start + limit],
        "total": len(matched),
        "currentPage": page,
        "currentLimit": limit,
    }


def _ts(raw: object) -> datetime | None:
    if not isinstance(raw, str) or not raw:
        return None
    try:
        moment = datetime.fromisoformat(raw.replace("Z", "+00:00"))
    except ValueError:
        return None
    return moment if moment.tzinfo else moment.replace(tzinfo=UTC)


def _number(raw: object) -> float | None:
    return float(raw) if isinstance(raw, int | float) and not isinstance(raw, bool) else None


def _http_lines(day: str) -> Iterator[dict[str, Any]]:
    for line in _lines(_file("app", day)):
        if line.get("event") == HTTP_RESPONSE_EVENT:
            yield line


def _is_error(line: dict[str, Any]) -> bool:
    status = _number(line.get("statusCode"))
    return status is not None and status >= 500


def _is_slow(line: dict[str, Any], threshold: int) -> bool:
    duration = _number(line.get("durationMs"))
    return duration is not None and duration >= threshold


def _point(label: str, lines: list[dict[str, Any]], threshold: int) -> dict[str, Any]:
    return {
        "label": label,
        "count": len(lines),
        "errors": sum(1 for line in lines if _is_error(line)),
        "slow": sum(1 for line in lines if _is_slow(line, threshold)),
    }


def _minute_points(now: datetime, buckets: int, minutes: int, threshold: int) -> list[dict[str, Any]]:
    """Son kova şimdiyi içerir; kova sınırları yerel saatte `minutes`'a hizalı."""
    current = now.replace(minute=now.minute - now.minute % minutes, second=0, microsecond=0)
    starts = [current - timedelta(minutes=minutes * (buckets - 1 - i)) for i in range(buckets)]
    grouped: list[list[dict[str, Any]]] = [[] for _ in starts]
    first = starts[0]
    end = current + timedelta(minutes=minutes)
    days = sorted({first.strftime("%Y-%m-%d"), now.strftime("%Y-%m-%d")})
    for day in days:
        for line in _http_lines(day):
            moment = _ts(line.get("ts"))
            if moment is None:
                continue
            local = moment.astimezone(now.tzinfo)
            if first <= local < end:
                grouped[int((local - first) / timedelta(minutes=minutes))].append(line)
    return [
        _point(start.strftime("%H:%M"), group, threshold)
        for start, group in zip(starts, grouped, strict=True)
    ]


def _day_points(now: datetime, days: int, threshold: int) -> list[dict[str, Any]]:
    labels = [(now - timedelta(days=days - 1 - i)).strftime("%Y-%m-%d") for i in range(days)]
    return [_point(label, list(_http_lines(label)), threshold) for label in labels]


def _p95(durations: list[float]) -> float | None:
    """En yakın sıra yöntemi; istek yoksa `None`."""
    if not durations:
        return None
    ordered = sorted(durations)
    value = ordered[max(0, math.ceil(0.95 * len(ordered)) - 1)]
    return int(value) if value.is_integer() else value


def _slow_row(line: dict[str, Any]) -> dict[str, Any]:
    url = line.get("url")
    return {
        "ts": line.get("ts"),
        "method": line.get("method"),
        "url": url.split("?", 1)[0] if isinstance(url, str) else url,
        "statusCode": line.get("statusCode"),
        "durationMs": line.get("durationMs"),
    }


def traffic(range_key: str | None = None, *, now: datetime | None = None) -> dict[str, Any]:
    """Trafik özeti (yalnız `app` dosyasındaki `http.response` satırları). Bilinmeyen aralık `7d` olur."""
    key = (range_key or "").strip().lower()
    if key not in TRAFFIC_RANGES:
        key = DEFAULT_TRAFFIC_RANGE
    moment = (now or datetime.now(UTC)).astimezone()
    threshold = slow_request_ms()
    if key in _MINUTE_RANGES:
        buckets, minutes = _MINUTE_RANGES[key]
        points = _minute_points(moment, buckets, minutes, threshold)
    else:
        points = _day_points(moment, _DAY_RANGES[key], threshold)
    today = list(_http_lines(moment.strftime("%Y-%m-%d")))
    errors = sum(1 for line in today if _is_error(line))
    timed = [(duration, line) for line in today if (duration := _number(line.get("durationMs"))) is not None]
    slowest = sorted(timed, key=lambda pair: pair[0], reverse=True)[:_SLOWEST]
    return {
        "range": key,
        "points": points,
        "todayTotal": len(today),
        "todayErrors": errors,
        "todaySlow": sum(1 for duration, _ in timed if duration >= threshold),
        "errorRate": errors / len(today) if today else 0,
        "p95Ms": _p95([duration for duration, _ in timed]),
        "slowThresholdMs": threshold,
        "slowest": [_slow_row(line) for _, line in slowest],
        "generatedAt": datetime.now(UTC).isoformat(),
    }
