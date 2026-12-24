# Erişim

Sunuculara, panellere ve servislere nereden erişildiği. Gizli değerler (şifre, anahtar, `.env`) `Generator/secrets/` klasöründe durur; klasör `.gitignore`'da, git'e ve GitHub'a hiç gitmez. Bu dosyaya değer yazılmaz, yalnız yerleri.

## Sunucular

| | 138.199.239.103 | 49.13.143.139 |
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
| GitHub | github.com/atakanimo | Repolar: AlphaTerminal, CeyizDefterim, KombinApp, SharedFrame, Varlik360-Backend-Admin-App, Generator (hepsi private) |
| Jenkins | Bu Mac, http://127.0.0.1:8080 | Deploy job'ları |
| Stripe | dashboard.stripe.com | SharedFrame ödemeleri, webhook |
| Firebase | console.firebase.google.com | Varlik360 / CeyizDefterim push, App Distribution |
| MongoDB Atlas | cloud.mongodb.com | Varlik360 veritabanı (`assetyApp`) |
| Cloudflare R2 | dash.cloudflare.com | SharedFrame medya; KombinApp fotoğrafları (`kombinapp` canlı, `kombinapp-test` Mac) |

## GitHub erişimi (Jenkins, bu Mac)

Her repo için ayrı, salt-okunur deploy key; `~/.ssh/config`'te alias. Jenkins job'ları repo adresinde alias'ı kullanır, Jenkins'te kimlik bilgisi gerekmez.

| Repo | Alias | Anahtar |
| --- | --- | --- |
| AlphaTerminal | `github-alphaterminal` | `~/.ssh/id_ed25519_alphaterminal` |
| Varlik360-Backend-Admin-App | `github-varlik360` | `~/.ssh/id_ed25519_varlik360` |
| CeyizDefterim | `github-ceyizdefterim` | `~/.ssh/id_ed25519_ceyizdefterim` (2026-12-18) |
| KombinApp | `github-kombin` | `~/.ssh/id_ed25519_kombin` (oluşturma: [deploy/kombin.md](deploy/kombin.md)) |
| SharedFrame | `github.com` (varsayılan) | `~/.ssh/id_ed25519` |

GitHub'da her repoda ayrıca sunucunun kendi deploy key'i var (AlphaTerminal / Varlik360: "Hetzner VPS", CeyizDefterim: "vps-49.13.143.139").

## Jenkins kimlik bilgileri

`~/.jenkins/credentials.xml` yok: Jenkins'te kayıtlı kimlik bilgisi yok (2026-12-18). Değerler şifre / token olduğu için Jenkins → Manage Jenkins → Credentials ekranından kullanıcı girer.

