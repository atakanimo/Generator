using System.Text.Json.Serialization;

namespace __App__.Application.Common.Pagination;

public sealed class ListBody<TFilters> where TFilters : class
{
    public TFilters? Filters { get; init; }
    public int? Page { get; init; }
    public int? Limit { get; init; }
    public string? SortBy { get; init; }
    public SortOrder? SortOrder { get; init; }
}

[JsonConverter(typeof(JsonStringEnumConverter<SortOrder>))]
public enum SortOrder
{
    [JsonStringEnumMemberName("asc")] Asc,
    [JsonStringEnumMemberName("desc")] Desc,
}

public sealed record PaginatedList<T>(IReadOnlyList<T> Items, int Total, bool HasMore, int CurrentPage, int CurrentLimit);

public static class ListDefaults
{
    public const int Page = 1;
    public const int Limit = 50;
    public const int MaxLimit = 100;

    /// <summary>api-contract §3: yoksa ya da 1'den küçükse varsayılan (50); 100'ü aşarsa 100 (Express / Python ile aynı).</summary>
    public static int ClampLimit(int? limit) =>
        limit is null or < 1 ? Limit : Math.Min(limit.Value, MaxLimit);
}
