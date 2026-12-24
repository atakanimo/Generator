# Sunucular

Host projelerin (AlphaTerminal, Varlik360, SharedFrame, CeyizDefterim) çalıştığı sunucuların tek kaynağı. Projelerin deploy dokümanları IP, donanım ve yerleşim için buraya bağlanır; deploy adımları (komutlar, dizinler, env) projede kalır. Sabit sunucu adresleri [`Generator/infra/hosts.env`](../../infra/hosts.env) dosyasındadır.

Son kontrol: 2026-12-18, SSH ile.

## Özet

| | **138.199.239.103 (prod)** | **49.13.143.139 (test)** |
| --- | --- | --- |
| IPv4 | `138.199.239.103` | `49.13.143.139` |
| SSH | `ssh root@138.199.239.103` | `ssh root@49.13.143.139` |
| Sağlayıcı | Hetzner Cloud | Hetzner Cloud |
| Hostname | `ubuntu-8gb-fsn1-1` | `ubuntu-4gb-fsn1-5` |
| Lokasyon | Falkenstein, `fsn1-dc8` | Falkenstein, `fsn1-dc14` |
| CPU | 4 vCPU Intel Xeon Skylake, **x86_64** | 2 vCPU Ampere Neoverse-N1, **arm64** |
| RAM | 7.6 GiB | 3.7 GiB |
| Swap | 4 GiB (`/swapfile`, `vm.swappiness=10`) | 2 GiB (`/swapfile`) |
| Disk | 75 GB, **%34** dolu (24G / 48G boş) | 38 GB, **%49** dolu (18G / 19G boş; 2026-12-18 eski prod image'ları silindi) |
| Plan (tahmin, panelden doğrulanmadı) | CX32 sınıfı | CAX11 sınıfı |
| OS / kernel | Ubuntu 22.04.5 LTS / 5.15 | Ubuntu 26.04.1 LTS / 7.0 |
| Docker / nginx | 29.1.3 / 1.18.0 | 29.1.3 / 1.28.3 |
| UFW | OpenSSH, Nginx Full | OpenSSH, 80, 443, Nginx Full |
| Let's Encrypt | `egelifesciences.com`, `alpha.egelifesciences.com`, `sharedframe.com` | `staging.sharedframe.com`, `ceyiz-egelifesciences`, `neosdanismanlik.net` (eski: `sharedframe.com`, `grovenhouse.com`, `ceyiz`; Faz 6'da silinecek) |

## 138.199.239.103 — `138.199.239.103` (prod)

| Proje | Dizin | Çalışma | Domain |
| --- | --- | --- | --- |
| AlphaTerminal | `/var/www/alphaterminal` | Docker: `alpha-api` (`:8765`), `alpha-jobs`, `alpha-mongo` (`127.0.0.1:27017`, mongo 7.0.14). Web ve admin `apps/*/dist`'ten nginx ile | `alpha.egelifesciences.com`, `alpha-admin.egelifesciences.com` |
| Varlik360 backend + admin | `/var/www/varlik360` | PM2 `varlik360` (node, `:3000`), admin `apps/admin/dist`. DB MongoDB Atlas'ta, sunucuda değil | `egelifesciences.com`, `www`, `admin` |
| SharedFrame (prod) | `/opt/sharedframe` | Docker compose (`-p sharedframe`): `db` (`127.0.0.1:5432`, postgres 16), `api` (`127.0.0.1:5080`), `worker`, `web` (`127.0.0.1:3001`), `admin` (`127.0.0.1:5173`). Mailpit yok (gerçek SMTP) | `sharedframe.com`, `www`, `api`, `admin` |

Deploy: yerel Jenkins → `Generator/infra/hosts.env` (`PROD_SERVER_HOST`) → AlphaTerminal / Varlik360 `git pull/reset` + build; SharedFrame `DEPLOY_ENV=prod scripts/deploy.sh`.

Bellek (2026-12-18 canlı ölçüm; parantez içi compose limiti):

| Süreç / Container | RAM |
| --- | --- |
| `alpha-jobs` | 1.21 GiB |
| `alpha-mongo` | 459 MiB |
| `alpha-api` | 161 MiB |
| `sharedframe-api-1` | 143 MiB (512 MiB) |
| `sharedframe-worker-1` | 127 MiB (1.5 GiB) |
| `varlik360` (PM2) | 107 MiB |
| `sharedframe-db-1` | 61 MiB (512 MiB) |
| `sharedframe-web-1` | 12 MiB (64 MiB) |
| `sharedframe-admin-1` | 5 MiB (64 MiB) |
| Toplam kullanılan / boş | **2.3 GiB / 4.8 GiB** (Swap 33 MiB / 4.0 GiB) |

