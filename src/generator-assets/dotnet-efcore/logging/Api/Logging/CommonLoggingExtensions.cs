namespace __App__.Api.Logging;

/// <summary>
/// <c>UseApi</c>'den önce çağrılır. Kullanıcı, IP ve trace-id <c>await next</c> sonrasında okunur. Admin log ve metrik
/// uçları da burada eklenir (yetki <c>UseApi</c>'deki <c>UseAuthorization</c>'da uygulanır).
/// </summary>
public static class CommonLoggingExtensions
{
    public static WebApplication UseCommonLogging(this WebApplication app)
    {
        app.UseMiddleware<RequestLogMiddleware>();
        app.UseMiddleware<AuditMiddleware>();
        app.MapAdminLogEndpoints();
        return app;
    }
}
