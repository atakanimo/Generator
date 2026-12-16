# Loglama

Express, Python ve .NET aynı kaydı üretir: kim, ne zaman, hangi IP'den, hangi kayıtta ne yaptı. Teknik istek satırı da aynı biçimdedir. Tek kaynak bu dosyadır.

Loglama `workspace.logging = { "audit": true }` iken vardır. Alan yoksa üretilmez; çıktı loglamasız tabanla aynı kalır (Express core dosyalarındaki bilinen fark hariç). Süreler env'dendir. Yeni projede loglama açıktır, diyalogda seçenek yoktur.

Kayıtlar yalnız admin'den okunur. `AuditLogs` modeli `api.normal: false` taşır ve kilitlidir: normal (mobil) uç, servis ve kanca hiçbir stack'te üretilmez. Admin okuma uçları: Express ve .NET `POST /api/audit-logs/admin/get-all` ile `GET /api/audit-logs/admin/:id`. Python `POST /api/v1/admin-crud/audit-logs/get-all` ile `GET /api/v1/admin-crud/audit-logs/:id`. create / update / delete yoktur.

## Sözleşme

### 1. Teknik log (JSONL)

Yol: `{LOG_DIR}/app/YYYY-MM-DD.jsonl` (HTTP ve uygulama), `{LOG_DIR}/jobs/YYYY-MM-DD.jsonl` (arka plan işi). Gün, sürecin yerel saatidir (`TZ`). Alan adı `url`.

| Alan | Tip | Not |
| --- | --- | --- |
| `ts` | ISO-8601 UTC | zorunlu |
| `level` | `trace` \| `debug` \| `info` \| `warn` \| `error` \| `fatal` | zorunlu |
| `category` | `app` \| `job` | zorunlu, dosyayı belirler: API süreci `app`, worker süreci `job` |
| `message` | string | zorunlu |
| `service` | string | `SERVICE_NAME` |
| `event` | string \| null | `http.response`, `audit.write-failed`, `job.*` … |
| `requestId` | string \| null | yanıttaki `traceId` ve `X-Request-Id` ile aynı |
| `userId` | string \| null | |
| `method`, `url`, `statusCode`, `durationMs`, `ip` | string \| number \| null | yalnız HTTP satırında dolu |
| `job`, `correlationId`, `channel` | string \| null | yalnız iş satırında dolu |
| `meta` | object, opsiyonel | diğer alanlar, maskelenmiş; uygulama satırında logger adı ve istisna |

Kurallar:

- İstek başına bir `http.response` satırı. 404, 429 ve 500 dahil. İstek gövdesi ve `Authorization` / `Cookie` yazılmaz.
- `OPTIONS` ve başarılı sağlık ucu (`…/health`) yazılmaz.
- `url` sorgu kısmıyla yazılır, hassas parametrelerin değeri `[redacted]` olur.
- Dosyaya yazılamazsa uygulama çalışmaya devam eder; hata bir kez stderr'e yazılır.
- `LOG_RETENTION_DAYS`'ten eski `YYYY-MM-DD.jsonl` dosyaları açılışta ve gün değişiminde silinir. Yalnız bu ada uyan dosyalar silinir.

### 2. İşlem kaydı (`audit_logs`)

| Alan | Tip | Sınır | Not |
| --- | --- | --- | --- |
| `id`, `createdAt`, `updatedAt` | | | `createdAt` ve `updatedAt` ikisi de yazma anı |
| `action` | string, zorunlu | 100 | `<camelCase entity>.<create\|update\|delete>`, `auth.*`, route adı (ör. `notifications.readAll`), `http.<YÖNTEM>` |
| `actorUserId` | string | 64 | reference değil |
| `actorRole` | `user` \| `admin` \| `anonymous`, zorunlu | | |
| `actorEmail` | string, `computed` | | saklanmaz; okurken `Users`'tan toplu doldurulur, kullanıcı silinmişse `null` |
| `resource` | string | 200 | etkilenen kaydın id'si |
| `method`, `path` | string, zorunlu | 10 / 500 | `path` sorgusuz |
| `statusCode` | int, zorunlu | | |
| `requestId` | string | 128 | JSONL ile eşleşir |
| `ip` | string | 64 | proxy arkasında gerçek istemci |
| `details` | json | 8 KB | `{ "fields": ["name"] }` ve ucun eklediği bilgiler |

