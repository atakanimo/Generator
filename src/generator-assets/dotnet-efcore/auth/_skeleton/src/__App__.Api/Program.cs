using __App__.Api.Auth;
using __App__.Api.Common;
using __App__.Api.Endpoints;
using __App__.Api.Endpoints.Auth;
using __App__.Application;
using __App__.Infrastructure;
using __App__.Infrastructure.Auth;
// @if audit
using __App__.Api.Logging;
using __App__.Infrastructure.Logging;
// @endif
using Microsoft.AspNetCore.HttpOverrides;

var builder = WebApplication.CreateBuilder(args);

builder.Services
    .AddApplication()
    .AddInfrastructure(builder.Configuration)
    .AddApi(builder.Configuration)
    .AddAuthModule(builder.Configuration);
// @if audit
builder.Services.AddCommonLogging(builder.Configuration);
// @endif

var app = builder.Build();

await app.Services.InitializeDatabaseAsync(app.Configuration);
// İlk admin (docs/backend/auth.md): hiç admin yoksa Infrastructure/Auth/InitialAdmin.cs'teki kayıt yazılır.
await app.Services.SeedAuthAsync();

// Behind one reverse proxy (nginx / Docker) the client IP comes from the last X-Forwarded-For entry (rate limit, sessions).
var forwarded = new ForwardedHeadersOptions { ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto };
forwarded.KnownIPNetworks.Clear();
forwarded.KnownProxies.Clear();
app.UseForwardedHeaders(forwarded);
// @if audit
app.UseCommonLogging();
// @endif
app.UseApi();
app.MapHealth();
app.MapEndpoints();
app.MapAuthEndpoints();

await app.RunAsync();

public partial class Program;