Disk (2026-12-18, `docker builder prune` sonrası): Docker image 10.3 GB, volume 2.84 GB (`hf_cache` + `mongo` + `sharedframe`), build cache 0B; journald `SystemMaxUse=500M` sınırlı.

## 49.13.143.139 — `49.13.143.139` (test)

| Proje | Dizin | Çalışma | Domain |
| --- | --- | --- | --- |
| SharedFrame (staging) | `/opt/sharedframe-staging` | Docker compose (`-p sharedframe-staging`): `web` (`127.0.0.1:3002`, `noindex`, şifre yok), `admin` (`127.0.0.1:5174`, `noindex`), `api` (`127.0.0.1:5081`, `noindex`), `worker` (`1 GiB`, `Jobs__ExportMemoryMb=512`), `db` (`127.0.0.1:5433`, postgres 16), `mailpit` (`127.0.0.1:8026` UI / `1026` SMTP) | `staging.sharedframe.com`, `staging-api.sharedframe.com`, `staging-admin.sharedframe.com` |
| CeyizDefterim | `/opt/ceyizdefterim` | Docker compose: `api` (`127.0.0.1:5090`), `admin` (`127.0.0.1:5183`), `db` (postgres 16, dışarı açık değil) | `ceyiz-api.egelifesciences.com`, `ceyiz-admin.egelifesciences.com` (sertifika `ceyiz-egelifesciences`) |
| KombinApp | `/opt/kombin` | Docker compose: `api` (`127.0.0.1:8100`), `admin` (`127.0.0.1:5184`), `worker`, `mongo` (7.0.14, dışarı açık değil) | `kombin-api.egelifesciences.com`, `kombin-admin.egelifesciences.com` (sertifika `kombin-egelifesciences`) |

Eski `/opt/sharedframe` prod stack durduruldu (`sharedframe-migration-2026-12-18.dump` yedeği `/root/` altında saklanıyor); kalıntı PM2 `varlik360` süreci kaldırıldı.

Deploy: yerel Jenkins / betik → `Generator/infra/hosts.env` (`TEST_SERVER_HOST`) → `scripts/deploy.sh` → rsync + `docker compose`. Container'lar `127.0.0.1`'e bağlı, dışarıya yalnız nginx açık.

Bellek (2026-12-18 canlı ölçüm; parantez içi compose limiti):

| Container | RAM |
| --- | --- |
| `kombin-api-1` / `worker` / `mongo` / `admin` (2026-12-24) | 153 / 97 / 107 / 6 MiB (512 / 768 / 512 / 64 MiB) |
| `sharedframe-staging-api-1` | 124 MiB (512 MiB) |
| `sharedframe-staging-worker-1` | 96 MiB (1 GiB) |
| `sharedframe-staging-db-1` | 82 MiB (512 MiB) |
| `ceyizdefterim-api-1` | 67 MiB (512 MiB) |
| `sharedframe-staging-mailpit-1` | 25 MiB (64 MiB) |
| `ceyizdefterim-db-1` | 13 MiB (512 MiB) |
| `sharedframe-staging-web-1` | 10 MiB (64 MiB) |
| `sharedframe-staging-admin-1` | 3 MiB (64 MiB) |
| `ceyizdefterim-admin-1` | 1 MiB (64 MiB) |
| Toplam kullanılan / boş | **1.3 GiB / 2.4 GiB** (Swap 366 MiB / 2.0 GiB) |

Disk (2026-12-18, `docker builder prune` sonrası): Docker image 8.76 GB (4.8 GB kullanılmayan eski prod imajları), volume 190.3 MB (70.4 MB eski prod log/boş volume), build cache 0B; journald `SystemMaxUse=500M` sınırlı.

## Sunucuya gitmeyenler

| Ne | Nerede |
| --- | --- |
| Generator | Electron masaüstü uygulaması, yerel |
| IdeaMiner | Yerel Python aracı |
| Varlik360 / CeyizDefterim mobil | Yerel Jenkins → Firebase App Distribution / TestFlight |
| Jenkins | Yerel Mac, `http://127.0.0.1:8080` (`brew services start jenkins-lts`) |

DNS: tüm domainler Hostinger hPanel'de; A kayıtları yukarıdaki IP'lere.

## Açık konular

- Hetzner otomatik yedekleme kapalı; şimdilik gerek görülmedi (karar 2026-12-18).
- Yapıldı (2026-12-18): `alpha-api` yalnız `127.0.0.1:8765`; 49.13.143.139 UFW'den `5080/tcp`, `5173/tcp` silindi; deploy'lardan sonra Docker temizliği.
