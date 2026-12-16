"""Log maskeleme (docs/backend/logging.md "Maskeleme"); Express `sanitize.ts` ve .NET `LogSanitizer` ile aynı kural.

`fcmToken` anahtarı `token` kuralından önce ele alınır.
"""

from __future__ import annotations

from typing import TYPE_CHECKING, Any
from urllib.parse import unquote_plus

if TYPE_CHECKING:
    from collections.abc import Mapping

_PARTS = (
    "password",
    "passwd",
    "secret",
    "token",
    "otp",
    "apikey",
    "api_key",
    "api-key",
    "privatekey",
    "private_key",
    "authorization",
    "cookie",
    "creditcard",
    "credit_card",
    "cvv",
    "iban",
)
_REDACTED = "[redacted]"
_MAX_DEPTH = 8
_MAX_ARRAY = 30
_MAX_STRING = 2000


def _sensitive(key: str) -> bool:
    lowered = key.lower()
    return any(part in lowered for part in _PARTS)


def _mask_email(value: str) -> str:
    at = value.find("@")
    if at <= 0:
        return "[redacted-email]"
    local, domain = value[:at], value[at + 1 :]
    masked = "*" if len(local) <= 1 else f"{local[0]}***"
    return f"{masked}@{domain}"


def _sanitize(value: Any, depth: int) -> Any:
    if depth > _MAX_DEPTH:
        return "[max-depth]"
    if isinstance(value, tuple):
        value = list(value)
    if not isinstance(value, str | list | dict):
        return value
    if isinstance(value, str):
        return value if len(value) <= _MAX_STRING else f"{value[:_MAX_STRING]}…"
    if isinstance(value, list):
        head = [_sanitize(item, depth + 1) for item in value[:_MAX_ARRAY]]
        if len(value) > _MAX_ARRAY:
            head.append(f"[+{len(value) - _MAX_ARRAY} more]")
        return head
    out: dict[str, Any] = {}
    for key, item in value.items():
        lowered = str(key).lower()
        if lowered in {"fcmtoken", "fcmtokens"} and isinstance(item, list):
            out[key] = f"[{len(item)} fcm tokens]"
            continue
        if lowered == "fcmtoken" and isinstance(item, str):
            out[key] = "[fcm token]"
            continue
        if _sensitive(lowered):
            out[key] = _REDACTED
            continue
        if lowered == "email" and isinstance(item, str):
            out[key] = _mask_email(item)
            continue
        out[key] = _sanitize(item, depth + 1)
    return out


def sanitize_for_log(value: Any) -> Any:
    return _sanitize(value, 0)


def _hides_param(key: str) -> bool:
    return key.lower() in {"code", "state"} or _sensitive(key)


def sanitize_path(path: str, params: Mapping[str, Any] | None) -> str:
    """Adı hassas olan route parametresinin (`/rsvp/{token}`) yoldaki değerini gizler."""
    secrets = {str(value) for key, value in (params or {}).items() if _hides_param(key) and value}
    if not secrets:
        return path
    return "/".join(_REDACTED if segment in secrets else segment for segment in path.split("/"))


def sanitize_url(url: str, params: Mapping[str, Any] | None = None) -> str:
    """URL'nin log hâli: hassas sorgu değerleri ve route parametreleri gizli."""
    path, _, query = url.partition("?")
    path = sanitize_path(path, params)
    parts = []
    for part in filter(None, query.split("&")):
        key = part.split("=", 1)[0]
        parts.append(f"{key}={_REDACTED}" if _hides_param(unquote_plus(key)) else part)
    return f"{path}?{'&'.join(parts)}" if parts else path
