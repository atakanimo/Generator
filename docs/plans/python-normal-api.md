# Python + FastAPI: normal (mobil / public) API üretimi

> Durum: **plan** (2026-12-22). Sahip: Generator. Tetikleyen: KombinApp (Python backend + React Native mobil, `redux-rn` istemcisi).
> Kural: çıktı Express (`express-mongoose`) ve .NET (`dotnet-efcore`) ile **birebir aynı**: aynı yollar, metotlar, gövde / zarf, filtre / sayfalama, ownership ve yazma kuralları, hata kodları ve `uiMessage` davranışı.

## 1. Bugün

- Python üreticisi yalnız admin CRUD üretir (`modules/<m>/admin_router_generated.py`, `/api/v1/admin-crud/<kebab>`). `docs/backend/python-fastapi.md` §"Sınırlar": "Yalnız admin API; normal API, ownership ve `normalOperations` yok."
- Express (`route.hbs`, `crud.hbs` `authScope`, `schema.hbs` `zodFieldScoped`) ve .NET (`Endpoints.cs.hbs` normal grup, `dotnetContext` `normalFields`) normal API'yi üretir. Tek kaynak kurallar: `src/shared/normalApi.ts` `resolveNormalApi`, `src/shared/normalizedModel.ts` (`requestedNormalOperations`, `NORMAL_WRITE_OPERATIONS`, `updateNullClears`).
- İstemci üreticisi (`ClientGenerator`) uç yolunu `findNormalMountPath`'ten okur; Python için yalnız `admin` bakılıyor (`src/main/utils/backendAppFile.ts` `findPythonMountPath`).
- Python çekirdeği hazır parçalar: `core/crud/service.py` `CrudService.scope(query)` (her sorgunun kapsamı), `list_projection` / `read_projection`, `core/crud/patch.py` (Merge Patch), `api/deps.py` `UserDep` / `AdminDep` / `DbDep`, `core/http/contract.py` `ContractRoute`.

**Geri uyum:** AlphaTerminal ve KombinApp manifest'lerinde bütün modeller `normalOperations: []` (ya da `normal: false`). Bu yüzden üretim mevcut Python host'larında yeni uç açmaz; registry ve G dosyaları değişmez (regen-python (b) "AlphaTerminal kopyası" kontrolü aynen geçmeli).

## 2. Express / .NET'ten birebir alınacak kurallar

