# Bakım Takip

Üretim sahası bakım ekipleri için **PIN tabanlı** canlı makine arıza müdahale, QR makine eşleştirme, vardiya iş yükü takibi, ekip sohbeti ve Google Sheets arşivleme uygulaması (PWA + Capacitor).

## 1. Yerel Kurulum ve Geliştirme

Gereksinimler: **Node.js 22+** ve **npm**.

```bash
npm install --legacy-peer-deps
npm run dev
```

Uygulama varsayılan olarak `http://localhost:3000` adresinde açılır.

### Faydalı Komutlar

| Komut | Açıklama |
| --- | --- |
| `npm run dev` | Geliştirme sunucusunu başlatır (port `3000`) |
| `npm run lint` | TypeScript tip kontrolü (`tsc --noEmit`) |
| `npm run build` | Üretim web/PWA derlemesi (`dist/`) |
| `npm run build:mobile` | Capacitor uyumlu derleme (`VITE_CAPACITOR=true`) |
| `npm run preview` | Derlenen `dist/` çıktısını yerel önizler |

> Opsiyonel ortam değişkenleri `.env.example` dosyasında belgelenmiştir (ör. Apps Script köprüsünde paylaşımlı anahtar etkinse `VITE_BRIDGE_SECRET`).

## 2. GitHub Pages Yayını

Repo, `.github/workflows/deploy-pages.yml` iş akışı ile `main`/`master` dalına her push edildiğinde otomatik yayınlanır:

1. GitHub deposunda **Settings → Pages → Build and deployment → Source** seçeneğini **GitHub Actions** yapın.
2. `main` dalına push edin veya **Actions → GitHub Pages Yayınla → Run workflow** ile tetikleyin.
3. Manuel derleme gerekirse alt yol belirtilerek derlenebilir:

```bash
VITE_BASE_PATH=/<repo-adi>/ npm run build
```

## 3. Capacitor Mobil (Android / iOS) Derleme

Uygulama ayarları `capacitor.config.json` içindedir (`appId: com.bakimtakip.app`, `appName: Bakım Takip`, `webDir: dist`).

### Otomatik APK (GitHub Actions)
- `.github/workflows/build-mobile.yml` iş akışı `main` push’larında veya **Actions → Android & iOS Kurulum Paketi Üret → Run workflow** ile imzalanabilir Android APK üretir ve artifact olarak yükler.

### Yerel Capacitor Derleme
```bash
npm run build:mobile
npm install --no-save --legacy-peer-deps @capacitor/core@7 @capacitor/cli@7 @capacitor/android@7
npx cap add android   # İlk kurulumda
npx cap sync android
npx cap open android  # Android Studio ile derleme
```

## 4. Firebase ve `firestore.rules` Dağıtımı

- Firebase istemci yapılandırması `firebase-applet-config.json` ve `src/lib/firebase.ts` üzerinden yüklenir.
- Arka plan FCM bildirim servisi `public/firebase-messaging-sw.js` dosyasındadır.
- Firestore güvenlik kuralları kök dizindeki `firestore.rules` dosyasında tutulur.

Kuralları Firebase CLI ile manuel yayınlamak için:

```bash
npm install -g firebase-tools
firebase login
firebase use arizabildirim-89dfa
firebase deploy --only firestore:rules
```

## 5. Google Apps Script Köprüsü Dağıtımı

Google Sheets arşivleme (`arıza-giris`), vardiya iş yükü aktarımı (`bakım op iş yükü`) ve FCM kilit ekranı bildirimleri Google Apps Script köprüsü üzerinden çalışır:

1. Uygulamada **Admin → Mesaj & Sheets** sekmesini açıp **Apps Script Kodunu Kopyala** butonuna tıklayın.
2. Bağlı Google E-Tablo’da **Uzantılar → Apps Script** menüsünü açın, mevcut kodu kopyaladığınız kodla değiştirip kaydedin.
3. **Dağıt → Yeni dağıtım → Tür: Web uygulaması** seçin:
   - **Yürütme kullanıcısı:** `Ben`
   - **Erişim sahibi:** `Herkes`
4. Oluşan `https://script.google.com/macros/s/.../exec` adresini Admin panelindeki **Kaydet & Bağla** alanına yapıştırıp test edin.
5. Arka plan bildirim ve vardiya tetikleyicileri için Apps Script editöründe ilgili kurulum fonksiyonunu (`kurulumBildirimTetikleyici`) bir kez çalıştırın.
6. *(Önerilen Güvenlik)* Apps Script → **Proje Ayarları → Komut Dosyası Özellikleri** altına `BRIDGE_SECRET` ekleyin ve aynı anahtarı Admin → **Mesaj & Sheets** ekranındaki cihaz anahtarı alanına kaydedin.
