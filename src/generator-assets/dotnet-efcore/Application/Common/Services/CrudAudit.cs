using System.Text.Json;
using __App__.Application.Common.Patch;

namespace __App__.Application.Common.Services;

/// <summary>Ortak CRUD tabanının başarılı yazmalarını dinler; işlem kaydı katmanı uygular.</summary>
public interface ICrudWriteListener
{
    void OnCrudWrite(string action, string resource, IReadOnlyList<string>? fields);
}

/// <summary>
/// CRUD tabanı ile işlem kaydı arasındaki bağlantı (Generator docs/backend/logging.md "Eylemi kim bildirir"). Bu dosya her
/// projede vardır, loglama katmanı olmayabilir: katman isteğin başında <see cref="Listen"/> çağırır. Dinleyen yoksa
/// (loglama kapalı, arka plan işi) etkisizdir.
/// </summary>
public static class CrudAudit
{
    private static readonly AsyncLocal<ICrudWriteListener?> Listener = new();
    private static readonly AsyncLocal<bool> InsideCrud = new();

    /// <summary>Çağıranın async akışı (istek) boyunca geçerlidir.</summary>
    public static void Listen(ICrudWriteListener listener) => Listener.Value = listener;

    /// <summary>
    /// CRUD metodunun başında çağrılır. İçinde (hook) başka CRUD çalışırsa o bildirmez: kayıt en dıştaki işlemindir.
    /// <paramref name="name"/> yoksa bildirim yoktur ve içteki adlı CRUD bildirebilir (Express ve Python ile aynı).
    /// </summary>
    public static CrudWrite Begin(string? name, string operation)
    {
        if (name is null) return new CrudWrite(null, string.Empty);
        var listener = InsideCrud.Value ? null : Listener.Value;
        InsideCrud.Value = true;
        return new CrudWrite(listener, $"{name}.{operation}");
    }

    /// <summary>Gövdede gönderilen özelliklerin JSON adları (<see cref="PatchBody.Has"/>); değerler okunmaz.</summary>
    internal static IReadOnlyList<string>? SentFields(object? body) => body is PatchBody patch
        ? [.. patch.GetType().GetProperties().Where(p => patch.Has(p.Name)).Select(p => JsonNamingPolicy.CamelCase.ConvertName(p.Name)).Order(StringComparer.Ordinal)]
        : null;
}

/// <summary>Süren CRUD işlemi. <see cref="Succeeded"/> çağrılmazsa (hata, bulunamadı) hiçbir şey bildirilmez.</summary>
public readonly struct CrudWrite(ICrudWriteListener? listener, string action)
{
    public void Succeeded(EntityId id, object? body = null) => listener?.OnCrudWrite(action, id.ToString(), CrudAudit.SentFields(body));
}
