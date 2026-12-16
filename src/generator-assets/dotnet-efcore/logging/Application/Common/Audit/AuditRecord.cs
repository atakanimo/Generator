namespace __App__.Application.Common.Audit;

/// <summary>Yazılacak işlem kaydı. <c>actorEmail</c> saklanmaz; okuma hook'u doldurur.</summary>
public sealed record AuditRecord(
    string Action,
    string? ActorUserId,
    string ActorRole,
    string? Resource,
    string Method,
    string Path,
    int StatusCode,
    string? RequestId,
    string? Ip,
    IReadOnlyList<string>? Fields,
    IReadOnlyDictionary<string, object?>? Details);
