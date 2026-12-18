# Taşıma planı — prod 138.199.239.103, test 49.13.143.139

Karar 2026-12-17. Sunucu bilgileri: [servers.md](servers.md). Bu belge yapılacakları sırasıyla tutar; uygulandıkça adımlar işaretlenir, bitince kalıcı bilgi `servers.md` ve projenin deploy dokümanına geçer.

| Sunucu | Rol | Sonuç |
| --- | --- | --- |
| 138.199.239.103 | prod | AlphaTerminal, Varlik360 (yerinde), SharedFrame prod (B'den gelir) |
| 49.13.143.139 | test | CeyizDefterim, SharedFrame staging (yeni), neosdanismanlik.net |

## Faz 0 — Sunucu hazırlığı

### 138.199.239.103

- [x] `alpha-mongo` portunu `127.0.0.1:27017`'ye bağla (`ops/.env` içinde `MONGO_PORT=127.0.0.1:27017`, `docker compose up -d mongo` ile doğrulandı). Uzaktan erişim gerekiyorsa SSH tüneli.
- [x] 4 GB swap ekle (`/swapfile`, `vm.swappiness=10`).
- [x] `docker builder prune` (17.8 GB build cache silindi), journald'a boyut sınırı (`/etc/systemd/journald.conf.d/size.conf`, `SystemMaxUse=500M` → 488 MB; disk %51 → %28).
- [-] ~~Hetzner otomatik yedekleme~~: şimdilik gerek yok (karar 2026-12-18), açılmadı.
- [x] AlphaTerminal gece job'unun saatini not et; SharedFrame prod deploy'ları o saate denk gelmesin (`.env`'de cron override yok; Pzt–Cum JP `22:00` UTC / **01:00 TSİ**, TR+UK `03:00` UTC / **06:00 TSİ**, US `10:00` UTC / **13:00 TSİ**).

### 49.13.143.139

- [x] Kalıntı PM2 `varlik360` sürecini sil (`pm2 delete varlik360 && pm2 save --force`).
- [x] UFW'den 5432, 5255, 7243, 9090 kurallarını sil (IPv4 + IPv6 kaldırıldı; `OpenSSH`, `80`, `443`, `Nginx Full` ve mevcut `5080`/`5173` korundu).
- [x] `docker builder prune` (8.95 GB), `/var/log` (4.0G → 713M) ve `/root` (2.1G → 517M) temizliği, journald sınırı (`SystemMaxUse=500M` → 459 MB). Hedef: disk %60 altı (sonuç: **%43**, 16G/38G).

## Faz 1 — SharedFrame prod: B → A

Mimari farkı: A x86_64, B arm64. Image'lar sunucuda build edildiği için kod tarafı sorun değil. Postgres volume'u **kopyalanmaz**, `pg_dump` / `pg_restore` ile taşınır. Medya Cloudflare R2'de, sunucuda değil; taşınmaz.

1. [x] `deploy.sh`'yi ortam parametreli yap (Faz 2'deki yapı); prod hedefi `root@138.199.239.103:/opt/sharedframe` (`DEPLOY_ENV=prod|staging`, `stack` + `nginx-http` hedefleri ve `sharedframe.conf` nginx 1.18 `listen 443 ssl http2` uyumu).
2. [x] A'ya `.env`'yi kopyala (`Generator/secrets/sharedframe/prod-138.199.239.103/.env` yedeğiyle), `DEPLOY_ENV=prod scripts/deploy.sh stack` ve `nginx-http` ile stack'i ayağa kaldır (DNS henüz B'de).
3. [x] Bakım penceresi: B'de api + worker'ı durdur → `pg_dump -Fc` (`sha256` doğrulandı) → A'da `pg_restore` → A'da api + worker başlat (4 kullanıcı, 6 etkinlik, 5 medya doğrulandı).
4. [x] Hostinger'da `@`, `www`, `api`, `admin` A kayıtlarını `138.199.239.103` yap. TTL önceden düşürülürse geçiş hızlanır.
5. [x] A'da certbot ile sertifikaları al (`DEPLOY_ENV=prod scripts/deploy.sh nginx` ile 4 domain için `2027-03-17`'ye kadar sertifika alındı, HTTPS nginx aktif).
6. [ ] Kontrol: `https://api.sharedframe.com/api/health`, SEO/web (`/tr`, `/en`, `/de`, `sitemap.xml`, `robots.txt`), admin (`noindex`), Hangfire paneli (`401` erişilebilir) doğrulandı; tarayıcıdan giriş, yükleme ve Stripe test webhook'u kullanıcı tarafından doğrulanacak.
7. [x] B'deki eski prod stack'i durdur (`docker compose down`, `sites-enabled/sharedframe.conf` kaldırıldı); dump (`/root/sharedframe-migration-2026-12-18.dump`) ve volume'lar saklanıyor, `/opt/sharedframe` yerinde duruyor.

