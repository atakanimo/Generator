using System.Text.Json.Serialization;

namespace __App__.Infrastructure.Logging;

/// <summary>JSONL satırı (docs/backend/logging.md "Teknik log"). <c>ts</c>, <c>category</c> ve <c>service</c>'i yazıcı doldurur.</summary>
public sealed record LogLine
{
    public string Ts { get; init; } = "";
    public required string Level { get; init; }
    public string Category { get; init; } = "";
    public required string Message { get; init; }
    public string Service { get; init; } = "";
    public string? Event { get; init; }
    public string? RequestId { get; init; }
    public string? UserId { get; init; }
    public string? Method { get; init; }
    public string? Url { get; init; }
    public int? StatusCode { get; init; }
    public int? DurationMs { get; init; }
    public string? Ip { get; init; }
    public string? Job { get; init; }
    public string? CorrelationId { get; init; }
    public string? Channel { get; init; }

    [JsonIgnore(Condition = JsonIgnoreCondition.WhenWritingNull)]
    public IReadOnlyDictionary<string, object?>? Meta { get; init; }
}