| # | Konu | Kural (Express / .NET bugün) | Python'da |
|---|---|---|---|
| N1 | Açık işlemler | `resolveNormalApi(model).operations`: `api.normalOperations` (yoksa hepsi), `normal: false` → hiçbiri; yazma (create / update / delete) yalnız `requiresAuth !== false` **ve** ownership varsa; `self`'te create yok. Düşen işlem uyarı olarak loglanır | Aynı fonksiyon (`src/shared/normalApi.ts`) çağrılır; bağlam kendi kopyasını yazmaz |
| N2 | Yollar | `POST {e}/get-all`, `GET {e}/{id}`, `POST {e}/create`, `POST {e}/update/{id}`, `DELETE {e}/{id}`; kapalı işlemin ucu yok (404 / 405) | `APIRouter(prefix="/<kebab>")`, `API_PREFIX` (`/api/v1`) altında: `/api/v1/<kebab>/get-all` … Admin'le aynı `route` adı (`kebab-case(entity)`) |
| N3 | Auth | `requiresAuth !== false` → router seviyesinde auth (401, zarf); `false` → public | `UserDep` router bağımlılığı; public'te bağımlılık yok. Admin'deki gibi `set_current_actor(user.id)` |
| N4 | Ownership `field` | Alan: `userId` (reference). Liste / getOne / update / delete sorgusu `{ userId: <auth> }` ile kapsanır; başkasının kaydı **404 `NOT_FOUND`** (403 değil); create'te `userId` auth'tan yazılır | `CrudService.scope()` override'ı: `{**query, "userId": ObjectId(auth)}`; `map_create` `userId` ekler |
| N5 | Ownership `self` | Kayıt kullanıcının kendisi: kapsam `{ _id: <auth> }`; create yok | `scope()` → `{**query, "_id": ObjectId(auth)}` |
| N6 | Owner alanı gövde / filtrede | Normal create / update / filtre şemasında yok → strict → **400** | Normal şemalarda alan yok, `extra="forbid"` → 400 (admin şemaları değişmez: admin owner'ı yazabilir ve filtreleyebilir) |
| N7 | `adminOnly` | Normal create / update şemasında yok (gönderilirse 400); satırda okunur | Normal `Create` / `Update` şemalarından çıkarılır |
| N8 | `readonly`, `hiddenFromCreate/Update` | Admin'le aynı (`writable()`) | Mevcut kural; normal şemalar `resolveNormalApi().createFields/updateFields`'ten |
| N9 | `hidden` | Hiçbir cevapta yok | Mevcut `read_projection` |
| N10 | `detailOnly` | Liste satırında `null`, getOne'da değer | Mevcut `list_projection` |
| N11 | Filtre | `filterFields` = searchable, hidden değil, owner değil; gövde ve `filters` strict | Normal `Filters` şeması `resolveNormalApi().filterFields`'ten (owner yok) |
| N12 | Liste | `ListBody` / `PaginatedList`, varsayılan sıra `createdAt desc, id desc`, null sırası, limit ≤ 100 | Mevcut `CrudService.list` |
| N13 | Populate | Okumada (list / getOne) populate, create / update cevabında id | Mevcut servis davranışı |
| N14 | Update `null` | JSON Merge Patch (`updateNullClears`); zorunlu / dizi `null` → 400 | Mevcut `NotNull[T]` + patch; normal update şeması aynı kuralla |
| N15 | Cevap mesajı | create / update / delete'te `uiMessage` `crud.created/updated/deleted`; okumada da dolu ("Success."; Python ve .NET aynı, parity string olarak karşılaştırır) | Admin router'daki `contract_ok(..., crud_text(...))` aynen |
| N16 | Hatalar | 400 `VALIDATION_ERROR` (zarf), 401, 404 `NOT_FOUND`, 409 alan adlı | `ContractRoute` + mevcut `AppError`'lar |
| N17 | Hook'lar | Normal ve admin aynı servis hook'larını kullanır (`before*`, `after*`, `map_rows`) | Aynı `hooks.py` |
| N18 | Rate limit | Global politika (host) | Değişmez |

## 3. Python'da yazılacaklar

**Üretici (`src/main/generators/python-fastapi/`):**
- `pythonContext.ts`: `resolveNormalApi(model)` ile `normal` bağlamı: `ops` (list / getOne / create / update / delete), `requiresAuth`, `ownership` (`field` + alan adı / `self`), normal şema adları (yalnız gerektiğinde ayrı: owner ya da `adminOnly` farkı varsa, Express'teki `adminSchemaVariant` mantığının tersi), router satırları (decorator / def, `pythonFormat` ile `ruff format` çıktısı). Düşen işlemler için uyarı (Express'teki `Normal API operations dropped` gibi).
- `PythonFastapiGenerator.ts`: normal işlemi olan modülde `router_generated.py` (G) üretilir. Normal işlemi kalmayan modülün eski `router_generated.py`'si silinmez, dokunulmaz (Express P5 #24 kuralı).
- `PythonHostBootstrap.ts` `renderRoutersRegistry`: .NET'teki gibi (`EndpointRegistry.Generated.cs` `MapEndpoints()` her modülün normal ve admin uçlarını tek yerde bağlar, `Program.cs` yalnız onu çağırır) tek üretilen liste. `api/main.py`'nin zaten bağladığı `ADMIN_CRUD_ROUTERS` her modül için önce normal router'ı (varsa), sonra admin router'ı taşır. Ad tarihsel olarak kalır; `api/main.py` (K) ne iskelette ne mevcut host'larda değişir, elle adım yoktur (kullanıcı kararı, 2026-12-22). Normal işlemi olmayan host'larda registry bayt bayt aynı kalır.

**Şablonlar (`src/main/templates/backend-python-fastapi/module/`):**
- `router_generated.py.hbs` (yeni): admin router'ın normal karşılığı (`prefix="/{{route}}"`, `ContractRoute`, auth bağımlılığı N3, normal servis bağımlılığı).
- `schemas_generated.py.hbs`: normal `Filters` / `Create` / `Update` (gerektiğinde ayrı sınıf; gerekmiyorsa admin'inkiyle aynı sınıf kullanılır).
- `service_generated.py.hbs`: ownership kapsamı (N4 / N5) için `scope()` ve create'te owner yazımı; normal servis fabrikası (`build_<folder>_normal_service(db, user_id)` ya da aynı servise `owner_id`).
- `test_normal_api.py.hbs` (yeni, K, `tests/modules/<m>/`): açık / kapalı işlemler, 401, ownership izolasyonu (başkasının kaydı 404), owner / adminOnly gövdede 400, owner filtresi 400, `hidden` yok, `detailOnly` liste `null`. Yalnız normal işlemi olan modüllerde.

**Çekirdek asset (`src/generator-assets/python-fastapi/core/crud/`):** yalnız gerekiyorsa (ör. `scope` için auth id'yi `ObjectId`'ye çeviren yardımcı); admin davranışı değişmez. Asset değişirse AlphaTerminal kopyası kontrolü aynı kalmalı.

**İstemci (`src/main/utils/backendAppFile.ts`):** `findPythonMountPath(…, 'normal')`: `modules/<m>/router_generated.py` `prefix`'i + `API_PREFIX` → `/api/v1/<kebab>`. Admin araması değişmez.

**Dokümanlar:** `docs/backend/python-fastapi.md` (sınırlar, yeni dosyalar, registry listesinin artık normal router'ları da taşıdığı), `docs/frontend/client-data-layer.md` (`findNormalMountPath` Python), `docs/verification.md` (yeni suite ve kapı satırları).

## 4. Parity kanıtı

Aynı manifest modelinden üç stack'te üretilen uçlara aynı istekler aynı cevap şeklini vermeli.

- **Python ↔ .NET (yeni suite):** `contract-parity.mjs --suite normal-api`. Host'lar mevcut `golden-models` hazırlığından: `fixtures/dotnet/models.json`'dan üretilen Python host (`python-golden`) ve .NET `models/` host. Normal yollar: Python `/api/v1/<kebab>`, .NET `/api/<kebab>`. Fixture zaten bütün durumları içerir:
  - `EventTypes`, `Reminders`: public (`requiresAuth: false`), list + getOne; yazma kapalı.
  - `Documents`, `Templates`, `MembershipPlans`: auth'lu, ownership yok → yalnız okuma açık, yazmalar kapalı (düşer).
  - `UserNotes`: ownership `field` (`userId`), tam CRUD, `pinned` adminOnly.
  - `Users`: ownership `self`, getOne + update (create düşer), `password` hidden, `role` adminOnly.
- Senaryolar (her biri iki stack'te, `summary()` karşılaştırması): her açık işlem 200 + şekil; her kapalı işlem `notExposed`; auth'lu uçta token yok 401; public uçta token yok 200; ownership: A'nın kaydı B için getOne / update / delete 404, B'nin listesinde yok; create'te `userId` A; gövdede `userId` 400, `pinned` 400; filtrede `userId` 400; `self` getOne / update kendi kaydı, create kapalı; `hidden` alan satırda yok; `detailOnly` listede `null`, getOne'da değer; update `null` kuralı (`nullRuleScenarios`) normal update yolunda; strict gövde (bilinmeyen anahtar 400).
- **Express ↔ .NET:** bugün `symbols` suite'inde normal senaryolar ve `dotnet-d4-ownership-smoke` var. Üçlü eşitlik geçişlidir (Python = .NET = Express). Express host'u fixture modellerinden üretilebiliyorsa (`express-py1-e2e` düzeni) aynı `normal-api` senaryoları Express ↔ .NET için de koşulur; olmuyorsa açık konu olarak not edilir.
- Bilinen farklar suite'te gerekçeyle yazılır; dışındaki her fark FAIL.

## 5. Kapılar

| Kapı | Ne |
|---|---|
| `npx tsc --noEmit -p tsconfig.json` | `src/generator-assets` dışı hata yok |
| `node scripts/verify/regen-python.mjs` | (a) boş host: G / K / registry, ikinci generate boş, `ruff check`, `ruff format --check`, `lint-imports`, üretilen admin ve normal modül testleri, HTTP smoke; (b) AlphaTerminal kopyası: değişen yalnız beklenen (normal işlem yok → fark yok) |
| `node scripts/verify/dotnet-e2e.mjs --python-only` (ya da `python-e2e.mjs`) | `subscription-plans`, `golden-models` ve yeni `normal-api` suite'leri |
| `node scripts/verify/regen-client.mjs` | Python host için `findNormalMountPath` → `/api/v1/<kebab>`; üretilen istemci dosyalarının yolları |

## 6. Açık konular

1. ~~Mevcut host'ların `api/main.py`'sine elle satır~~: kapandı, normal router'lar mevcut üretilen listeye girer (§3).
2. Express ↔ .NET için `normal-api` senaryolarını fixture host'unda koşmak (§4) bu işin kapsamında mı?
3. `requiresAuth: false` modelde owner varsa: Express / .NET yazmaları düşürür; Python da düşürür (N1). Değişiklik yok, yalnız teyit.
