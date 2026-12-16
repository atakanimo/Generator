using System.Text.Json;
using __App__.Application.Common.Abstractions;
using __App__.Application.Common.Audit;
using __App__.Domain.AuditLogs;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using MongoDB.Bson;
using MongoDB.Driver;

namespace __App__.Infrastructure.Audit;

/// <summary>EF ile yazar. Silme <see cref="IMongoClient"/> üzerinden <c>DeleteManyAsync</c> (TTL index yok).</summary>
public sealed class AuditWriter(IAppDbContext db, IMongoClient mongo, IConfiguration configuration) : IAuditWriter
{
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
        var url = MongoUrl.Create(configuration.GetConnectionString("Default")
            ?? throw new InvalidOperationException("ConnectionStrings__Default is not set."));
        var name = url.DatabaseName ?? throw new InvalidOperationException("ConnectionStrings__Default has no database name.");
        var collection = mongo.GetDatabase(name).GetCollection<BsonDocument>("audit_logs");
        var filter = Builders<BsonDocument>.Filter.Lt("createdAt", cutoff.UtcDateTime);
        await collection.DeleteManyAsync(filter, cancellationToken);
    }
}
