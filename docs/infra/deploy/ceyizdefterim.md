# CeyizDefterim — deploy

Sunucu: 49.13.143.139 ([servers.md](../servers.md)), dizin `/opt/ceyizdefterim`. Domain: [domains.md](../domains.md).

| Ne | Adres | Sunucuda |
| --- | --- | --- |
| API | https://ceyiz-api.egelifesciences.com | `127.0.0.1:5090` (Docker `api`, Hangfire worker dahil) |
| Admin | https://ceyiz-admin.egelifesciences.com | `127.0.0.1:5183` (Docker `admin`) |
| Postgres | dışarı açık değil | Docker `db`; `docker compose -f docker-compose.server.yml exec db psql -U ceyizdefterim` |

Nginx: `/etc/nginx/sites-enabled/ceyiz.conf`, sertifika `/etc/letsencrypt/live/ceyiz-egelifesciences/`. Mobil uygulama sunucuya gitmez.

## Yayın

Betik projede: [`CeyizDefterim/scripts/deploy.sh`](../../../../CeyizDefterim/scripts/deploy.sh). Sunucu adresini [`Generator/infra/hosts.env`](../../../infra/hosts.env) (`TEST_SERVER_HOST`) dosyasından okur; rsync ile kaynağı sunucuya atar, sonra `docker compose -f docker-compose.server.yml` ile build edip açar. `.env` rsync'te hariçtir, sunucudaki dosya kalır.

```bash
cd ~/Documents/Project/Atakan/CeyizDefterim
scripts/deploy.sh all      # ya da: api | admin | sync
```

Jenkins: [`CeyizDefterim/Jenkinsfile`](../../../../CeyizDefterim/Jenkinsfile), elle tetiklenir (API, Admin); betiği checkout edilen workspace'ten çalıştırır (`scripts/deploy.sh api|admin`).

Jenkins job `ceyizdefterim` kurulu (`main` → 49.13.143.139 `/opt/ceyizdefterim`). Repo adresi `git@github-ceyizdefterim:atakanimo/CeyizDefterim.git`: salt-okunur deploy key, `~/.ssh/config` alias'ı; Jenkins'te kimlik bilgisi gerekmez (bkz. [access.md](../access.md)).

Mobil sürüm: `apps/mobile/Jenkinsfile` (Firebase App Distribution, TestFlight). Git kimlik bilgisi: [jenkins-git-credentials.md](jenkins-git-credentials.md).

## .env — terminalden erişme ve değiştirme

Yerelde `.env` yok (yalnız `.env.example`).

Sunucuda:

```bash
ssh root@49.13.143.139
nano /opt/ceyizdefterim/.env                # kaydet: Ctrl+O, Enter · çık: Ctrl+X
cd /opt/ceyizdefterim && docker compose -f docker-compose.server.yml up -d api
exit
```

Tek değeri okumak: `ssh root@49.13.143.139 'grep ^ANAHTAR= /opt/ceyizdefterim/.env'`

Değiştirdikten sonra Generator'daki kopyayı güncelle:

```bash
scp root@49.13.143.139:/opt/ceyizdefterim/.env ~/Documents/Project/Atakan/Generator/secrets/ceyizdefterim/test-49.13.143.139/.env
```
