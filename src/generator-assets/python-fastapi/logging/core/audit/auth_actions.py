"""Auth tablosu. `GET` ve `refresh` yok. `POST /admin/set-password` eklenir."""

from __future__ import annotations

import re

AUDIT_AUTH_TABLE: tuple[tuple[str, str, str], ...] = (
    ("POST", "/login", "auth.login"),
    ("POST", "/logout", "auth.logout"),
    ("POST", "/change-password", "auth.changePassword"),
    ("POST", "/register", "auth.register"),
    ("POST", "/verify-email", "auth.verifyEmail"),
    ("POST", "/send-otp", "auth.sendOtp"),
    ("POST", "/forgot-password", "auth.forgotPassword"),
    ("POST", "/reset-password", "auth.resetPassword"),
    ("POST", "/google", "auth.loginWithGoogle"),
    ("POST", "/apple", "auth.loginWithApple"),
    ("POST", "/set-password", "auth.setPassword"),
    ("DELETE", "/account", "auth.deleteAccount"),
    ("POST", "/admin/set-password", "auth.adminSetPassword"),
)

_ROUTE_WORDS = {"admin", "admin-crud", "actions"}


def route_action(method: str, route: str) -> str | None:
    """Route şablonundan eylem adı: `POST /api/v1/notifications/{id}/read-all` → `notifications.readAll`.

    Parametreler, `/api`, sürüm ve `_ROUTE_WORDS` ada girmez; tek parça kalırsa yöntem eklenir (`PUT /api/favorites` →
    `favorites.put`).
    """
    parts = [part for part in route.split("/") if part and "{" not in part and part not in _ROUTE_WORDS]
    if parts and parts[0] == "api":
        del parts[0]
    if parts and re.fullmatch(r"v\d+", parts[0]):
        del parts[0]
    if not parts:
        return None
    if len(parts) == 1:
        parts.append(method.lower())
    return ".".join(re.sub(r"[-_.]+(\w)", lambda match: match[1].upper(), part) for part in parts)


def decide_audit_write(
    *,
    method: str,
    path: str,
    status_code: int,
    skipped: bool,
    reported_action: str | None,
    crud_action: str | None = None,
    user_id: str | None,
    route: str | None = None,
) -> str | None:
    """Yazılacak eylem; `None` ise kayıt yok. `reported_action` ucun, `crud_action` ortak CRUD tabanının bildirdiği ad,
    `route` eşleşen route şablonu."""
    verb = method.upper()
    pathname = path.split("?", 1)[0]
    if not 200 <= status_code < 300:
        return None
    if skipped:
        return None
    if reported_action:
        return reported_action
    if verb not in {"POST", "PUT", "PATCH", "DELETE"}:
        return None
    if verb == "POST" and pathname.endswith("/auth/refresh"):
        return None
    for row_method, suffix, action in AUDIT_AUTH_TABLE:
        if verb == row_method and pathname.endswith(f"/auth{suffix}"):
            return action
    if verb == "POST" and pathname.endswith(("/get-all", "/export")):
        return None
    if crud_action:
        return crud_action
    if user_id:
        return route_action(verb, route or "") or f"http.{verb}"
    return None
