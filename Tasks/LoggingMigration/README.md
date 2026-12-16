# Ortak loglama: açık kalanlar

Ortak loglama, işlem kaydı (`audit_logs`) ve admin log/metrik ekranları dört projede yayında (2026-12-17): Varlik360, AlphaTerminal, CeyizDefterim, SharedFrame. Sözleşme ve dosya yerleri tek kaynakta: [docs/backend/logging.md](../../docs/backend/logging.md). Ekranlar `@atakanimo/ata-admin-base` 0.1.16'da (`AtaLogsPage`, `AtaOpsMetrics`).

Kurallar (değişmedi):

- Eski log ve işlem kayıtları taşınmaz; ilk yayında tek seferlik purge betiğiyle silinir (Varlık ve Alpha'da yapıldı).
- Özel (elle yazılmış) uç loglanacaksa adını açıkça bildirir (`setAudit` / `set_audit` / `.Audit(...)`), loglanmayacaksa `skipAudit` çağırır. Rotadan çıkan ad yalnız yedektir.
- Kullanıcı sayıları, log listesi ve trafik projede yeniden yazılmaz; ortak `{api}/admin/...` uçları kullanılır. Projeye özgü metrikler projede kalır.

## Projelerde

- [ ] Varlık mobil: giriş, işlem ekleme ve izleme listesi elle denenmedi (izleme listesi açılınca kayıt oluşmamalı).
- [ ] Alpha worker: structlog konsol satırlarının biçimi API'dekine benzedi (ortak JSONL handler'ının yan etkisi); sorun olursa ayrıca biçimlendirilir.
- [ ] SharedFrame: `/api/public` altındaki `POST …/media/{mediaId}/report` ve `DELETE /media/{mediaId}` giriş yapmış kullanıcıda yedek adla (`public.events.media.report`, `public.media`) yazılıyor; açık ad mı `Skip()` mı karar verilecek.
- [ ] .NET: `actor_role` veritabanında `User` / `Admin` (büyük harf), sözleşmede küçük harf. Admin ekranı küçük harf gösteriyor, rol filtresi etkilenebilir.

## Generator'da

- [ ] `logging-scenarios.mjs`: proje kopyalarında koşulmadı; §7 uçları için 200 / 403 / 400 ve "audit'e yazılmaz" senaryoları eklenebilir.
- [ ] .NET MongoDB sağlayıcısında §7 kullanıcı sayıları denenmedi (yalnız Postgres).
- [ ] Loglamadan önce de düşen kapılar (loglama kontrolleri temiz, kapı başka nedenle düşüyor):
  - `regen-varlik360 --p5`: `regen-varlik360.mjs:446` `password` alanı olmadığı için fırlıyor
  - `python-bootstrap`: `test_crud.py` AlphaTerminal'den farklı (Alpha kendi Mongo yardımcısını kullanıyor)
  - `regen-python`: AlphaTerminal'in iki auth dosyası geride
  - `dotnet-e2e` Postgres ve Mongo: `limit > 100`
- [ ] Son değişikliklerden sonra koşulmadı: `express-py1-e2e`, `admin-config-check`, `regen-varlik360 --manifest`, `dotnet-e2e` Mongo.
- [ ] Electron'da elle: "Yeni Express projesi" + "Admin paneli de kur" → panelde "İşlem kayıtları", "Loglar", "Metrikler".

Bilinen sınır: Express'te parametreli bir yola bağlanmış router'da (`app.use('/api/users/:userId/items', r)`) yedek ad gerçek adresten çıkar (`users.123.items`). Generator böyle bağlamıyor; elle yazılan böyle bir uç adını açıkça bildirmeli.
