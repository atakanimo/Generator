using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;

namespace __App__.Infrastructure.Logging;

/// <summary>
/// <see cref="ILogger"/> satırlarını JSONL dosyasına yazar; istek içindeyse <c>requestId</c> ile. <c>Microsoft.*</c> ve
/// <c>System.*</c> için en düşük seviye <c>Warning</c> (EF her SQL'i <c>Information</c> ile yazar).
/// </summary>
public sealed class JsonlLoggerProvider(JsonlLogWriter writer, IHttpContextAccessor accessor) : ILoggerProvider
{
    public ILogger CreateLogger(string categoryName) => new JsonlLogger(categoryName, writer, accessor);

    public void Dispose()
    {
    }

    private sealed class JsonlLogger(string category, JsonlLogWriter writer, IHttpContextAccessor accessor) : ILogger
    {
        private readonly LogLevel minimum =
            category.StartsWith("Microsoft.", StringComparison.Ordinal) || category.StartsWith("System.", StringComparison.Ordinal)
                ? LogLevel.Warning
                : LogLevel.Information;

        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;

        public bool IsEnabled(LogLevel logLevel) => logLevel != LogLevel.None && logLevel >= minimum;

        public void Log<TState>(LogLevel logLevel, EventId eventId, TState state, Exception? exception, Func<TState, Exception?, string> formatter)
        {
            if (!IsEnabled(logLevel)) return;
            var meta = new Dictionary<string, object?> { ["logger"] = category };
            if (exception is not null) meta["exception"] = exception.ToString();
            writer.Write(new LogLine
            {
                Level = Level(logLevel),
                Message = formatter(state, exception),
                Event = eventId.Name,
                RequestId = accessor.HttpContext?.TraceIdentifier,
                Meta = meta,
            });
        }

        private static string Level(LogLevel logLevel) => logLevel switch
        {
            LogLevel.Trace => "trace",
            LogLevel.Debug => "debug",
            LogLevel.Warning => "warn",
            LogLevel.Error => "error",
            LogLevel.Critical => "fatal",
            _ => "info",
        };
    }
}
