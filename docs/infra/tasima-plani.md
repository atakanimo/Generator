# Taşıma planı — prod Server A, test Server B

Karar 2026-12-17. Sunucu bilgileri: [servers.md](servers.md). Bu belge yapılacakları sırasıyla tutar; uygulandıkça adımlar işaretlenir, bitince kalıcı bilgi `servers.md` ve projenin deploy dokümanına geçer.

| Sunucu | Rol | Sonuç |
| --- | --- | --- |
| Server A | prod | AlphaTerminal, Varlik360 (yerinde), SharedFrame prod (B'den gelir) |
| Server B | test | CeyizDefterim, SharedFrame staging (yeni), neosdanismanlik.net |

## Faz 0 — Sunucu hazırlığı

### Server A

- [x] `alpha-mongo` portunu `127.0.0.1:27017`'ye bağla (`ops/.env` içinde `MONGO_PORT=127.0.0.1:27017`, `docker compose up -d mongo` ile doğrulandı). Uzaktan erişim gerekiyorsa SSH tüneli.
- [x] 4 GB swap ekle (`/swapfile`, `vm.swappiness=10`).
- [x] `docker builder prune` (17.8 GB build cache silindi), journald'a boyut sınırı (`/etc/systemd/journald.conf.d/size.conf`, `SystemMaxUse=500M` → 488 MB; disk %51 → %28).
- [-] ~~Hetzner otomatik yedekleme~~: şimdilik gerek yok (karar 2026-12-18), açılmadı.
- [x] AlphaTerminal gece job'unun saatini not et; SharedFrame prod deploy'ları o saate denk gelmesin (`.env`'de cron override yok; Pzt–Cum JP `22:00` UTC / **01:00 TSİ**, TR+UK `03:00` UTC / **06:00 TSİ**, US `10:00` UTC / **13:00 TSİ**).

### Server B

- [x] Kalıntı PM2 `varlik360` sürecini sil (`pm2 delete varlik360 && pm2 save --force`).
- [x] UFW'den 5432, 5255, 7243, 9090 kurallarını sil (IPv4 + IPv6 kaldırıldı; `OpenSSH`, `80`, `443`, `Nginx Full` ve mevcut `5080`/`5173` korundu).
- [x] `docker builder prune` (8.95 GB), `/var/log` (4.0G → 713M) ve `/root` (2.1G → 517M) temizliği, journald sınırı (`SystemMaxUse=500M` → 459 MB). Hedef: disk %60 altı (sonuç: **%43**, 16G/38G).

## Faz 1 — SharedFrame prod: B → A

Mimari farkı: A x86_64, B arm64. Image'lar sunucuda build edildiği için kod tarafı sorun değil. Postgres volume'u **kopyalanmaz**, `pg_dump` / `pg_restore` ile taşınır. Medya Cloudflare R2'de, sunucuda değil; taşınmaz.

1. [ ] `deploy.sh`'yi ortam parametreli yap (Faz 2'deki yapı); prod hedefi `root@138.199.239.103:/opt/sharedframe`.
2. [ ] A'ya `.env`'yi kopyala, `scripts/deploy.sh all` ile stack'i ayağa kaldır (DNS henüz B'de).
3. [ ] Bakım penceresi: B'de api + worker'ı durdur → `pg_dump -Fc` → A'da `pg_restore` → A'da api + worker başlat.
4. [ ] Hostinger'da `@`, `www`, `api`, `admin` A kayıtlarını `138.199.239.103` yap. TTL önceden düşürülürse geçiş hızlanır.
5. [ ] A'da certbot ile sertifikaları al (`deploy.sh nginx` HTTP-01 yapıyor, DNS geçtikten sonra).
6. [ ] Kontrol: `https://api.sharedframe.com/api/health`, giriş, yükleme, Stripe test webhook'u, Hangfire paneli.
7. [ ] B'deki eski prod stack'i durdur; dump'ı bir süre sakla, sonra `/opt/sharedframe`'i staging'e bırak ya da sil.

Prod mail gerçek SMTP ile gidiyor (info@sharedframe.com). Prod compose'taki `mailpit` konteyneri kullanılmıyor; staging'de işe yarar.

## Faz 2 — SharedFrame staging (Server B)

### Akış

```
yerel geliştirme ──(SSH tüneli)──> staging DB (yerel DB yok)
      │
  push staging ──> Jenkins "sharedframe-staging" ──> Server B /opt/sharedframe-staging
      │
  merge staging → main ──> Jenkins "sharedframe" ──> Server A /opt/sharedframe
```

