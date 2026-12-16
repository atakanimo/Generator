namespace __App__.Application.Common.Audit;

/// <summary>İşlem kaydını yazar ve eskisini siler. İsteğin <c>DbContext</c>'i kullanılmaz.</summary>
public interface IAuditWriter
{
    Task WriteAsync(AuditRecord record, CancellationToken cancellationToken);

    Task DeleteOlderThanAsync(DateTimeOffset cutoff, CancellationToken cancellationToken);
}
