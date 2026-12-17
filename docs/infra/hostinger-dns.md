# Hostinger — Domain’i Hetzner VPS’e bağlama (grovenhouse.com)

Domain **Hostinger hesabında** kayıtlı. DNS kayıtları Hostinger **hPanel** üzerinden düzenlenir; site **Hetzner VPS**’te çalışır.

| URL | Rol |
|-----|-----|
| https://grovenhouse.com | Web (kullanıcı arayüzü) |
| https://www.grovenhouse.com | Web (aynı VPS) |
| https://admin.grovenhouse.com | Admin panel |
| `https://grovenhouse.com/api/v1/...` | API (nginx → Docker, ayrı subdomain gerekmez) |

Sunucu: **Server A** (`138.199.239.103`). IP, SSH, donanım ve sunucudaki diğer projeler: [`Generator/docs/infra/servers.md`](servers.md). IP orada değişirse aşağıdaki A kayıtları da değişir.

Sunucu kurulumu: [deploy/alphaterminal.md](deploy/alphaterminal.md).

### Hostinger’da gireceğin A kayıtları (özet)

| Type | Name | Points to |
|------|------|-----------|
| A | `@` | `138.199.239.103` |
| A | `www` | `138.199.239.103` |
| A | `admin` | `138.199.239.103` |

---

## Ön hazırlık: Hetzner VPS IP

