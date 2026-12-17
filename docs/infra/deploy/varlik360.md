# Varlik360 — deploy (Backend + Admin: PM2 + Nginx; mobil sürüm)

## Hızlı erişim (VPS)

Sunucu: **Server A** (`SERVER_A_HOST`, [`Generator/infra/hosts.env`](../../../infra/hosts.env)). IP, donanım ve sunucudaki diğer projeler: [Generator/docs/infra/servers.md](../servers.md). Bu belge yalnız Varlik360'ın deploy adımlarını tutar; Jenkins [`Varlik360-Backend-Admin-App/Jenkinsfile`](../../../../Varlik360-Backend-Admin-App/Jenkinsfile) sunucu adresini `hosts.env`'den okur.


|                  |                            |
| ---------------- | -------------------------- |
| **SSH**          | `ssh root@138.199.239.103` |
| **Kullanıcı**    | `root`                     |
| **Proje dizini** | `/var/www/varlik360`       |
| **PM2 process**  | `varlik360`                |


```bash
ssh root@138.199.239.103
cd /var/www/varlik360
```

> Varlik360 eskiden Server B'deydi (`/var/www/varlik360backend`); oradan kaldırıldı. Server B şu an başka projeleri çalıştırıyor, bkz. [servers.md](../servers.md).

**Git pull (VPS — deploy öncesi her seferinde):**

```bash
cd /var/www/varlik360
git fetch origin
git reset --hard origin/main
```

**PM2:**

```bash
pm2 list
pm2 logs varlik360 --lines 100
pm2 restart varlik360 --update-env
pm2 save
```

**Node / yarn (nvm):** Non-interactive SSH’te PATH boş gelebilir:

```bash
export PATH="/root/.nvm/versions/node/v24.3.0/bin:$PATH"
# veya:
export NVM_DIR="$HOME/.nvm" && . "$NVM_DIR/nvm.sh"
```

---

