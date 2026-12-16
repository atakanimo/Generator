using System.Globalization;
using System.Text.Json;

namespace __App__.Infrastructure.Logging;

/// <summary>
/// Trafik özeti (docs/backend/logging.md "Admin log ve metrik uçları"): yalnız <c>{LOG_DIR}/app</c> dosyalarındaki
/// <c>http.response</c> satırları. <c>errors</c> = durum ≥ 500, <c>slow</c> = süre ≥ <c>SLOW_REQUEST_MS</c>. Gün ve dakika
/// etiketleri sürecin yerel saatidir.
/// </summary>
public static class TrafficMetrics
{
    public const string DefaultRange = "7d";
    private const int SlowestCount = 10;
    private static readonly TimeSpan Bucket = TimeSpan.FromMinutes(5);

    /// <summary><c>1h</c>, <c>2h</c>, <c>7d</c>, <c>1mo</c>; başka değer <c>7d</c>.</summary>
    public static string NormalizeRange(string? raw)
    {
        var value = raw?.Trim();
        return value is "1h" or "2h" or "7d" or "1mo" ? value : DefaultRange;
    }

    public static TrafficSummary Compute(string logRoot, string? range, int slowThresholdMs, DateTimeOffset now)
    {
        var applied = NormalizeRange(range);
        var local = now.ToLocalTime();
        var cache = new Dictionary<DateOnly, IReadOnlyList<HttpLine>>();
        IReadOnlyList<HttpLine> Day(DateOnly day)
        {
            if (!cache.TryGetValue(day, out var lines))
            {
                lines = Read(Path.Combine(logRoot, "app", $"{day.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}.jsonl"));
                cache[day] = lines;
            }

            return lines;
        }

        var today = DateOnly.FromDateTime(local.DateTime);
        var points = applied is "1h" or "2h"
            ? MinutePoints(applied == "1h" ? 12 : 24, local, slowThresholdMs, Day)
            : DayPoints(applied == "1mo" ? 30 : 7, today, slowThresholdMs, Day);

        var todayLines = Day(today);
        var todayErrors = todayLines.Count(line => IsError(line));
        var todaySlow = todayLines.Count(line => IsSlow(line, slowThresholdMs));
        var durations = todayLines.Where(line => line.DurationMs is not null).Select(line => line.DurationMs!.Value).Order().ToList();
        var slowest = todayLines
            .Where(line => line.DurationMs is not null)
            .OrderByDescending(line => line.DurationMs)
            .Take(SlowestCount)
            .Select(line => new SlowRequest(line.Ts, line.Method, StripQuery(line.Url), line.StatusCode, line.DurationMs!.Value))
            .ToList();

        return new TrafficSummary(
            applied,
            points,
            todayLines.Count,
            todayErrors,
            todaySlow,
            todayLines.Count == 0 ? 0 : (double)todayErrors / todayLines.Count,
            Percentile95(durations),
            slowThresholdMs,
            slowest,
            IsoUtc(now));
    }

    /// <summary>En yakın sıra yöntemi: sıralı listede <c>ceil(0.95 × n)</c>. sıradaki değer; boşsa <c>null</c>.</summary>
    public static int? Percentile95(IReadOnlyList<int> sorted) =>
        sorted.Count == 0 ? null : sorted[Math.Max(0, (int)Math.Ceiling(0.95 * sorted.Count) - 1)];

    public static string IsoUtc(DateTimeOffset moment) =>
        moment.UtcDateTime.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);

    private static List<TrafficPoint> MinutePoints(int count, DateTimeOffset local, int slowMs, Func<DateOnly, IReadOnlyList<HttpLine>> day)
    {
        var current = new DateTime(local.DateTime.Ticks - local.DateTime.Ticks % Bucket.Ticks);
        var start = current - Bucket * (count - 1);
        var end = current + Bucket;
        var counts = new int[count];
        var errors = new int[count];
        var slow = new int[count];
        var days = new SortedSet<DateOnly> { DateOnly.FromDateTime(start), DateOnly.FromDateTime(local.DateTime) };
        foreach (var line in days.SelectMany(day))
        {
            if (line.At is not { } at) continue;
            var moment = at.ToLocalTime().DateTime;
            if (moment < start || moment >= end) continue;
            var index = (int)((moment - start).Ticks / Bucket.Ticks);
            counts[index]++;
            if (IsError(line)) errors[index]++;
            if (IsSlow(line, slowMs)) slow[index]++;
        }

        return Enumerable.Range(0, count)
            .Select(i => new TrafficPoint((start + Bucket * i).ToString("HH:mm", CultureInfo.InvariantCulture), counts[i], errors[i], slow[i]))
            .ToList();
    }

    private static List<TrafficPoint> DayPoints(int count, DateOnly today, int slowMs, Func<DateOnly, IReadOnlyList<HttpLine>> day) =>
        Enumerable.Range(0, count)
            .Select(i => today.AddDays(i - count + 1))
            .Select(date =>
            {
                var lines = day(date);
                return new TrafficPoint(
                    date.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
                    lines.Count,
                    lines.Count(line => IsError(line)),
                    lines.Count(line => IsSlow(line, slowMs)));
            })
            .ToList();

    private static bool IsError(HttpLine line) => line.StatusCode >= 500;

    private static bool IsSlow(HttpLine line, int slowMs) => line.DurationMs >= slowMs;

    private static string? StripQuery(string? url)
    {
        if (url is null) return null;
        var mark = url.IndexOf('?');
        return mark < 0 ? url : url[..mark];
    }

    private static List<HttpLine> Read(string path)
    {
        var lines = new List<HttpLine>();
        foreach (var text in LogFileReader.ReadLines(path))
        {
            try
            {
                using var document = JsonDocument.Parse(text);
                var root = document.RootElement;
                if (root.ValueKind != JsonValueKind.Object || LogFileReader.Text(root, "event") != "http.response") continue;
                var ts = LogFileReader.Text(root, "ts");
                lines.Add(new HttpLine(
                    ts,
                    DateTimeOffset.TryParse(ts, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var at) ? at : null,
                    LogFileReader.Text(root, "method"),
                    LogFileReader.Text(root, "url"),
                    Number(root, "statusCode"),
                    Number(root, "durationMs")));
            }
            catch (JsonException)
            {
                // Bozuk satır atlanır.
            }
        }

        return lines;
    }

    private static int? Number(JsonElement root, string name)
    {
        if (!root.TryGetProperty(name, out var value) || value.ValueKind != JsonValueKind.Number) return null;
        if (value.TryGetInt32(out var whole)) return whole;
        return value.TryGetDouble(out var real) ? (int)Math.Round(real) : null;
    }

    private sealed record HttpLine(string? Ts, DateTimeOffset? At, string? Method, string? Url, int? StatusCode, int? DurationMs);
}

public sealed record TrafficPoint(string Label, int Count, int Errors, int Slow);

public sealed record SlowRequest(string? Ts, string? Method, string? Url, int? StatusCode, int DurationMs);

public sealed record TrafficSummary(
    string Range,
    IReadOnlyList<TrafficPoint> Points,
    int TodayTotal,
    int TodayErrors,
    int TodaySlow,
    double ErrorRate,
    int? P95Ms,
    int SlowThresholdMs,
    IReadOnlyList<SlowRequest> Slowest,
    string GeneratedAt);
