# Admin dashboard

`AdminDashboard` ana sayfa iskeletidir. Kullanıcı, trafik veya deep dive bilmez. Host hazır dizileri verir; dizi ne kadar uzunsa o kadar öğe basılır. Boş dizi (veya prop verilmemesi) o bölümü hiç çizmez.

Üç admin (Alpha Terminal, Varlık360, SharedFrame) aynı bileşeni kullanır. Fetch ve “API cevabını diziye çevirme” host’tadır.

```tsx
<AdminDashboard cards={cards} graphs={graphs} tables={tables} links={links} />
```

`AtaAdminProvider` içinde durur (`useAdminTexts`: boş tablo `ataAdmin.noRows`, aralık grubu `ataAdmin.dashboardRange`).

## Ne zaman ne basılır

| Prop | Boş / yok | Dolu |
| --- | --- | --- |
| `cards` | Kart şeridi yok | Her kayıt bir kart: üstte ince birincil çizgi, etiket, büyük sayı. Izgara `auto-fit`, en dar 180px. |
| `graphs` | Grafik yok | Her kayıt bir grafik. `type: 'line'` alanlı çizgi, `type: 'bar'` çubuk. |
| `tables` | Tablo yok | Her kayıt bir tablo. Satır yoksa `ataAdmin.noRows`. |
| `links` | Kısayol yok | Her kayıt bir bağlantı kartı (`react-router` `Link`). `subtitle` yoksa yalnız başlık. |

Sıra her zaman kart, grafik, tablo, kısayol.

## Grafik yerleşimi

`groupDashboardGraphs` satırları kurar:

- `fullWidth: true` kendi satırında, genişlik 12.
- `fullWidth` olmayanlar geliş sırasıyla aynı satırda toplanır. Satır eşit bölünür: 2 grafik yarı yarıya, 3 grafik üçe. Dar ekranda her grafik alta iner.
- Araya `fullWidth` girerse açık grup kapanır. Sonraki grafikler yeni satırdadır.

Örnek: `[tam, yarım, yarım, tam]` → üç satır. Ortadaki satır iki eşit kolon.

## Aralık düğmesi

`range` verilirse başlığın yanında seçenekler basılır.

```ts
range: {
  options: [{ value: '1h', label: '1s' }, { value: '7d', label: '7g' }],
  value: '7d',
  onChange: (value) => { /* host bu aralıkla seriyi yeniden kurar */ }
}
```

Seçenek listesi ve etiket host’tan gelir. Aynı seçeneğe tekrar basmak `onChange` çağırmaz. `range` yoksa düğme çıkmaz. `emptyMessage` doluyken düğme durur, grafik yerine o metin basılır (ör. API log kapalı).

## Tablo hücresi

Kolon `kind: 'status'` ve hücre metinse renkli chip: `success` / `succeeded`, `partial` / `processing`, `failed`, `skipped` / `deleted`. Tanınmayan durum (`market_closed` dahil) nötr chip. `kind` yoksa hücre olduğu gibi basılır. Boş hücre `—`.

## Host’un verdiği örnek

Alpha ve Varlık360 ana sayfa: birkaç sayı kartı, tam genişlik trafik grafiği (`1h | 2h | 7d | 1mo`), son işler tablosu, dashboard hariç rota kısayolları.

SharedFrame: kullanıcı kartı ve Hangfire iş tablosu. Trafik grafiği geçilmez; istek günlüğü yoktur, bu yüzden aralık düğmesi de görünmez.

`/metrics` sayfaları bu bileşene bağlanmaz.

## Ortak log ve metrik ekranları (0.1.16)

Uçlar ve JSON: Generator [`docs/backend/logging.md`](../../../docs/backend/logging.md) §7. İki ekran `AtaAdminProvider` içinde durur.

| Bileşen | İçerik |
| --- | --- |
| `AtaLogsPage` | Kategori (`app` / `jobs`), gün (`{api}/admin/logs/dates`), seviye, event, arama (`q`), sunucu sayfalaması, satır ayrıntısı (tüm alanlar + `meta` JSON). `detailActions(row, close)` ayrıntıya düğme ekler (ör. IP engelle). `title={false}` sekme içinde başlığı gizler. |
| `AtaOpsMetrics` | Trafik grafiği (aralık `1h` / `2h` / `7d` / `1mo`; istek, 5xx, yavaş), bugünkü toplam / hata oranı / p95 / yavaş sayısı, en yavaş 10 istek, kullanıcı sayıları (sağlayıcı dağılımı: e-posta / Google / Apple). Projeye özgü kartlar `cards` (KPI şeridine) ya da `children` (altına). `onRefresh` projenin kendi sorgularını yeniler. |

API kökü (`{api}`): `AtaAdminProvider apiBase` (varsayılan `/api`; Python `/api/v1`) ya da ekran prop'u `apiBase`. İstek `dataProvider.get` ile gider (`createAtaRestProvider` sağlar); özel provider'da ekrana `http` verilir. Sorgular tek başına da kullanılabilir: `useAtaLogDates`, `useAtaLogs`, `useAtaTrafficMetrics`, `useAtaUserMetrics`.
