using __App__.Application.Common.Audit;
using __App__.Application.Common.Results;

namespace __App__.Api.Logging;

/// <summary>
/// CRUD olmayan ucun işlem adı: başarılı sonuçta bildirir ve sonucu aynen döndürür. CRUD'u ortak taban
/// (<c>CrudServiceBase</c>) bildirir. <c>HttpContext</c> OpenAPI şemasına girmez.
/// </summary>
public static class AuditResultExtensions
{
    /// <summary>Kaydın id'si sonuçtan okunur.</summary>
    public static Result<T> Audit<T>(this Result<T> result, HttpContext http, string action, Func<T, EntityId> resource)
    {
        if (result.IsSuccess && result.Value is not null)
        {
            Scope(http).Set(action, resource(result.Value).ToString());
        }
        return result;
    }

    /// <summary>Kaydın id'si varsa metin olarak geçilir.</summary>
    public static TResult Audit<TResult>(this TResult result, HttpContext http, string action, string? resource = null)
        where TResult : Result
    {
        if (result.IsSuccess) Scope(http).Set(action, resource);
        return result;
    }

    public static void SkipAudit(this HttpContext http) =>
        http.RequestServices.GetRequiredService<AuditScope>().Skip();

    private static AuditScope Scope(HttpContext http) => http.RequestServices.GetRequiredService<AuditScope>();
}