- Git: `staging` branch'i `main`'den açılır. Geliştirme `staging`'de; test edilen hâl `main`'e merge edilir. `main`'e doğrudan commit yok.
- Jenkins: iki job, aynı `Jenkinsfile`. Job'lar elle tetiklenir (bugünkü gibi).
  - `sharedframe-staging`: branch `staging` → B
  - `sharedframe`: branch `main` → A
  - `Jenkinsfile` ortamı `GIT_BRANCH`'ten çıkarır (`origin/staging` → staging, `origin/main` → prod); başka branch'te durur.

### Staging ortamı

| | Prod (A) | Staging (B) |
| --- | --- | --- |
| Dizin | `/opt/sharedframe` | `/opt/sharedframe-staging` |
| Compose projesi | `sharedframe` | `sharedframe-staging` (`-p`) |
| Web | sharedframe.com (:3001) | staging.sharedframe.com (:3002) |
| Admin | admin.sharedframe.com (:5173) | staging-admin.sharedframe.com (:5174) |
| API | api.sharedframe.com (:5080) | staging-api.sharedframe.com (:5081) |
| Postgres | `127.0.0.1:5432` | `127.0.0.1:5433` |
| `ASPNETCORE_ENVIRONMENT` | Production | Staging |
| Stripe | live anahtarlar | test anahtarları, test modunda ayrı webhook: `https://staging-api.sharedframe.com/api/payments/stripe/webhook` |
| R2 bucket | prod bucket | ayrı `sharedframe-staging` bucket |
| Mail | gerçek SMTP | mailpit (dışarı mail gitmez); ekranı ve SMTP'si yalnız sunucuya açık (`127.0.0.1:8026`, `127.0.0.1:1026`), erişim SSH tüneliyle |
| Arama motoru | açık | `X-Robots-Tag: noindex` + web'de basic auth |
| Bellek | mevcut limitler | worker 1 GB (`Jobs__ExportMemoryMb` 512), diğerleri aynı |

Subdomain adları CeyizDefterim'in düz şemasına uyar (`ceyiz-api.sharedframe.com`): tek seviye, tek sertifikada toplanabilir.

Google girişi için Google Cloud'da `https://staging.sharedframe.com` yetkili kaynak olarak eklenir.

### SharedFrame repo değişiklikleri

- [ ] `docker-compose.staging.yml` override: portlar, `App__PublicBaseUrl` / `App__ApiBaseUrl`, ortam adı, worker limiti. Çağrı: `docker compose -p sharedframe-staging -f docker-compose.server.yml -f docker-compose.staging.yml`.
- [ ] Staging override'da Mailpit portları yalnız sunucuya açılır: `127.0.0.1:8026:8025` (ekran) ve `127.0.0.1:1026:1025` (SMTP). Alt alan adı ve nginx kaydı yok.
- [ ] `docker/nginx/sharedframe-staging.conf` (+ `.http.conf` ilk sertifika için).
- [ ] `scripts/deploy.sh`: `DEPLOY_ENV=prod|staging` → host, dizin, compose argümanları, nginx dosyası, certbot domainleri. Varsayılan yok; ortam verilmezse durur.
- [ ] `Jenkinsfile`: ortamı `GIT_BRANCH`'ten seçip `DEPLOY_ENV` verir.
- [ ] Admin ve web'in staging build'i staging API adresini gömer (`apps/*/.env.staging`).
- [ ] [deploy/sharedframe.md](deploy/sharedframe.md): iki ortam, branch akışı, yerel erişim.
- [ ] Hostinger: `staging`, `staging-api`, `staging-admin` → `49.13.143.139`.
- [ ] Staging DB ilk verisi: prod dump'ı ya da seed. Prod dump'ı kullanılırsa e-posta ve ödeme bilgileri maskelenir.

## Yerel geliştirme = staging DB

Yerel Postgres yok. Yerelde çalışan API, admin ve web staging DB'ye bağlanır; staging test alanıdır, bozulursa yalnız staging etkilenir, prod ayrı. Migration bugünkü gibi açılışta uygulanır.

Bağlantı SSH tüneliyle (DB portu internete açılmaz):

```bash
ssh -N -L 15432:127.0.0.1:5433 root@49.13.143.139
```

Staging Mailpit için aynı tünele iki port eklenir:

```bash
ssh -N -L 15432:127.0.0.1:5433 -L 8025:127.0.0.1:8026 -L 11025:127.0.0.1:1026 root@49.13.143.139
```

- `http://localhost:8025`: staging Mailpit ekranı (staging ve yerelden giden bütün e-postalar burada görünür).
- `localhost:11025`: yerel API e-postaları staging Mailpit'e gönderir; yerelden gerçek kişilere e-posta gitmez.

Yerel `.env`:

```
ConnectionStrings__Default=Host=localhost;Port=15432;Database=sharedframe;Username=sharedframe;Password=<staging şifresi>
Jobs__Worker=false
Storage__R2__Bucket=sharedframe-staging
Stripe__SecretKey=sk_test_…
Smtp__Host=localhost
Smtp__Port=11025
Smtp__Username=
Smtp__Password=
```

