using System.Globalization;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using __App__.Api.Logging;
using __App__.Domain.Users;
using __App__.Infrastructure.Logging;

namespace __App__.Api.Tests;

/// <summary>Admin log ve metrik uçlarının dosya tarafı (docs/backend/logging.md "Admin log ve metrik uçları").</summary>
public class AdminLogEndpointsTests
{
    [Fact]
    public void SlowRequestDefaultsAndFailsWhenInvalid()
    {
        Assert.Equal(1000, LoggingOptions.From(Config()).SlowRequestMs);
        Assert.Equal(250, LoggingOptions.From(Config(("SLOW_REQUEST_MS", "250"))).SlowRequestMs);
        var error = Assert.Throws<InvalidOperationException>(() => LoggingOptions.From(Config(("SLOW_REQUEST_MS", "-5"))));
        Assert.Contains("SLOW_REQUEST_MS", error.Message);
        Assert.Throws<InvalidOperationException>(() => LoggingOptions.From(Config(("SLOW_REQUEST_MS", "hızlı"))));
    }

    [Theory]
    [InlineData(null, true, "app")]
    [InlineData("app", true, "app")]
    [InlineData("jobs", true, "jobs")]
    [InlineData("job", false, "job")]
    [InlineData("../app", false, "../app")]
    public void CategoryIsAppOrJobs(string? raw, bool valid, string folder)
    {
        Assert.Equal(valid, LogFileReader.TryCategory(raw, out var actual));
        Assert.Equal(folder, actual);
    }

    [Theory]
    [InlineData("2026-03-04", true)]
    [InlineData("2026-02-30", false)]
    [InlineData("2026-3-4", false)]
    [InlineData("../2026-03-04", false)]
    [InlineData(null, false)]
    public void DateMustBeARealDay(string? raw, bool valid) => Assert.Equal(valid, LogFileReader.TryDate(raw, out _));

    [Fact]
    public void DatesAreNewestFirstAndIgnoreOtherFiles() => WithLogs(root =>
    {
        Write(root, "jobs", "2026-01-02", "{}");
        Write(root, "jobs", "2026-01-10", "{}");
        File.WriteAllText(Path.Combine(root, "jobs", "notlar.jsonl"), "{}");
        Assert.Equal(new[] { "2026-01-10", "2026-01-02" }, LogFileReader.Dates(root, "jobs"));
        Assert.Empty(LogFileReader.Dates(root, "app"));
    });

    [Fact]
    public void QueryFiltersPagesAndSkipsBrokenLines() => WithLogs(root =>
    {
        Write(root, "app", "2026-01-02",
            Line("info", "ilk istek", "http.response", "/api/orders?page=1"),
            "{bozuk",
            Line("error", "Ödeme düştü", "payment.failed", null),
            Line("info", "ikinci istek", "http.response", "/api/Orders/7"),
            Line("warn", "stok az", null, null));

        var all = LogFileReader.Query(root, "app", "2026-01-02", new LogQuery());
        Assert.Equal(4, all.Total);
        Assert.Equal("stok az", all.Items[0].GetProperty("message").GetString());
        Assert.Equal(JsonValueKind.Null, all.Items[0].GetProperty("event").ValueKind);

        var page = LogFileReader.Query(root, "app", "2026-01-02", new LogQuery(Page: 2, Limit: 1, Event: "HTTP."));
        Assert.Equal(2, page.Total);
        Assert.Equal((2, 1), (page.CurrentPage, page.CurrentLimit));
        Assert.Equal("ilk istek", Assert.Single(page.Items).GetProperty("message").GetString());

        Assert.Equal(2, LogFileReader.Query(root, "app", "2026-01-02", new LogQuery(Q: "orders")).Total);
        Assert.Equal(1, LogFileReader.Query(root, "app", "2026-01-02", new LogQuery(Q: "ÖDEME")).Total);
        Assert.Equal(1, LogFileReader.Query(root, "app", "2026-01-02", new LogQuery(Level: "error")).Total);
        Assert.Equal(0, LogFileReader.Query(root, "app", "2026-01-02", new LogQuery(Level: "ERROR")).Total);
        Assert.Equal(500, LogFileReader.Query(root, "app", "2026-01-02", new LogQuery(Limit: 9000)).CurrentLimit);
        Assert.Equal(0, LogFileReader.Query(root, "jobs", "2026-01-02", new LogQuery()).Total);
    });

