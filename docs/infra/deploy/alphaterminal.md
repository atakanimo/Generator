# AlphaTerminal — deploy

Sunucu: 138.199.239.103 ([servers.md](../servers.md)). Domain: [domains.md](../domains.md). Güncelleme betiği projede: [`AlphaTerminal/deploy.sh`](../../../../AlphaTerminal/deploy.sh), Jenkins: [`AlphaTerminal/Jenkinsfile`](../../../../AlphaTerminal/Jenkinsfile).

## Deploy ve operasyon notları

_Kaynak: `AlphaTerminal/documents/FULL_ANALYZE.MD` §10 (buraya taşındı). Aşağıdaki §10.x atıfları bu bölümün alt başlıklarıdır._

10.1 V1 Deploy Kararı — Yol B (Hybrid Docker)

Başlangıç deploy'u Hetzner 2 vCPU / 4 GB üzerinde tasarlandı; **güncel prod 4 vCPU / 8 GB RAM**. Local transformers ve torch nedeniyle stabilite ayarları (tek worker, sequential market, tek model) korunur — headroom arttı, mimari kurallar aynı.

**Mimari (V1):**

```
Hetzner VPS (Ubuntu)
├── Docker
│   ├── mongo            (MongoDB 7.0)
│   ├── api              (FastAPI / uvicorn)
│   └── jobs             (APScheduler + nightly job runner)
│   └── (volumes)
│       ├── mongo_data
│       └── hf-cache     (HuggingFace model cache)
│
└── Host (Ubuntu native)
    ├── nginx            (TLS + reverse proxy + static serve)
    │   ├── apps/web build → /var/www/web/
    │   └── apps/admin build → /var/www/admin/
    └── certbot          (Let's Encrypt otomatik yenileme)
```

**Bölünme gerekçesi:**