Sınırı aşan metin kesilir. 8 KB'ı aşan `details` yerine `{ "truncated": true }` yazılır. İşlem kaydına yalnız 2xx yazılır. Adı bildirilmeyen okumalar ve 4xx / 5xx yalnız JSONL'dedir.

**Ne zaman yazılır** (sırayla):

1. Durum 2xx değilse → yazılmaz.
2. Uç `skipAudit()` çağırdıysa → yazılmaz.
3. Uç bir `action` bildirdiyse → yazılır (anonim olsa da, `GET` dahil).
4. Yöntem `POST` \| `PUT` \| `PATCH` \| `DELETE` değilse → yazılmaz.
5. Yol auth tablosundaysa → tablodaki ad; `refresh` yazılmaz. İçinde CRUD çalışsa da ad auth'undur.
6. `POST` ve yol `/get-all` ya da `/export` ile bitiyorsa → yazılmaz.
7. Ortak CRUD tabanı bir yazma bildirdiyse → onun adı, kaydın id'si ve alan adlarıyla (anonim olsa da).
8. Giriş yapmış kullanıcı varsa → route yolundan çıkan ad (aşağıda); route bilinmiyorsa `http.<YÖNTEM>`. Bu adım custom ucun adını bildirmeyi unuttuğu durum için yedektir (§6).
9. Kalan → yazılmaz.

**Route adı.** Gelen adresten değil eşleşen şablondan çıkar, bu yüzden id ada girmez. Parametreler, baştaki `/api` ve sürüm (`v1`), `admin`, `admin-crud` ve `actions` atılır; kalan parçalar camelCase yazılıp noktayla birleşir. Tek parça kalırsa yöntem eklenir.

| Uç | Ad |
| --- | --- |
| `POST /api/users/device` | `users.device` |
| `POST /api/notifications/admin/:id/actions/read-all` | `notifications.readAll` |
| `PUT /api/favorites/:id` | `favorites.put` |

**Auth tablosu** (`<önek>/auth` altı). Adlar `src/shared/authModules.ts` `AUTH_ENDPOINTS[].fn` değerinden gelir:

| Uç | action | Uç | action |
| --- | --- | --- | --- |
| `POST /login` | `auth.login` | `POST /reset-password` | `auth.resetPassword` |
| `POST /logout` | `auth.logout` | `POST /google` | `auth.loginWithGoogle` |
| `POST /change-password` | `auth.changePassword` | `POST /apple` | `auth.loginWithApple` |
| `POST /register` | `auth.register` | `POST /set-password` | `auth.setPassword` |
| `POST /verify-email` | `auth.verifyEmail` | `DELETE /account` | `auth.deleteAccount` |
| `POST /send-otp` | `auth.sendOtp` | `POST /admin/set-password` | `auth.adminSetPassword` |
| `POST /forgot-password` | `auth.forgotPassword` | `POST /refresh` | yazılmaz |

**Aktör:** isteğin doğrulanmış kullanıcısı. Oturum açan uçlarda (login, verify-email, google, apple) oturumu açılan kullanıcı, logout'ta iptal edilen refresh token'ın sahibi. Rol `admin` ise `admin`, değilse `user`.

**Güvence:**

- Yazma yanıt gönderildikten sonra yapılır, istemciyi bekletmez.
- Yazma hatası isteği etkilemez; `audit.write-failed` satırı düşer (kayıt içeriği olmadan).
- Kayıtları yalnız bu katman yazar; admin API'de create / update / delete yoktur.
- `AUDIT_RETENTION_DAYS`'ten eski kayıtlar silinir.

### 3. Maskeleme (üç stack'te aynı)

