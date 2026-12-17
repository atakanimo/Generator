# Erişim

Sunuculara, panellere ve servislere nereden erişildiği. Gizli değerler (şifre, anahtar, `.env`) `Generator/secrets/` klasöründe durur; klasör `.gitignore`'da, git'e ve GitHub'a hiç gitmez. Bu dosyaya değer yazılmaz, yalnız yerleri.

## Sunucular

| | Server A | Server B |
| --- | --- | --- |
| SSH | `ssh root@138.199.239.103` | `ssh root@49.13.143.139` |
| Anahtar | Bu Mac'teki varsayılan SSH anahtarı (`~/.ssh`) | aynı |
| Panel | Hetzner Cloud Console | aynı |

Ayrıntı: [servers.md](servers.md). Proje bazında deploy ve terminalden `.env` düzenleme: [deploy/](deploy/).

## Paneller ve hesaplar

| Ne | Nerede | Ne için |
| --- | --- | --- |
| Hostinger hPanel | hpanel.hostinger.com | Domainler, DNS, info@sharedframe.com mail kutusu |
| Hetzner Cloud | console.hetzner.cloud | Sunucular, yedek, snapshot |
| GitHub | github.com/atakanimo | Repolar: AlphaTerminal, CeyizDefterim, SharedFrame, Varlik360-Backend-Admin-App, Generator (hepsi private) |
| Jenkins | Bu Mac, http://127.0.0.1:8080 | Deploy job'ları |
| Stripe | dashboard.stripe.com | SharedFrame ödemeleri, webhook |
| Firebase | console.firebase.google.com | Varlik360 / CeyizDefterim push, App Distribution |
| MongoDB Atlas | cloud.mongodb.com | Varlik360 veritabanı (`assetyApp`) |
| Cloudflare R2 | dash.cloudflare.com | SharedFrame medya |

## Jenkins kimlik bilgileri (ID'ler)

| ID | Ne için |
| --- | --- |
| `stockexchange-ssh-key` | Varlik360 repo push (mobil sürüm etiketi) |
| `github-ssh-key` | CeyizDefterim repo |

## Gizli değerler: `Generator/secrets/`

Yalnız bu Mac'te. Klasör `chmod 700`, dosyalar `600`. **Yedeği yok**: Mac kaybolursa gider; ayrıca bir parola yöneticisine ya da şifreli bir yedeğe konmalı.

Projelerdeki dosyaların yerinde bu klasöre işaret eden symlink durur; projeler aynı yoldan okumaya devam eder.

| `secrets/` altında | Projedeki symlink | Ne |
| --- | --- | --- |
| `SharedFrame/.env` | `SharedFrame/.env` | Yerel API / worker ayarları |
| `SharedFrame/tests/e2e/.env` | aynı yol | E2E test hesapları |
| `Varlik360-Backend-Admin-App/.env` | aynı yol | Yerel backend ayarları |
| `Varlik360-Backend-Admin-App/serviceAccountKey.json` | aynı yol | Firebase admin anahtarı (sunucudakiyle aynı) |
| `AlphaTerminal/tests/e2e/.env` | aynı yol | E2E test hesapları |
| `apple/AuthKey_S9XS58AJBT.p8` | `*/apps/mobile/ios/fastlane/AuthKey_S9XS58AJBT.p8` (Varlik360, CeyizDefterim) | App Store Connect API anahtarı. Fastfile varsayılan olarak buradan okur (`ASC_KEY_PATH` ile değişir); Jenkins aynı Mac'te olduğu için mobil build'ler de buradan alır |
| `servers/A/stockexchange/.env` | — (sunucuda `/var/www/stockexchange/.env`) | AlphaTerminal prod |
| `servers/A/varlik360/.env`, `serviceAccountKey.json`, `apps/admin/.env` | — (sunucuda `/var/www/varlik360/`) | Varlik360 prod |
| `servers/B/sharedframe/.env` | — (sunucuda `/opt/sharedframe/.env`) | SharedFrame prod |
| `servers/B/ceyizdefterim/.env` | — (sunucuda `/opt/ceyizdefterim/.env`) | CeyizDefterim |

`servers/` sunucudaki dosyaların kopyasıdır (2026-12-18). Sunucu çalışmak için kendi dosyasını kullanır; sunucuda değer değişirse buraya da kopyalanır. Taşımada (Faz 1) yeni sunucuya buradan konur.

Git'te kalan ama gizli olmayanlar: mobil `.env.dev` / `.env.prod` ve admin `.env.production` (API adresi, Google client ID, RevenueCat public anahtarı; uygulamanın içine gömülür), `google-services.json` / `GoogleService-Info.plist` (Firebase istemci ayarı), `debug.keystore`.

Git geçmişinde kalanlar: `serviceAccountKey.json` (Varlik360), `AuthKey_S9XS58AJBT.p8` (Varlik360, CeyizDefterim), AlphaTerminal `tests/e2e/.env`. Dosyalar git'ten çıkarıldı ama eski commit'lerde duruyor; anahtarlar yenilenmeli (Firebase'de yeni servis hesabı anahtarı, App Store Connect'te yeni API anahtarı, e2e hesaplarının şifresi).

## Deploy betiklerindeki sunucu adresleri (`Generator/infra/hosts.env`)

Tüm projeler sunucu adreslerini tek kaynaktan — [`Generator/infra/hosts.env`](../../infra/hosts.env) (`SERVER_A_HOST`, `SERVER_B_HOST`) — okur (`HOSTS_ENV_FILE` ile override edilebilir):

| Dosya | Okunan değişken |
| --- | --- |
| `AlphaTerminal/Jenkinsfile` | `SERVER_A_HOST` (`stage('Sunucu')`) |
| `Varlik360-Backend-Admin-App/Jenkinsfile` | `SERVER_A_HOST` (`stage('Sunucu')`) |
| `SharedFrame/scripts/deploy.sh` | `SERVER_A_HOST` (`prod`) / `SERVER_B_HOST` (`staging`) |
| `SharedFrame/scripts/staging-tunnel.sh` | `SERVER_B_HOST` |
| `CeyizDefterim/scripts/deploy.sh` | `SERVER_B_HOST` |
