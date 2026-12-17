# SharedFrame — deploy

Sunucular: **Prod** `138.199.239.103` (`/opt/sharedframe`) ve **Staging** `49.13.143.139` (`/opt/sharedframe-staging`). IP, donanım ve sunucudaki diğer projeler: [Generator/docs/infra/servers.md](../servers.md). 80 ve 443 host nginx'te; konteynerler yalnız `127.0.0.1` üzerinde dinler.

## Ortamlar ve adresler

| Ne | Prod (138.199.239.103 — `main`) | Staging (49.13.143.139 — `staging`) |
| --- | --- | --- |
| Dizin | `/opt/sharedframe` | `/opt/sharedframe-staging` |
| Compose projesi | `sharedframe` | `sharedframe-staging` |
| Web | https://sharedframe.com (`127.0.0.1:3001`) | https://staging.sharedframe.com (`127.0.0.1:3002`, basic auth + `noindex`) |
| Web (www) | https://www.sharedframe.com (`301` → apex) | — |
| Admin | https://admin.sharedframe.com (`127.0.0.1:5173`) | https://staging-admin.sharedframe.com (`127.0.0.1:5174`, `noindex`) |
| API | https://api.sharedframe.com (`127.0.0.1:5080`) | https://staging-api.sharedframe.com (`127.0.0.1:5081`, `noindex`) |
| Swagger | https://api.sharedframe.com/swagger | https://staging-api.sharedframe.com/swagger |
| Sağlık | https://api.sharedframe.com/api/health | https://staging-api.sharedframe.com/api/health |
| Hangfire | https://api.sharedframe.com/hangfire | https://staging-api.sharedframe.com/hangfire |
| Postgres | `127.0.0.1:5432` | `127.0.0.1:5433` (SSH tüneliyle `localhost:15432`) |
| Mail | Gerçek SMTP (`info@sharedframe.com`) | Mailpit (`127.0.0.1:8026` UI / `:1026` SMTP, SSH tüneliyle `8025` / `11025`) |
| R2 bucket | `sharedframe-media` | `sharedframe-test-media` |
| Worker bellek | 1.5 GB (`Jobs__ExportMemoryMb` 1024) | 1 GB (`Jobs__ExportMemoryMb` 512) |

Swagger her iki ortamda da açık (`Swagger__Enabled=true`). İlk admin `src/SharedFrame.Infrastructure/Auth/InitialAdmin.cs`'ten yalnız hiç admin yokken oluşturulur.

Google ile giriş için Google Cloud'da yetkili JavaScript kaynakları: `https://sharedframe.com`, `https://www.sharedframe.com` ve `https://staging.sharedframe.com`.

Staging web basic auth bilgisi yerel `Generator/secrets/servers/49.13.143.139/sharedframe-staging/basic-auth.txt` dosyasında, sunucudaki şifre hash'i `/etc/nginx/sharedframe-staging.htpasswd` dosyasındadır.

## Stripe webhook

Stripe Dashboard → Developers → Webhooks → Add endpoint:
- **Prod (Live mode):** `https://api.sharedframe.com/api/payments/stripe/webhook`
- **Staging (Test mode):** `https://staging-api.sharedframe.com/api/payments/stripe/webhook`

İmza anahtarı (`whsec_…`) ilgili sunucu `.env`'inde `Stripe__WebhookSecret`, API anahtarı `Stripe__SecretKey`. Seçilecek olaylar:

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

`sharedframe.com` → DNS / Ad Sunucuları:

| Ad | İçerik | Hedef |
| --- | --- | --- |
| `@`, `www`, `api`, `admin` | `138.199.239.103` | 138.199.239.103 (Prod) |
| `staging`, `staging-api`, `staging-admin` | `49.13.143.139` | 49.13.143.139 (Staging) |

## Branch akışı ve Jenkins

