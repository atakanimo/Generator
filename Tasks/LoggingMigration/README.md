# Ortak loglamaya geçiş: diğer projeler

> Durum: **M1 sürüyor, M2 başlamadı** · Güncelleme: 2026-12-16
> Sözleşme: [docs/backend/logging.md](../../docs/backend/logging.md). Generator tarafı (CommonLogging T0–T10) bitti ve review edildi; task dosyaları silindi.

- [x] **M1** [Varlik360](M1-varlik360.md) (Express): yayında 2026-12-17
- [x] **M2** [AlphaTerminal](M2-alphaterminal.md) (Python): yayında 2026-12-17
- [x] **M3** [CeyizDefterim](M3-ceyizdefterim.md) (.NET + Postgres): yayında 2026-12-17
- [x] **M4** [Log ve trafik ekranlarını ortaklaştırma](M4-ortak-log-ekranlari.md): yayında (dört proje, 2026-12-17)

M1, M2 ve M3 birbirinden bağımsızdır. SharedFrame geçti. `node scripts/host.mjs logging` Varlik360 ve AlphaTerminal'i bilerek reddeder: ikisinde de elle yazılmış, alanları farklı bir işlem kaydı var. CeyizDefterim'de eski işlem kaydı ve dosya logu yok; komut doğrudan uygulanır, silinecek bir şey yoktur.

## Ortak kurallar

- **Göç yok** (kullanıcı, 2026-12-16). Eski işlem kayıtları ve eski log dosyalarının **tamamı** deploy'da silinir; yalnız yeni sürümün yazdıkları kalır. Silme, yeni sürüm başlamadan önce bir kez çalışan bir betikle yapılır ve tekrar çalışırsa yeni logları silmez.
- Eski adları korumaya, eski satır biçimini okumaya gerek yok: geçmiş kayıt kalmıyor.
- **Custom uç kuralı** (sözleşme §6): elle yazılmış her yazma ucu, kaydedilmesi isteniyorsa adını açıkça bildirir (`setAudit` / `set_audit`); istenmiyorsa `skipAudit` / `skip_audit` çağırır. Route yolundan çıkan ada güvenilmez: uç içeride CRUD tabanını çağırırsa kayıt o CRUD'un adını alır.
- Silme betiği gerçek veritabanında kullanıcı onayı olmadan çalıştırılmaz; önce kuru çalışma çıktısı gösterilir.
- Commit ve push yapılmaz.

## Generator'da açık kalanlar

Loglamadan önce de çıkış kodu 1 olan kapılar. Loglama kontrolleri bunlarda temiz geçiyor, kapının kendisi başka nedenle düşüyor:

- [ ] `regen-varlik360 --p5`: `regen-varlik360.mjs:446` `password` alanı olmadığı için fırlıyor
- [ ] `python-bootstrap`: `test_crud.py` AlphaTerminal'den farklı (AlphaTerminal kendi Mongo yardımcısını kullanıyor)
- [ ] `regen-python`: AlphaTerminal'in iki auth dosyası geride (M2 §2.1 ile kapanır)
- [ ] `dotnet-e2e` Postgres ve Mongo: `limit > 100`. Mongo T10'dan sonra hiç çalıştırılmadı.
- [ ] `express-py1-e2e`, `admin-config-check`, `regen-varlik360 --manifest` son değişikliklerden sonra çalıştırılmadı
- [ ] Electron'da elle: "Yeni Express projesi" + "Admin paneli de kur" → panelde "İşlem kayıtları"
- [ ] SharedFrame: `/api/public` altındaki `POST …/media/{mediaId}/report` ve `DELETE /media/{mediaId}` giriş yapmış kullanıcıda yedek adla (`public.events.media.report`, `public.media`) yazılıyor. Açık ad mı `Skip()` mı, karar bekliyor. (`CrudAudit.cs` eşitlendi; 6 custom uç adını açıkça bildiriyor, 2026-12-16.)
- [ ] .NET `actor_role` veritabanında `User` / `Admin` (büyük harf), sözleşmede küçük harf

Bilinen sınır: Express'te parametreli bir yola bağlanmış router'da (`app.use('/api/users/:userId/items', r)`) yedek ad gerçek adresten çıkar (`users.123.items`). Generator böyle bağlamıyor; elle yazılan böyle bir uç custom uç kuralı gereği adını zaten kendisi bildirir.
