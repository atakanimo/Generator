# M1 Varlik360 (Express + MongoDB)

Depo: `../Varlik360-Backend-Admin-App`. Önce [README](README.md)'deki ortak kurallar.

## 1.1 Log çekirdeği

- [x] `src/core/logging/*` ve `response.helper.ts` asset'le eşitlendi. `list-pagination.schema.ts` farkı proje sınırı olduğu için yazılmadı. İstek logu artık gövdeyi yazmıyor, sorgudaki token maskeleniyor.
- [x] `.env`: `SERVICE_NAME=varlik-backend`, `LOG_DIR`, `LOG_RETENTION_DAYS=30`, `AUDIT_RETENTION_DAYS=365`
- [x] Logs sayfası (`src/modules/logs`) ve metrikler (`metrics.jsonl.helper.ts`) yeni satırları okuyor (koda bakıldı; satır biçimi aynı, yalnız `http.request` satırları kalktı)
- [x] **Sunucu `.env`'i** (`/var/www/varlik360/.env`, 2026-12-16): `SERVICE_NAME=varlik-backend`, `LOG_DIR`, `LOG_RETENTION_DAYS=30`, `AUDIT_RETENTION_DAYS=365` eklendi; yedek `.env.bak-20261216`. Çalışan süreç değişmedi, deploy'daki `pm2 restart --update-env` ile okunur.

## 1.2 İşlem kaydına geçiş

- [x] Eski `src/modules/audit-log`, `audit-log.middleware.ts` ve `app.ts` bağlantısı kaldırıldı; `requestLogger` yerine `requestLogMiddleware`
- [x] `host.mjs logging … --apply` yazdı; auth servisi aktörü elle bağlıyor
- [x] Üretilen normal route'larda `authMiddleware` duruyor, route sayısı ve yanıt biçimi değişmedi
- [x] `Transactions` kaydı `transactions.*` adıyla yazılıyor (`auditName` üretilen koddan, Mongoose `modelName` kullanılmıyor)
- [x] Tabanı atlayıp doğrudan modele yazan servisler (`ip-blacklist`, `daily-portfolio`, `symbols-webhook`, `fund-daily-metrics`, `revenuecat`): admin uçlarında ad route'tan çıkıyor, webhook'larda kullanıcı yok ve yazılmıyor; kaybolan kullanıcı işlemi yok

## 1.3 Eylem adları

CRUD adını ortak taban bildirir. Custom uçlar adını **kendisi** bildirir (custom uç kuralı).

| Uç | Ad |
| --- | --- |
| `POST /transactions/custom-create` | `transaction.customCreate` (serviste) |
| `PUT /userAssetCategories` | `userAssetCategories.put` |
| `POST /deep-dive/reports` | `deepDive.report.create`, `resource` = ticker |
| `GET` deep-dive tarama ve PDF, `GET` quotes overview | `deepDive.scan`, `deepDive.report.pdf`, `quotes.overview` |
| `POST /users/device`, `/device/remove` | `users.device`, `users.device.remove` |
| `POST /notifications/read-all`, admin `/send` | `notifications.readAll`, `notifications.send` |
| `POST /symbols/claimMissingSymbols` | `symbols.claimMissingSymbols` |
| `POST /quotes/bulk`, `/news/portfolio`, `/asset/get-asset-price`, `/userAssetCategories/symbols`, `/userWatchList/get-all-with-price-values` | `skipAudit()` (okuma) |

- [x] Tablodaki uçların hepsi adını açıkça bildiriyor ya da `skipAudit()` çağırıyor. 2026-12-16 review: `PUT /userAssetCategories` içeride `updateById` çağırdığı için `userAssetCategories.update`, `POST /users/device` ilk çağrıda seed yüzünden `userAssetCategories.create` yazılıyordu; izleme listesi her açılışta kaydediliyordu. Düzeltildi.
- [x] İşlem ve izleme listesi kaydında sembolün kodu `details.symbol`
- [x] Webhook'lar kaydedilmiyor

## 1.4 Eski logların silinmesi (göç yok)

`scripts/purge-legacy-logs.ts`: `auditlogs` koleksiyonunu ve `LOG_DIR` altındaki her şeyi siler. Varsayılan kuru çalışmadır, `--apply` siler. `auditlogs` yoksa hiçbir şey silmez (yanlışlıkla tekrar çalışırsa yeni loglar kalır). Eski göç betiği (`migrate-audit-logs.ts`) silindi.

- [ ] İlk deploy'da, `yarn build`'den sonra ve `pm2 restart`'tan **önce** sunucuda bir kez: önce kuru çalışma, çıktı kullanıcıya gösterilir, sonra `--apply`. Jenkinsfile'a eklenmez (tek seferlik).
- [x] Yerel kopyada kuru çalışma ve `--apply` denendi (2026-12-16, geçici Mongo + geçici `LOG_DIR`): kuru çalışma 3 `auditlogs` kaydını ve 2 öğeyi yazdı, hiçbir şey silmedi; `--apply` ikisini de sildi, `audit_logs` kaldı; ikinci çalıştırma "`auditlogs` yok" dedi, yeni dosya kaldı.