- Geliştirme `staging` branch'inde yapılır; doğrulanan değişiklikler `main`'e merge edilir (`main`'e doğrudan commit yok).
- Yerel Jenkins (`http://127.0.0.1:8080`):
  - `sharedframe` (`main` → `DEPLOY_ENV=prod` → 138.199.239.103 `/opt/sharedframe`)
  - `sharedframe-staging` (`staging` → `DEPLOY_ENV=staging` → 49.13.143.139 `/opt/sharedframe-staging`)
- [Jenkinsfile](../../../../SharedFrame/Jenkinsfile) ortamı `GIT_BRANCH` üzerinden seçer ve [scripts/deploy.sh](../../../../SharedFrame/scripts/deploy.sh) betiğini çalıştırır.

Elle deploy:

```bash
DEPLOY_ENV=prod scripts/deploy.sh all
DEPLOY_ENV=staging scripts/deploy.sh all
```

Hedefler: `sync`, `api`, `admin`, `web`, `stack`, `nginx-http`, `nginx`, `all`.

## Yerel geliştirme (Staging DB + Mailpit tüneli)

Yerel Postgres yoktur. Geliştirme için 49.13.143.139 staging DB ve Mailpit'e tünel açılır:

```bash
scripts/staging-tunnel.sh
```

- Postgres: `localhost:15432` → `127.0.0.1:5433`
- Mailpit UI: `http://localhost:8025` → `127.0.0.1:8026` (staging admin sol menüsünde `Mailpit` bağlantısı da burayı açar)
- Mailpit SMTP: `localhost:11025` → `127.0.0.1:1026`
- Not: `scripts/test.sh e2e` yerel test stack'i de `8025` portunu kullandığından ikisi aynı anda çalıştırılmaz.

## Veritabanı ve migration

Bütün şema tek migration'da: `20261216170046_InitialSchema`. API açılışta bekleyen migration'ı uygular (`Database:MigrateOnStartup`); yeni şema değişikliği her zaman bu dosyanın üstüne yeni migration olarak eklenir, eski migration'lar silinip yeniden üretilmez.

Şema değiştiren bir yayından önce yedek:

```bash
docker compose -p sharedframe -f docker-compose.server.yml exec db pg_dump -U sharedframe -Fc sharedframe > sharedframe-$(date +%F).dump
```

Geri alma: önceki imajı yayınla; yeni migration'ın `Down`'u gerekiyorsa `dotnet ef database update <önceki migration>` ya da yedekten `pg_restore --clean`.

## Loglar

Ortak log katmanı (Generator `docs/backend/logging.md`): istek ve uygulama logu `logs/{app|jobs}/YYYY-MM-DD.jsonl` (api ve worker konteynerlerinde, log volume'unda; 30 gün), işlem kaydı `audit_logs` tablosunda (365 gün). Admin'de "Loglar", "Metrikler" ve "İşlem kayıtları" ekranlarından okunur.

## .env — terminalden erişme ve değiştirme

Yerelde dosya `Generator/secrets/SharedFrame/.env`; projedeki `SharedFrame/.env` ona bağlantı, ikisi aynı dosya.

Prod (138.199.239.103):

```bash
ssh root@138.199.239.103
nano /opt/sharedframe/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
cd /opt/sharedframe && docker compose -p sharedframe -f docker-compose.server.yml up -d api worker
exit
scp root@138.199.239.103:/opt/sharedframe/.env ~/Documents/Project/Atakan/Generator/secrets/servers/138.199.239.103/sharedframe/.env
```

Staging (49.13.143.139):

```bash
ssh root@49.13.143.139
nano /opt/sharedframe-staging/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
cd /opt/sharedframe-staging && docker compose -p sharedframe-staging -f docker-compose.server.yml -f docker-compose.staging.yml up -d api worker
exit
scp root@49.13.143.139:/opt/sharedframe-staging/.env ~/Documents/Project/Atakan/Generator/secrets/servers/49.13.143.139/sharedframe-staging/.env
```
