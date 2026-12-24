# Domainler

Host projelerin domainleri ve DNS kayıtları. Sunucular: [servers.md](servers.md). Erişim: [access.md](access.md).

Tüm domainler Hostinger'da kayıtlı; DNS Hostinger hPanel → Domain → **DNS / Ad sunucuları** ekranından yönetilir. TTL varsayılan 14400 sn (4 saat).

## Bugün (2026-12-18, geçiş tamamlandı)

Tüm DNS kayıtları ve sunucu tarafı (nginx, SSL sertifikaları, CORS, ortam değişkenleri) aşağıdaki "Hedef" tablosuna göre canlıya alındı. `grovenhouse.com` kaldırıldı; `sharedframe.com` mail kayıtları (MX, DKIM CNAME'leri, autodiscover / autoconfig, SPF, DMARC, google-site-verification) yerinde.

## Bağımlılıklar (domain değişince ne kırılır)

| Ne | Adres | Değiştirilebilir mi |
| --- | --- | --- |
| Varlik360 mobil (`apps/mobile/.env.prod` `API_URL`) | `https://egelifesciences.com` | **Hayır** (yayında, şu an güncellenemiyor). Gizlilik linki de `egelifesciences.com/privacy` |
| AlphaTerminal → Varlik360 webhook'ları (`SYMBOLS_`, `FUND_PRICES_`, `NOTIFICATIONS_WEBHOOK_URL`) | `https://egelifesciences.com/api/webhooks/...` | Değişmez, Varlik360 yerinde kalıyor |
| Varlik360 → AlphaTerminal (`ALPHA_TERMINAL_API_URL`, sunucu `.env`) | `https://alpha.egelifesciences.com` | Güncellendi (138.199.239.103 `.env` + PM2 restart) |
| Varlik360 admin build (`VITE_API_BASE_URL`) | `egelifesciences.com` | Değişmez |
| AlphaTerminal `CORS_ORIGINS` (sunucu `.env`) | `alpha.egelifesciences.com`, `alpha-admin.egelifesciences.com` | Güncellendi |
| CeyizDefterim mobil (`apps/mobile/.env.prod` `API_URL`) | `https://ceyiz-api.egelifesciences.com` | Güncellendi (yeni mobil sürümle çıkar) |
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
| kombin-api, kombin-admin .egelifesciences.com | KombinApp API, admin (49.13.143.139) | B |
| sharedframe.com, www, api, admin | SharedFrame prod | A |
| staging, staging-api, staging-admin .sharedframe.com | SharedFrame staging | B |

Adımlar: [tasima-plani.md](tasima-plani.md) "Faz D".