Prod mail gerçek SMTP ile gidiyor (info@sharedframe.com). Prod'da mailpit kapatılır:

- [x] `mailpit` servisi `docker-compose.server.yml`'den çıkar, yalnız `docker-compose.staging.yml`'de kalır; api / worker'ın `depends_on: mailpit`'i de staging override'ına taşınır.
- [x] `docker-compose.server.yml`'de `Smtp__Host` varsayılanı (`${Smtp__Host:-mailpit}`) kalkar; prod `.env`'de yoksa compose hata verir (`${Smtp__Host:?}`).
- [x] Sunucuda eski konteyner: `docker compose -f docker-compose.server.yml up -d --remove-orphans` (138.199.239.103'te kaldırıldı, 5 konteyner sağlıklı).

## Faz 2 — SharedFrame staging (49.13.143.139)

### Akış

```
yerel geliştirme ──(SSH tüneli)──> staging DB (yerel DB yok)
      │
  push staging ──> Jenkins "sharedframe-staging" ──> 49.13.143.139 /opt/sharedframe-staging
      │
  merge staging → main ──> Jenkins "sharedframe" ──> 138.199.239.103 /opt/sharedframe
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
| Arama motoru | açık | `X-Robots-Tag: noindex` (basic auth 2026-12-18 kaldırıldı) |
| Bellek | mevcut limitler | worker 1 GB (`Jobs__ExportMemoryMb` 512), diğerleri aynı |

Subdomain adları CeyizDefterim'in düz şemasına uyar (`ceyiz-api.sharedframe.com`): tek seviye, tek sertifikada toplanabilir.

Google girişi için Google Cloud'da `https://staging.sharedframe.com` yetkili kaynak olarak eklenir.

### SharedFrame repo değişiklikleri

- [x] `docker-compose.staging.yml` override: portlar, `App__PublicBaseUrl` / `App__ApiBaseUrl`, ortam adı, worker limiti. Çağrı: `docker compose -p sharedframe-staging -f docker-compose.server.yml -f docker-compose.staging.yml`.
- [x] Staging override'da Mailpit portları yalnız sunucuya açılır: `127.0.0.1:8026:8025` (ekran) ve `127.0.0.1:1026:1025` (SMTP). Alt alan adı ve nginx kaydı yok.
- [x] `docker/nginx/sharedframe-staging.conf` (+ `.http.conf` ilk sertifika için).
- [x] `scripts/deploy.sh`: `DEPLOY_ENV=prod|staging` → host, dizin, compose argümanları, nginx dosyası, certbot domainleri. Varsayılan yok; ortam verilmezse durur.
- [x] `Jenkinsfile`: ortamı `GIT_BRANCH`'ten seçip `DEPLOY_ENV` verir.
- [x] Admin ve web'in staging build'i staging API adresini gömer (`apps/*/.env.staging`; admin'de `VITE_APP_ENV=test`).
- [x] Admin sol menüsüne "Mailpit" linki: yalnız `getAppEnv() === 'test'` iken görünür, yeni sekmede `http://localhost:8025` açar (`VITE_MAILPIT_URL` ile değişir). `apps/admin/src/layout/MainLayout.tsx`'teki Hangfire linki gibi eklenir. Link, staging tüneli açıkken çalışır. Not: yerel test stack'i (`scripts/test.sh e2e`) de 8025'i kullanır; ikisi aynı anda açılmaz.
- [x] [deploy/sharedframe.md](deploy/sharedframe.md): iki ortam, branch akışı, yerel erişim.
- [x] Hostinger: `staging`, `staging-api`, `staging-admin` → `49.13.143.139` (SSL sertifikası ve HTTPS doğrulandı).
- [x] Staging DB ilk verisi: prod dump'ı ya da seed (sıfır DB üzerinde seed ile kuruldu: 1 admin, 4 paket, 18 yasal metin).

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
Storage__R2__Bucket=sharedframe-test-media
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

- [x] `.env.example` ve `README.md`: tünel + staging bağlantısı.
- [x] `scripts/staging-tunnel.sh`.

## Faz D — Tek domain (egelifesciences.com) ve erişim

Hedef tablo: [domains.md](domains.md). Varlik360 adresleri değişmez (mobil bağlı).

### AlphaTerminal: grovenhouse.com → alpha.egelifesciences.com

DNS adımları yapıldı (2026-12-18); sunucu adımları [Faz 5](#faz-5--domainleri-kullanan-uç-noktaların-güncellenmesi-en-son)'e taşındı.

1. [x] Hostinger (egelifesciences.com): `alpha`, `alpha-admin` → A `138.199.239.103` (DNS doğrulandı).
2. [x] 138.199.239.103 nginx `stockexchange`: `server_name`'lere yeni adları ekle, `certbot --nginx -d alpha.egelifesciences.com -d alpha-admin.egelifesciences.com`.
3. [x] 138.199.239.103 `/var/www/stockexchange/.env` `CORS_ORIGINS`'e yeni adresleri ekle; `docker compose up -d api`.
4. [x] 138.199.239.103 `/var/www/varlik360/.env` `ALPHA_TERMINAL_API_URL=https://alpha.egelifesciences.com`; `pm2 restart varlik360 --update-env`.
5. [x] Kontrol: web, admin, `/api/v1/health` doğrulandı (Varlik360 fon/hisse ekranı kullanıcı kontrolünde).
6. [x] grovenhouse.com nginx blokları kaldırıldı (`grovenhouse.com` A kayıtları silindiği için 301 gerekmedi).
7. [x] Repo: `AlphaTerminal/README.md`, `documents/API_ENDPOINTS.md` adresleri; Generator'da [deploy/alphaterminal.md](deploy/alphaterminal.md), [hostinger-dns.md](hostinger-dns.md).

### CeyizDefterim: sharedframe.com → egelifesciences.com

DNS adımları, mobil `.env.prod` ve sunucu geçişi tamamlandı (2026-12-18).

1. [x] Hostinger (egelifesciences.com): `ceyiz-api`, `ceyiz-admin` → A `49.13.143.139` (DNS doğrulandı).
2. [x] `CeyizDefterim/docker-compose.server.yml` ve nginx dosyası: yeni adlar; sertifika (`ceyiz-egelifesciences`).
3. [x] `CeyizDefterim/apps/mobile/.env.prod` `API_URL=https://ceyiz-api.egelifesciences.com` (bugün yanlışlıkla Varlik360'a gidiyor).
4. [x] Hostinger (sharedframe.com): `ceyiz-api`, `ceyiz-admin` kayıtlarını sil.

### Erişim bilgileri Generator'da

- [x] Deploy betikleri ve Jenkinsfile'lar sunucu adresini Generator'dan okur (`Generator/infra/hosts.env`, Jenkins aynı Mac'te); projelerdeki sabit IP'ler kalkar ([access.md](access.md) tablosu).
- [x] Gizli dosyalar `Generator/secrets/`'e taşındı, projelerde symlink kaldı; git'te izlenenler çıkarıldı (commit bekliyor). Bkz. [access.md](access.md).
- [ ] Git geçmişinde kalan anahtarları yenile: Firebase servis hesabı anahtarı, App Store Connect API anahtarı (`S9XS58AJBT`), AlphaTerminal e2e hesap şifreleri.

## Faz 3 — Temizlik ve belgeler

- [x] En son, staging çalışır olduktan sonra: bu bilgisayardaki yerel SharedFrame stack'i ve DB'si silinir (`docker compose -p sharedframe down -v`, `sharedframe_api-logs`/`worker-logs` dahil temizlendi; kalan konteyner/volume 0). Geri alınamaz.

- [x] `servers.md`: yeni yerleşim, portlar, bellek ve disk ölçümü (A %34, B %54).
- [x] [deploy/sharedframe.md](deploy/sharedframe.md), [deploy/varlik360.md](deploy/varlik360.md), [deploy/ceyizdefterim.md](deploy/ceyizdefterim.md): sunucu adları ve `hosts.env` referansları.
- [-] ~~CeyizDefterim'e de aynı branch akışı~~: yapılmayacak (karar 2026-12-18). Gerekirse SharedFrame'deki yapı örnek alınır (deploy.sh'leri aynı kalıpta).

## Faz 4 — Jenkins CI/CD (en son)

Taşıma ve domain değişiklikleri bittikten sonra Jenkins job'ları ve deploy kodu yeni yerleşime göre güncellenir. Jenkins bu Mac'te (`http://127.0.0.1:8080`); bugün job'lar: `alphaterminal`, `sharedframe`, `varlik360`.

| Job | Branch | Hedef | Yapılacak |
| --- | --- | --- | --- |
| `sharedframe` | `main` | A `/opt/sharedframe` | `deploy.sh` prod hedefi A; prod'da mailpit yok |
| `sharedframe-staging` (yeni) | `staging` | B `/opt/sharedframe-staging` | Yeni job, aynı `Jenkinsfile`; ortam `GIT_BRANCH`'ten |
| `alphaterminal` | `main` | A | Jenkinsfile'daki sabit `root@138.199.239.103` → ortak host ayarı; yeni domain |
| `varlik360` | `main` | A | Jenkinsfile'daki sabit IP → ortak host ayarı |
| `ceyizdefterim` (yeni) | `main` | B `/opt/ceyizdefterim` | Job kurulumu ([deploy/ceyizdefterim.md](deploy/ceyizdefterim.md)); yeni domain |

- [x] Ortak host ayarı: `Generator/infra/hosts.env` (A / B adresleri); Jenkinsfile'lar ve `deploy.sh`'ler buradan okur, projelerde IP kalmaz.
- [ ] `sharedframe-staging` ve `ceyizdefterim` Jenkins job'ları oluşturuldu (`~/.jenkins/jobs/`); tüm repolar commit/push edilip `staging` branch'i açılınca 5 job bir kez elle çalıştırılıp doğrulanır.

## Faz 5 — Domainleri kullanan uç noktaların güncellenmesi (en son)

DNS 2026-12-18'de hedef hâline çekildi ([domains.md](domains.md)); `grovenhouse.com` silindi ve sunucu tarafı da aynı gün güncellendi.

### Yerel (yapıldı, 2026-12-18)

- [x] Varlik360 yerel `.env` (`Generator/secrets/varlik360/local/.env`): `ALPHA_TERMINAL_API_URL=https://alpha.egelifesciences.com`
- [x] Varlik360 `tests/e2e/.env.example`: aynı adres
- [x] CeyizDefterim mobil `apps/mobile/.env.prod`: `API_URL = https://ceyiz-api.egelifesciences.com` (yeni mobil sürümle yayına çıkar)

### Sunucu (yapıldı, 2026-12-18)

1. [x] **AlphaTerminal (A):** nginx `stockexchange` → `alpha.egelifesciences.com` / `alpha-admin.egelifesciences.com`; `certbot --nginx` tamam.
2. [x] **AlphaTerminal (A) `.env`:** `CORS_ORIGINS` `alpha.egelifesciences.com` / `alpha-admin.egelifesciences.com`; `api` ve `jobs` yenilendi.
3. [x] **Varlik360 (A) `.env`:** `ALPHA_TERMINAL_API_URL=https://alpha.egelifesciences.com`; `pm2 restart varlik360 --update-env`.
4. [x] **CeyizDefterim (B):** repo `docker-compose.server.yml` (`Cors__Origins__0`, admin `VITE_API_BASE_URL`) → `ceyiz-*.egelifesciences.com`; nginx `ceyiz.conf` + `ceyiz-egelifesciences` sertifikası; `scripts/deploy.sh all` tamam.
5. [x] Değişen sunucu `.env`'lerini `Generator/secrets/servers/` kopyalarına al (`A/stockexchange/.env`, `A/varlik360/.env`).
6. [ ] Kontrol: alpha web/admin/API ve Ceyiz API/admin HTTPS kontrolleri geçti; tarayıcıdan giriş ve Varlik360 mobil fon/hisse ekranları kullanıcı tarafından doğrulanacak.
7. [x] Belgeler: AlphaTerminal `README.md`, `documents/API_ENDPOINTS.md`, [deploy/alphaterminal.md](deploy/alphaterminal.md), [hostinger-dns.md](hostinger-dns.md), [deploy/ceyizdefterim.md](deploy/ceyizdefterim.md), [domains.md](domains.md), [servers.md](servers.md).

Değişmeyenler: Varlik360 mobil ve admin (`egelifesciences.com`), AlphaTerminal → Varlik360 webhook'ları, AlphaTerminal web / admin build'i (aynı origin), SharedFrame (`sharedframe.com`).

İleride Varlik360 mobil güncellenebilirse API'yi `api.egelifesciences.com`'a almak isteğe bağlı; bugün gerek yok.

## Faz 6 — Dosya düzeni ve eski kalıntıların temizliği

Sunucular harf (A / B) ile değil IP'siyle anılır: `138.199.239.103` (prod), `49.13.143.139` (test).

### Adlandırma (yapıldı, 2026-12-18)

- [x] Belgelerde ve proje yorumlarında "Server A / B" yerine IP.
- [x] `Generator/secrets` proje başına düzenlendi (2026-12-18): `<proje>/local/` (yerel, projedeki symlink'ler buraya bakar) ve `<proje>/prod-<IP>/`, `staging-<IP>/`, `test-<IP>/` (sunucu kopyaları); `apple/`, `jenkins/` ortak. Ayrıntı: [access.md](access.md).
- [x] `Generator/infra/hosts.env`: `PROD_SERVER_HOST` / `PROD_SERVER_IP`, `TEST_SERVER_HOST` / `TEST_SERVER_IP`; Jenkinsfile'lar ve betikler yeni adları kullanır.
- [x] AlphaTerminal sunucu dizini `/var/www/stockexchange` → `/var/www/alphaterminal`, nginx sitesi `stockexchange` → `alphaterminal`, konteynerler yeni yoldan yeniden oluşturuldu; secrets klasörü `alphaterminal`. Uygulama kodundaki `stockexchange` oturum öneki (tarayıcı localStorage) bilerek değişmedi: değişirse bütün kullanıcıların oturumu kapanır.

### Kalıntılar

- [x] `Generator/secrets/servers/B/sharedframe/` silindi (prod kopyasıyla aynıydı).
- [x] Kullanılmayan sertifikalar silindi: 138.199.239.103 `grovenhouse.com`; 49.13.143.139 `ceyiz`, `grovenhouse.com`, `sharedframe.com`.
- [x] Projelerdeki eski adresler (grovenhouse.com) yeni adreslere çevrildi; `partners.grovenhouse.com` e-posta etiketi bilerek kaldı (DB kayıtları).
- [x] 49.13.143.139'daki eski SharedFrame prod image'ları silindi; deploy sonrası Docker temizliği; UFW `5080` / `5173` silindi.
- [x] Geçiş kalıntıları silindi (2026-12-18, Jenkins'te AlphaTerminal #2, Varlik360 #2, CeyizDefterim #1 başarılı): 138.199.239.103'teki `/var/www/stockexchange` symlink'i ve `sites-available/stockexchange`; `hosts.env`'deki eski `SERVER_A_*` / `SERVER_B_*` takma adları.
- [x] AlphaTerminal prod imajı Python 3.14 (yereldeki gibi); Jenkins testleri prod sunucusunda çok yavaş olduğu için Mac'te geçici Mongo ile çalışır (AlphaTerminal `d8f49e7`).
- [ ] 2026-12-25'ten sonra (bir hafta sorunsuz geçerse): 49.13.143.139'da eski SharedFrame prod `/opt/sharedframe`, `sharedframe_*` volume'ları, `/root/sharedframe-migration-2026-12-18.dump`.
- [x] 49.13.143.139'daki kullanılmayan `neosdanismanlik.net` sitesi (`/var/www/neos`, sertifika) silindi (2026-12-18).

## Açık konular

- Prod `Stripe__WebhookSecret` yerel `.env`'deki değerle aynı (büyük olasılıkla Stripe CLI secret'ı). Prod canlı ödemeye geçmeden prod Dashboard endpoint'inin kendi `whsec_`'i yazılmalı; Faz 1/2 review'ında kontrol.
- Panel işleri yapıldı (2026-12-18): R2 `sharedframe-test-media` staging için kullanılıyor (CORS'a staging adresleri eklendi), Stripe test modunda `sharedframe-staging` webhook'u, Google OAuth'a `https://staging.sharedframe.com`.
- [x] sharedframe.com kök (`@`) kaydı 138.199.239.103 (2026-12-18). Panel ve zone dosyası doğru; büyük genel DNS'ler (1.1.1.1, 8.8.8.8, 9.9.9.9, OpenDNS) 138.199.239.103 veriyor, site HTTPS ile açılıyor. Hostinger'ın ns1/ns2'sinin bazı düğümleri bir süre eski değeri döndü.
- [x] AlphaTerminal API artık yalnız `127.0.0.1:8765` (2026-12-18): sunucuda `ops/.env` `API_PORT=127.0.0.1:8765`, repo varsayılanı da (`ops/docker-compose.yml`, `.env.example`; Mongo varsayılanı `127.0.0.1:27017`). Dışarıdan kapalı, nginx üzerinden çalışıyor.
- [x] Faz 2 review eksikleri kapatıldı (2026-12-18): Faz 1/2 SharedFrame'de `main`'e commit edildi (`fd1212c`), yerel `staging` branch'i açıldı (GitHub'a push: kullanıcı, GitHub Desktop); yerel `.env` staging DB + Mailpit tüneline bağlandı ve tünelle doğrulandı (eski Gmail ayarı yorum satırında).
- 2026-12-18 Faz 4 review — job'lar çalıştırılmadan önce:
  - [x] Varlik360 mobil push anahtarı hazır (2026-12-18): `Generator/secrets/jenkins/varlik360-github-write`, GitHub'da yazma yetkili deploy key; Jenkinsfile ID'si `varlik360-github-write` (commit + push bekliyor). Jenkins'e girişi kullanıcı yapar.
  - Jenkins'te hiç kayıtlı kimlik bilgisi yok (`~/.jenkins/credentials.xml` yok). Jenkinsfile'ların beklediği `github-ssh-key`, `stockexchange-ssh-key`, `firebase-token`, `mac-login-pass` eksik: Varlik360 mobil sürüm aşaması ve `ceyizdefterim` job'u bunlarsız çalışmaz.
  - [x] CeyizDefterim deploy key'i eklendi (2026-12-18): `~/.ssh/id_ed25519_ceyizdefterim`, GitHub'da salt-okunur "jenkins-local (Mac)", alias `github-ceyizdefterim`; job adresi buna çevrildi, Jenkins yeniden başlatıldı.
  - [x] Tüm repolar commit + push edildi, SharedFrame `staging` GitHub'da (2026-12-18).
  - Son çalışan build'ler: `sharedframe` #4 (2026-12-15, taşıma öncesi), `varlik360` #1 (2026-12-16, repo erişimi hatası; erişim şimdi çalışıyor). `alphaterminal`, `ceyizdefterim`, `sharedframe-staging` hiç çalışmadı.
- 2026-12-18 Faz 5 review: sunucu tarafı tamam (alpha / ceyiz adresleri HTTPS ve CORS ile çalışıyor; Varlik360 `.env` + PM2 yenilenmiş; Generator'daki sunucu `.env` kopyaları sunucularla aynı). Kalan: tarayıcıdan giriş ve Varlik360 mobil fon / hisse ekranları kullanıcı kontrolü; test belgelerinde (`tests/e2e/test-scenarios.md` iki projede) eski grovenhouse adresleri (Faz 6).