## Kabul

- [x] Typecheck (`npx tsc --noEmit`) geçiyor. Test betiği yok.
- [ ] `logging-scenarios.mjs` projenin kopyasında geçiyor
- [ ] Admin'de "İşlem kayıtları" ekranı yeni kayıtları gösteriyor
- [ ] Mobil uygulamada giriş, işlem ekleme ve izleme listesi denendi; izleme listesi açılınca kayıt oluşmuyor

Not: `logging-scenarios.mjs` doğrudan koşulmuyor; `express-bootstrap` kapısının kütüphanesi. Yeni kurulan test host'una `addCustomEndpoint` ile `Users` modülüne uç ekleyip senaryoları çağırıyor; Varlik360 kopyasında desteklenen bir çalıştırma yolu yok, koşulmadı.
Not: "İşlem kayıtları" ekranı tarayıcıda açılmadı. Doğrulanan: `apps/admin/src/modules/audit-logs/audit-logs.generated.config.ts` (`label: 'İşlem kayıtları'`, endpoint `/api/audit-logs/admin`) `resources.generated.ts`'te kayıtlı; `apps/admin` `tsc -b` ve `vite build` geçiyor; admin API `POST /api/coins/audit-logs/admin/get-all` yeni kayıtları `actorEmail` dolu döndürüyor, normal kullanıcıya 403.
Not: Mobil uygulama çalıştırılmadı. `apps/mobile/src` ve `App.tsx`'te `audit` geçmiyor; geçişte hiçbir route kaldırılmadı (eski `audit-log` modülünün route'u yoktu), mobilin çağırdığı uç kaybolmadı.

### Yerel doğrulama 2026-12-16

Proje kopyası (scratch, `node_modules` bağlantı) + yalnız test değerli `.env` (`MONGODB_URI=mongodb://localhost:27098/varlik_test`, `ISPRODUCTION=false`, `MAIL_SERVICE_ENABLED=false`, `ALPHA_TERMINAL_API_URL=http://127.0.0.1:9`, Firebase yok), `docker mongo:7`. Gerçek DB ve sunucuya bağlanılmadı.

| İstek | `audit_logs` |
| --- | --- |
| `POST /api/auth/login` (user, admin) | `auth.login` |
| `POST /api/users/device` | `users.device` |
| `PUT /api/userAssetCategories` | `userAssetCategories.put` |
| `POST /api/transactions/custom-create` | `transaction.customCreate`, `details.symbol` = `BTCUSDT` |
| `POST /api/transactions/admin/create` | `transactions.create`, `resource` = id |
| `POST /api/notifications/read-all` | `notifications.readAll` |
| `POST /api/userWatchList/get-all-with-price-values`, `POST /api/userAssetCategories/symbols` (`skipAudit`), hatalı giriş (401), admin audit listesi | kayıt yok |

Her satırda `actorUserId`, `actorRole`, `ip`, `requestId` dolu. `logs/app/<gün>.jsonl`: 16 `http.response` satırı, hepsi `service: "varlik-backend"`, `http.request` ve gövde yok, şifre / FCM token yazılmamış, `?token=` → `[redacted]`.
Not: `POST /api/asset/get-asset-price` yerelde 503 ("Symbol type is not registered for price lookup", dış fiyat servisi) döndü; başarılı `skipAudit` okuması `userAssetCategories/symbols` ile denendi.
Not: `transactions.update` denenemedi: kural "işlem sonrası miktar negatif" diye 400 döndü (başarısız istek kaydedilmez).

## Review 2026-12-16

Düzeltilenler yukarıda. Kapsam dışı, karar bekleyen:

- (Karar: bilinçli, kalıyor; aşağıdaki "symbolsCrud testi".) `customCreate`, `subscriptionGate`, `fund-daily-metrics` ve `symbols-webhook` `Symbols.*` yerine `symbolsCrud.*` kullanıyor: sembol bulunamazsa artık `NOT_FOUND` dönüyor, webhook öğe sırası değişebilir. Bu geçişin parçası değil; bilinçli mi, kontrol edilmeli.
- [x] Admin API yolu `/api/coins/audit-logs/admin` → `/api/audit-logs/admin` (2026-12-16). Neden: Generator `parseBaseUrlFromBackend` ilk `/api/...` mount'un ilk iki parçasını önek sayıyordu (`/api/coins`); artık yalnız sürüm parçası (`/api/v1`) öneke girer. Admin config yeniden üretildi.
- `apps/mobile/ios/Podfile.lock` değişikliği bu işle ilgisiz.
- [x] Boş DB'de `seedAuth` ilk admini kuramıyordu (`deviceLanguageTag` zorunlu, varsayılan yoktu). Manifest'e `default: "tr-TR"` eklendi, `Users` yeniden üretildi (model ve oluşturma şemaları; güncellemede varsayılan yok). Seed biçimindeki belge doğrulamadan geçiyor.

