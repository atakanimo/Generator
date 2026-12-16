using System.Globalization;
using System.Text.Json;

namespace __App__.Infrastructure.Logging;

/// <summary>
/// Admin log ekranı (docs/backend/logging.md "Admin log ve metrik uçları"). Kaynak yalnız <c>{LOG_DIR}/{app|jobs}/YYYY-MM-DD.jsonl</c>;
/// dosya yoksa boş liste. Satırlar dosyadaki haliyle, en yeni önce döner; bozuk satır atlanır.
/// </summary>
public static class LogFileReader
{
    public const int DefaultLimit = 100;
    public const int MaxLimit = 500;
    private const string DayFormat = "yyyy-MM-dd";

    /// <summary>Boş kategori <c>app</c>'tir. Yalnız <c>app</c> ve <c>jobs</c> geçerli.</summary>
    public static bool TryCategory(string? raw, out string folder)
    {
        folder = string.IsNullOrWhiteSpace(raw) ? "app" : raw.Trim();
        return folder is "app" or "jobs";
    }

    /// <summary>Yalnız <c>YYYY-MM-DD</c> biçiminde gerçek bir gün.</summary>
    public static bool TryDate(string? raw, out string day)
    {
        day = raw?.Trim() ?? "";
        return day.Length == DayFormat.Length
            && DateOnly.TryParseExact(day, DayFormat, CultureInfo.InvariantCulture, DateTimeStyles.None, out _);
    }

    /// <summary>Dosyası olan günler, yeniden eskiye. Başka adlı dosya sayılmaz.</summary>
    public static IReadOnlyList<string> Dates(string logRoot, string folder)
    {
        var directory = Path.Combine(logRoot, folder);
        if (!Directory.Exists(directory)) return [];
        return Directory.EnumerateFiles(directory, "*.jsonl")
            .Select(Path.GetFileNameWithoutExtension)
            .OfType<string>()
            .Where(name => TryDate(name, out _))
            .OrderByDescending(name => name, StringComparer.Ordinal)
            .ToList();
    }

    /// <summary><c>level</c> tam eşleşme; <c>event</c> ve <c>q</c> (<c>message</c>, <c>url</c>) harf duyarsız içerir.</summary>
    public static LogPage Query(string logRoot, string folder, string day, LogQuery query)
    {
        var page = Math.Max(1, query.Page);
        var limit = Math.Clamp(query.Limit, 1, MaxLimit);
        var matches = new List<string>();
        foreach (var text in ReadLines(Path.Combine(logRoot, folder, $"{day}.jsonl")))
        {
            if (Matches(text, query)) matches.Add(text);
        }

        matches.Reverse();
        var items = new List<JsonElement>();
        foreach (var text in matches.Skip((page - 1) * limit).Take(limit))
        {
            using var document = JsonDocument.Parse(text);
            items.Add(document.RootElement.Clone());
        }

        return new LogPage(items, matches.Count, page, limit);
    }

    /// <summary>Sorgu sayısı: boş ya da sayı değilse varsayılan, 1'den küçükse 1.</summary>
    public static int ParsePositive(string? raw, int fallback) =>
        int.TryParse(raw?.Trim(), NumberStyles.None, CultureInfo.InvariantCulture, out var value) ? Math.Max(1, value) : fallback;

    /// <summary>Yazıcı dosyayı açık tutarken de okunur; dosya yoksa boş.</summary>
    internal static IEnumerable<string> ReadLines(string path)
    {
        using var stream = Open(path);
        if (stream is null) yield break;
        using var reader = new StreamReader(stream);
        while (reader.ReadLine() is { } line)
        {
            if (!string.IsNullOrWhiteSpace(line)) yield return line;
        }
    }

    private static FileStream? Open(string path)
    {
        try
        {
            return new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
        }
        catch (Exception error) when (error is FileNotFoundException or DirectoryNotFoundException)
        {
            return null;
        }
    }

    private static bool Matches(string text, LogQuery query)
    {
        try
        {
            using var document = JsonDocument.Parse(text);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object) return false;
            if (!string.IsNullOrEmpty(query.Level) && !string.Equals(Text(root, "level"), query.Level, StringComparison.Ordinal)) return false;
            if (!string.IsNullOrEmpty(query.Event) && !Contains(Text(root, "event"), query.Event)) return false;
            return string.IsNullOrEmpty(query.Q) || Contains(Text(root, "message"), query.Q) || Contains(Text(root, "url"), query.Q);
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static bool Contains(string? value, string term) => value?.Contains(term, StringComparison.OrdinalIgnoreCase) == true;

    internal static string? Text(JsonElement root, string name) =>
        root.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
}

public sealed record LogQuery(int Page = 1, int Limit = LogFileReader.DefaultLimit, string? Level = null, string? Event = null, string? Q = null);

public sealed record LogPage(IReadOnlyList<JsonElement> Items, int Total, int CurrentPage, int CurrentLimit);
