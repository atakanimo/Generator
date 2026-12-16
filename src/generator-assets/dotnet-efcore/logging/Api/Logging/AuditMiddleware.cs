using System.Security.Claims;
using __App__.Api.Common;
using __App__.Application.Common.Audit;
using __App__.Application.Common.Services;
using __App__.Infrastructure.Common;

namespace __App__.Api.Logging;

/// <summary>
/// İşlem kaydı; kurallar docs/backend/logging.md "Ne zaman yazılır". Veri <c>next</c> sonrasında kopyalanır, yanıt
/// gönderilince yeni bir DI scope'unda yazılır: isteğin <c>AppDbContext</c>'inde kaydedilmemiş değişiklik olabilir.
/// İstisna 5xx'tir, kayıt gerektirmez.
/// </summary>
public sealed class AuditMiddleware(RequestDelegate next, IServiceScopeFactory scopes, ILogger<AuditMiddleware> logger)
{
    private static readonly EventId WriteFailed = new(1, "audit.write-failed");

    public async Task InvokeAsync(HttpContext context, AuditScope audit)
    {
        CrudAudit.Listen(audit);
        await next(context);
        if (RecordOf(context, audit) is { } record) context.Response.OnCompleted(() => WriteAsync(record));
    }

    private static AuditRecord? RecordOf(HttpContext context, AuditScope audit)
    {
        var (userId, role) = ActorOf(context.User, audit);
        var path = context.Request.Path.Value ?? "";
        var action = AuditAuthActions.Decide(
            context.Request.Method, path, context.Response.StatusCode, audit.Skipped, audit.Action, userId, audit.Crud?.Action,
            (context.GetEndpoint() as RouteEndpoint)?.RoutePattern.RawText);
        if (action is null) return null;
        var crud = audit.Action is null && action == audit.Crud?.Action ? audit.Crud : null;
        return new AuditRecord(
            action,
            userId,
            role,
            audit.Resource ?? crud?.Resource,
            context.Request.Method,
            LogSanitizer.RoutePath(path, context.GetRouteData().Values),
            context.Response.StatusCode,
            TraceId.Current(context),
            context.Connection.RemoteIpAddress?.ToString(),
            audit.Fields ?? crud?.Fields,
            audit.Details);
    }

    /// <summary>Ucun bildirdiği aktör (oturum açma / kapama), yoksa isteğin doğrulanmış kullanıcısı.</summary>
    private static (string? UserId, string Role) ActorOf(ClaimsPrincipal user, AuditScope audit)
    {
        if (audit.ActorUserId is not null) return (audit.ActorUserId, audit.ActorRole ?? "user");
        var userId = user.FindFirstValue(ClaimTypes.NameIdentifier);
        return userId is null ? (null, "anonymous") : (userId, user.IsInRole(CurrentUser.AdminRole) ? "admin" : "user");
    }

    private async Task WriteAsync(AuditRecord record)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            await scope.ServiceProvider.GetRequiredService<IAuditWriter>().WriteAsync(record, CancellationToken.None);
        }
        catch (Exception error)
        {
            // Kayıt içeriği loglanmaz; istisna metni değer taşıyabilir.
            logger.LogError(WriteFailed, "İşlem kaydı yazılamadı ({Reason})", error.GetType().Name);
        }
    }
}
