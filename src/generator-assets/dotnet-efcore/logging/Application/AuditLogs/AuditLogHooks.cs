using __App__.Application.Common.Abstractions;
using __App__.Application.Common.Hooks;
using __App__.Domain.AuditLogs;
using __App__.Domain.Common;
using Microsoft.EntityFrameworkCore;

namespace __App__.Application.AuditLogs;

public interface IAuditLogAdminHooks : IServiceHooks<AuditLog, AuditLogFilters, AuditLogAdminCreateBody, AuditLogAdminUpdateBody, AuditLogRow>;

/// <summary>Admin servis kancaları. <c>ActorEmail</c> okurken doldurulur; sayfadaki kullanıcılar tek sorguda okunur; çözülemeyen id <c>null</c> kalır.</summary>
public sealed class AuditLogAdminHooks(IAppDbContext db) : ServiceHooks<AuditLog, AuditLogFilters, AuditLogAdminCreateBody, AuditLogAdminUpdateBody, AuditLogRow>, IAuditLogAdminHooks
{
    public override ValueTask<IReadOnlyList<AuditLogRow>> MapRows(IReadOnlyList<AuditLogRow> rows, CancellationToken cancellationToken) =>
        AuditLogEmails.Map(db, rows, cancellationToken);
}

static class AuditLogEmails
{
    public static async ValueTask<IReadOnlyList<AuditLogRow>> Map(IAppDbContext db, IReadOnlyList<AuditLogRow> rows, CancellationToken cancellationToken)
    {
        var ids = new List<EntityId>();
        foreach (var row in rows)
        {
            if (EntityIds.TryParse(row.ActorUserId, out var id)) ids.Add(id);
        }

        var emails = new Dictionary<string, string?>(ids.Count, StringComparer.Ordinal);
        if (ids.Count > 0)
        {
            var found = await db.Users.AsNoTracking()
                .Where(user => ids.Contains(user.Id))
                .Select(user => new { user.Id, user.Email })
                .ToListAsync(cancellationToken);
            foreach (var user in found) emails[user.Id.ToString()] = user.Email;
        }

        var mapped = new List<AuditLogRow>(rows.Count);
        foreach (var row in rows)
        {
            string? email = null;
            if (row.ActorUserId is not null) emails.TryGetValue(row.ActorUserId, out email);
            mapped.Add(row with { ActorEmail = email });
        }
        return mapped;
    }
}
