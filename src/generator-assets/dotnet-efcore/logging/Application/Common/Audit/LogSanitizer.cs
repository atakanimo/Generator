using System.Collections;

namespace __App__.Application.Common.Audit;

/// <summary>
/// Maskeleme (docs/backend/logging.md §3). <c>fcmToken</c> anahtarı <c>token</c> kuralından önce ele alınır.
/// Anahtar adı (harf duyarsız) listedeki bir parçayı içeriyorsa değer <c>[redacted]</c> olur.
/// </summary>
public static class LogSanitizer
{
    private static readonly string[] Parts =
    [
        "password", "passwd", "secret", "token", "otp", "apikey", "api_key", "api-key",
        "privatekey", "private_key", "authorization", "cookie", "creditcard", "credit_card", "cvv", "iban"
    ];

    private const string Redacted = "[redacted]";
    private const int MaxDepth = 8;
    private const int MaxArray = 30;
    private const int MaxString = 2000;

    public static object? Apply(object? value) => Sanitize(value, 0);

    /// <summary>URL'nin log hâli: hassas sorgu değerleri ve route parametreleri gizli.</summary>
    public static string Url(string url, IReadOnlyDictionary<string, object?>? routeValues = null)
    {
        var queryAt = url.IndexOf('?', StringComparison.Ordinal);
        if (queryAt < 0) return RoutePath(url, routeValues);
        var parts = url[(queryAt + 1)..].Split('&', StringSplitOptions.RemoveEmptyEntries).Select(part =>
        {
            var key = part.Split('=', 2)[0];
            return HidesParam(Uri.UnescapeDataString(key)) ? $"{key}={Redacted}" : part;
        });
        var query = string.Join('&', parts);
        var path = RoutePath(url[..queryAt], routeValues);
        return query.Length == 0 ? path : $"{path}?{query}";
    }

    /// <summary>Adı hassas olan route parametresinin (<c>/rsvp/{token}</c>) yoldaki değerini gizler.</summary>
    public static string RoutePath(string path, IReadOnlyDictionary<string, object?>? routeValues)
    {
        var secrets = (routeValues ?? new Dictionary<string, object?>())
            .Where(pair => HidesParam(pair.Key) && pair.Value is string { Length: > 0 })
            .Select(pair => (string)pair.Value!)
            .ToHashSet(StringComparer.Ordinal);
        return secrets.Count == 0
            ? path
            : string.Join('/', path.Split('/').Select(part => secrets.Contains(Uri.UnescapeDataString(part)) ? Redacted : part));
    }

    private static bool HidesParam(string key) =>
        key.Equals("code", StringComparison.OrdinalIgnoreCase) || key.Equals("state", StringComparison.OrdinalIgnoreCase) || Sensitive(key);

    private static object? Sanitize(object? value, int depth)
    {
        if (depth > MaxDepth) return "[max-depth]";
        switch (value)
        {
            case null:
                return null;
            case string text:
                return text.Length <= MaxString ? text : $"{text[..MaxString]}…";
            case IList list:
                return TrimList(list, depth);
            default:
                return AsDictionary(value) is { } dict ? Mask(dict, depth) : value;
        }
    }

    private static List<object?> TrimList(IList list, int depth)
    {
        var head = new List<object?>(Math.Min(list.Count, MaxArray + 1));
        var count = 0;
        foreach (var item in list)
        {
            if (count >= MaxArray) break;
            head.Add(Sanitize(item, depth + 1));
            count++;
        }
        if (list.Count > MaxArray) head.Add($"[+{list.Count - MaxArray} more]");
        return head;
    }

    private static Dictionary<string, object?> Mask(IReadOnlyDictionary<string, object?> dict, int depth)
    {
        var result = new Dictionary<string, object?>(dict.Count, StringComparer.Ordinal);
        foreach (var (key, item) in dict)
        {
            var lowered = key.ToLowerInvariant();
            if (lowered == "fcmtokens" && item is IList tokens)
            {
                result[key] = $"[{tokens.Count} fcm tokens]";
                continue;
            }
            if (lowered == "fcmtoken" && item is string)
            {
                result[key] = "[fcm token]";
                continue;
            }
            if (Sensitive(key))
            {
                result[key] = Redacted;
                continue;
            }
            if (lowered == "email" && item is string email)
            {
                result[key] = MaskEmail(email);
                continue;
            }
            result[key] = Sanitize(item, depth + 1);
        }
        return result;
    }

    private static IReadOnlyDictionary<string, object?>? AsDictionary(object value)
    {
        if (value is IReadOnlyDictionary<string, object?> read) return read;
        if (value is not IDictionary raw) return null;
        var copy = new Dictionary<string, object?>(raw.Count, StringComparer.Ordinal);
        foreach (DictionaryEntry entry in raw)
        {
            if (entry.Key is string key) copy[key] = entry.Value;
        }
        return copy;
    }

    private static bool Sensitive(string key)
    {
        var lowered = key.ToLowerInvariant();
        foreach (var part in Parts)
        {
            if (lowered.Contains(part, StringComparison.Ordinal)) return true;
        }
        return false;
    }

    private static string MaskEmail(string value)
    {
        var at = value.IndexOf('@', StringComparison.Ordinal);
        if (at <= 0) return "[redacted-email]";
        var local = value[..at];
        var masked = local.Length <= 1 ? "*" : $"{local[0]}***";
        return $"{masked}@{value[(at + 1)..]}";
    }
}
