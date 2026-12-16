using System.Text.Encodings.Web;
using System.Text.Json;
using __App__.Application.Common.Audit;
using __App__.Domain.AuditLogs;

namespace __App__.Infrastructure.Audit;

/// <summary>Kayıt gövdesi. 8 KB üstü <c>{ truncated: true }</c>. Sınırı aşan metin kesilir.</summary>
internal static class AuditDocuments
{
    private const int DetailsLimit = 8 * 1024;

    private static readonly JsonSerializerOptions Json = new()
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping
    };

    public static JsonDocument? Details(AuditRecord record)
    {
        var details = record.Details is { Count: > 0 } ? (Dictionary<string, object?>)LogSanitizer.Apply(record.Details)! : [];
        if (record.Fields is { Count: > 0 }) details["fields"] = record.Fields;
        if (details.Count == 0) return null;
        var text = JsonSerializer.Serialize(details, Json);
        if (text.Length > DetailsLimit) text = """{"truncated":true}""";
        return JsonDocument.Parse(text);
    }

    public static AuditLog Entity(AuditRecord record, JsonDocument? details) => new()
    {
        Action = Clip(record.Action, 100) ?? string.Empty,
        ActorUserId = Clip(record.ActorUserId, 64),
        ActorRole = Role(record.ActorRole),
        Resource = Clip(record.Resource, 200),
        Method = Clip(record.Method, 10) ?? string.Empty,
        Path = Clip(record.Path, 500) ?? string.Empty,
        StatusCode = record.StatusCode,
        RequestId = Clip(record.RequestId, 128),
        Ip = Clip(record.Ip, 64),
        Details = details
    };

    private static AuditLogActorRole Role(string role) => role switch
    {
        "admin" => AuditLogActorRole.Admin,
        "user" => AuditLogActorRole.User,
        _ => AuditLogActorRole.Anonymous
    };

    private static string? Clip(string? value, int limit)
    {
        if (value is null) return null;
        return value.Length <= limit ? value : value[..limit];
    }
}
