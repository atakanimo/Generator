using System.Text.RegularExpressions;

namespace __App__.Api.Logging;

/// <summary>
/// Auth tablosu. <c>GET</c> ve <c>refresh</c> yok. <c>POST /admin/set-password</c> eklenir.
/// Adlar <c>src/shared/authModules.ts</c> <c>AUTH_ENDPOINTS</c> ile aynıdır.
/// </summary>
public static partial class AuditAuthActions
{
    private static readonly (string Method, string Suffix, string Action)[] Table =
    [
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
        ("POST", "/admin/set-password", "auth.adminSetPassword")
    ];

    private static readonly HashSet<string> RouteWords = ["admin", "admin-crud", "actions"];

    /// <summary>
    /// Route şablonundan eylem adı: <c>POST /api/notifications/admin/{id}/read-all</c> → <c>notifications.readAll</c>.
    /// Parametreler, <c>/api</c>, sürüm ve <see cref="RouteWords"/> ada girmez; tek parça kalırsa yöntem eklenir
    /// (<c>PUT /api/favorites</c> → <c>favorites.put</c>).
    /// </summary>
    public static string? RouteAction(string method, string route)
    {
        var parts = route.Split('/', StringSplitOptions.RemoveEmptyEntries)
            .Where(part => !part.Contains('{') && !RouteWords.Contains(part))
            .ToList();
        if (parts.Count > 0 && parts[0] == "api") parts.RemoveAt(0);
        if (parts.Count > 0 && VersionPart().IsMatch(parts[0])) parts.RemoveAt(0);
        if (parts.Count == 0) return null;
        if (parts.Count == 1) parts.Add(method.ToLowerInvariant());
        return string.Join('.', parts.Select(part => WordBreak().Replace(part, match => match.Groups[1].Value.ToUpperInvariant())));
    }

    [GeneratedRegex(@"^v\d+$")]
    private static partial Regex VersionPart();

    [GeneratedRegex(@"[-_.]+(\w)")]
    private static partial Regex WordBreak();

    /// <summary>
    /// Yazılacak eylem; <c>null</c> ise kayıt yok. <paramref name="reportedAction"/> ucun, <paramref name="crudAction"/> ortak CRUD
    /// tabanının bildirdiği ad, <paramref name="route"/> eşleşen route şablonu.
    /// </summary>
    public static string? Decide(string method, string path, int statusCode, bool skipped, string? reportedAction, string? userId, string? crudAction = null, string? route = null)
    {
        var verb = method.ToUpperInvariant();
        var pathname = path.Split('?', 2)[0];
        if (statusCode is < 200 or >= 300) return null;
        if (skipped) return null;
        if (!string.IsNullOrEmpty(reportedAction)) return reportedAction;
        if (verb is not ("POST" or "PUT" or "PATCH" or "DELETE")) return null;
        if (verb == "POST" && pathname.EndsWith("/auth/refresh", StringComparison.Ordinal)) return null;
        foreach (var (rowMethod, suffix, action) in Table)
        {
            if (verb == rowMethod && pathname.EndsWith($"/auth{suffix}", StringComparison.Ordinal)) return action;
        }
        if (verb == "POST" && (pathname.EndsWith("/get-all", StringComparison.Ordinal) || pathname.EndsWith("/export", StringComparison.Ordinal)))
        {
            return null;
        }
        if (crudAction is not null) return crudAction;
        return string.IsNullOrEmpty(userId) ? null : RouteAction(verb, route ?? "") ?? $"http.{verb}";
    }
}
