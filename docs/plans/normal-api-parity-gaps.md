# Normal (mobil) API: üç stack arasındaki farklar

> Durum: **P1, P2, P4 kapandı** (2026-12-22, .NET düzeltmesi): `normal-api` Python ↔ .NET ve Express ↔ .NET 61 PASS, 0 KNOWN, 0 FAIL; `subscription-plans` 53 PASS (`get-all limit above max` dahil); dotnet-d0 smoke `limit > 100 → 100` PASS. `symbols` suite'i (Express ↔ .NET, Varlik360 gerekir) bu koşuda çalıştırılmadı. Bütün görevler kapalı: kural gereği dosya silinebilir (dosya git'te izlenmiyor, silme geri alınamaz; karar kullanıcının).
>
> Önceki durum (2026-12-22, düzeltme öncesi). Kaynak: `contract-parity.mjs --suite normal-api` (61 senaryo), aynı fixture modelleri (`scripts/verify/fixtures/dotnet/models.json`):
> - Python ↔ .NET (`dotnet-e2e.mjs --python-only`): 59 PASS, 2 KNOWN, 0 FAIL (plan [python-normal-api.md](python-normal-api.md)).
> - Express ↔ .NET (`express-normal-e2e.mjs`): 59 PASS, 2 KNOWN, 0 FAIL; senaryo listesi `scripts/verify/out/express-normal/parity-normal-api.log`.
>
> Express ve Python normal API'si 61 senaryonun hepsinde sözleşmeye uyuyor. İki KNOWN farkın ikisi de .NET'te (P1, P2). P3 doğrulandı, hata değil (kapandı). P4 bütün listelerde (`limit` > 100), önceden var olan bir fark.
> Kural: bir görev kapanınca ilgili KNOWN satırı `contract-parity.mjs` `normalApiSuite`'ten silinir, senaryo iki çiftte de PASS olur; bütün görevler kapanınca bu dosya silinir.

## P1. .NET: normal liste sahip alanıyla (`userId`) filtrelemeyi kabul ediyor (kapandı)

| | |
|---|---|
| Senaryo | `note list filter by owner field` (`POST /api/user-notes/get-all { filters: { userId: <B> } }`, A'nın token'ı) |
| Bugün | .NET 200 (filtre yok sayılır: servis `filters with { UserId = null }`); Express 400, Python 400 |
| Sözleşme | api-contract §5: "Ownership alanı: normal API auth'tan alır, body ve **filtreden** atar; admin API body ve filtrede kabul eder". `resolveNormalApi().filterFields` owner alanını içermez; `filters` strict (§3: bilinmeyen anahtar → 400) |
| Sebep | .NET normal ve admin grupları tek `<Entity>Filters` tipini kullanır (`Endpoints.cs.hbs` `ListBody<{{entity}}Filters>`, `dotnetContext.ts` "Filters + sort", ~684. satır) |
| **Karar (2026-12-22, kullanıcı): (a) 400** | Sözleşmedeki "filtreden atar" iki türlü okunuyordu. .NET "sessizce yok say" diye uygulamış ve bunu test ediyor (`scripts/verify/dotnet-d4-ownership-smoke.mjs` 74. satır: `field: userId filter ignored on normal API`). Express ve Python "normal filtrede yok, `filters` strict → 400" diye uygulamış. Seçenekler: (a) 400, iki stack zaten böyle, yalnız .NET değişir; (b) yok say, Express ve Python değişir, §3'teki strict kuralına istisna yazılır. Öneri (a): istemci üreticisi de owner'ı filtre tipine koymuyor; bir istemcinin bunu göndermesi hata. Düzeltmeyle birlikte api-contract §5'e yazılır: "Normal API'de owner alanı filtrede yoktur; gönderilirse `filters` strict kuralıyla 400." |
| Yapılacak | Normal grup için ayrı filtre tipi (`<Entity>NormalFilters` ya da eşdeğeri): alanlar `resolveNormalApi(model).filterFields`'ten (owner yok). Admin filtreleri değişmez. Validator ve servis imzası iki tipi taşır; `filters with { UserId = null }` gereksiz kalır. d4 smoke 74. satır 400 bekleyecek şekilde değişir |
| Dosyalar | `src/main/generators/dotnet-efcore/dotnetContext.ts`, `src/main/templates/backend-dotnet-efcore/Api/Endpoints.cs.hbs` ve Application şablonları (filtre / servis / validator), `scripts/verify/dotnet-d4-ownership-smoke.mjs` |
| Kabul | `normal-api` `note list filter by owner field` iki çiftte (python,dotnet ve express,dotnet) PASS, KNOWN satırı silinmiş; `golden-models` ve `symbols` suite'leri ile `dotnet-e2e` değişmeden geçer |
| Uygulanan | Normal filtreler admin'den farklıysa `<E>NormalFilters` (+ `ToFilters()`, `partial void MapCustom`) ve `<E>NormalListBodyValidator`; normal `get-all` onu bağlar, `ListBody<<E>Filters>`'a çevirip servise verir (servis / hook imzaları değişmedi). Alanlar Python'daki gibi: admin filtre satırlarından `id`, zaman damgaları ve `filterFields`. d4 smoke 400 bekliyor |

## P2. .NET: normal liste `searchable` olmayan alanla filtrelemeye izin veriyor (kapandı)

