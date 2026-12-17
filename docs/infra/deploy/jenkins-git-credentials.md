# Jenkins Git Credentials Yapılandırması

## 📋 Credential ID'yi Bulma

### Yöntem 1: Build Log'undan Kontrol Etme

1. Jenkins'te bir build çalıştırın
2. Build log'unu açın
3. Şu satırı arayın:
   ```
   using credential github-ssh-key
   ```
4. Buradaki credential ID'yi not edin (örn: `github-ssh-key`)

### Yöntem 2: Jenkins UI'dan Kontrol Etme

1. Jenkins ana sayfasına gidin
2. **Manage Jenkins** → **Credentials** → **System** → **Global credentials**
3. Mevcut credential'ları listeleyin
4. GitHub SSH key için kullanılan credential ID'yi bulun

### Yöntem 3: Job Yapılandırmasından Kontrol Etme

1. Jenkins job'unuza gidin
2. **Configure** → **Source Code Management** bölümüne gidin
3. **Credentials** dropdown'ından kullanılan credential'ı görün
4. Credential ID'yi not edin

---

## 🔑 Yeni Credential Oluşturma

Eğer credential yoksa veya yeni bir tane oluşturmak istiyorsanız:

### Adım 1: GitHub SSH Key Oluşturma

```bash
# SSH key oluştur (eğer yoksa)
ssh-keygen -t ed25519 -C "jenkins@<proje>" -f ~/.ssh/jenkins_github

# Public key'i GitHub'a ekle
cat ~/.ssh/jenkins_github.pub
# Bu çıktıyı GitHub → Settings → SSH and GPG keys → New SSH key
```

### Adım 2: Jenkins'te Credential Oluşturma

1. **Jenkins** → **Manage Jenkins** → **Credentials**
2. **System** → **Global credentials (unrestricted)** → **Add Credentials**
3. Formu doldurun:
   - **Kind**: `SSH Username with private key`
   - **ID**: `github-ssh-key` (veya istediğiniz ID)
   - **Description**: `GitHub SSH Key for Jenkins`
   - **Username**: GitHub kullanıcı adınız
   - **Private Key**:
     - **Enter directly** seçeneğini seçin
     - Private key içeriğini yapıştırın:
       ```bash
       cat ~/.ssh/jenkins_github
       ```
   - **Passphrase**: (Eğer key'de passphrase varsa)
4. **OK** butonuna tıklayın

### Adım 3: Jenkinsfile'da Kullanma

Jenkinsfile'da credential ID'yi güncelleyin:

```groovy
withCredentials([sshUserPrivateKey(
    credentialsId: 'github-ssh-key',  // ← Buraya credential ID'nizi yazın
    keyFileVariable: 'SSH_KEY',
    usernameVariable: 'SSH_USER'
)]) {
    // Git komutları
}
```

---

## 🔍 Mevcut Credential'ı Test Etme

Credential'ın çalışıp çalışmadığını test etmek için:

1. Jenkins'te bir test build çalıştırın
2. **Version Code Commit** stage'inde hata olup olmadığını kontrol edin
3. Eğer hata alırsanız:
   - Credential ID'nin doğru olduğundan emin olun
   - SSH key'in GitHub'a eklendiğini kontrol edin
   - Key'in write permission'a sahip olduğunu kontrol edin

---

## ⚠️ Sorun Giderme

### Hata: "Credentials not found"

**Çözüm:**

- Credential ID'nin doğru olduğundan emin olun
- Credential'ın Global scope'ta olduğundan emin olun
- Jenkins'i yeniden başlatın

### Hata: "Permission denied (publickey)"

**Çözüm:**

- SSH key'in GitHub'a eklendiğini kontrol edin
- Key'in doğru formatta olduğundan emin olun
- Key'in write permission'a sahip olduğunu kontrol edin

### Hata: "Could not read from remote repository"

**Çözüm:**

- Repository URL'in doğru olduğundan emin olun
- SSH key'in repository'ye erişim izni olduğundan emin olun
- GitHub repository settings'te deploy key veya SSH key'in eklendiğini kontrol edin

---

## 📝 Alternatif: HTTPS ile Git Push

SSH yerine HTTPS kullanmak isterseniz:

```groovy
withCredentials([usernamePassword(
    credentialsId: 'github-https',
    usernameVariable: 'GIT_USERNAME',
    passwordVariable: 'GIT_PASSWORD'
)]) {
    sh """
        git config user.name "Jenkins"
        git config user.email "jenkins@<proje>.com"
        git remote set-url origin https://\${GIT_USERNAME}:\${GIT_PASSWORD}@github.com/atakanimo/<repo>.git
        git add android/app/build.gradle
        git commit -m "chore: versionCode ${env.CURRENT_VERSION_CODE} → ${env.NEW_VERSION_CODE}"
        git push origin HEAD:main
    """
}
```

**Not:** HTTPS için GitHub Personal Access Token (PAT) kullanmanız gerekir.

---

## 🔗 İlgili Dosyalar

- `Jenkinsfile`: Git commit ve push yapılandırması
- Bu doküman. Varlik360 ve CeyizDefterim mobil Jenkinsfile'ları için ortak; `<proje>` / `<repo>` yerine projenin adı yazılır.

---

**Son Güncelleme:** 2025-12-30




