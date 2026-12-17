# SharedFrame — deploy

Sunucu: Server B (`49.13.143.139`). IP, donanım ve sunucudaki diğer projeler: [Generator/docs/infra/servers.md](../servers.md). Docker stack `/opt/sharedframe` altında; 80 ve 443 host nginx'te. Postgres ve Mailpit dışarı açık değil.

## Adresler

| Ne | Adres |
| --- | --- |
| Web | https://sharedframe.com |
| Web (www, apex'e döner) | https://www.sharedframe.com |
| Admin | https://admin.sharedframe.com |
| API | https://api.sharedframe.com |
| Swagger | https://api.sharedframe.com/swagger |
| Sağlık | https://api.sharedframe.com/api/health |
| Hangfire | https://api.sharedframe.com/hangfire |

Swagger Production'da açık (`Swagger__Enabled=true`). İlk admin `src/SharedFrame.Infrastructure/Auth/InitialAdmin.cs`'ten yalnız hiç admin yokken oluşturulur; `.env`'deki `Admin__Email` / `Admin__Password` artık okunmaz.

Google ile giriş için Google Cloud'da yetkili JavaScript kaynağı olarak `https://sharedframe.com` ve `https://www.sharedframe.com` olmalı.

## Stripe webhook

Stripe Dashboard → Developers → Webhooks → Add endpoint. Adres `https://api.sharedframe.com/api/payments/stripe/webhook`. İmza anahtarı (`whsec_…`) sunucu `.env`'inde `Stripe__WebhookSecret`, API anahtarı `Stripe__SecretKey`. Seçilecek olaylar:

| Olay | Ne için |
| --- | --- |
| `checkout.session.completed` | Bireysel sipariş ödendi; kurumsal abonelik aktif |
| `checkout.session.async_payment_succeeded` | Gecikmeli ödeme yöntemi tamamlandı (sipariş ve abonelik) |
| `checkout.session.async_payment_failed` | Gecikmeli ödeme düştü (log) |
| `charge.refunded` | Stripe'tan yapılan tam iade siparişi iade edilmiş yapar |
| `invoice.paid` | Kurumsal abonelik yenilendi: dönem uzar, kota sıfırlanır, bekleyen paket geçer |
| `invoice.payment_failed` | Kurumsal abonelik ödemesi alınamadı → `past_due` |
| `customer.subscription.updated` | Dönem sonunda iptal / geri alma ve durum senkronu |
| `customer.subscription.deleted` | Abonelik bitti → `canceled` |

Yerelde: `stripe listen --forward-to localhost:5080/api/payments/stripe/webhook` (yazdığı `whsec_…` kök `.env`'de `Stripe__WebhookSecret`; `sk_test_…` `Stripe__SecretKey`). Test kartı `4242 4242 4242 4242`.

## DNS (Hostinger)

`sharedframe.com` → DNS / Ad Sunucuları. Dördü de A kaydı, `49.13.143.139`:

| Ad | İçerik |
| --- | --- |
| `@` | `49.13.143.139` |
| `www` | `49.13.143.139` |
| `api` | `49.13.143.139` |
| `admin` | `49.13.143.139` |

## Jenkins

Yerel Jenkins: http://127.0.0.1:8080 (Homebrew `jenkins-lts`, `brew services start jenkins-lts`) — job adı `sharedframe`. Tetik yok; **Build Now** ile çalışır. Sırası API, admin, web, nginx. Script: [scripts/deploy.sh](../../../../SharedFrame/scripts/deploy.sh).

Job "Pipeline script from SCM": her build GitHub'daki `main`'i (`git@github.com:atakanimo/SharedFrame.git`) çeker ve [Jenkinsfile](../../../../SharedFrame/Jenkinsfile)'ı oradan okur; yayınlanan kod GitHub'daki `main`'dir, yerel kopya değil. Jenkins'te Git eklentisi ve salt okuma SSH deploy key gerekir.

Tek başına:

```bash
scripts/deploy.sh all
```

`api`, `admin`, `web` veya `nginx` de verilebilir.

## Veritabanı ve migration

Bütün şema tek migration'da: `20261216170046_InitialSchema`. API açılışta bekleyen migration'ı uygular (`Database:MigrateOnStartup`); yeni şema değişikliği her zaman bu dosyanın üstüne yeni migration olarak eklenir, eski migration'lar silinip yeniden üretilmez.

Canlı veritabanı bu tek kayda 2026-12-16'da hizalandı: `__EFMigrationsHistory`'de yalnız `20261216170046_InitialSchema` var ve canlı şema bu migration'dan sıfırdan kurulan şemayla birebir aynı (2026-12-17'de kolon ve index karşılaştırmasıyla doğrulandı). 2026-12-17 yayınında API "No migrations were applied" ile açıldı; sıfırlama gerekmedi, veri olduğu gibi kaldı.

Şema değiştiren bir yayından önce yedek:

```bash
docker compose -f docker-compose.server.yml exec db pg_dump -U sharedframe -Fc sharedframe > sharedframe-$(date +%F).dump
```

Geri alma: önceki imajı yayınla; yeni migration'ın `Down`'u gerekiyorsa `dotnet ef database update <önceki migration>` ya da yedekten `pg_restore --clean`.

## Loglar

Ortak log katmanı (Generator `docs/backend/logging.md`): istek ve uygulama logu `logs/{app|jobs}/YYYY-MM-DD.jsonl` (api ve worker konteynerlerinde, log volume'unda; 30 gün), işlem kaydı `audit_logs` tablosunda (365 gün). Admin'de "Loglar", "Metrikler" ve "İşlem kayıtları" ekranlarından okunur. Ayarlar compose'da: `SERVICE_NAME`, `LOG_DIR`, `LOG_RETENTION_DAYS`, `AUDIT_RETENTION_DAYS`, `SLOW_REQUEST_MS`.


## .env — terminalden erişme ve değiştirme

Yerelde dosya `Generator/secrets/SharedFrame/.env`; projedeki `SharedFrame/.env` ona bağlantı, ikisi aynı dosya.

```bash
nano ~/Documents/Project/Atakan/Generator/secrets/SharedFrame/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
cd ~/Documents/Project/Atakan/SharedFrame && docker compose up -d
```

Sunucuda (prod; taşınınca A, staging için `/opt/sharedframe-staging`):

```bash
ssh root@49.13.143.139
nano /opt/sharedframe/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
cd /opt/sharedframe && docker compose -f docker-compose.server.yml up -d api worker
exit
```

Admin ve web ayarları build sırasında gömülür; onlar için `scripts/deploy.sh admin` / `web`.

Tek değeri okumak: `ssh root@49.13.143.139 'grep ^ANAHTAR= /opt/sharedframe/.env'`

Değiştirdikten sonra Generator'daki kopyayı güncelle:

```bash
scp root@49.13.143.139:/opt/sharedframe/.env ~/Documents/Project/Atakan/Generator/secrets/servers/B/sharedframe/.env
```
