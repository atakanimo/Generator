using System.Globalization;
using Microsoft.Extensions.Configuration;

namespace __App__.Infrastructure.Logging;

/// <summary>Log ayarları (docs/backend/logging.md §4). Geçersiz süre ya da eşik açılışta açık hata verir.</summary>
public sealed class LoggingOptions
{
    public string ServiceName { get; }
    public string LogDirectory { get; }
    public string Category { get; }
    public int LogRetentionDays { get; }
    public int AuditRetentionDays { get; }
    /// <summary><c>SLOW_REQUEST_MS</c>: admin trafik özetinde yavaş istek eşiği.</summary>
    public int SlowRequestMs { get; }

    private LoggingOptions(string serviceName, string logDirectory, string category, int logRetentionDays, int auditRetentionDays, int slowRequestMs)
    {
        ServiceName = serviceName;
        LogDirectory = logDirectory;
        Category = category;
        LogRetentionDays = logRetentionDays;
        AuditRetentionDays = auditRetentionDays;
        SlowRequestMs = slowRequestMs;
    }

    /// <param name="category"><c>app</c> (API) ya da <c>job</c> (worker süreci); dosyayı belirler.</param>
    public static LoggingOptions From(IConfiguration configuration, string category = "app")
    {
        var service = configuration["SERVICE_NAME"]?.Trim();
        var directory = configuration["LOG_DIR"]?.Trim();
        if (category is not ("app" or "job"))
        {
            throw new ArgumentOutOfRangeException(nameof(category), category, "app ya da job olmalı.");
        }

        return new LoggingOptions(
            string.IsNullOrEmpty(service) ? "app" : service,
            string.IsNullOrEmpty(directory) ? "logs" : directory,
            category,
            ParseDays(configuration["LOG_RETENTION_DAYS"], "LOG_RETENTION_DAYS", 30),
            ParseDays(configuration["AUDIT_RETENTION_DAYS"], "AUDIT_RETENTION_DAYS", 365),
            ParseDays(configuration["SLOW_REQUEST_MS"], "SLOW_REQUEST_MS", 1000));
    }

    /// <summary>Boş değer varsayılanı kullanır. Sayı değilse ya da negatifse fırlatır.</summary>
    public static int ParseDays(string? raw, string name, int fallback)
    {
        if (string.IsNullOrWhiteSpace(raw)) return fallback;
        return int.TryParse(raw.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var days)
            ? days
            : throw new InvalidOperationException($"{name} sayı olmalı (0 veya pozitif tam sayı), alınan: {raw.Trim()}");
    }

    /// <summary>Göreli <c>LOG_DIR</c> çalışma dizinine göredir.</summary>
    public string ResolveDirectory() => Path.GetFullPath(LogDirectory);
}
