"""Beş log ayarı: ortam değişkeni ya da `.env`. Geçersiz sayı (saklama süresi, yavaş istek eşiği) açılışta açık hata verir."""

from __future__ import annotations

from pathlib import Path

from ..http.client_ip import env_setting


def service_name() -> str:
    return env_setting("SERVICE_NAME") or "app"


def log_dir() -> Path:
    return Path.cwd() / (env_setting("LOG_DIR") or "logs")


def retention_days(name: str, fallback: int) -> int:
    raw = env_setting(name)
    if raw is None:
        return fallback
    if not (raw.isascii() and raw.isdigit()):
        raise RuntimeError(f"{name} sayı olmalı (0 veya pozitif tam sayı), alınan: {raw}")
    return int(raw)


def log_retention_days() -> int:
    return retention_days("LOG_RETENTION_DAYS", 30)


def audit_retention_days() -> int:
    return retention_days("AUDIT_RETENTION_DAYS", 365)


def slow_request_ms() -> int:
    """Admin trafik metriğinde yavaş istek eşiği (docs/backend/logging.md §7)."""
    return retention_days("SLOW_REQUEST_MS", 1000)


def assert_logging_env() -> None:
    log_retention_days()
    audit_retention_days()
    slow_request_ms()
