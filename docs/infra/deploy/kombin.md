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

Worker her gece 03:00 UTC'de, kendi veritabanında kaydı olmayan ve 24 saatten eski R2 fotoğraflarını siler (`cleanup_orphan_r2_uploads`). **İki ortam (Mac ve sunucu) aynı bucket'ı farklı veritabanlarıyla kullanmamalı; birbirlerinin fotoğraflarını silerler.** Bu yüzden sunucuda `R2_*` boş bırakıldı (2026-12-24). Doldurmadan önce ya sunucuya ayrı bucket aç ya da veritabanını sunucuya taşıyıp Mac'i bu bucket'tan ayır.

## Yayın

Betik projede: [`KombinApp/scripts/deploy.sh`](../../../../KombinApp/scripts/deploy.sh). Sunucu adresini [`Generator/infra/hosts.env`](../../../infra/hosts.env) (`TEST_SERVER_HOST`) dosyasından okur.

```bash
cd ~/Documents/Project/Atakan/KombinApp
scripts/deploy.sh all      # ya da: api (worker dahil) | admin | sync
```

`KombinApp/Jenkinsfile` hazır; Jenkins job'u ve repo deploy key'i henüz yok.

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