- Anahtar adı (harf duyarsız) şunlardan birini **içeriyorsa** değer `[redacted]`: `password`, `passwd`, `secret`, `token`, `otp`, `apikey`, `api_key`, `api-key`, `privatekey`, `private_key`, `authorization`, `cookie`, `creditcard`, `credit_card`, `cvv`, `iban`.
- `fcmToken` ve `fcmTokens` bu kuraldan önce işlenir (bugünkü özet biçimi korunur).
- `email` → `a***@alan.com`.
- Derinlik 8, dizi 30 eleman, metin 2000 karakter.
- URL sorgusunda aynı liste + tam ad olarak `code` ve `state`.

- Route parametresinin **adı** aynı listeye uyuyorsa (`/rsvp/:token`) değeri JSONL `url`'inde ve kaydın `path`'inde `[redacted]` olur. Yolda sır taşıyan uçta parametreye bu yüzden açık bir ad verilir.
- Bozuk yüzde kodlaması (`?%zz=1`) hata vermez, satır ham adla yazılır.

### 4. Ayarlar (üç stack'te aynı ad, env)

| Ad | Varsayılan | |
| --- | --- | --- |
| `SERVICE_NAME` | proje adı (`.env.example`); yoksa `app` | |
| `LOG_DIR` | `logs` | çalışma dizinine göre |
| `LOG_RETENTION_DAYS` | `30` | `0` = silme |
| `AUDIT_RETENTION_DAYS` | `365` | `0` = silme |

Geçersiz değer (sayı değil, negatif) açılışta açık hata verir.

### 5. Uçların kullandığı API

| | Express | Python | .NET |
| --- | --- | --- | --- |
| Bildir | `setAudit({ action, resource, fields, details })` | `set_audit(action, resource=, fields=, details=)` | `result.Audit(http, action, …)` ya da `AuditScope.Set(…)` |
| Aktör | `setAuditActor(userId, role)` | `set_audit_actor(user_id, role)` | `AuditScope.SetActor(userId, role)` |
| Yazma | `skipAudit()` | `skip_audit()` | `AuditScope.Skip()` |

Birden çok çağrıda dolu gelen alan öncekinin yerine geçer, `details` birleşir. İstek dışında (job, script) çağrılar etkisizdir, hata vermez.

`actorEmail` okuma hook'u doldurur.

### 6. Eylemi kim bildirir

| İşlem | Bildiren |
| --- | --- |
| create / update / delete | Ortak taban servis: Express `BaseCrudService`, Python `CrudService`, .NET `CrudServiceBase`. Route dosyasında loglama kodu yoktur. |
| Auth uçları | Auth tablosu (§2) |
| Elle yazılmış (custom) uçlar: ödeme, onay, gönderme … | **Uçun kendisi.** Kaydedilmesi isteniyorsa `setAudit({ action })` çağırır; istenmiyorsa `skipAudit()`. Route yolundan çıkan ad yalnız unutulan uç için yedektir. |

- **Custom uç kuralı.** Elle yazılan her yazma ucu, işlem kaydı isteniyorsa adını açıkça bildirir (Express `setAudit`, Python `set_audit`, .NET `Audit` / `AuditScope.Set`). İstenmiyorsa `skipAudit()` çağırır. Yoldan çıkan ada güvenilmez: uç içeride CRUD tabanını çağırırsa (ör. `updateById`, ilk çağrıda kayıt oluşturan bir seed) kayıt o CRUD'un adını alır.
- Uçtaki açık bildirim ve `skipAudit()` her zaman tabandan gelene üstündür.
- İç içe CRUD'da en dıştaki yazılır: sipariş oluştururken `afterCreate` stok güncellerse kayıt `orders.create` olur. Aynı uç art arda birden çok kaydı değiştiriyorsa adını kendisi bildirir.
- `before*` hook'u yalnız kontrol içindir; orada başka bir kayıt değiştirilmez.
- Tabanı kullanmadan doğrudan modele yazan servis adını bildirmiş olmaz: giriş yapmış kullanıcıda kayıt yedek adla (route yolundan), id'siz düşer. Bu yüzden böyle bir servisi çağıran custom uç adını kendisi bildirir.
- Taban, istek dışında (job, script) ve loglaması olmayan projede hiçbir şey yapmaz.