- **Python (api + jobs) container'da** — `torch`, `transformers`, HF cache, scheduler tek image içinde izole; VPS rebuild senaryosunda `docker compose up -d --build` ile 5 dk'da ayağa kalkar.
- **Frontend host'ta nginx** — `apps/web` ve `apps/admin` Vite build → `dist/` statik dosyaları. Container'a almak gereksiz ekstra service ve RAM tüketimi; nginx zaten TLS + reverse proxy işini görüyor. (Yol C — frontend container — V2'ye bırakılır.)
- **Mongo container'da** — zaten mevcut `ops/docker-compose.yml`'da, değişmez.

**Çalıştırma kuralları:**

- Uvicorn tek worker ile çalışır (`--workers 1`).
- Nightly job marketleri sırayla işler (US → UK → TR → DE).
- Transformers model lazy-load edilir; aynı anda tek model RAM'de.
- Sentiment `batchSize=8`.
- Provider hatasında `sentimentScore=None` (pipeline durmaz).
- Dört market için aynı classifier (FinBERT) — §5.2.

> **Deploy önceliği:** Docker-ize çalışma **önce local'de** doğrulanır (`docker compose up -d`, `./deploy.sh` smoke test); VPS deploy en son adımdır.

    10.2 Swap

8 GB RAM’de swap zorunlu değil; torch + Mongo spike için 4 GB swap OOM emniyeti olarak yeter:

sudo fallocate -l 4G /swapfile
sudo chmod 600 /swapfile
sudo mkswap /swapfile
sudo swapon /swapfile
echo '/swapfile none swap sw 0 0' | sudo tee -a /etc/fstab

Swap performans için değil, OOM riskini azaltmak için kullanılır.

10.3 Disk Yönetimi ve HF Model Cache Stratejisi

Disk boyutu Hetzner planına bağlıdır (CPU/RAM: **4 vCPU / 8 GB**); volume ve image büyümesini izleyin. Disk basıncı kaynakları:

| Kaynak | Yaklaşık | Strateji |
|--------|----------|----------|
| Docker images | 1–3 GB | Image içine model **gömülmez**; periyodik `docker image prune` |
| Torch + transformers wheels | ~700 MB | Tek seferlik install; layer cache'lenir |
| HuggingFace model cache | ~500 MB / model | **Named volume + prewarm script** (aşağı) |
| MongoDB volume | büyür | Index + cache izlemesi, eski `ohlcv_data` retention |
| Logs | büyür | Ortak `logs/app/`, `logs/jobs/`: `LOG_RETENTION_DAYS` (30) otomatik silme. Alpha'ya özel `logs/YYYY-MM-DD/`: otomatik silme yok |
| OHLCV cache | büyür | `cleanup_caches` job stale + orphan temizliği |

**HF model dağıtım kararı: Named volume + tek seferlik prewarm script**

Image içine model gömme (Dockerfile `RUN python -c "..."`) veya runtime ilk-çağrı download seçenekleri yerine; image küçük kalır, OOM riski azalır, container restart'ında tekrar download olmaz.

`ops/docker-compose.yml` (özet):

```yaml
volumes:
  hf-cache:

services:
  api:
    volumes:
      - hf-cache:/app/.cache/huggingface
    environment:
      HF_HOME: /app/.cache/huggingface
      TRANSFORMERS_OFFLINE: "0"   # ilk warm-up sonrası "1" yapılabilir

  jobs:
    volumes:
      - hf-cache:/app/.cache/huggingface
    environment:
      HF_HOME: /app/.cache/huggingface
```

Tek seferlik (her yeni VPS / volume reset sonrası) prewarm — **`jobs` service'i** üzerinden, çünkü FinBERT'i ilk kullanan o:

```bash
docker compose run --rm jobs python -m scripts.prewarm_models
```

(`api` service'inde de aynı volume mount'lu olduğu için `docker compose run --rm api ...` da çalışır; ikisi arasında pratik fark yok.)

`scripts/prewarm_models.py`:

- DB'den `provider_configs` koleksiyonunu okur.
- `providerType == "newsClassify"` ve `enabled == true` olan tüm doc'ların `features.modelId` değerleri için `transformers.AutoModelForSequenceClassification.from_pretrained(modelId)` + `AutoTokenizer.from_pretrained(modelId)` çağrılarını yapar — model HF Hub'dan `hf-cache` volume'üne iner.
- Başarılı modeller için sahte 1 cümlelik classify çağrısı; dosya bütünlüğünü doğrular.
- Stdout'a indirilen modeller + boyut raporu.

V1 davranışı (script ilk çalışınca):

```
✓ ProsusAI/finbert (440 MB)
prewarm completed in 38s; HF cache size: 442 MB
```

Bu yaklaşımın faydası:

- **Image küçük** — Docker registry transferi hızlı; layer cache iyi çalışır.
- **Volume persist** — `docker compose down && up` model'i kaybetmez; restart anında network gerekmez.
- **Deterministik prod** — Prewarm sonrası `TRANSFORMERS_OFFLINE=1` ile unutulmuş bir online attempt prod'da çökme sebebi olamaz.
- **Yeni model eklemek** = sadece `provider_configs` doc'u + script tekrar çalıştır; image rebuild yok.

Volume backup: HF cache kaybolursa script tekrar koşar; veri kaybı yok ama nightly job ilk koşusunda 30-60s gecikme olur. Bu yüzden Hetzner snapshot'larına `hf-cache` dahil edilmesi tavsiye edilir.

Genel disk önerileri (yine):

- `HF_HOME=/app/.cache/huggingface` env her container'da set.
- Log retention: ortak `logs/app/`, `logs/jobs/` için `LOG_RETENTION_DAYS` (uygulama siler); Alpha'ya özel `logs/<gün>/` için `logrotate` veya custom cleanup (`cleanup_caches` job extension).
- `docker system prune --volumes` periyodik (manuel; `hf-cache` named volume'ü etkilemez).
- MongoDB index ve cache büyümesi `db.stats()` ile izlenir.

10.4 VPS İlk Kurulum (Bir Kerelik)

Yeni Hetzner VPS açıldıktan sonra **tek seferlik** 9 adım. Sonraki update'ler için §10.5 `deploy.sh`.

```bash
# 1. Sistem hazırlığı
sudo apt update
sudo apt install -y docker.io docker-compose-v2 nginx certbot \
                    python3-certbot-nginx nodejs npm git rsync

# 2. Repo
sudo mkdir -p /var/www/alphaterminal && sudo chown $USER /var/www/alphaterminal
git clone <repo-url> /var/www/alphaterminal
cd /var/www/alphaterminal

# 3. Env
cp .env.example .env
$EDITOR .env                # JWT_SECRET, API anahtarları (git dışı; imaja kopyalanmaz)
cp ops/.env.example ops/.env
$EDITOR ops/.env            # MONGO_ROOT_PASSWORD, APP_DB_PASSWORD

# 4. Backend container'ları başlat (mongo + api + jobs + hf-cache volume)
docker compose -f ops/docker-compose.yml up -d --build

# 5. HF model prewarm (bir kerelik, ~30-60 sn)
docker compose -f ops/docker-compose.yml run --rm jobs python -m scripts.prewarm_models

# 6. Config verisi: seed script yok. Prod DB'den ops/sync-collection-from-prod.sh ile alınır
#    veya admin Markets / Providers UI ile girilir (bkz. ops/README.md).

# 7. Frontend ilk build
sudo mkdir -p /var/www/web /var/www/admin
(cd apps/web   && npm install && npm run build && sudo cp -r dist/* /var/www/web/)
(cd apps/admin && npm install && npm run build && sudo cp -r dist/* /var/www/admin/)

# 8. Nginx config + reload
sudo cp ops/nginx.conf /etc/nginx/sites-available/alphaterminal
sudo ln -s /etc/nginx/sites-available/alphaterminal /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx

# 9. TLS (Let's Encrypt — otomatik yenileme certbot.timer ile)
sudo certbot --nginx -d alpha.egelifesciences.com -d alpha-admin.egelifesciences.com
```

**Swap ayrı bir adım** — bkz. §10.2; ilk kurulumda dahil edilebilir.

10.5 Update Workflow — `deploy.sh`

Proje kökünde [`deploy.sh`](../../../../AlphaTerminal/deploy.sh) (VPS path: `/var/www/alphaterminal`). Nginx doğrudan `apps/web/dist` ve `apps/admin/dist` sunar — rsync yok.

```bash
cd /var/www/alphaterminal
chmod +x deploy.sh   # bir kez
./deploy.sh
# ./deploy.sh --frontend-only
# ./deploy.sh --backend-only
# ./deploy.sh --skip-git
```

Özet adımlar: `git pull --ff-only` → `ops/docker compose up -d --build api jobs` → `apps/web` + `apps/admin` `npm ci && npm run build` → health `http://127.0.0.1:8765/api/v1/health`.

**Süre (tipik):**

| Senaryo | Backend rebuild | Web build | Admin build | Toplam |
|---|---|---|---|---|
| Sadece Python kodu | 15-30 sn | 0 (skip) | 0 (skip) | ~30 sn |
| Sadece frontend (her ikisi) | 0 | 60-90 sn | 60-90 sn | ~3 dk |
| Tam stack değişikliği | 30 sn | 90 sn | 90 sn | ~3-4 dk |

`docker compose` ve `npm install` her ikisi de cache aware; sadece değişen layer/dependency yeniden işlenir.

10.6 Dev Workflow (Local)

Senin Mac'inde — VPS'e dokunmadan geliştirme:

```bash
# Backend container'da (api + jobs + mongo)
docker compose -f ops/docker-compose.dev.yml up -d

# Frontend Vite dev server'lar (HMR ile hot-reload)
(cd apps/web   && npm run dev)   # http://localhost:5173
(cd apps/admin && npm run dev)   # http://localhost:5174
```

`docker-compose.dev.yml` farkları:

- `services/`, `packages/`, `jobs/`, `scripts/` host'tan **volume mount** edilir.
- `uvicorn --reload` aktif (Python edit → 2 saniyede otomatik restart).
- Mongo container'ı port 27017'yi host'a expose eder (Compass / MongoDB Atlas SDK ile debug için).
- `hf-cache` volume **dev makinede ayrı** (`alpha-terminal_hf-cache-dev`) — prod cache'ini kirletmez.

**Workflow:**

- Python kodu edit → uvicorn reload → ekstra adım yok.
- TS/TSX edit → Vite HMR → ekstra adım yok.
- `requirements.txt` ekledin → `docker compose build api jobs` (1-3 dk).
- `package.json` ekledin → `npm install` çalıştır.

10.7 V2 Ölçekleme

Sistem büyürse önerilen ayrım:

- API container ayrı, jobs container ayrı (zaten Yol B böyle)
- ML sentiment worker container (transformers ayrı process)
- Frontend container (apps/web + apps/admin → nginx container × 2)
- Reverse proxy: Caddy / Traefik (TLS otomatik)
- MongoDB managed veya ayrı VPS
- Redis rate limit/cache layer

V1'de bu ayrım zorunlu değildir.

## Sunucu notları (eski `ops/README.md`)

### VPS: `config.env` → `.env`

Mevcut sunucuda sırlar hâlâ `config.env` ise, bu sürümün deploy'undan önce bir kez
`mv config.env .env` (repo kökü). Jenkins `Backend Build` aşaması `.env` yoksa
bunu yapar ve dosya yoksa durur. İmaj `config.env` kopyalamaz; api/jobs
`env_file: ../.env` ile açılır. `.env` değişince `docker compose up -d` yeter,
yeniden build gerekmez.

### VPS'e taşıma

Aynı `docker-compose.yml` + `mongo-init.js` VPS'te birebir çalışır. Adımlar:

```bash
# 1) Lokalde snapshot al
docker exec alpha-mongo mongodump \
    --uri="mongodb://root:LOCAL_ROOT_PWD@localhost:27017" \
    --out=/tmp/dump
docker cp alpha-mongo:/tmp/dump ./dump

# 2) VPS'e dosyaları at
scp -r ops/ user@vps:/opt/alpha-terminal/
scp -r dump/ user@vps:/opt/alpha-terminal/

# 3) VPS'te .env parolalarını PROD değerlerine set et
ssh user@vps
cd /opt/alpha-terminal/ops
cp .env.example .env && vi .env   # prod parolaları yaz

# 4) VPS'te ayağa kaldır
docker compose up -d
docker compose ps

# 5) Veriyi geri yükle (sadece ilk geçişte)
docker cp /opt/alpha-terminal/dump alpha-mongo:/tmp/dump
docker exec alpha-mongo mongorestore \
    --uri="mongodb://root:PROD_ROOT_PWD@localhost:27017" \
    /tmp/dump

# 6) Repo kökündeki `.env` içinde MONGO_URI'yi prod parolayla güncelle — bitti.
#    (Docker api/jobs bu URI'yi compose `environment` ile ezer; lokal uvicorn okur.)
```

#### Güvenlik önerileri (VPS)

- `MONGO_BIND=127.0.0.1` bırakın (default). API container'ı aynı Docker
  network'te olduğu için Mongo'ya `mongo:27017` hostname'iyle erişir; dış
  dünyaya hiç port açmazsınız. En güvenli yol budur.
- Zorunlu olmadıkça `MONGO_BIND=0.0.0.0` yapmayın; yaparsanız mutlaka:
  - UFW/iptables ile sadece API IP'sini izin verin,
  - `--tlsMode requireTLS` ekleyin,
  - Parolaları en az 32 karakter random yapın.
- `ops/.env` **asla** commit'lenmez (`.gitignore` ile korunuyor).
- Backup otomatik olsun (cron + S3/B2 upload). V1'de elle dump yeterli.


## .env — terminalden erişme ve değiştirme

Yerelde yalnız e2e test ayarı var: `Generator/secrets/alphaterminal/local/tests/e2e/.env` (projedeki `tests/e2e/.env` ona bağlantı).

```bash
nano ~/Documents/Project/Atakan/Generator/secrets/alphaterminal/local/tests/e2e/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
```

Sunucuda (api ve jobs `env_file: ../.env` ile okur, yeniden build gerekmez):

```bash
ssh root@138.199.239.103
nano /var/www/alphaterminal/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
cd /var/www/alphaterminal/ops && docker compose up -d api jobs
exit
```

Tek değeri okumak: `ssh root@138.199.239.103 'grep ^ANAHTAR= /var/www/alphaterminal/.env'`

Değiştirdikten sonra Generator'daki kopyayı güncelle:

```bash
scp root@138.199.239.103:/var/www/alphaterminal/.env ~/Documents/Project/Atakan/Generator/secrets/alphaterminal/prod-138.199.239.103/.env
```
