using __App__.Application.Common.Audit;
using __App__.Infrastructure.Logging;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;

namespace __App__.Infrastructure.Audit;

/// <summary>
/// <c>AUDIT_RETENTION_DAYS</c>'ten eski işlem kayıtlarını siler (<c>0</c> silmez): açılıştan kısa süre sonra ve 24 saatte bir.
/// Birden çok kopyada çalışması zararsızdır.
/// </summary>
public sealed class AuditRetentionService(
    IServiceScopeFactory scopes, LoggingOptions options, TimeProvider clock, ILogger<AuditRetentionService> logger) : BackgroundService
{
    private static readonly TimeSpan StartDelay = TimeSpan.FromSeconds(5);
    private static readonly TimeSpan Period = TimeSpan.FromHours(24);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        if (options.AuditRetentionDays == 0) return;
        await Task.Delay(StartDelay, clock, stoppingToken);
        using var timer = new PeriodicTimer(Period, clock);
        do
        {
            await DeleteExpiredAsync(stoppingToken);
        }
        while (await timer.WaitForNextTickAsync(stoppingToken));
    }

    private async Task DeleteExpiredAsync(CancellationToken cancellationToken)
    {
        try
        {
            await using var scope = scopes.CreateAsyncScope();
            var cutoff = clock.GetUtcNow().AddDays(-options.AuditRetentionDays);
            await scope.ServiceProvider.GetRequiredService<IAuditWriter>().DeleteOlderThanAsync(cutoff, cancellationToken);
        }
        catch (Exception error) when (error is not OperationCanceledException)
        {
            logger.LogError(error, "Eski işlem kayıtları silinemedi");
        }
    }
}