Yerel `.env`'de gerçek SMTP (Gmail) bilgisi tutulmaz: yerelde açılan stack test ayarı olmadan da gerçek e-posta göndermez.

`Jobs__Worker`: yerel `.env`'de `false` (eklendi), staging ve prod'da worker konteynerinde `true` (`docker-compose.server.yml`). Arka plan işlerini yalnız sunucudaki worker yapar.

Testler çalışma DB'sini kullanmaz; `SharedFrame/scripts/test.sh` geçici DB açar ve koşu bitince siler (yapıldı):

- `scripts/test.sh api`: entegrasyon testleri, bellekte (tmpfs) Postgres, port 55433; test DB'si koşu sonunda da silinir (`ApiFactory`).
- `scripts/test.sh e2e`: tüm stack ayrı `sharedframe-test` compose projesinde; bitince volume'larıyla silinir.

- [ ] `.env.example` ve `README.md`: tünel + staging bağlantısı.
- [ ] `scripts/staging-tunnel.sh`.

## Faz D — Tek domain (egelifesciences.com) ve erişim

Hedef tablo: [domains.md](domains.md). Varlik360 adresleri değişmez (mobil bağlı).

### AlphaTerminal: grovenhouse.com → alpha.egelifesciences.com

1. [ ] Hostinger (egelifesciences.com): `alpha`, `alpha-admin` → A `138.199.239.103`.
2. [ ] Server A nginx `stockexchange`: `server_name`'lere yeni adları ekle, `certbot --nginx -d alpha.egelifesciences.com -d alpha-admin.egelifesciences.com`.
3. [ ] Server A `/var/www/stockexchange/.env` `CORS_ORIGINS`'e yeni adresleri ekle; `docker compose up -d api`.
4. [ ] Server A `/var/www/varlik360/.env` `ALPHA_TERMINAL_API_URL=https://alpha.egelifesciences.com`; `pm2 restart varlik360 --update-env`.
5. [ ] Kontrol: web, admin, `/api/v1/health`, Varlik360'ın AlphaTerminal çağrıları.
6. [ ] grovenhouse.com nginx bloklarını `alpha.egelifesciences.com`'a 301 yap. Bir süre sonra domain yenilenmez, kayıtlar silinir.
7. [ ] Repo: `AlphaTerminal/README.md`, `documents/API_ENDPOINTS.md` adresleri; Generator'da [deploy/alphaterminal.md](deploy/alphaterminal.md), [hostinger-dns.md](hostinger-dns.md).

### CeyizDefterim: sharedframe.com → egelifesciences.com

1. [ ] Hostinger (egelifesciences.com): `ceyiz-api`, `ceyiz-admin` → A `49.13.143.139`.
2. [ ] `CeyizDefterim/docker-compose.server.yml` ve nginx dosyası: yeni adlar; sertifika.
3. [ ] `CeyizDefterim/apps/mobile/.env.prod` `API_URL=https://ceyiz-api.egelifesciences.com` (bugün yanlışlıkla Varlik360'a gidiyor).
4. [ ] Hostinger (sharedframe.com): `ceyiz-api`, `ceyiz-admin` kayıtlarını sil.

### Erişim bilgileri Generator'da

- [ ] Deploy betikleri ve Jenkinsfile'lar sunucu adresini Generator'dan okur (`Generator/infra/hosts.env`, Jenkins aynı Mac'te); projelerdeki sabit IP'ler kalkar ([access.md](access.md) tablosu).
- [x] Gizli dosyalar `Generator/secrets/`'e taşındı, projelerde symlink kaldı; git'te izlenenler çıkarıldı (commit bekliyor). Bkz. [access.md](access.md).
- [ ] Git geçmişinde kalan anahtarları yenile: Firebase servis hesabı anahtarı, App Store Connect API anahtarı (`S9XS58AJBT`), AlphaTerminal e2e hesap şifreleri.

## Faz 3 — Temizlik ve belgeler

- [ ] En son, staging çalışır olduktan sonra: bu bilgisayardaki yerel SharedFrame stack'i ve DB'si silinir (`docker compose -p sharedframe down -v`, `sharedframe_db-data` volume'u). Geri alınamaz.

- [ ] `servers.md`: yeni yerleşim, portlar, bellek ölçümü.
- [ ] [deploy/sharedframe.md](deploy/sharedframe.md), [deploy/varlik360.md](deploy/varlik360.md): sunucu adları.
- [ ] CeyizDefterim'e de aynı branch akışı gerekiyorsa SharedFrame'deki yapı örnek alınır (deploy.sh'leri aynı kalıpta).

## Açık konular

Yok.
