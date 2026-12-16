using System.Diagnostics;
using System.Security.Claims;
using __App__.Api.Common;
using __App__.Application.Common.Audit;
using __App__.Infrastructure.Logging;

namespace __App__.Api.Logging;

/// <summary>İstek başına bir <c>http.response</c> satırı. <c>OPTIONS</c> ve başarılı sağlık ucu yazılmaz. Gövde yazılmaz.</summary>
public sealed class RequestLogMiddleware(RequestDelegate next, JsonlLogWriter logs)
{
    public async Task InvokeAsync(HttpContext context)
    {
        if (HttpMethods.IsOptions(context.Request.Method))
        {
            await next(context);
            return;
        }

        var started = Stopwatch.GetTimestamp();
        var status = StatusCodes.Status500InternalServerError;
        try
        {
            await next(context);
            status = context.Response.StatusCode;
        }
        finally
        {
            Write(context, status, Stopwatch.GetElapsedTime(started));
        }
    }

    private void Write(HttpContext context, int status, TimeSpan elapsed)
    {
        var request = context.Request;
        if (status < 400 && request.Path.Value?.EndsWith("/health", StringComparison.Ordinal) == true) return;
        var url = LogSanitizer.Url($"{request.PathBase}{request.Path}{request.QueryString}", context.GetRouteData().Values);
        logs.Write(new LogLine
        {
            Level = "info",
            Message = $"{request.Method} {url}",
            Event = "http.response",
            RequestId = TraceId.Current(context),
            UserId = context.User.FindFirstValue(ClaimTypes.NameIdentifier),
            Method = request.Method,
            Url = url,
            StatusCode = status,
            DurationMs = (int)elapsed.TotalMilliseconds,
            Ip = context.Connection.RemoteIpAddress?.ToString(),
        });
    }
}