## Dosya yerleri

`workspace.logging` yokken Python ve .NET ağaçları kopyalanmaz. Express'te `src/core/logging/**` ile `src/core/response/response.helper.ts` core listededir (her projede vardır). CRUD tabanının bildirdiği bağlantı dosyası da her projededir ve dinleyen yoksa etkisizdir: Express `src/core/services/crud-audit.ts`, Python `core/crud/audit.py`, .NET `Application/Common/Services/CrudAudit.cs`. `src/core/audit/**` core listeye girmez.

### Express

Asset: `src/generator-assets/express-mongoose/`. Audit ve admin-ops dosyaları `EXPRESS_LOGGING_FILES`, yalnız loglama açıkken.

| Host | İçerik |
| --- | --- |
| `src/core/logging/logger.ts`, `log-record.ts`, `daily-log-file-path.ts`, `jsonl-writer.ts`, `retention.ts`, `sanitize.ts` | JSONL. `service` = `SERVICE_NAME`, yoksa `app` |
| `src/core/response/response.helper.ts` | `http.response`; `url` `sanitizeUrl`'den geçer |
| `src/core/audit/audit-context.ts` | `setAudit`, `setAuditActor`, `skipAudit`, `auditResourceId` |
| `src/core/audit/audit-auth-actions.ts` | Auth tablosu |
| `src/core/audit/audit.middleware.ts` | Yazma kuralları, `res.on('finish')` |
| `src/core/audit/audit-writer.ts` | `audit_logs` koleksiyonuna yazma |
| `src/core/audit/audit-indexes.ts` | `ensureAuditIndexes()` |
| `src/core/audit/request-log.middleware.ts` | `response.helper` yazmadıysa `http.response` |
| `src/modules/audit-logs/audit-logs.hooks.ts` | K. `actorEmail` |
| `src/core/logging/retention.ts` | `readSlowRequestMs`, `assertLoggingEnv` |

İskelet: `src/app.ts` sırası `requestId`, `requestContext`, `requestLog`, `audit`, `i18n`. `src/index.ts` içinde `connectDB` sonrası `ensureAuditIndexes()`. `src/app.ts` içinde `app.use('/api/admin', adminOpsRoutes)`, 404 handler'ından önce.

### Python

Asset: `src/generator-assets/python-fastapi/logging/`. `core/` altına konmaz. Host yolu `src/<pkg>/` + aşağıdaki göreli yol. Yalnız loglama açıkken kopyalanır.

| Host (`src/<pkg>/`) | İçerik |
| --- | --- |
| `core/logging/__init__.py` | dışa açılan adlar (`JsonlHandler` dahil) |
| `core/logging/settings.py` | beş env ayarı (`SLOW_REQUEST_MS` dahil) |
| `core/logging/sanitize.py` | `sanitize_for_log`, `sanitize_url`, `sanitize_path` |
| `core/logging/jsonl.py` | günlük dosya, eski dosya temizliği |
| `core/logging/setup.py` | `configure_logging(category="app")` |
| `core/logging/middleware.py` | `RequestLogMiddleware` |
| `core/audit/__init__.py` | `set_audit`, `set_audit_actor`, `skip_audit` |
| `core/audit/context.py` | istek başına değiştirilebilir nesne |
| `core/audit/auth_actions.py` | Auth tablosu |
| `core/audit/middleware.py` | `AuditMiddleware` |
| `core/audit/writer.py` | `audit_logs`, `ensure_audit_indexes` |
| `modules/audit_logs/hooks.py` | K. `actorEmail` |

İskelet: `api/main.py` (`configure_logging`, middleware, index, `admin_logs_router`), `worker/main.py` (`configure_logging(category="job")`), `api/deps.py` (aktör).