    [Theory]
    [InlineData(null, 7)]
    [InlineData("1h", 12)]
    [InlineData("2h", 24)]
    [InlineData("1mo", 30)]
    [InlineData("1y", 7)]
    public void TrafficRangeSetsThePoints(string? range, int points) => WithLogs(root =>
    {
        var traffic = TrafficMetrics.Compute(root, range, 1000, DateTimeOffset.UtcNow);
        Assert.Equal(points, traffic.Points.Count);
        Assert.Equal(0, traffic.TodayTotal);
        Assert.Equal(0.0, traffic.ErrorRate);
        Assert.Null(traffic.P95Ms);
        Assert.Empty(traffic.Slowest);
    });

    [Fact]
    public void TrafficCountsTodayErrorsSlowAndBuckets() => WithLogs(root =>
    {
        var now = DateTimeOffset.UtcNow;
        var local = now.ToLocalTime();
        var today = local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var yesterday = local.AddDays(-1).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        var lines = new List<string>();
        for (var i = 1; i <= 20; i++)
        {
            lines.Add(Http(now, i * 100, i == 20 ? 503 : 200, $"/api/items/{i}?token=x"));
        }

        lines.Add(Line("info", "uygulama satırı", null, null));
        Write(root, "app", today, [.. lines]);
        Write(root, "app", yesterday, Http(now.AddDays(-1), 10, 500, "/api/x"));
        Write(root, "jobs", today, Http(now, 99_999, 500, "/iş"));

        var traffic = TrafficMetrics.Compute(root, "7d", 1000, now);
        Assert.Equal("7d", traffic.Range);
        Assert.Equal(20, traffic.TodayTotal);
        Assert.Equal(1, traffic.TodayErrors);
        Assert.Equal(11, traffic.TodaySlow);
        Assert.Equal(0.05, traffic.ErrorRate, 6);
        Assert.Equal(1900, traffic.P95Ms);
        Assert.Equal(1000, traffic.SlowThresholdMs);
        Assert.Equal(10, traffic.Slowest.Count);
        Assert.Equal(2000, traffic.Slowest[0].DurationMs);
        Assert.Equal("/api/items/20", traffic.Slowest[0].Url);
        Assert.Equal(new TrafficPoint(today, 20, 1, 11), traffic.Points[^1]);
        Assert.Equal(new TrafficPoint(yesterday, 1, 1, 0), traffic.Points[^2]);
        Assert.Equal(local.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture), traffic.Points[^1].Label);

        var hour = TrafficMetrics.Compute(root, "1h", 1000, now);
        Assert.Equal(20, hour.Points[^1].Count);
        Assert.Equal(local.ToString("HH:", CultureInfo.InvariantCulture), hour.Points[^1].Label[..3]);
        Assert.Equal(20, hour.Points.Sum(point => point.Count));
    });

    [Fact]
    public void Percentile95IsNearestRank()
    {
        Assert.Null(TrafficMetrics.Percentile95([]));
        Assert.Equal(7, TrafficMetrics.Percentile95([7]));
        Assert.Equal(95, TrafficMetrics.Percentile95(Enumerable.Range(1, 100).ToList()));
    }

    [Fact]
    public void ProviderCountsAlwaysHaveThreeKeys()
    {
        Assert.Equal(new UserProviderCounts(0, 0, 0), UserProviderCounts.From([]));
        Assert.Equal(new UserProviderCounts(3, 0, 2), UserProviderCounts.From([(UserProvider.Password, 3), (UserProvider.Apple, 2)]));
        var json = JsonSerializer.Serialize(UserProviderCounts.From([(UserProvider.Google, 1)]), new JsonSerializerOptions(JsonSerializerDefaults.Web));
        Assert.Equal("""{"password":0,"google":1,"apple":0}""", json);
    }

    private static IConfiguration Config(params (string Key, string Value)[] pairs) =>
        new ConfigurationBuilder().AddInMemoryCollection(pairs.ToDictionary(p => p.Key, p => (string?)p.Value)).Build();

    private static void WithLogs(Action<string> test)
    {
        var root = Directory.CreateTempSubdirectory("admin-logs-").FullName;
        try
        {
            test(root);
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    private static void Write(string root, string folder, string day, params string[] lines)
    {
        var directory = Directory.CreateDirectory(Path.Combine(root, folder)).FullName;
        File.WriteAllText(Path.Combine(directory, $"{day}.jsonl"), string.Join("\n", lines) + "\n");
    }

    private static string Line(string level, string message, string? @event, string? url) =>
        JsonSerializer.Serialize(new { ts = DateTimeOffset.UtcNow.ToString("O"), level, category = "app", message, @event, url });

    private static string Http(DateTimeOffset at, int durationMs, int statusCode, string url) => JsonSerializer.Serialize(new
    {
        ts = at.UtcDateTime.ToString("O", CultureInfo.InvariantCulture),
        level = statusCode >= 500 ? "error" : "info",
        category = "app",
        message = "istek",
        @event = "http.response",
        method = "GET",
        url,
        statusCode,
        durationMs,
    });
}