1. [Hetzner Cloud Console](https://console.hetzner.cloud/) → sunucu → **IPv4** kopyala.
2. Veya VPS SSH:

```bash
curl -4 ifconfig.me
```

Bu değeri not et → **`VPS_IP`** (prod: **`138.199.239.103`**). Aşağıdaki tüm kayıtlarda **sadece bu IP** kullanılacak; `http://` veya port yazılmaz.

---

## hPanel’e giriş

1. https://hpanel.hostinger.com (veya hostinger.com → **Giriş yap**)
2. Sol menü: **Domains** → **Domain portfolio** (Alan adları listesi)

---

## DNS ekranına git (sadece domain — VPS hosting yok)

> Alpha Terminal **Hostinger web hosting** kullanmıyor; yalnızca domain DNS’i Hostinger’da. Yol aşağıdaki gibidir.

1. Listede **grovenhouse.com** satırında **Manage** (Yönet)
2. Sol menü veya üst sekme: **DNS / Nameservers**
3. Alt bölüm: **DNS records** (veya **Manage DNS records**)

Ekranda mevcut kayıtların tablosu ve **Add Record** / **Add DNS record** butonu görünür.

**Alternatif yol (Hostinger web hosting planı da varsa):**  
Websites → site seç → Advanced → DNS Zone Editor — VPS deploy için domain-only yol yukarıdaki gibi tercih edilir; karışıklığı önler.

---

## Nameservers (genelde değiştirme)

**DNS / Nameservers** sekmesinde **Nameservers** bölümü:

- **Hostinger nameservers** seçili olmalı (ör. `ns1.dns-parking.com` / `ns2.dns-parking.com` değil; panelde “Use Hostinger nameservers” / Hostinger NS çifti)
- Özel NS (Cloudflare vb.) kullanıyorsan kayıtları **o panelde** yap; bu rehberdeki hPanel DNS adımları görünmez

NS değiştirirsen yayılım **24–48 saat** sürebilir.

---

## Eski kayıtları temizle (önemli)

**DNS records** tablosunda Hostinger’ın varsayılanları genelde şunlardır:

| Görünen Name | Type | Sorun | Ne yap |
|--------------|------|--------|--------|
| `@` | A | Hostinger IP / parking | **Düzenle** → `VPS_IP` veya sil + yeni A ekle |
| `www` | A veya CNAME | Eski hosting / parking | **Sil** → aşağıda yeni A ekle |
| `ftp` | A | FTP alt alanı | VPS’te FTP yoksa **bırak** veya sil (zorunlu değil) |
| `@` | AAAA | IPv6 başka yere | Hetzner IPv6 kullanmıyorsan **sil** |

Aynı **Name** için birden fazla **A** kaydı kalmasın; çakışan eski **A** / **AAAA** kayıtlarını kaldır.

> Domain Hostinger **Website Builder** / shared hosting’e bağlıysa “Coming soon” sayfası DNS’ten gelir; A kayıtlarını VPS IP’ye çekince düzelir. Hosting planını iptal etmek şart değil; DNS yeterli.

---

## Yeni A kayıtları (Hetzner VPS)

**Add Record** ile **üç** kayıt ekle. Hostinger alan adları (2025 arayüzü):

| Alan (Hostinger) | Kayıt 1 | Kayıt 2 | Kayıt 3 |
|------------------|---------|---------|---------|
| **Type** | A | A | A |
| **Name** | `@` | `www` | `admin` |
| **Points to** / **Content** | `VPS_IP` | `VPS_IP` | `VPS_IP` |
| **TTL** | 14400 (varsayılan) veya 300 | aynı | aynı |

Her kayıttan sonra **Add Record** tıkla. Tabloda üç satır görünmeli:

```text
A    @      →  138.199.239.103    (grovenhouse.com)
A    www    →  138.199.239.103    (www.grovenhouse.com)
A    admin  →  138.199.239.103    (admin.grovenhouse.com)
```

**Name alanı notu:** `admin` yaz; tam domain yazma (`admin.grovenhouse.com` değil). `@` kök domain içindir.

**Kayıt sonrası:** Değişiklikleri kaydettiğinden emin ol; sayfayı yenileyip tabloyu kontrol et.

---

## Yayılım kontrolü (propagation)

TTL 300 ise ~5–15 dk, 14400 ise birkaç saate kadar sürebilir.

**Terminal (Mac veya VPS):**

```bash
dig grovenhouse.com +short
dig www.grovenhouse.com +short
dig admin.grovenhouse.com +short
```

Üç komut da **`138.199.239.103`** döndürmeli.

**Tarayıcı:** https://dnschecker.org → `grovenhouse.com` → Type **A** → dünya genelinde VPS IP görünüyor mu.

`dig` hâlâ eski IP ise bekle veya Hostinger’da yanlış/çift A kaydı kalmadığını kontrol et.

---

## DNS hazır → VPS tarafı

DNS doğrulandıktan sonra sıra:

1. [deploy/alphaterminal.md](deploy/alphaterminal.md) — `ops/.env`, repo kökü `.env`, `docker compose up -d --build`
2. Frontend build (`VITE_API_BASE_URL=https://grovenhouse.com`)
3. nginx + **certbot** (domainler artık VPS’e geliyor olmalı)

```bash
certbot --nginx \
  -d grovenhouse.com \
  -d www.grovenhouse.com \
  -d admin.grovenhouse.com
```

Certbot hata verirse: önce `dig` ile IP, VPS’te `ufw allow 'Nginx Full'`, nginx’in 80 portu dinlediğini doğrula.

---

## Akış özeti

```text
Kullanıcı → grovenhouse.com (Hostinger DNS A → VPS_IP)
         → Hetzner nginx :443
         → /var/www/stockexchange/apps/web/dist

Kullanıcı → admin.grovenhouse.com (A admin → VPS_IP)
         → nginx → apps/admin/dist

Frontend  → https://grovenhouse.com/api/v1/... (nginx proxy → 127.0.0.1:8765)
```

---

## Sık hatalar (Hostinger)

| Belirti | Sebep | Çözüm |
|---------|--------|--------|
| Hostinger “Coming soon” / parking | `@` A hâlâ Hostinger IP | `@` A → `VPS_IP` |
| `www` çalışmıyor | `www` CNAME eski hedefte | CNAME sil, **A** `www` → `VPS_IP` |
| `admin` NXDOMAIN | `admin` A kaydı yok | A `admin` → `VPS_IP` ekle |
| `dig` doğru, site açılmıyor | VPS nginx/docker hazır değil | [deploy/alphaterminal.md](deploy/alphaterminal.md) |
| certbot fail | DNS henüz yayılmadı veya 80 kapalı | `dig` + `ufw` + nginx |

---

## Kontrol listesi

- [ ] `VPS_IP` yazıldı
- [ ] hPanel → Domains → grovenhouse.com → Manage → DNS records
- [ ] Eski `@` / `www` parking kayıtları temizlendi
- [ ] A `@` → `VPS_IP`
- [ ] A `www` → `VPS_IP`
- [ ] A `admin` → `VPS_IP`
- [ ] `dig` üç host = `VPS_IP`
- [ ] [deploy/alphaterminal.md](deploy/alphaterminal.md) nginx + certbot tamam
- [ ] https://grovenhouse.com ve https://admin.grovenhouse.com açılıyor

---

## Diğer senaryolar (kısa)

**Domain Hostinger’da değil:** Kayıtları domain’in bulunduğu panelde aynı üç **A** kaydını ekle; hPanel kullanılmaz.

**NS başka yere taşındı (Cloudflare vb.):** A kayıtlarını o sağlayıcıda yap; hPanel DNS sekmesi pasif kalır.

---

## Hostinger yardım linkleri

- [DNS kayıtları yönetimi](https://www.hostinger.com/support/1583249-how-to-manage-dns-records-at-hostinger/)
- [A kaydı ekleme](https://www.hostinger.com/support/4468886-how-to-manage-a-records-at-hostinger/)
- [DNS Zone Editor](https://www.hostinger.com/support/how-to-use-hostingers-dns-zone-editor/)

---

## İlgili dokümanlar

- [deploy/alphaterminal.md](deploy/alphaterminal.md) — clone, Docker, build, nginx, SSL
- [`../README.md`](../../../AlphaTerminal/README.md) — lokal geliştirme
