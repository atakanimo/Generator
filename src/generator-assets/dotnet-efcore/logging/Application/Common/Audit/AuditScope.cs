using __App__.Application.Common.Services;

namespace __App__.Application.Common.Audit;

/// <summary>
/// İstek ömürlü işlem kaydı. İstek dışında çözülen örnek kimse tarafından okunmaz; çağrı hata vermez.
/// Birden çok çağrıda dolu alan öncekinin yerine geçer, <c>details</c> birleşir.
/// </summary>
public sealed class AuditScope : ICrudWriteListener
{
    public bool Skipped { get; private set; }
    public string? Action { get; private set; }
    public string? Resource { get; private set; }
    public IReadOnlyList<string>? Fields { get; private set; }
    public Dictionary<string, object?>? Details { get; private set; }
    /// <summary>Ortak CRUD tabanının bildirdiği işlem; ucun açık bildirimi ve auth tablosu ondan üstündür.</summary>
    public AuditCrudWrite? Crud { get; private set; }
    public string? ActorUserId { get; private set; }
    public string? ActorRole { get; private set; }

    public void Set(string? action = null, string? resource = null, IReadOnlyList<string>? fields = null, IReadOnlyDictionary<string, object?>? details = null)
    {
        if (!string.IsNullOrEmpty(action)) Action = action;
        if (!string.IsNullOrEmpty(resource)) Resource = resource;
        if (fields is not null) Fields = fields;
        if (details is { Count: > 0 })
        {
            Details ??= [];
            foreach (var pair in details) Details[pair.Key] = pair.Value;
        }
    }

    /// <summary>Rol yalnız <c>admin</c> ya da <c>user</c>. Oturum açan uç bunu, doğrulanmış kullanıcıdan önce yazar.</summary>
    public void SetActor(string userId, string role)
    {
        if (string.IsNullOrEmpty(userId)) return;
        ActorUserId = userId;
        ActorRole = role == "admin" ? "admin" : "user";
    }

    public void Skip() => Skipped = true;

    /// <summary>Aynı istekte art arda CRUD: ilk başarılı olan kalır.</summary>
    void ICrudWriteListener.OnCrudWrite(string action, string resource, IReadOnlyList<string>? fields) =>
        Crud ??= new AuditCrudWrite(action, resource, fields);
}

public sealed record AuditCrudWrite(string Action, string Resource, IReadOnlyList<string>? Fields);
