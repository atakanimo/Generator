# KombinApp — deploy

Sunucu: 49.13.143.139 ([servers.md](../servers.md)), dizin `/opt/kombin`. Domain: [domains.md](../domains.md).

| Ne | Adres | Sunucuda |
| --- | --- | --- |
| API | https://kombin-api.egelifesciences.com (sağlık: `/api/v1/health`) | `127.0.0.1:8100` (Docker `api`) |
| Admin | https://kombin-admin.egelifesciences.com | `127.0.0.1:5184` (Docker `admin`) |
| Worker | — | Docker `worker` (API ile aynı image) |
| Mongo | dışarı açık değil | Docker `mongo`, veritabanı `kombin_app` |

Nginx: `/etc/nginx/sites-enabled/kombin.conf`, sertifika `/etc/letsencrypt/live/kombin-egelifesciences/`.

## R2 uyarısı

Worker her gece 03:00 UTC'de, kendi veritabanında kaydı olmayan ve 24 saatten eski R2 fotoğraflarını siler (`cleanup_orphan_r2_uploads`). **İki ortam (Mac ve sunucu) aynı bucket'ı farklı veritabanlarıyla kullanmamalı; birbirlerinin fotoğraflarını silerler.** Mac'teki veri 2026-12-24'te sunucuya taşındı; `kombinapp` bucket'ının sahibi artık sunucudur.

| Ortam | Bucket | Nerede yazılı |
| --- | --- | --- |
| Sunucu | `kombinapp` | `/opt/kombin/.env` |
| Mac | `kombinapp-test` | `KombinApp/.env` |

İkisi de aynı R2 anahtarını kullanır (`kombinappToken`, bütün bucket'larda okuma / yazma). Ayrımı yalnız `R2_BUCKET_NAME` sağlar; Mac'te bu değeri `kombinapp` yapma. Koda koruma eklenmesi `KombinApp/docs/ajan-notlari.md` C-037'de istendi.

## Yayın

Betik projede: [`KombinApp/scripts/deploy.sh`](../../../../KombinApp/scripts/deploy.sh). Sunucu adresini [`Generator/infra/hosts.env`](../../../infra/hosts.env) (`TEST_SERVER_HOST`) dosyasından okur.

```bash
cd ~/Documents/Project/Atakan/KombinApp
scripts/deploy.sh all      # ya da: api (worker dahil) | admin | sync
```

`KombinApp/Jenkinsfile` hazır; Jenkins job'u ve repo deploy key'i henüz yok.

Docker dosyaları, yerelde Docker ile açma ve veri taşıma adımları: [`KombinApp/docs/docker.md`](../../../../KombinApp/docs/docker.md).

## Yedek

Her gün 02:30 UTC (`/etc/cron.d/kombin-backup` → `/usr/local/bin/kombin-backup`): `/var/backups/kombin/`, 7 gün saklanır. Yedek aynı sunucudadır; R2 fotoğraflarını içermez.

## .env — terminalden erişme ve değiştirme

```bash
ssh root@49.13.143.139
nano /opt/kombin/.env                # kaydet: Ctrl+O, Enter · çık: Ctrl+X
cd /opt/kombin && docker compose -f docker-compose.server.yml up -d api worker
exit
```

Değiştirdikten sonra Generator'daki kopyayı güncelle:

```bash
scp root@49.13.143.139:/opt/kombin/.env ~/Documents/Project/Atakan/Generator/secrets/kombin/test-49.13.143.139/.env
```

`MONGO_PASSWORD` yalnız ilk kurulumda uygulanır; sonradan `.env`'de değiştirmek bağlantıyı koparır.

### Dış servisler

| Ayar | Değer | Not |
| --- | --- | --- |
| `SMTP_*`, `MAIL_FROM` | `smtp.gmail.com:587`, Varlik360 ile aynı Gmail hesabı | Uygulama şifresi değişirse iki projede de güncellenir. Şifre boşluksuz yazılır (Varlik360 `.env`'indeki kopyada görünmez boşluk var) |
| `GOOGLE_CLIENT_IDS` | iOS istemcisi | Android ve web istemcisi yok |
| `APPLE_CLIENT_IDS` | `com.atakan.kombin` | iOS bundle id |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | boş | Hesap silinince Apple bağlantısı iptal edilmez; App Store'dan önce doldurulmalı |
| `GEMINI_API_KEY`, `ANTHROPIC_API_KEY` | dolu | Kullanılan model admin panelden seçilir |

## Mobil

Bundle id `com.atakan.kombin`, Apple takımı `28FM5GV985`. Uygulama sunucuya gitmez; Jenkins ya da fastlane kurulumu yok, TestFlight'a Xcode'dan yüklenir.

API adresi ve Google kimliği derlemede uygulamaya gömülür. Dosyalar git'e girmez:

| Dosya | API |
| --- | --- |
| `apps/mobile/.env.prod` | `https://kombin-api.egelifesciences.com` |
| `apps/mobile/.env.dev` | `http://localhost:8000` |

```bash
cd ~/Documents/Project/Atakan/KombinApp/apps/mobile
node scripts/switch-to-prod.js     # .env.prod → .env; geliştirmeye dönüş: switch-to-dev.js
```

`.env` değiştikten sonra Metro önbelleği eski değeri tutabilir: `npx react-native start --reset-cache`.

App Store'dan önce: gizlilik ve koşullar sayfaları (`apps/mobile/src/config/app.ts`'teki `kombin.app` adresleri yayında değil).