### symbolsCrud testi 2026-12-16

Güncel `src` kopyası, geçici Mongo, test `.env` (webhook secret'ları test değeri). `tsc --noEmit` geçiyor. Hata yok; dört servis çalışıyor.

- `custom-create`: BUY oluşuyor. SELL (USD, USD Döviz sembolü var) → iki kayıt (SELL + otomatik nakit BUY, not "…(BTCUSDT)"), `realizedPnL` doğru. SELL (EUR, nakit sembolü yok) → yalnız SELL, hata yok. Audit `transaction.customCreate`, `details.symbol` dolu.
- Olmayan sembol: SELL artık 404 `NOT_FOUND`, kayıt yazılmıyor (eskiden SELL yazılırdı). **BUY ise hâlâ kayıt yazıyor** (200, `details` boş). Bu `symbolsCrud` değişikliğinden değil: BUY yolu sembolü hiç okumuyor, eskiden de böyleydi. En küçük düzeltme: `customCreate` başında `const target = await symbolsCrud.getById(String(data.symbolId), {}, { projection: 'currency value' }); if (!target.isSuccess) return target;` ve SELL dalında bu sonucu yeniden kullanmak. Uygulanmadı.
- [x] Kapatıldı (2026-12-16): `customCreate` sembolü başta bir kez `symbolsCrud.getById` ile okuyor; yoksa BUY ve SELL `NOT_FOUND` döner, hiçbir şey yazılmaz. `details.symbol` ve SELL nakit adımı aynı okumayı kullanır. Geçici DB'de 5 senaryo geçti (BUY var/yok, SELL USD nakitli, SELL EUR nakitsiz, SELL yok).
- [x] `transactionType` büyük/küçük harf (2026-12-16): manifest'te enum (`BUY`, `SELL`) + `uppercase`, `Transactions` yeniden üretildi. Model büyük harfe çevirip başka değeri reddediyor; istek şemaları `z.enum`, küçük harf 400; liste filtresi tam eşleşme (`$in`). Geçici DB'de custom-create, admin create, liste ve model düzeyi denendi, hepsi geçti. Not: prod'da küçük harfli eski kayıt varsa yeni filtre bulmaz; prod verisi kontrol edilmedi.
- [x] Admin `Transactions` config'i yeniden üretildi (2026-12-16): `transactionType` artık `enum` (BUY/SELL) filtresi; eski `regex` filtresi yeni şemada 400 alırdı. Admin `tsc -b` temiz.
- [x] Eski `system/logs` okuma yedeği kaldırıldı (2026-12-17): Generator asset'i `daily-log-file-path.ts` artık yalnız `{LOG_DIR}/app|jobs` okuyor, `getLegacy*` export'ları ve iskeletteki `.gitignore` satırı silindi; Varlık'a `assets-sync` ile iki dosya yazıldı. Sunucuda `system/logs` yoktu. `tsc` temiz, `/api/admin/logs` yerelde denendi.
- Not: `transactionType` büyük harf (`BUY`/`SELL`) bekleniyor; küçük harf `sell` SELL dalına girmeden kayıt olarak yazılıyor (modelde enum yok). Eski davranış.
- `trFundNotification` (`POST /userWatchList/create`): fon + bildirim, free → 460 "Premium gerektirir"; premium → oluşuyor; bildirim kapalı → oluşuyor; fon olmayan → oluşuyor; olmayan sembol + bildirim → 404 `NOT_FOUND` (eskiden geçerdi); bildirim kapalıyken olmayan sembol hâlâ kaydediliyor.
- Fon webhook'u (`POST /api/webhooks/fund-daily-metrics/price-sync`): 170 bilinen + 25 bilinmeyen → `fundCount` 170, `skippedUnknownTickerCount` 25, 170 satır yazıldı; `find`'da gizli sınır yok. Yanlış secret 403.
- Sembol webhook'u (`POST /api/webhooks/symbols/bulk-upsert`): 3 yeni + 2 var → `upserted 3 / modified 2`, `items` 5, `symbolTypeId` populate (`id, value, displayText`), `.FON` soneki atılıyor. Biçim aynı (`AtaResponse` → `toWire`, eskiden de `id`). Sıra değişti: artık `createdAt` azalan (yeniler önce), eskiden sırasız (pratikte `_id` artan).

## Deploy (2026-12-17)

- [x] 8 commit push edildi (`f3c47f9`…`9bf7056`). Sunucuda Jenkins'in backend + admin adımları elle çalıştırıldı (mobil aşamalar yok), `pm2 restart`, health 200.
- [x] Purge: kuru çalışma (`auditlogs` 177 kayıt, `logs/` app + jobs) → `--apply` → tekrar çalıştırma no-op. Not: klasör silinince çalışan süreç `logs/app`'i yeniden oluşturmadı; ikinci `pm2 restart` ile düzeldi (Generator yazıcısında düzeltilecek).