| | |
|---|---|
| Senaryo | `reminders filter by field without \`searchable\`` (`POST /api/reminders/get-all { filters: { code: 'x' } }`, public) |
| Bugün | .NET 200; Express 400, Python 400 |
| Sözleşme | Normal API filtreleri = `resolveNormalApi().filterFields` (`src/shared/normalApi.ts`: `filter.searchable === true`, `hidden` değil, owner değil); istemci üreticisi de bu listeyi okur, yani .NET istemcinin bilmediği bir filtreyi kabul ediyor |
| Sebep | .NET normal API admin filtre kuralını kullanır: `searchable !== false` (`dotnetContext.ts` ~688. satır) |
| Yapılacak | P1'den bağımsız: P1 hangi yönde kapanırsa kapansın, normal filtre tipi `filterFields`'ten kurulunca kapanır; admin filtre kuralı (`searchable !== false`) değişmez. Zaman damgaları (`createdAt` / `updatedAt`) için normal tarafta Express'in kuralı esas alınır (`mongoAuditFields`; fark çıkarsa senaryo eklenir) |
| Dosyalar | P1 ile aynı |
| Kabul | `normal-api` `reminders filter by field without \`searchable\`` iki çiftte PASS, KNOWN satırı silinmiş; `filter-determinism.mjs` geçer |

## P3. Express model editörü yolu: erişim ve populate bayrakları (kapandı, hata değil)

Doğrulandı (2026-12-22): uygulamanın gerçek akışında bayraklar korunuyor. Generate, şema tasarımcısının modeliyle üretir, sonra `project:writeWorkspaceManifest` (`recordWorkspaceManifestUpsert`, `SchemaDesignPage.tsx` `handleGenerate`) bu modeli manifest satırı olarak saklar; editör modeli dosya + manifest satırıyla açar (`loadModelForEditor` → `mergeModel`). İlk koşudaki 10 FAIL, betiğin bu kaydetme adımını atlamasındandı.

`express-normal-e2e.mjs` artık bu akışı izler: `createModel` + `reconcileModelFromDisk` → `loadModelForEditor` + tasarımcıdaki bayraklar → `generateBackend` → `recordWorkspaceManifestUpsert` → bütün modeller yeniden açılır (`UserNotes.pinned` `adminOnly`, `UserNotes.userId` populate, `Documents.content` `detailOnly`, `Templates.eventTypeId` populate korunmuş: PASS) ve fixture'dan hiçbir şey eklenmeden yeniden üretilir → parity 59 PASS, 2 KNOWN, 0 FAIL.

## P4. Liste `limit` en çok 100'ü aşınca: Express / Python 100'e indiriyor, .NET 400 (kapandı)

Normal API'ye özgü değil: admin ve normal listeler aynı liste gövdesini kullanır. Python oturumunun bildirdiği, bu işten önce de var olan fark.

| | |
|---|---|
| Senaryo | `subscription-plans` suite'i `get-all limit above max` (`{ limit: 500 }`): Python ↔ .NET FAIL (`out/dotnet/reference/parity-subscription-plans.log`). `symbols` suite'inde de aynı senaryo var (Express ↔ .NET) |
| Bugün | Express 200, `currentLimit: 100` (`src/generator-assets/express-mongoose/pagination/pagination.helper.ts`: `Math.min(…, MAX_LIST_LIMIT)`); Python 200, `currentLimit: 100` (`src/generator-assets/python-fastapi/core/crud/list_body.py` / `pagination.py`); .NET 400 (`src/generator-assets/dotnet-efcore/Application/Common/Pagination/ListBodyValidator.cs`: `InclusiveBetween(1, ListDefaults.MaxLimit)`) |
| Sözleşme | api-contract §3: "`limit` varsayılan 50, en çok 100". Aşınca ne olacağı yazmıyor. Senaryo 100'e indirmeyi bekliyor (`currentLimit !== 100` → fark) |
| **Karar (2026-12-22, kullanıcı): (a) 100'e indir** | (a) 100'e indir (Express ve Python zaten böyle, `currentLimit` gerçek değeri söyler; yalnız .NET validator'ı değişir); (b) 400 (Express ve Python değişir; istemci hatası açıkça görünür). Yapılacak: .NET `ListBodyValidator` `limit` üst sınırını kaldırır (alt sınır 1 kalır), `ListBody` / servis `Math.Min(limit, MaxLimit)` uygular ve `currentLimit`'e yazar. Düzeltmeyle birlikte api-contract §3'e yazılır: "`limit` 100'ü aşarsa 100 kullanılır, `currentLimit` 100 döner." |
| Kabul | `symbols`, `subscription-plans` ve `golden-models` suite'lerindeki `get-all limit above max` iki çiftte de PASS |
| Uygulanan | `ListBodyValidator` `limit`'i artık doğrulamıyor; `ToPaginatedListAsync` → `ListDefaults.ClampLimit`: yoksa ya da `< 1` ise 50, `> 100` ise 100 (Express `clampListLimit`, Python `page_window` ile aynı; eskiden `limit < 1` de 400'dü). `page < 1` → 400 değişmedi |

## Not: farklar değil, host farkı (görev değil)

- Express'in `Users`'ı auth katmanının kilitli modeli: admin create `password` almaz (`{ email, name }`), `status` / `emailVerified` / `provider` … alanları vardır. Suite bunları Express stack'inin `userBody` ve `drift` listesiyle karşılar.
- Okumalarda `uiMessage` dolu ("Success"): api-contract §1 tablosu ("Başarı: her zaman dolu"); üç stack aynı.
