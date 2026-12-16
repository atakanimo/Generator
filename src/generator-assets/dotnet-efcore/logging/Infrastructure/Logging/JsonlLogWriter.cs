using System.Globalization;
using System.Text.Encodings.Web;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.Extensions.Hosting;

namespace __App__.Infrastructure.Logging;

/// <summary>
/// Günlük JSONL: <c>{LOG_DIR}/{app|jobs}/YYYY-MM-DD.jsonl</c>. İstek kuyruğa yazar, dosyayı tek okuyucu açar. Kuyruk 10 000
/// satır; dolunca satır düşer, düşen sayı sonraki satırda <c>warn</c> olur. Yazma hatası bir kez stderr'e yazılır.
/// Kapanışta kuyruk boşaltılır.
/// </summary>
public sealed class JsonlLogWriter(LoggingOptions options) : BackgroundService
{
    public const int Capacity = 10_000;

    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Encoder = JavaScriptEncoder.UnsafeRelaxedJsonEscaping,
    };

    private readonly Channel<string> channel = Channel.CreateBounded<string>(new BoundedChannelOptions(Capacity) { SingleReader = true });
    private readonly Lock gate = new();
    private int dropped;
    private bool reported;
    private string day = "";

    public void Write(LogLine line)
    {
        var text = Serialize(line);
        lock (gate)
        {
            WriteDropped();
            if (!channel.Writer.TryWrite(text)) dropped++;
        }
    }

    public override async Task StopAsync(CancellationToken cancellationToken)
    {
        lock (gate)
        {
            WriteDropped();
        }

        channel.Writer.TryComplete();
        await base.StopAsync(cancellationToken);
    }

    /// <summary>Durdurma belirteciyle kesilmez: <see cref="StopAsync"/> kuyruğu kapatır, kalan satırlar yazılınca biter.</summary>
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        await foreach (var text in channel.Reader.ReadAllAsync(CancellationToken.None))
        {
            Append(text);
        }
    }

    private void WriteDropped()
    {
        if (dropped == 0) return;
        var line = new LogLine
        {
            Level = "warn",
            Message = "log satırı düştü",
            Event = "log.dropped",
            Meta = new Dictionary<string, object?> { ["dropped"] = dropped },
        };
        if (channel.Writer.TryWrite(Serialize(line))) dropped = 0;
    }

    private string Serialize(LogLine line) => JsonSerializer.Serialize(
        line with
        {
            Ts = DateTimeOffset.UtcNow.ToString("O", CultureInfo.InvariantCulture),
            Category = options.Category,
            Service = options.ServiceName,
        },
        Json);

    private void Append(string text)
    {
        try
        {
            var now = DateTime.Now;
            var today = DayKey(now);
            if (today != day)
            {
                Prune(now);
                day = today;
            }

            var directory = Path.Combine(options.ResolveDirectory(), options.Category == "job" ? "jobs" : "app");
            Directory.CreateDirectory(directory);
            File.AppendAllText(Path.Combine(directory, $"{today}.jsonl"), text + "\n");
        }
        catch (Exception error) when (error is IOException or UnauthorizedAccessException)
        {
            if (reported) return;
            reported = true;
            Console.Error.WriteLine($"log dosyasına yazılamadı: {error.Message}");
        }
    }

    /// <summary>Süresi dolan günlük dosyalar; başka adlı dosyaya dokunulmaz.</summary>
    private void Prune(DateTime now)
    {
        if (options.LogRetentionDays == 0) return;
        var cutoff = now.Date.AddDays(-options.LogRetentionDays);
        foreach (var folder in (string[])["app", "jobs"])
        {
            var directory = Path.Combine(options.ResolveDirectory(), folder);
            if (!Directory.Exists(directory)) continue;
            foreach (var file in Directory.EnumerateFiles(directory, "*.jsonl"))
            {
                if (DateTime.TryParseExact(Path.GetFileNameWithoutExtension(file), DayFormat, CultureInfo.InvariantCulture, DateTimeStyles.None, out var date)
                    && date < cutoff)
                {
                    File.Delete(file);
                }
            }
        }
    }

    private const string DayFormat = "yyyy-MM-dd";

    private static string DayKey(DateTime moment) => moment.ToString(DayFormat, CultureInfo.InvariantCulture);
}
