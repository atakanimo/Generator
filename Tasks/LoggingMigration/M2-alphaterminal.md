# M2 AlphaTerminal (Python + MongoDB)

Depo: `../AlphaTerminal`. Önce [README](README.md)'deki ortak kurallar.

## Bugün

- İşlem kaydı: `modules/audit_logs` (`ActivityLogMiddleware`, 37 uçluk `ROUTE_SPECS` tablosu, 365 gün TTL, admin ekranı). Koleksiyon adı zaten `audit_logs`, alanlar farklı (`at`, `requestId` yok, maskeleme yok).
- İstek logu: `logs/{gün}/api.jsonl`, alanlar `path`, `status`, `traceId`. Okuyanlar: admin trafik grafiği (`modules/ops/admin_router.py`, `count_api_traffic`) ve `modules/ip_blacklist/service.py` (oraya da yazıyor).
- `core/` asset'leri Generator ile aynı. Ortak auth'ta iki dosya geride: `core/auth/social.py`, `modules/auth/service.py`.

## 2.1 Hazırlık

- [x] Auth dosyaları güncellendi (`host.mjs generate`), `pytest` geçiyor. Loglamadan ayrı adım, farklar karışmasın.

## 2.2 İstek logu

- [x] `core/logging/` projede var ve asset'le çakışıyor
  Çözüm: `setup.py` ve `__init__.py` asset'in kendisi (assets-sync, başlıklı); projenin `get_logger`'ı ve `LOG_LEVEL` / `LOG_JSON` ayarı yeni `core/logging/console.py`'de (`configure_app_logging`). `setup.py` import eden 8 dosya `console`'a döndü. (`setup.py`, `__init__.py`). Projenin kendi dosyaları (`job_events`, `job_log_reader`, `llm_*`, `screen_events` …) korunur, çakışan ikisi birleştirilir.
- [x] `ApiJsonlAccessMiddleware` yerine `RequestLogMiddleware`
  `LOG_API_JSONL_ENABLED` kaldırıldı (`extra=ignore`, eski `.env` satırı hata vermez).
