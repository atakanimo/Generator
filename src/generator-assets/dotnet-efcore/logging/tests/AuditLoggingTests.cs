using System.Text.Json;
using Microsoft.Extensions.Configuration;
using __App__.Api.Logging;
using __App__.Application.Common.Audit;
using __App__.Application.Common.Patch;
using __App__.Application.Common.Services;
using __App__.Domain.Common;
using __App__.Infrastructure.Logging;

namespace __App__.Api.Tests;

public class AuditLoggingTests
{
    [Fact]
    public void InvalidRetentionFails()
    {
        var error = Assert.Throws<InvalidOperationException>(() => LoggingOptions.ParseDays("abc", "AUDIT_RETENTION_DAYS", 365));
        Assert.Contains("AUDIT_RETENTION_DAYS", error.Message);
    }

    [Fact]
    public void BlankRetentionUsesDefault() => Assert.Equal(30, LoggingOptions.ParseDays("  ", "LOG_RETENTION_DAYS", 30));

    [Fact]
    public void ZeroRetentionDisablesDelete() => Assert.Equal(0, LoggingOptions.ParseDays("0", "AUDIT_RETENTION_DAYS", 365));

    [Fact]
    public async Task WriterFollowsTheContractAndRemovesOldFiles()
    {
        var root = Directory.CreateTempSubdirectory("logs-").FullName;
        try
        {
            var app = Directory.CreateDirectory(Path.Combine(root, "app")).FullName;
            await File.WriteAllTextAsync(Path.Combine(app, "2020-01-01.jsonl"), "x");
            await File.WriteAllTextAsync(Path.Combine(app, "notlar.txt"), "x");
            var configuration = new ConfigurationBuilder()
                .AddInMemoryCollection(new Dictionary<string, string?> { ["LOG_DIR"] = root, ["SERVICE_NAME"] = "orders" }).Build();
            var writer = new JsonlLogWriter(LoggingOptions.From(configuration));
            await writer.StartAsync(CancellationToken.None);
            writer.Write(new LogLine { Level = "warn", Message = "stok az", RequestId = "r1" });
            await writer.StopAsync(CancellationToken.None);

            var file = Assert.Single(Directory.GetFiles(app, "*.jsonl"));
            using var line = JsonDocument.Parse(Assert.Single(await File.ReadAllLinesAsync(file)));
            Assert.Equal("warn", line.RootElement.GetProperty("level").GetString());
            Assert.Equal("app", line.RootElement.GetProperty("category").GetString());
            Assert.Equal("orders", line.RootElement.GetProperty("service").GetString());
            Assert.Equal("r1", line.RootElement.GetProperty("requestId").GetString());
            Assert.Equal(JsonValueKind.Null, line.RootElement.GetProperty("statusCode").ValueKind);
            Assert.True(File.Exists(Path.Combine(app, "notlar.txt")));
        }
        finally
        {
            Directory.Delete(root, recursive: true);
        }
    }

    [Fact]
    public void UrlHidesSecretsInQueryAndRoute()
    {
        Assert.Equal("/x?token=[redacted]&page=1&%zz=1", LogSanitizer.Url("/x?token=abc&page=1&%zz=1"));
        Assert.Equal("/rsvp/[redacted]", LogSanitizer.Url("/rsvp/abc", new Dictionary<string, object?> { ["token"] = "abc" }));
        Assert.Equal("/orders/abc", LogSanitizer.Url("/orders/abc", new Dictionary<string, object?> { ["id"] = "abc" }));
    }

    [Fact]
    public void DecideFollowsTheWriteOrder()
    {
        Assert.Null(AuditAuthActions.Decide("GET", "/api/users/1", 200, false, null, "user"));
        Assert.Null(AuditAuthActions.Decide("POST", "/api/auth/login", 401, false, null, null));
        Assert.Null(AuditAuthActions.Decide("POST", "/api/orders/1", 200, true, "orders.update", "user"));
        Assert.Equal("orders.create", AuditAuthActions.Decide("POST", "/api/orders/create", 201, false, "orders.create", null));
        Assert.Equal("quotes.overview", AuditAuthActions.Decide("GET", "/api/v1/alpha/quotes/overview", 200, false, "quotes.overview", "user"));
        Assert.Null(AuditAuthActions.Decide("GET", "/api/v1/alpha/quotes/overview", 404, false, "quotes.overview", "user"));
        Assert.Equal("auth.login", AuditAuthActions.Decide("POST", "/api/auth/login", 200, false, null, null));
        Assert.Null(AuditAuthActions.Decide("POST", "/api/auth/refresh", 200, false, null, "user"));
        Assert.Null(AuditAuthActions.Decide("POST", "/api/users/admin/get-all", 200, false, null, "user"));
        Assert.Equal("http.POST", AuditAuthActions.Decide("POST", "/api/custom", 200, false, null, "user"));
        Assert.Equal("orders.approve", AuditAuthActions.Decide("POST", "/api/orders/1/approve", 200, false, null, "user", route: "/api/orders/{id}/approve"));
        Assert.Null(AuditAuthActions.Decide("POST", "/api/custom", 200, false, null, null, route: "/api/custom"));
    }

