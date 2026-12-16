# M3 CeyizDefterim (.NET + Postgres)

Depo: `../CeyizDefterim`. Eski işlem kaydı ve dosya logu yoktu (yalnız konsol `ILogger`); `host.mjs logging` doğrudan uygulandı, silinecek eski log yok. `Domain/Activities` ve `AuditableEntity` alan özellikleridir, işlem kaydı değildir; dokunulmadı.

## Yapılanlar (2026-12-16)

- [x] `host.mjs logging --apply`; `CrudServiceBase.cs` farkı yalnız eklemeydi, `assets-sync --apply`. `AuthService.cs` ve `SocialTokenVerifier.cs` Generator'ın auth güncellemesini de aldı (Google e-posta doğrulama, sağlayıcı kimliği bağlama); projeye özel satır kaybolmadı.
- [x] `AuditLogs` modülü üretildi (yalnız admin: get-all, getOne). Üretilen servislerdeki fark yalnız `AuditName` satırı.
- [x] `Program.cs`: `AddCommonLogging`, `UseApi`'den önce `UseCommonLogging`. Ayrı worker yok (Hangfire API içinde), kategori `app`.
- [x] Migration `20261216121345_AddAuditLogs`: yalnız `audit_logs` ve 3 index, `users` FK yok
- [x] Admin: `apps/admin/src/modules/audit-logs/*`, `resources.generated.ts`
- [x] `.env.example` (`SERVICE_NAME=ceyizdefterim`, `LOG_DIR`, `LOG_RETENTION_DAYS=30`, `AUDIT_RETENTION_DAYS=365`), iki compose dosyasında api env'i ve `api-logs:/app/logs` volume'u, `.gitignore` `logs/`
- [x] Custom uç kuralı: `items.price`, `items.clearPrice` (`DELETE …/price`; yoldan çıkan ad POST ile çakışıyordu), `items.complete`, `items.uncomplete`, `users.account` (admin hesap silme, servis doğrudan veritabanına yazıyor). Okuma olan POST ve anonim uç yok.
- [x] `dotnet test` 21/21 (geçici Docker Postgres). Yerelde ayrı veritabanında çalıştırıldı: yazmalar JSONL'e (`service: "ceyizdefterim"`) ve `audit_logs`'a id ile düştü; get-all ve 404 yalnız JSONL'de.

## Sürümler ve ayarlar (2026-12-16)

- [x] Sürümler SharedFrame ile aynı: SDK `10.0.402`, `net10.0`, Docker `sdk:10.0` / `aspnet:10.0`, ortak paketler aynı sürümde. `Microsoft.Bcl.Cryptography` 10.0.16'ya sabitlendi (Api ve Infrastructure, NU1903). `System.Security.Cryptography.Pkcs` iki projede 10.0.14 (SharedFrame 10.0.13'ten yükseltildi). `dotnet build` 0 hata, `dotnet test` 21/21; SharedFrame build temiz, audit testleri 5/5.
- [x] Sunucu `.env`'i (`root@49.13.143.139:/opt/ceyizdefterim/.env`): dört satır eklendi, yedek `.env.bak-20261216`. Compose dosyalarında aynı değerler varsayılan.
- [x] Yerel: `launchSettings.json` `http` profiline dört değer eklendi (`dotnet run`). Yerel Docker compose varsayılanlarıyla çalışır.

## Kalanlar

- [ ] Admin panelinde typecheck (`node_modules` kurulu değil) ve "İşlem kayıtları" ekranına elle bakış
- [ ] Deploy (`scripts/deploy.sh api`, `admin`): migration açılışta uygulanıyorsa kontrol, `api-logs` volume'unda `logs/app` dosyası oluşuyor

Not: `actor_role` veritabanında `User` / `Admin` (büyük harf) saklanıyor, sözleşmede küçük harf. SharedFrame de böyle; üç .NET projesi için Generator'da ayrıca bakılmalı.

## Deploy (2026-12-17)

- [x] 4 commit push edildi (admin 0.0.2). `scripts/deploy.sh all`: api + admin yeniden kuruldu, `20261216121345_AddAuditLogs` uygulandı, `audit_logs` tablosu var, JSONL yazılıyor.
