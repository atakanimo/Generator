# M4: Log ve trafik ekranlarını ortaklaştırma

Durum: kod tamam, admin-base 0.1.16 yayında; tarayıcı kontrolü ve commit bekliyor (2026-12-17). Sözleşme `docs/backend/logging.md` §7'de.

## Amaç

Ortak katman bugün yalnız yazıyor: `logs/{app|jobs}/YYYY-MM-DD.jsonl` dosyaları ve `audit_logs` tablosu. Admin'de bunları okuyan uçlar ve ekranlar ise her projede elle yazılmış. Varlık ile Alpha'da aynı iş iki kez yazılmış, .NET projelerinde hiç yok. Hedef: okuma tarafını da Generator üretsin, projelerdeki elle yazılmış kopyalar silinsin. Projeye özgü metrikler projede kalsın.

## Bugün elle yazılmış olanlar

| Parça | Varlık (Express) | Alpha (Python) | SharedFrame / CeyizDefterim (.NET) |
| --- | --- | --- | --- |
| Log görüntüleme (ortak JSONL) | `/api/admin/logs`, `/dates`: `src/modules/logs/*` (185 satır) | yok; Logs sayfası Alpha'ya özel dosyaları okuyor | yok |
| Trafik grafiği (`http.response` sayımı) | `/api/admin/metrics/traffic`: `metrics.jsonl.helper.ts` | `/api/v1/admin/metrics/traffic`: `core/logging/file_jsonl.py` | yok |
| Son job durumları (jobs JSONL'den) | `summary.jobsLatest` (`readJobsLatestFromJsonl`) | `/admin/jobs` (kendi kaydı) | yok |
| Depolama (koleksiyon/tablo boyutu) | `/metrics/storage`, sabit koleksiyon listesi | `/metrics/storage` | yok |
| Projeye özgü | `summary` (kullanıcı sayıları), `business`, `freshness` | `summary`, `business`, `freshness`, `pipeline`, `providers`, `memory-cache` | — |
| Alpha'ya özel log dosyaları | — | `logs/<gün>/jobs.jsonl`, `jobs.log`, `screener.jsonl`, `llm.log` | — |
| Admin ekranları | `pages/Logs` (601 satır), `pages/Metrics` (521 satır) | `pages/Logs` (3 sekme), `pages/Metrics` (667 satır) | yok |

## Kararlar (2026-12-17)

- Ortak olanlar: log görüntüleme (`{api}/admin/logs`, `/dates`), trafik + hata oranı + p95 + yavaş istekler (`{api}/admin/metrics/traffic`), kullanıcı sayıları (`{api}/admin/metrics/users`). Yeni env `SLOW_REQUEST_MS` (1000).
- Depolama ucu ortak değil, projede kalır.
- Yol biçimi bugünküyle aynı: `/api/admin/...`, Python `/api/v1/admin/...`.
- Ekranlar `@atakanimo/ata-admin-base` 0.1.16'da: `AtaLogsPage`, `AtaOpsMetrics`. Paketi kullanıcı yayınlar; yayından sonra her admin'de `yarn.lock` güncellenir.
- Projede kalanlar: `business`, `freshness`, `storage`, Varlık `jobsLatest`, Alpha `pipeline` / `providers` / `memory-cache` / job yönetimi, Alpha'nın job, screener ve LLM log sekmeleri.
- Alpha worker'ı da ortak `logs/jobs` dosyasını yazar (eski `jobs.log` / `jobs.jsonl` sürer).

## Sıra

1. Sözleşme bölümü (`logging.md`) ve Generator asset'leri: Express, Python ve .NET okuyucuları ile uçlar, birim testleri, `logging-off-parity`.
2. `admin-base` ekranları ve admin iskeletine kayıt.
3. Varlık'ın geçişi, sonra Alpha'nın, sonra .NET projelerinin yeniden üretimi.
4. Her projede yalnız ilgili testler; ekranlar tarayıcıda açılarak kontrol edilir.

## Teslim (2026-12-17)

- [x] Express: `src/core/admin-ops/*` asset'i, `retention.ts` `SLOW_REQUEST_MS`; iskelet `app.use('/api/admin', adminOpsRoutes)`. Birim testleri 55/55.
- [x] Python: `core/logging/reader.py`, `api/admin_logs.py`; `JsonlHandler` dışa açıldı. İskelet testleri 33 geçti. `commonLogging.ts` mevcut host'a router satırını öneriyor.
- [x] .NET: `AdminLogEndpoints.cs`, `LogFileReader.cs`, `TrafficMetrics.cs`; `UseCommonLogging` içinde eşlenir, `Program.cs` değişmez. 20 test.
- [x] admin-base 0.1.16: `AtaLogsPage`, `AtaOpsMetrics`, `opsApi`, `dataProvider.get`, `AtaAdminProvider apiBase`. Paket testleri 32, `admin-bootstrap` 34 PASS. **Yayınlanmadı.**
- [x] Varlık: `src/modules/logs` silindi; metrics'ten trafik ve kullanıcı sayıları silindi (`summary` = `jobsLatest`). Admin: eski Logs tablosu, logs servisi, TrafficCharts silindi; Ban IP `detailActions`'ta. `tsc` temiz, geçici Mongo'da canlı deneme 37/37.
- [x] Alpha: `/metrics/traffic` ve `file_jsonl.py` silindi, summary'den kullanıcı sayıları çıktı; worker ortak `logs/jobs`'u da yazıyor. Admin: Metrics `AtaOpsMetrics`, Logs'a 4. sekme "Sistem logları". İlgili testler 50 + 18.
- [x] SharedFrame, CeyizDefterim: uçlar assets-sync ile geldi; admin'e Metrics ve SystemLogs sayfaları. Build 0 hata, 20/20; Ceyiz uçtan uca geçici Postgres'te.
- [x] `logging-off-parity` PASS (2026-12-17, tüm yığınlar). Dört projede `assets-sync --check` eşit (Varlık'ta bu işle ilgisiz eski 2 fark).

Kalanlar:

- [x] `byProvider` (2026-12-17): kullanıcı sayılarına `{ password, google, apple }`; üç yığın + admin-base kartları. Elle yazılmış sayımlar kaldırıldı: SharedFrame `/api/admin/dashboard` artık yalnız job durumları (ana sayfa kartı `useAtaUserMetrics`), CeyizDefterim `/api/admin/stats` yalnız şablon sayıları (e2e I4 ortak uca taşındı). Testler: Express 57/57, Python 9 + Alpha 7, .NET 22 + 21.
- [x] admin-base 0.1.16 yayınlandı (2026-12-17, `npm run release`, web girişi + 2FA). Lock'lar güncellendi: Varlık kök `yarn.lock` (workspace) ve `package-lock.json`, Alpha/SharedFrame/Ceyiz `apps/admin/package-lock.json`. Dört admin yayınlanmış paketle `tsc -b` + `vite build` geçti (Alpha'da yalnız yerelde eksik `packages/format` dayjs'i; sunucuda kurulu).
- [x] Tarayıcı kontrolü (2026-12-17, yerel, geçici Mongo): Varlık ve Alpha'da girişte `audit_logs`'a `auth.login` ve JSONL'e `http.response` yazıldı; Ana sayfa, Metrikler (kullanıcı dağılımı dahil), Sistem logları ve İşlem kayıtları açıldı; Alpha'nın üç özel log sekmesi de açıldı. Konsolda hata yok; admin ekranlarını gezmek işlem kaydı oluşturmadı. SharedFrame ve CeyizDefterim de aynı şekilde (geçici Postgres, `dotnet run`): giriş `audit_logs` + JSONL'e yazıldı, Ana sayfa (SharedFrame kullanıcı kartı ortak uçtan), Metrikler, Loglar, İşlem kayıtları açıldı. Not: .NET'i compose dışında çalıştırırken `Jwt__Issuer` / `Jwt__Audience` verilmezse her korumalı uç 401 döner (test ortamı ayarı, kod hatası değil).
- [x] Yerel ayarlar: Varlık `.env`'e `SLOW_REQUEST_MS=1000`; SharedFrame `launchSettings.json`'a beş log ayarı (compose'da zaten vardı). Alpha'da yerel `.env` yok, Ceyiz `launchSettings.json` tamam.
- [x] Proje dokümanları güncellendi (Varlık `.cursor/Endpoints.md`, `docs/01-proje-altyapisi.md`, `docs/VPS-DEPLOY.md`, kurallar, e2e senaryoları; Alpha `documents/LOGGING.MD`, `API_ENDPOINTS.md`, `FULL_ANALYZE.MD`, `security.md`, `JOBS.md`, `py2_codemod.py` eşlemesi). Varlık e2e H3/H14 ve Swagger `byProvider` düzeltildi; e2e çalıştırılmadı.
- [ ] Alpha worker'da structlog konsol biçimi API'ye benzedi (yan etki).
- [ ] .NET MongoDB sağlayıcısında kullanıcı sayıları denenmedi (yalnız Postgres).
- [ ] İstenirse `logging-scenarios.mjs`'e §7 için 200/403/400 senaryoları.

## Deploy (2026-12-17)

- [x] Varlık, Alpha, CeyizDefterim yayında; SharedFrame push edildi, deploy edilmedi: migration'lar `20261216170046_InitialSchema`'da yeniden birleştirildi, canlı veritabanı önce sıfırlanmalı (`SharedFrame/docs/deploy.md`).
- [x] SharedFrame canlı DB kontrolü (2026-12-17, salt okuma): `__EFMigrationsHistory` zaten yalnız `20261216170046_InitialSchema`; `qr_center_y`, `slot_fonts`, `cover_media_id` ve `audit_logs` var. Canlı şema, yeni migration'dan sıfırdan kurulan şemayla birebir aynı (395 kolon, 113 index, fark yok) → sıfırlama gerekmez. `docs/deploy.md`'deki sıfırlama uyarısı eskidi.
- [x] JSONL yazıcısı: yalnız Express etkileniyordu (açık akış, silinen dosyaya sessizce yazıyordu); en fazla saniyede bir dosya kontrolüyle yeniden açılıyor, testli. Python ve .NET her satırda klasörü kurup dosyayı açtığı için etkilenmiyor. Varlık'a `3035bfc` ile yayınlandı.
- [x] Generator 12 commit'le push edildi (`a72e570`…`4563726`). Commit'lenmeyen: `tsconfig.node.tsbuildinfo` (derleme çıktısı), `yarn.lock` (yalnız Mac dışı isteğe bağlı paket satırları silinmiş; yerel kurulum artığı).
- [x] SharedFrame yayında (2026-12-17, `scripts/deploy.sh all`): API "No migrations were applied", konteynerler sağlıklı, JSONL yazılıyor.