**Durum (canlı):** API — [https://egelifesciences.com/docs/](https://egelifesciences.com/docs/) (Swagger). Admin — [https://admin.egelifesciences.com](https://admin.egelifesciences.com).

**GitHub:** `https://github.com/atakanimo/trading-bot-bot-backend` (GitHub’da `Varlik360-Beckend-Admin` olarak da görünebilir; remote aynı repo)  
**VPS IP:** Server A, [servers.md](../servers.md) (`@` / `www` / `admin` DNS)  
**Mobil:** `apps/mobile` bu repoda. VPS'e gitmez; sürüm yerel Jenkins job'unda (`Varlik360 PROD/API/APP-Admin`) `DEPLOY_MOBILE` işaretlenince çıkar (Firebase App Distribution + TestFlight).

**Loglar (runtime JSONL):** `{LOG_DIR}/app/YYYY-MM-DD.jsonl` ve `{LOG_DIR}/jobs/YYYY-MM-DD.jsonl` (`LOG_DIR` varsayılan `logs`). İşlem kaydı Mongo’da `audit_logs` koleksiyonunda. Admin’de “Sistem Logları” ve “Metrikler” sayfalarından okunur.

---

## 0. VPS’ten önce — Git

Kod önce GitHub’a gitmeli; VPS `git fetch` / `reset` ile oradan çeker.

### 0.1 Lokal (Mac) — push

```bash
cd /path/to/Varlik360   # kendi makinedeki proje kökü

git status
git add .
git commit -m "Deploy: açıklayıcı mesaj"
git push origin main
```

> `main` dışı branch kullanıyorsan VPS’te de aynı branch’i çek.

### 0.2 VPS — GitHub SSH (ilk kurulum, `git pull` çalışmıyorsa)

Private repo için VPS’te **Deploy key** gerekir. HTTPS ile `git pull` genelde şifre/PAT ister; SSH daha kolay.

#### A) Sunucuda ne var, kontrol et

```bash
ssh root@138.199.239.103
cd /var/www/varlik360

git status
git remote -v
```


| Çıktı                                      | Ne yap                                      |
| ------------------------------------------ | ------------------------------------------- |
| `fatal: not a git repository`              | Klasör kopyalanmış; **0.2.D** ile SSH clone |
| `remote` yok veya `https://github.com/...` | **0.2.C** ile remote’u SSH yap              |
| `Permission denied (publickey)`            | **0.2.B** deploy key ekle                   |


#### B) VPS’te SSH anahtarı + GitHub Deploy key

Sunucuda:

```bash
ssh-keygen -t ed25519 -C "vps-varlik360" -f ~/.ssh/github_varlik360 -N ""
cat ~/.ssh/github_varlik360.pub
```

Çıkan **tek satır** public key’i kopyala.

GitHub’da:

1. Repo → **Settings** → **Deploy keys** → **Add deploy key**
2. Title: `VPS 138.199.239.103`
3. Key: yapıştır
4. **Allow write access** kapalı (sadece pull yeterli)

Sunucuda SSH config:

```bash
cat >> ~/.ssh/config << 'EOF'
Host github.com
  HostName github.com
  User git
  IdentityFile ~/.ssh/github_varlik360
  IdentitiesOnly yes
EOF
chmod 600 ~/.ssh/config ~/.ssh/github_varlik360
```

Bağlantı testi:

```bash
ssh -T git@github.com
```

#### C) Mevcut klasörde remote’u SSH yap

```bash
cd /var/www/varlik360
git remote -v
git remote set-url origin git@github.com:atakanimo/trading-bot-bot-backend.git
git fetch origin
git checkout main   # yoksa: git checkout -b main origin/main
git reset --hard origin/main
```

#### D) Klasör git değilse — sıfırdan clone (PM2 durdur, yedek al)

```bash
mv /var/www/varlik360 /var/www/varlik360.bak.$(date +%Y%m%d)

cd /var/www
git clone git@github.com:atakanimo/trading-bot-bot-backend.git varlik360
cd /var/www/varlik360
git checkout main
```

Sonra `.env`, `serviceAccountKey.json`, `apps/admin/.env.production` dosyalarını **yedekten** veya el ile geri koy (Git’te yok).

#### E) Pull sonrası

```bash
cd /var/www/varlik360
export PATH="/root/.nvm/versions/node/v24.3.0/bin:$PATH"
yarn install --frozen-lockfile && yarn build
yarn --cwd apps/admin install --frozen-lockfile && yarn --cwd apps/admin build
pm2 restart varlik360 --update-env
pm2 save
```

---

### 0.3 VPS — pull (kurulum bittikten sonra, her deploy)

```bash
cd /var/www/varlik360
git fetch origin
git reset --hard origin/main
```

Sonra build + restart (Bölüm 5).

---

## 1. Mimari (canlı)


| Adres                             | Ne sunar                         | Sunucuda                         |
| --------------------------------- | -------------------------------- | -------------------------------- |
| `https://egelifesciences.com`     | Backend API (Express, port 3000) | Nginx → `127.0.0.1:3000` (PM2)   |
| `https://www.egelifesciences.com` | Aynı API                         | Nginx → `127.0.0.1:3000`         |
| `https://admin.egelifesciences.com` | Admin panel (Vite, statik)     | Nginx → `apps/admin/dist`        |


**DNS:**


| Tip | Ad      | Değer             |
| --- | ------- | ----------------- |
| A   | `@`     | `138.199.239.103` |
| A   | `www`   | `138.199.239.103` |
| A   | `admin` | `138.199.239.103` |


Nginx site dosyaları: `/etc/nginx/sites-enabled/varlik360`, `varlik-admin`.

---

## 2. VPS ön koşullar

```bash
sudo apt update && sudo apt install -y git nginx certbot python3-certbot-nginx

# Node (nvm önerilir — canlıda v24.x)
curl -o- https://raw.githubusercontent.com/nvm-sh/nvm/v0.40.1/install.sh | bash
# shell’i yenile, sonra:
nvm install 24
npm install -g yarn pm2
# yarn yoksa: corepack enable && corepack prepare yarn@1.22.22 --activate
pm2 startup   # çıkan komutu root olarak çalıştır
```

---

## 3. İlk kurulum (bir kez)

```bash
sudo mkdir -p /var/www
cd /var/www

git clone git@github.com:atakanimo/trading-bot-bot-backend.git varlik360
cd varlik360
```

### 3.1 Ortam dosyaları

**Kök `.env`** (backend — örnek; kendi değerlerinle doldur):

```env
PORT=3000
NODE_ENV=production
TZ=Europe/Istanbul
MONGODB_URI=mongodb+srv://...
JWT_SECRET=...
CRON_TIMEZONE=Europe/Istanbul
ISPRODUCTION=true
# İsteğe bağlı — virgülle ek origin (varsayılan listede admin + egelifesciences var)
# CORS_ORIGINS=https://baska-domain.com
# Firebase, mail vb. — local .env ile aynı set
# Loglama (isteğe bağlı; varsayılanlar):
# SERVICE_NAME=varlik-backend
# LOG_DIR=logs
# LOG_RETENTION_DAYS=30
# AUDIT_RETENTION_DAYS=365
# SLOW_REQUEST_MS=1000
```

**`apps/admin/.env.production`** (admin build için):

```env
VITE_API_BASE_URL=https://egelifesciences.com
```

> Admin API adresi **build sırasında** gömülür; domain değişince admin’i yeniden `yarn build` gerekir.

**Firebase:** `serviceAccountKey.json` dosyasını sunucuya kopyala (repo’da olmamalı).

```bash
chmod 600 .env serviceAccountKey.json
mkdir -p logs/app logs/jobs
```

### 3.2 Bağımlılık ve build

```bash
cd /var/www/varlik360
export PATH="/root/.nvm/versions/node/v24.3.0/bin:$PATH"

yarn install --frozen-lockfile
yarn build

yarn --cwd apps/admin install --frozen-lockfile
yarn --cwd apps/admin build
```

### 3.3 PM2 — backend

Canlı process adı: **`varlik360`** (`dist/index.js`, cwd `/var/www/varlik360`).

Örnek `ecosystem.config.cjs`:

```javascript
module.exports = {
  apps: [
    {
      name: 'varlik360',
      cwd: '/var/www/varlik360',
      script: 'dist/index.js',
      instances: 1,
      exec_mode: 'fork',
      env: {
        NODE_ENV: 'production'
      },
      max_memory_restart: '800M'
    }
  ]
};
```

```bash
ls -la dist/
pm2 start ecosystem.config.cjs
# veya mevcut process: pm2 restart varlik360 --update-env
pm2 save
```

---

## 4. Nginx (canlıya yakın)

### 4.1 API — `egelifesciences.com` / `www`

`/etc/nginx/sites-available/varlik360` (özet):

```nginx
server {
    server_name egelifesciences.com www.egelifesciences.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    listen 443 ssl;
    # ssl_* certbot tarafından yönetilir
}
```

### 4.2 Admin — `admin.egelifesciences.com`

`/etc/nginx/sites-available/varlik-admin` (özet):

```nginx
server {
    server_name admin.egelifesciences.com;

    root /var/www/varlik360/apps/admin/dist;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }

    listen 443 ssl;
    # ssl_* certbot tarafından yönetilir
}
```

```bash
sudo ln -sf /etc/nginx/sites-available/varlik360 /etc/nginx/sites-enabled/
sudo ln -sf /etc/nginx/sites-available/varlik-admin /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

### 4.3 SSL (Let’s Encrypt)

```bash
sudo certbot --nginx -d egelifesciences.com -d www.egelifesciences.com -d admin.egelifesciences.com
```

---

## 5. Manuel deploy

Lokalden önce `git push origin main`, sonra VPS:

```bash
ssh root@138.199.239.103
export PATH="/root/.nvm/versions/node/v24.3.0/bin:$PATH"
cd /var/www/varlik360

git fetch origin
git reset --hard origin/main

mkdir -p logs/app logs/jobs

yarn install --frozen-lockfile
yarn build

# Yalnız ortak loglamaya geçilen ilk deploy’da, pm2 restart’tan önce bir kez:
# ./node_modules/.bin/ts-node scripts/purge-legacy-logs.ts          # kuru çalışma
# ./node_modules/.bin/ts-node scripts/purge-legacy-logs.ts --apply  # eski auditlogs + LOG_DIR siler

yarn --cwd apps/admin install --frozen-lockfile
yarn --cwd apps/admin build

pm2 restart varlik360 --update-env
pm2 save
pm2 logs varlik360 --lines 50
curl -s https://egelifesciences.com/health
```

Admin: `https://admin.egelifesciences.com`

---

## 6. Kontrol listesi

- DNS: `@` / `www` / `admin` → `138.199.239.103`
- `.env` + `serviceAccountKey.json` sunucuda
- `apps/admin/.env.production` → `VITE_API_BASE_URL=https://egelifesciences.com`
- `yarn build` + admin build hatasız
- PM2 `varlik360` `online`, `curl /health` 200
- Nginx + SSL (`admin` + ana domain)
- Runtime loglar `logs/app` / `logs/jobs` altında

---

## 7. Sık sorunlar


| Sorun                | Çözüm                                                                                                                 |
| -------------------- | --------------------------------------------------------------------------------------------------------------------- |
| Admin boş / API hata | `VITE_API_BASE_URL` yanlış; admin’i yeniden `yarn build`                                                              |
| CORS                 | Backend’i deploy et; origin `https://admin.egelifesciences.com` listede                                               |
| PM2 hemen düşüyor    | `pm2 logs varlik360`; Mongo / Firebase / `.env`                                                                       |
| `yarn: command not found` | nvm PATH: `export PATH="/root/.nvm/versions/node/v24.3.0/bin:$PATH"` veya `corepack prepare yarn@1.22.22 --activate` |
| `git pull` auth      | Deploy key: GitHub → repo → Deploy keys                                                                               |
| `dist/index.js` yok  | `yarn build` çıktı yolunu PM2 script’inde düzelt                                                                      |
| Eski IP’ye SSH       | Kullanma — canlı `138.199.239.103`                                                                                    |


---

## 8. Güvenlik

- `.env`, `serviceAccountKey.json` **asla** Git’e girmesin (`.gitignore`’da).
- SSH key ile giriş; mümkünse firewall: 80/443 açık, 3000 dışarıya kapalı.

---

## Mobil sürüm

Mağaza sürümü yerel Jenkins'teki `Varlik360 PROD/API/APP-Admin` job'unda `DEPLOY_MOBILE` işaretlenerek çıkar. Job şu adımları izler:

1. Paketler ve pod'lar kurulur.
2. `versionCode` ve iOS build numarası bir artırılır.
3. `.env.prod` devreye alınır.
4. Android APK → Firebase App Distribution ("Testers" grubu).
5. iOS → `fastlane beta` ile TestFlight.
6. Sürüm numarası değişikliği ana repoya `[skip ci]` ile commit edilir.

Credential'lar için bkz. [jenkins-git-credentials.md](jenkins-git-credentials.md).


## .env — terminalden erişme ve değiştirme

Yerelde dosyalar `Generator/secrets/Varlik360-Backend-Admin-App/` altında (`.env`, `serviceAccountKey.json`); projedekiler bağlantı.

```bash
nano ~/Documents/Project/Atakan/Generator/secrets/Varlik360-Backend-Admin-App/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
```

Sonra yerel backend'i yeniden başlat.

Sunucuda:

```bash
ssh root@138.199.239.103
nano /var/www/varlik360/.env    # kaydet: Ctrl+O, Enter · çık: Ctrl+X
export PATH="$(ls -d /root/.nvm/versions/node/*/bin | tail -1):$PATH"
pm2 restart varlik360 --update-env
exit
```

Admin ayarı (`/var/www/varlik360/apps/admin/.env`) build sırasında gömülür: değiştirince `cd /var/www/varlik360/apps/admin && yarn build`.

Tek değeri okumak: `ssh root@138.199.239.103 'grep ^ANAHTAR= /var/www/varlik360/.env'`

Değiştirdikten sonra Generator'daki kopyayı güncelle:

```bash
scp root@138.199.239.103:/var/www/varlik360/.env ~/Documents/Project/Atakan/Generator/secrets/servers/A/varlik360/.env
```
