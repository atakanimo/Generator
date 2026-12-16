using System.Text.Json;
using __App__.Application.Common.Abstractions;
using __App__.Application.Common.Audit;
using __App__.Domain.AuditLogs;
using Microsoft.EntityFrameworkCore;

namespace __App__.Infrastructure.Audit;

/// <summary>EF ile yazar. Silme 5000'lik parçalar halinde <c>ExecuteDeleteAsync</c>.</summary>
public sealed class AuditWriter(IAppDbContext db) : IAuditWriter
{
    private const int Chunk = 5000;

    public async Task WriteAsync(AuditRecord record, CancellationToken cancellationToken)
    {
        JsonDocument? details = null;
        try
        {
            details = AuditDocuments.Details(record);
            db.AuditLogs.Add(AuditDocuments.Entity(record, details));
            await db.SaveChangesAsync(cancellationToken);
        }
        finally
        {
            details?.Dispose();
        }
    }

    public async Task DeleteOlderThanAsync(DateTimeOffset cutoff, CancellationToken cancellationToken)
    {
        while (true)
        {
            var ids = await db.AuditLogs.AsNoTracking()
                .Where(row => row.CreatedAt < cutoff)
                .OrderBy(row => row.CreatedAt)
                .Take(Chunk)
                .Select(row => row.Id)
                .ToListAsync(cancellationToken);
            if (ids.Count == 0) return;
            await db.AuditLogs.Where(row => ids.Contains(row.Id)).ExecuteDeleteAsync(cancellationToken);
            if (ids.Count < Chunk) return;
        }
    }
}
