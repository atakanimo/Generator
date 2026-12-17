# Sunucular

Host projelerin (AlphaTerminal, Varlik360, SharedFrame, CeyizDefterim) çalıştığı sunucuların tek kaynağı. Projelerin deploy dokümanları IP, donanım ve yerleşim için buraya bağlanır; deploy adımları (komutlar, dizinler, env) projede kalır.

Son kontrol: 2026-12-17, SSH ile salt-okuma.

## Özet

| | **Server A** | **Server B** |
| --- | --- | --- |
| IPv4 | `138.199.239.103` | `49.13.143.139` |
| SSH | `ssh root@138.199.239.103` | `ssh root@49.13.143.139` |
| Sağlayıcı | Hetzner Cloud | Hetzner Cloud |
| Hostname | `ubuntu-8gb-fsn1-1` | `ubuntu-4gb-fsn1-5` |
| Lokasyon | Falkenstein, `fsn1-dc8` | Falkenstein, `fsn1-dc14` |
| CPU | 4 vCPU Intel Xeon Skylake, **x86_64** | 2 vCPU Ampere Neoverse-N1, **arm64** |
| RAM | 7.6 GiB | 3.7 GiB |
| Swap | yok | 2 GiB |
| Disk | 75 GB, %51 dolu | 38 GB, %76 dolu |
| Plan (tahmin, panelden doğrulanmadı) | CX32 sınıfı | CAX11 sınıfı |
| OS / kernel | Ubuntu 22.04.5 LTS / 5.15 | Ubuntu 26.04.1 LTS / 7.0 |
| Docker / nginx | 29.1.3 / 1.18.0 | 29.1.3 / 1.28.3 |
| UFW | OpenSSH, Nginx Full | OpenSSH, 80, 443, Nginx Full, 5432, 5255, 7243, 9090 |
| Let's Encrypt | egelifesciences.com, grovenhouse.com | sharedframe.com, ceyiz, neosdanismanlik.net, grovenhouse.com (eski) |

## Server A — 138.199.239.103

| Proje | Dizin | Çalışma | Domain |
| --- | --- | --- | --- |
| AlphaTerminal | `/var/www/stockexchange` | Docker: `alpha-api` (:8765), `alpha-jobs`, `alpha-mongo` (mongo 7.0.14, :27017). Web ve admin `apps/*/dist`'ten nginx ile | grovenhouse.com, www, admin |
| Varlik360 backend + admin | `/var/www/varlik360` | PM2 `varlik360` (node, :3000), admin `apps/admin/dist`. DB MongoDB Atlas'ta, sunucuda değil | egelifesciences.com, www, admin |

Deploy: yerel Jenkins → `ssh root@138.199.239.103` → git pull + build (projelerin `Jenkinsfile`'ı).

Bellek (2026-12-17, boşta):

| Süreç | RAM |
| --- | --- |
| alpha-jobs | 1.08 GiB (gece job'unda torch/FinBERT ile yükselir) |
| alpha-mongo | 1.04 GiB |
| alpha-api | 176 MiB |
| varlik360 (PM2) | 148 MiB |
| Toplam kullanılan / boş | 2.5 GiB / 4.8 GiB |

Disk: Docker image 20.4 GB, build cache 17.8 GB (tamamı silinebilir), volume 2.8 GB (hf_cache 1.75 GB, mongo 1 GB), `/var/log` 2.5 GB.

## Server B — 49.13.143.139

| Proje | Dizin | Çalışma | Domain |
| --- | --- | --- | --- |
| SharedFrame (prod) | `/opt/sharedframe` | Docker compose: web, admin, api (:5080), worker, db (postgres 16), mailpit | sharedframe.com, www, admin, api |
| CeyizDefterim | `/opt/ceyizdefterim` | Docker compose: api (:5090), admin (:5183), db (postgres 16, dışarı açık değil) | ceyiz-api.sharedframe.com, ceyiz-admin.sharedframe.com (sertifika adı `ceyiz`) |
| neosdanismanlik.net | `/var/www/neos` | Statik Angular build | neosdanismanlik.net |
| Kalıntı | `/var/www/varlik360backend` (dizin silinmiş) | PM2 `varlik360` hâlâ "online", port dinlemiyor | — |

Deploy: yerel Jenkins → projenin `scripts/deploy.sh` → rsync + `docker compose -f docker-compose.server.yml`. Container'lar 127.0.0.1'e bağlı, dışarıya yalnız nginx açık.

Bellek (2026-12-17, boşta; parantez içi compose limiti):

| Container | RAM |
| --- | --- |
| sharedframe-api | 260 MiB (512 MiB) |
| sharedframe-worker | 152 MiB (1.5 GiB) |
| sharedframe-db | 33 MiB (512 MiB) |
| sharedframe web / admin / mailpit | ~22 MiB toplam (64 MiB'ler) |
| ceyizdefterim-api | 115 MiB (512 MiB) |
| ceyizdefterim-db | 21 MiB (512 MiB) |
| ceyizdefterim-admin | 2 MiB (64 MiB) |
| Toplam kullanılan / boş | 1.5 GiB / 2.2 GiB |

Disk: Docker image 11.8 GB, build cache 9 GB (4.8 GB silinebilir), `/var/log` 4 GB, `/root` 2.1 GB, volume'lar 138 MB.

## Planlanan yerleşim

Karar 2026-12-17: Server A prod, Server B test. Adımlar: [tasima-plani.md](tasima-plani.md).

| Sunucu | Rol | Projeler |
| --- | --- | --- |
| Server A | prod | AlphaTerminal, Varlik360 (yerinde kalır), SharedFrame prod (B'den taşınır) |
| Server B | test | CeyizDefterim, SharedFrame staging (yeni), neosdanismanlik.net |

## Sunucuya gitmeyenler

| Ne | Nerede |
| --- | --- |
| Generator | Electron masaüstü uygulaması, yerel |
| IdeaMiner | Yerel Python aracı |
| Varlik360 / CeyizDefterim mobil | Yerel Jenkins → Firebase App Distribution / TestFlight |
| Jenkins | Yerel Mac, `http://127.0.0.1:8080` (`brew services start jenkins-lts`) |

DNS: tüm domainler Hostinger hPanel'de; A kayıtları yukarıdaki IP'lere.

## Açık konular

- Server A'da MongoDB `0.0.0.0:27017` ile internete açık. Docker port yayını UFW'yi atlar.
- Server B UFW'de 5432, 5255, 7243, 9090 açık; hiçbiri dinlenmiyor ya da yalnız 127.0.0.1'de.
- Server B'de kalıntı PM2 `varlik360` süreci.
- Server A'da swap yok (AlphaTerminal `FULL_ANALYZE.MD` 4 GB öneriyor).
- Server B disk %76; build cache ve `/var/log` temizlenmeli.
- Server A x86_64, Server B arm64. Image'lar sunucuda build edildiği için sorun yok; veri taşırken volume kopyalanmaz, dump alınır.
- Tüm prod tek makinede (Server A); Hetzner otomatik yedekleme kapalı (şimdilik gerek görülmedi, 2026-12-18).
