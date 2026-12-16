using __App__.Application.Common.Audit;
using __App__.Infrastructure.Audit;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace __App__.Infrastructure.Logging;

/// <summary>
/// Yazıcılar, <see cref="AuditScope"/> ve saklama servisi. Geçersiz süre burada fırlatılır. Arka plan sürecinde
/// <c>category: "job"</c> verilir.
/// </summary>
public static class CommonLoggingSetup
{
    public static IServiceCollection AddCommonLogging(this IServiceCollection services, IConfiguration configuration, string category = "app")
    {
        var options = LoggingOptions.From(configuration, category);
        services.AddSingleton(options);
        services.AddSingleton<JsonlLogWriter>();
        services.AddHostedService(sp => sp.GetRequiredService<JsonlLogWriter>());
        services.AddSingleton<ILoggerProvider, JsonlLoggerProvider>();
        services.AddScoped<AuditScope>();
        services.AddScoped<IAuditWriter, AuditWriter>();
        services.AddHostedService<AuditRetentionService>();
        return services;
    }
}