### .NET

Asset: `src/generator-assets/dotnet-efcore/logging/`. `Api` / `Application` / `Domain` / `Infrastructure` ağaçlarına konmaz. Host'ta katman klasörü `src/<App>.<Katman>/`. Sağlayıcı dosyaları `logging/providers/{relational,mongodb}/`. Yalnız loglama açıkken kopyalanır.

| Host | İçerik |
| --- | --- |
| `Application/Common/Audit/AuditScope.cs` | `Set`, `SetActor`, `Skip` |
| `Application/Common/Audit/AuditRecord.cs` | yazılacak kayıt |
| `Application/Common/Audit/IAuditWriter.cs` | `WriteAsync`, `DeleteOlderThanAsync` |
| `Application/Common/Audit/LogSanitizer.cs` | maskeleme |
| `Application/AuditLogs/AuditLogHooks.cs` | K. `ActorEmail` |
| `Infrastructure/Logging/LoggingOptions.cs` | beş ayar (`SLOW_REQUEST_MS` dahil), açılışta doğrulama |
| `Infrastructure/Logging/LogLine.cs` | JSONL satırı |
| `Infrastructure/Logging/JsonlLogWriter.cs` | günlük dosya |
| `Infrastructure/Logging/JsonlLoggerProvider.cs` | `ILogger` → aynı dosya |
| `Infrastructure/Logging/CommonLoggingSetup.cs` | `AddCommonLogging`; worker sürecinde `category: "job"` |
| `Infrastructure/Audit/AuditRetentionService.cs` | eski kayıt temizliği |
| `Infrastructure/Persistence/AuditLogs/AuditLogConfiguration.Custom.cs` | K. index'ler |
| `providers/…/Infrastructure/Audit/AuditWriter.cs` | EF yazma |
| `Api/Logging/RequestLogMiddleware.cs` | `http.response` |
| `Api/Logging/AuditMiddleware.cs` | kurallar ve yazma |
| `Api/Logging/AuditAuthActions.cs` | Auth tablosu |
| `Api/Logging/AuditResultExtensions.cs` | `result.Audit(...)` |
| `Api/Logging/CommonLoggingExtensions.cs` | `UseCommonLogging`; §7 uçlarını da eşler |
| `Infrastructure/Logging/LogFileReader.cs` | log günleri ve listesi |
| `Infrastructure/Logging/TrafficMetrics.cs` | trafik özeti |

Tablo ve entity üretilen modeldendir. İskelet: `Program.cs` içinde `AddCommonLogging` ve `UseCommonLogging` (`UseApi`'den önce). §7 uçları `UseCommonLogging` içinde eşlenir, `Program.cs` değişmez.

## Kendi ucunda kullanım

Üretilen CRUD uçlarına loglama kodu yazılmaz. Elle yazılan (custom) uç, işlem kaydı isteniyorsa adını **her zaman** kendisi bildirir; istenmiyorsa `skipAudit()` çağırır (§6 custom uç kuralı). Kaydedilecek `GET`, ek bilgi (`resource`, `details`) ve giriş yapmamış istek de aynı çağrıyla bildirilir.

Express:

```ts
const result = await ordersService.approve(req.params.id);
setAudit({ action: 'orders.approve', resource: req.params.id });
AtaResponse(res, result);
```

Python:

```python
row = await service.approve(id)
set_audit("orders.approve", resource=id)
return contract_ok(row)
```

.NET:

```csharp
group.MapPost("/{id:entityid}/approve", async (EntityId id, HttpContext http, OrderApprovalService service, CancellationToken ct) =>
    (await service.ApproveAsync(id, ct)).Audit(http, "orders.approve", id.ToString()).ToHttp());
```

`Audit` yalnız başarılı sonuçta yazar ve sonucu aynen döndürür. Okuma olan `POST` ya da önizleme `skipAudit()` çağırır. Taban kaydına bilgi eklemek için yalnız `details` verilir: `setAudit({ details: { symbol } })`.