- [x] `count_api_traffic` yalnız yeni yolu ve adları okuyor (`logs/app/{gün}.jsonl`, `event == "http.response"`). Eski dosyalar silindiği için eski biçim okunmaz.
- [x] `ip_blacklist` yazımı yeni yazıcıyla
  Satır `event = ip_blacklist.auto_probe` (requestId = 403 yanıtının traceId'si); trafik grafiği yalnız `http.response` saydığı için bu satır grafiğe girmez.
- [x] Job ve screener logları (`jobs.jsonl`, `screener.jsonl`) yerinde kalır
  Not: worker `configure_logging(category="job")` çağırmıyor; kendi `configure_scheduler_logging`'i duruyor, `logs/jobs/` kullanılmıyor (bilinçli, job okuyucuları etkilenmesin)., okuyucuları etkilenmez; silme betiği bunlara dokunmaz
- [x] `configure_logging` projedeki ayarlarla (`LOG_JSON`, `LOG_LEVEL`) uyumlu

## 2.3 İşlem kaydı

- [x] `service.py` içindeki middleware ve `ROUTE_SPECS` kaldırıldı
  `repository.py` (record / list_filtered / eski index'ler / drop_legacy), `model.py` (ActivityEntry, enum) ve `app_state` kullanımı da kaldırıldı. `hooks.py` asset'in `actorEmail` hook'u oldu.; CRUD'u ortak `CrudService` bildiriyor
- [x] Custom uç kuralı:
  31 elle yazılmış uç adını `set_audit` ile bildiriyor (tablo: Teslim notu). Anonim çağrılabilen 4 uç (`quotes.bulk`, `news.portfolio`, `report.view`, `report.recommended`) yeni `core/http/signed_in_audit.py` ile yalnız geçerli token'da kaydeder, yoksa `skip_audit()` (eski davranış: anonim yazılmazdı). Not: `market_pulse.create/update/delete` artık elle yazılmış uç değil; yazmalar üretilen admin CRUD'dan geçiyor ve sözleşme adıyla `marketPulseItems.*` yazılıyor (eski `/admin/market-pulse-items` yolu yok). kaydedilmesi istenen her elle yazılmış uç `set_audit` ile adını bildiriyor (`watchlist.add`, `jobs.trigger`, `market_pulse.create` …); istenmeyen `skip_audit` çağırıyor. Okuma olan `POST`'lar (`screen.run`, `screener.run`, `backtest.run`, `quotes.bulk`, `news.portfolio`) bu projede **kaydedilir** (kullanıcı kararı, 2026-12-16), adlarını `set_audit` ile bildirir.
- [x] Kaydedilen `GET`'ler (`analysis.view`, `report.view`, `deep_dive.view`, `deep_dive.pdf`) adını `set_audit` ile bildiriyor
- [x] Gövdeden alınan bilgiler (`ticker`, `marketCode`) `details` ile yazılıyor
- [x] `auth.impersonate`: aktör **yönetici**
  Aktör çağıran servis hesabı (isteğin doğrulanmış kullanıcısı); rolü sözleşmede `user` (servis hesabı `admin` değil, admin impersonate edemez: 403). `resource` gölge kullanıcı id'si. Test: `test_impersonate_actor_is_caller_resource_is_target`., `resource` hedef kullanıcı; test edildi
- [x] Hatalı giriş (401) işlem kaydına yazılmıyor, JSONL'de duruyor; `auth.refresh` yazılmıyor
- [x] Manifest'teki `AuditLogs` sözleşmeye çevrildi
  Satır SharedFrame'deki sözleşme modeliyle değiştirildi, `workspace.logging = { audit: true }` elle eklendi (yoksa `host.mjs logging` reddediyor).: `action` metin, `actorUserId` metin. Eski `service` rolü yok; servis işleri istek dışında olduğu için kayıt üretmez.
- [x] `host.mjs logging … --apply`
  Elle adımlar yapıldı: `main.py` (middleware'ler, `ensure_audit_indexes`), `deps.py` (`auth_user_id` / `auth_role` hem `get_current_user` hem `get_optional_user`), `.env.example` (4 ayar; `SERVICE_NAME=alpha-terminal`, komutun önerdiği boşluklu ad değil). `.env` depoda yok.

## 2.4 Eski logların silinmesi (göç yok)

Varlik360'taki `scripts/purge-legacy-logs.ts` örnek alınır. Fark: koleksiyon adı aynı (`audit_logs`), bu yüzden koleksiyon silinmez, **içi boşaltılır ve eski index'ler** (`ttl_at`, `idx_actor_at`, `idx_role_at`, `idx_action_at`) kaldırılır; yenilerini uygulama kurar. Tekrar çalışınca yeni kayıtları silmemesi için eski biçimin işareti kontrol edilir (ör. `ttl_at` index'i ya da `at` alanlı kayıt yoksa hiçbir şey yapmaz).

- [x] Eski istek logları (`logs/{gün}/api.jsonl`) silinir
  `scripts/purge_legacy_logs.py` (`uv run python -m scripts.purge_legacy_logs [--apply] [--logs-dir]`).; `jobs.jsonl` ve `screener.jsonl` kalır
- [ ] Sıra: yeni kod başlamadan önce çalışır.
  Not: betik ve docstring'i bunu söylüyor; deploy betiğine (`deploy.sh` / Jenkinsfile) eklenmedi, deploy'u yapan elle çalıştırmalı. Betik yalnız eski biçimli kaydı siler (`at` var ya da `method` yok), yanlış sırada çalışsa da yeni kayda dokunmaz. Üretilen satır modeli eski alanları reddeder; eski kayıt kalırsa admin listesi hata verir.
- [x] Yerel kopyada kuru çalışma ve uygulama denendi
  Geçici Docker Mongo (`mongo:7`, 27099), 5 eski + 1 yeni kayıt, 4 eski index, sahte `logs/`: kuru çalışma hiçbir şey silmedi; `--apply` 5 kayıt + 4 index + 2 `api.jsonl` sildi, yeni kayıt ve `jobs.jsonl` / `screener.jsonl` / `logs/app` / `logs/jobs` kaldı; ikinci çalışma "eski biçim yok", 0 dosya. Gerçek veritabanında çalıştırılmadı.

## 2.5 Testler

- [x] `tests/modules/audit_logs/*` ve `tests/core/test_admin_api.py`
  `test_admin_crud.py` Generator'ın yeni K testiyle değişti, `test_admin_crud_activity.py` (lookup_spec) silindi, `test_activity_log.py` yeniden yazıldı (hatalı giriş kayıtsız, refresh kayıtsız, impersonate aktörü, admin CRUD adı, actorEmail). eski repository'nin `list_filtered` metodunu kullanıyor; yeni yapıya taşındı. Hatalı giriş testi kaydın **oluşmadığını** doğrular.

## Kabul

- [x] `pytest`, `ruff`, `lint-imports` geçiyor
  Not: `ruff check` `scripts/test_a1_a23_integration.py`, `scripts/test_a24_a27_integration.py`'de 2 import sırası hatası veriyor; dosyalara dokunulmadı, bu işten önce de vardı.
- [ ] `logging-scenarios.mjs` projenin kopyasında geçiyor
  Not: çalıştırılmadı (projenin kopyası için hazır bir koşturucu yok; uvicorn + Mongo gerekiyor). Yerine in-process smoke: 404 ve login satırı `logs/app/<gün>.jsonl`'de, `token` sorgusu `[redacted]`, başarılı health yazılmadı.
- [ ] `python-bootstrap.mjs` ve `regen-python.mjs` AlphaTerminal karşılaştırmaları geçiyor
  Not: `--no-docker` ile. `regen-python` geçti (45 PASS, rc 0). `python-bootstrap` tek FAIL: `skeleton test_crud.py = AlphaTerminal` (README'deki bilinen açık; asset'ler 26/26 byte-identical, registry eşit).
- [ ] Admin: "İşlem kayıtları", trafik grafiği ve job logları ekranları açılıp bakıldı
  - 2026-12-17: `AuditLogs` admin config'i `AlphaTerminal/apps/admin`'e yeniden üretildi (yeni alanlar, Türkçe etiketler, endpoint `/api/v1/admin-crud/audit-logs` backend'le aynı). Admin `tsc -b`: yalnız `packages/format`'taki 4 `dayjs` hatası, değişiklikle ilgisiz. Trafik grafiği yeni `{LOG_DIR}/app` dosyasını okuyor; job log ekranı eski `logs/<gün>/jobs.jsonl|jobs.log` düzeniyle çalışıyor (yazıcı ve okuyucu değişmedi). İlgili 8 test geçti. Ekranlar tarayıcıda açılmadı.
  Not: tarayıcıda bakılmadı. API düzeyinde test var (`get-all` yeni satırı `actorEmail` ile döner, trafik ucu yeni dosyayı sayar). Admin `audit-logs.generated.config.ts` yeniden üretilmedi (`host.mjs admin-config … AuditLogs`, frontendPath bu makinede yok).

## Teslim notu (2026-12-16)

Commit yok. Kullanıcının staged altı dosyasına (`core/crud/audit.py`, `core/crud/service.py`, market_data 4 dosya) dokunulmadı; göç bunlarda değişiklik gerektirmedi (asset'le eşitler).

**Değişen dosyalar.** Manifest (`AuditLogs`, `workspace.logging`). Auth: `core/auth/social.py`, `modules/auth/service.py` (§2.1 + audit blokları), `modules/auth/router.py` (`set_audit` adminSetPassword). Yeni asset'ler: `core/audit/*`, `core/logging/{jsonl,middleware,sanitize,settings}.py`; asset ile değişen: `core/logging/{setup,__init__}.py`. Proje: `core/logging/console.py` (yeni), `core/logging/file_jsonl.py` (yalnız trafik okuma), `core/http/signed_in_audit.py` (yeni), `core/config.py`, `api/main.py`, `api/deps.py`, `api/app_state.py`, `modules/audit_logs/{service,repository,model,hooks}.py`, üretilen `audit_logs/*_generated.py` ve 13 modülün `service_generated.py`'si (`audit_name`), `ip_blacklist/service.py`, `ops/admin_router.py`, custom uç dosyaları (aşağıda), `get_logger` import'u değişen 8 dosya, `scripts/purge_legacy_logs.py`, `.env.example`, `documents/LOGGING.MD`, testler (`tests/conftest.py` `LOG_DIR` geçici klasör).

**Uç adları (31 açık `set_audit`).** watchlist.add/update/remove; deep_dive.save/view/pdf; analysis.view (yalnız giriş yapmışta, değilse `skip_audit`); report.view, report.recommended, quotes.bulk, news.portfolio (yalnız geçerli token'da); screen.run, screener.run, backtest.run; auth.impersonate; jobs.trigger/retry; metrics.cache_clear; ohlcv_discontinuity.rewrite/delete/remove_symbol; ohlcv_bars.update; fundamentals.patch/refresh; index_members.add; stocks.sectors_check; admin-crud aksiyonları: prompts.deep_dive.reset, providers.health, reports.watchlist.delete_by_report, symbols.bulkAdd, userSubscriptions.changePlan. Auth uçları tablodan (`auth.login` …), `auth.refresh` yazılmaz. Üretilen admin CRUD `<entity>.<işlem>` (ör. `subscriptionPlans.create`, `users.create`, `marketPulseItems.*`).

**Komutlar.** `host.mjs generate` (kopyada; yalnız 2 auth dosyası değişti) → pytest 1663 geçti / 1 atlandı. `host.mjs logging` raporu temiz → `--apply`. `assets-sync --apply` 2 dosya. Son: `pytest` 1652 geçti / 1 atlandı (geçici Docker Mongo `ALPHA_TEST_MONGO_URI`); `ruff check` src temiz (scripts'te 2 eski hata); `lint-imports` 25 kept / 0 broken; `regen-python --no-docker` rc 0; `python-bootstrap --no-docker` yalnız bilinen test_crud farkı.

**Doğrulanmayan.** Gerçek DB'de betik; admin ekranları tarayıcıda; `logging-scenarios.mjs` projenin kopyasında; Docker'lı gate kısımları; deploy betiğine betiğin eklenmesi.

**Not.** Çalışma sırasında `.generator/manifest.json` index'e alınmış (staged) göründü; bu iş `git add` çalıştırmadı, index'e dokunulmadı.

## Deploy (2026-12-17)

- [x] 8 commit push edildi (`2b82034`…`03148bf`, admin 1.0.18, web 1.0.2). Sunucuda `git pull`, `docker compose up -d --build api jobs`, web + admin build, health 200. Jenkins test aşaması (tam suite) koşulmadı.
- [x] Purge api konteynerinde: 1890 eski kayıt + 4 eski index, 40 `api.jsonl` silindi; tekrar çalıştırma no-op. Yeni `logs/app` ve `logs/jobs` yazılıyor.
