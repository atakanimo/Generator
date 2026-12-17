# Domainler

Host projelerin domainleri ve DNS kayıtları. Sunucular: [servers.md](servers.md). Erişim: [access.md](access.md).

Tüm domainler Hostinger'da kayıtlı; DNS Hostinger hPanel → Domain → **DNS / Ad sunucuları** ekranından yönetilir. TTL varsayılan 14400 sn (4 saat).

## Bugün (2026-12-18)

| Domain | Kayıt | Tür | Değer | Ne |
| --- | --- | --- | --- | --- |
| sharedframe.com | `@`, `www`, `api`, `admin` | A | `49.13.143.139` (B) | SharedFrame prod |
| sharedframe.com | `ceyiz-api`, `ceyiz-admin` | A | `49.13.143.139` (B) | CeyizDefterim |
| sharedframe.com | `@` | TXT | `v=spf1 include:_spf.mail.hostinger.com ~all` | Hostinger mail (info@sharedframe.com) |
| sharedframe.com | `_dmarc` | TXT | `v=DMARC1; p=none` | Mail |
| grovenhouse.com | `@`, `www`, `admin` | A | `138.199.239.103` (A) | AlphaTerminal web + API (`/api/v1`), admin |
| egelifesciences.com | `@`, `www`, `admin` | A | `138.199.239.103` (A) | Varlik360 API, admin |

## Bağımlılıklar (domain değişince ne kırılır)

| Ne | Adres | Değiştirilebilir mi |
| --- | --- | --- |
| Varlik360 mobil (`apps/mobile/.env.prod` `API_URL`) | `https://egelifesciences.com` | **Hayır** (yayında, şu an güncellenemiyor). Gizlilik linki de `egelifesciences.com/privacy` |
| AlphaTerminal → Varlik360 webhook'ları (`SYMBOLS_`, `FUND_PRICES_`, `NOTIFICATIONS_WEBHOOK_URL`) | `https://egelifesciences.com/api/webhooks/...` | Değişmez, Varlik360 yerinde kalıyor |
| Varlik360 → AlphaTerminal (`ALPHA_TERMINAL_API_URL`, sunucu `.env`) | `grovenhouse.com` | Evet, sunucu `.env` + PM2 restart |
| Varlik360 admin build (`VITE_API_BASE_URL`) | `egelifesciences.com` | Değişmez |
| AlphaTerminal `CORS_ORIGINS` (sunucu `.env`) | grovenhouse.com adresleri | Evet |
| CeyizDefterim mobil (`apps/mobile/.env.prod` `API_URL`) | `https://egelifesciences.com` — **yanlış**: Varlik360 API'sine gidiyor | Evet, test aşamasında |
| AlphaTerminal sentetik partner e-postası `{id}@partners.grovenhouse.com` | DB'deki kullanıcı kayıtları | Değiştirilmez; yalnız bir etiket, mail gönderilmez |

## Hedef: tek domain

Varlik360 mobil uygulaması `egelifesciences.com`'a bağlı ve güncellenemiyor; diğer projeler de bu domaine taşınır. SharedFrame kendi domaininde kalır.

| Adres | Proje | Sunucu |
| --- | --- | --- |
| egelifesciences.com, www | Varlik360 API (mobil buna bağlı) | A |
| admin.egelifesciences.com | Varlik360 admin | A |
| alpha.egelifesciences.com | AlphaTerminal web + API (`/api/v1`) | A |
| alpha-admin.egelifesciences.com | AlphaTerminal admin | A |
| ceyiz-api.egelifesciences.com | CeyizDefterim API | B |
| ceyiz-admin.egelifesciences.com | CeyizDefterim admin | B |
| sharedframe.com, www, api, admin | SharedFrame prod | A (Faz 1 sonrası) |
| staging, staging-api, staging-admin .sharedframe.com | SharedFrame staging | B |
| grovenhouse.com | Geçiş süresince `alpha.egelifesciences.com`'a 301; sonra bırakılır | A |

Adımlar: [tasima-plani.md](tasima-plani.md) "Faz D".
