using System.Globalization;
using __App__.Api.Common;
using __App__.Application.Common.Abstractions;
using __App__.Application.Common.Audit;
using __App__.Application.Common.Errors;
using __App__.Application.Common.Results;
using __App__.Domain.Users;
using __App__.Infrastructure.Logging;
using Microsoft.EntityFrameworkCore;

namespace __App__.Api.Logging;

/// <summary>
/// Admin log ve metrik uçları (docs/backend/logging.md "Admin log ve metrik uçları"): <c>/api/admin/logs</c> ve
/// <c>/api/admin/metrics/{traffic,users}</c>. Yalnız admin; okuma olduğu için işlem kaydına yazılmaz.
/// Projeye özgü metrikler aynı <c>/api/admin/metrics/...</c> altına projede eklenir.
/// </summary>
public static class AdminLogEndpoints
{
    public static IEndpointRouteBuilder MapAdminLogEndpoints(this IEndpointRouteBuilder app)
    {
        var group = app.MapGroup("/api/admin").WithTags("Logs (admin)").RequireAuthorization(AuthSetup.AdminPolicy);

        group.MapGet("/logs/dates", (string? category, LoggingOptions options, AuditScope audit) =>
        {
            audit.Skip();
            return LogFileReader.TryCategory(category, out var folder)
                ? Result.Ok(LogFileReader.Dates(options.ResolveDirectory(), folder)).ToHttp()
                : Invalid<IReadOnlyList<string>>("category");
        });

        group.MapGet("/logs", (HttpRequest request, LoggingOptions options, AuditScope audit) =>
        {
            audit.Skip();
            var q = request.Query;
            if (!LogFileReader.TryCategory(q["category"], out var folder)) return Invalid<LogPage>("category");
            if (!LogFileReader.TryDate(q["date"], out var day)) return Invalid<LogPage>("date");
            var query = new LogQuery(
                LogFileReader.ParsePositive(q["page"], 1),
                LogFileReader.ParsePositive(q["limit"], LogFileReader.DefaultLimit),
                Blank(q["level"]),
                Blank(q["event"]),
                Blank(q["q"]));
            return Result.Ok(LogFileReader.Query(options.ResolveDirectory(), folder, day, query)).ToHttp();
        });

        group.MapGet("/metrics/traffic", (string? range, LoggingOptions options, AuditScope audit) =>
        {
            audit.Skip();
            return Result.Ok(TrafficMetrics.Compute(options.ResolveDirectory(), range, options.SlowRequestMs, DateTimeOffset.UtcNow)).ToHttp();
        });

        group.MapGet("/metrics/users", async (IAppDbContext db, AuditScope audit, CancellationToken ct) =>
        {
            audit.Skip();
            return Result.Ok(await UserMetrics.CountAsync(db.Users.AsNoTracking(), DateTimeOffset.UtcNow, ct)).ToHttp();
        });

        return app;
    }

    private static string? Blank(string? value) => string.IsNullOrWhiteSpace(value) ? null : value.Trim();

    private static IResult Invalid<T>(string field) =>
        ResultExtensions.Fail<T>(Error.BadRequest(string.Format(CultureInfo.CurrentCulture, Messages.InvalidValue, field), field));
}

/// <summary>
/// Kullanıcı sayıları, auth sözleşmesindeki alanlardan: <c>status</c>, <c>emailVerified</c>, <c>createdAt</c>, <c>provider</c>.
/// </summary>
public static class UserMetrics
{
    public static async Task<UserCounts> CountAsync(IQueryable<User> users, DateTimeOffset now, CancellationToken ct)
    {
        var week = now.AddDays(-7);
        var month = now.AddDays(-30);
        var total = await users.CountAsync(ct);
        var active = await users.CountAsync(user => user.Status == UserStatus.Active, ct);
        var verified = await users.CountAsync(user => user.EmailVerified, ct);
        var new7d = await users.CountAsync(user => user.CreatedAt >= week, ct);
        var new30d = await users.CountAsync(user => user.CreatedAt >= month, ct);
        var providers = await users
            .GroupBy(user => user.Provider)
            .Select(group => new { Provider = group.Key, Count = group.Count() })
            .ToListAsync(ct);
        return new UserCounts(
            total,
            active,
            verified,
            new7d,
            new30d,
            UserProviderCounts.From(providers.Select(row => (row.Provider, row.Count))),
            TrafficMetrics.IsoUtc(now));
    }
}

public sealed record UserCounts(int Total, int Active, int Verified, int New7d, int New30d, UserProviderCounts ByProvider, string GeneratedAt);

/// <summary>Sağlayıcıya göre kullanıcı sayısı; üç anahtar her zaman döner (yoksa 0).</summary>
public sealed record UserProviderCounts(int Password, int Google, int Apple)
{
    public static UserProviderCounts From(IEnumerable<(UserProvider Provider, int Count)> rows)
    {
        int password = 0, google = 0, apple = 0;
        foreach (var (provider, count) in rows)
        {
            switch (provider)
            {
                case UserProvider.Password: password += count; break;
                case UserProvider.Google: google += count; break;
                case UserProvider.Apple: apple += count; break;
            }
        }
        return new UserProviderCounts(password, google, apple);
    }
}