| ID | Tür | Kim kullanır | Değer nereden |
| --- | --- | --- | --- |
| `varlik360-github-write` (eski adı `stockexchange-ssh-key`) | SSH Username with private key, Username `git` | Varlik360 mobil sürüm: sürüm commit'ini `main`'e push eder | `Generator/secrets/jenkins/varlik360-github-write` (GitHub'da yazma yetkili deploy key "jenkins-local mobil sürüm (yazma)", 2026-12-18) |
| `kombin-github-write` | SSH Username with private key, Username `git` | KombinApp mobil sürüm: sürüm commit'ini `main`'e push eder | `Generator/secrets/jenkins/kombin-github-write` (oluşturma: [deploy/kombin.md](deploy/kombin.md)) |
| `firebase-token` | Secret text | Varlik360 mobil: APK → Firebase App Distribution | `firebase login:ci` çıktısı |
| `mac-login-pass` | Secret text | Varlik360, CeyizDefterim, KombinApp mobil iOS: keychain kilidini açar | Mac giriş şifresi |
| `github-ssh-key` | SSH Username with private key | CeyizDefterim mobil Jenkinsfile (mobil job yok) | Gerekirse yazma yetkili deploy key |

Mobil sürüm çıkarılmadıkça (Varlik360'ta `DEPLOY_MOBILE` işaretsiz) hiçbiri gerekmez; sunucu deploy'ları SSH anahtarıyla çalışır.

## Gizli değerler: `Generator/secrets/`

Yalnız bu Mac'te. Klasör `chmod 700`, dosyalar `600`. **Yedeği yok**: Mac kaybolursa gider; ayrıca bir parola yöneticisine ya da şifreli bir yedeğe konmalı.

Proje başına bir klasör; içinde ortam başına alt klasör. `local/` bu Mac'teki geliştirme dosyalarıdır (projede aynı yoldaki symlink buraya bakar); `prod-<IP>` / `staging-<IP>` / `test-<IP>` sunucudaki dosyaların kopyasıdır (sunucu kendi dosyasını kullanır; orada değişince buraya da `scp` ile kopyalanır, komutlar [deploy/](deploy/) belgelerinde).

```
secrets/
├── alphaterminal/
│   ├── local/tests/e2e/.env              ← AlphaTerminal/tests/e2e/.env
│   └── prod-138.199.239.103/             ← /var/www/alphaterminal/.env, ops/.env
├── sharedframe/
│   ├── local/.env, tests/e2e/.env        ← SharedFrame/.env, tests/e2e/.env
│   ├── prod-138.199.239.103/.env         ← /opt/sharedframe/.env
│   └── staging-49.13.143.139/            ← /opt/sharedframe-staging/.env
├── varlik360/
│   ├── local/.env, serviceAccountKey.json ← Varlik360-Backend-Admin-App/…
│   └── prod-138.199.239.103/             ← /var/www/varlik360/.env, serviceAccountKey.json, apps/admin/.env
├── ceyizdefterim/
│   └── test-49.13.143.139/.env           ← /opt/ceyizdefterim/.env (yerelde .env yok)
├── kombin/
│   ├── local/.env                        ← KombinApp/.env
│   ├── test-49.13.143.139/.env           ← /opt/kombin/.env
│   └── kombin_app-20261224-2259.archive.gz ← sunucuya taşınmadan önceki Mac veritabanı yedeği
├── apple/                                ← Apple anahtarları (projeler arası ortak)
└── jenkins/                              ← Jenkins'e girilen anahtarlar
```

| `secrets/` altında | Projedeki symlink | Ne |
| --- | --- | --- |
| `apple/AuthKey_S9XS58AJBT.p8` | `*/apps/mobile/ios/fastlane/AuthKey_S9XS58AJBT.p8` (Varlik360, CeyizDefterim) | App Store Connect API anahtarı. Fastfile varsayılan olarak buradan okur (`ASC_KEY_PATH` ile değişir); Jenkins aynı Mac'te olduğu için mobil build'ler de buradan alır |
| `apple/AuthKey_A64SSCF9PK.p8` | — | Sign in with Apple anahtarı (Varlik360, 2026-01-27). Hesap silinince Apple token iptali için (`src/core/auth/apple-token.ts`, App Store kuralı): Varlik360 sunucu ve yerel `.env`'inde `APPLE_TEAM_ID=28FM5GV985`, `APPLE_KEY_ID=A64SSCF9PK`, `APPLE_PRIVATE_KEY` (tek satır, `\n`'li), 2026-12-18 |
| `apple/SubscriptionKey_H2TDL6Y769.p8` | — | App Store In-App Purchase anahtarı (Varlik360, 2026-01-27). Kodda kullanılmıyor; RevenueCat paneline yüklenir (abonelik doğrulama) |
| `jenkins/varlik360-github-write` | — (Jenkins kimlik bilgisi `varlik360-github-write`) | Varlik360 mobil sürüm push anahtarı |

Git'te kalan ama gizli olmayanlar: mobil `.env.dev` / `.env.prod` ve admin `.env.production` (API adresi, Google client ID, RevenueCat public anahtarı; uygulamanın içine gömülür), `google-services.json` / `GoogleService-Info.plist` (Firebase istemci ayarı), `debug.keystore`.

Git geçmişinde kalanlar: `serviceAccountKey.json` (Varlik360), `AuthKey_S9XS58AJBT.p8` (Varlik360, CeyizDefterim), AlphaTerminal `tests/e2e/.env`. Dosyalar git'ten çıkarıldı ama eski commit'lerde duruyor; anahtarlar yenilenmeli (Firebase'de yeni servis hesabı anahtarı, App Store Connect'te yeni API anahtarı, e2e hesaplarının şifresi).

## Deploy betiklerindeki sunucu adresleri (`Generator/infra/hosts.env`)

Tüm projeler sunucu adreslerini tek kaynaktan — [`Generator/infra/hosts.env`](../../infra/hosts.env) (`PROD_SERVER_HOST`, `TEST_SERVER_HOST`) — okur (`HOSTS_ENV_FILE` ile override edilebilir):

| Dosya | Okunan değişken |
| --- | --- |
| `AlphaTerminal/Jenkinsfile` | `PROD_SERVER_HOST` (`stage('Sunucu')`) |
| `Varlik360-Backend-Admin-App/Jenkinsfile` | `PROD_SERVER_HOST` (`stage('Sunucu')`) |
| `SharedFrame/scripts/deploy.sh` | `PROD_SERVER_HOST` (`prod`) / `TEST_SERVER_HOST` (`staging`) |
| `SharedFrame/scripts/staging-tunnel.sh` | `TEST_SERVER_HOST` |
| `CeyizDefterim/scripts/deploy.sh` | `TEST_SERVER_HOST` |
| `KombinApp/scripts/deploy.sh` | `TEST_SERVER_HOST` |

Apple `.p8` dosyaları Apple'dan yalnız bir kez indirilir; asılları iCloud'da (`AtakanDosyalar/Apps/Varlik360/`) yedek olarak durur, `Generator/secrets/apple/` çalışma kopyasıdır.

iCloud'daki `serviceAccountKey.json` aynı Firebase servis hesabının **eski bir anahtarı** (prod'dakinden farklı `private_key_id`); hiçbir yerde kullanılmıyor. Google Cloud → IAM → Service Accounts → `firebase-adminsdk-fbsvc` → Keys'ten silinmeli (hâlâ geçerliyse), dosya da silinebilir.