    [Theory]
    [InlineData("POST", "/api/users/device", "users.device")]
    [InlineData("POST", "/api/notifications/admin/{id}/actions/read-all", "notifications.readAll")]
    [InlineData("POST", "/api/v1/admin-crud/event_types/rebuild", "eventTypes.rebuild")]
    [InlineData("POST", "/api/symbols/claimMissing", "symbols.claimMissing")]
    [InlineData("PUT", "/api/favorites/{id}", "favorites.put")]
    [InlineData("POST", "/api/{id}", null)]
    public void RouteActionNamesTheEndpoint(string method, string route, string? action) =>
        Assert.Equal(action, AuditAuthActions.RouteAction(method, route));

    [Fact]
    public void CrudComesAfterTheEndpointAndTheAuthTable()
    {
        static string? Decide(string method, string path, string? reported = null, bool skipped = false) =>
            AuditAuthActions.Decide(method, path, 200, skipped, reported, "user", "stocks.update");

        Assert.Equal("stocks.update", Decide("POST", "/api/stocks/update/1"));
        Assert.Equal("orders.approve", Decide("POST", "/api/stocks/update/1", "orders.approve"));
        Assert.Equal("auth.register", Decide("POST", "/api/auth/register"));
        Assert.Null(Decide("GET", "/api/stocks/1"));
        Assert.Null(Decide("POST", "/api/stocks/update/1", skipped: true));
    }

    [Fact]
    public async Task CrudReportsTheOutermostSuccess()
    {
        var id = EntityIds.New();
        var other = EntityIds.New();
        var audit = new AuditScope();
        await InRequest(audit, async () =>
        {
            await Write("orders", "update", null); // başarısız
            await Write(null, "create", other); // adı verilmemiş modül
            await Write("orders", "create", id, () => Write("stocks", "update", other));
            await Write("stocks", "update", other); // art arda: ilk kalır
        });
        Assert.Equal(new AuditCrudWrite("orders.create", id.ToString(), null), audit.Crud);
        await Write("stocks", "delete", other); // istek dışında etkisiz
        Assert.Equal(new AuditCrudWrite("orders.create", id.ToString(), null), audit.Crud);
    }

    [Fact]
    public async Task NamedCrudInsideAnUnnamedOneReports()
    {
        var id = EntityIds.New();
        var audit = new AuditScope();
        await InRequest(audit, () => Write(null, "create", EntityIds.New(), () => Write("stocks", "update", id)));
        Assert.Equal(new AuditCrudWrite("stocks.update", id.ToString(), null), audit.Crud);
    }

    [Fact]
    public async Task UpdateFieldsAreJsonNames()
    {
        var audit = new AuditScope();
        await InRequest(audit, () => Write("orders", "update", EntityIds.New(), body: new SampleUpdate { Name = "Renamed" }));
        Assert.Equal("name", Assert.Single(audit.Crud!.Fields!));
    }

    private static async Task InRequest(AuditScope audit, Func<Task> run)
    {
        CrudAudit.Listen(audit);
        await run();
    }

    private static async Task Write(string? name, string operation, EntityId? id, Func<Task>? hook = null, object? body = null)
    {
        var write = CrudAudit.Begin(name, operation);
        if (hook is not null) await hook();
        if (id is { } saved) write.Succeeded(saved, body);
    }

    [Fact]
    public void PasswordAndEmailAreMasked()
    {
        var sanitized = Assert.IsType<Dictionary<string, object?>>(LogSanitizer.Apply(new Dictionary<string, object?>
        {
            ["password"] = "secret",
            ["email"] = "ada@example.test",
            ["fcmToken"] = "raw"
        }));
        Assert.Equal("[redacted]", sanitized["password"]);
        Assert.Equal("a***@example.test", sanitized["email"]);
        Assert.Equal("[fcm token]", sanitized["fcmToken"]);
    }

    private sealed record SampleUpdate : PatchBody
    {
        public string? Name
        {
            get;
            init
            {
                field = value;
                Sent();
            }
        }
    }
}
