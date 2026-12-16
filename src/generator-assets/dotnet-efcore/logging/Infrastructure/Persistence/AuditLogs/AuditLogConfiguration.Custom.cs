using Microsoft.EntityFrameworkCore.Metadata.Builders;
using __App__.Domain.AuditLogs;

namespace __App__.Infrastructure.Persistence.AuditLogs;

public sealed partial class AuditLogConfiguration
{
    partial void ConfigureCustom(EntityTypeBuilder<AuditLog> builder)
    {
        builder.HasIndex(x => new { x.ActorUserId, x.CreatedAt });
        builder.HasIndex(x => new { x.Action, x.CreatedAt });
    }
}
