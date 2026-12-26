# Bakım Takip (`op-bkm`) — Mimari ve İş Kuralları

Bu belge, **PWA / GitHub Pages** üzerinde canlı çalışan **Bakım Takip** sisteminin mimarisini, Firestore veri modelini ve kritik iş kurallarını özetler.

## 1. Firestore Koleksiyonları

| Koleksiyon | Amaç | Temizlik / Saklama |
| :--- | :--- | :--- |
| `/arizalar` | Aktif (kapanmamış) arıza kayıtları | Kapatılıp arşivlendiğinde silinir |
| `/bakimOplari` | Operatör profilleri, SHA-256 `pinHash` ve tek aktif iş kilidi | Kalıcı |
| `/planliBakimlar` | Periyodik bakım iş emirleri ve kontrol listeleri | Kalıcı |
| `/mesajlar` | Operatörler arası ekip sohbeti | Yalnızca Admin silebilir |
| `/performansLoglari` | Operatör bazlı Ad & Süre performans kayıtları | 7 günden eskiler temizlenir |
| `/ayarlar` | Webhook, vardiya programı, mesai ve eşik ayarları | Kalıcı |
| `/kapananArizalar` | Kapanan 16 sütunluk `ariza-giris` yedekleri | Yalnızca `sheetSynced: true` ve 7+ gün eskiler silinir |
| `/makineQrKodlari` | Fiziksel QR etiket ↔ makine eşleştirmeleri | Kalıcı |

## 2. Operatör İş Varyasyonları

1. **İşe Giriş (`startOrJoinFaultWithQr`):** Çevrimdışı kontrolü ve iki aşamalı **Tek Aktif İş Kilidi** uygulanır. Bayat kilitler (`clearStaleLock`) otomatik temizlenir.
2. **Yardımcı Çıkışı (`leaveFaultAsHelper`):** Varsayılan `helperMinLogMinutes = 2 dk` eşiğine göre loglanır.
3. **Mola (`pauseFaultForBreak` / `resumeFaultFromBreak`):** Bireysel mola kaydı (`breakLogs`) açılır; mola süresince operatör başka işe geçemez.
4. **Duraklatma / Devir (`applyFaultPauseVariation`):** Mola süresi aktif çalışma sayılmaz; `pendingPerformanceLog` parçaları birleştirilerek loga aktarılır.
5. **Kapatma (`closeFaultArchiveToSheetsAndDelete`):** Süre kırılımı `/performansLoglari`'na yazılır, 16 sütunluk satır `/kapananArizalar`'a yedeklenip Google Sheets'e aktarılır ve aktif arıza `/arizalar`'dan silinir.

## 3. Vardiya Kuralları

- **Vardiyalar:** `v1` (00:00–08:00), `v2` (08:00–16:00), `v3` (16:00–24:00), `g0818` (08:00–18:00), `off`.
- **Erken Başlama Toleransı (`15 dk`):** Vardiya bitişinden önceki son 15 dk içinde başlayıp sonraki vardiyaya taşan işler yeni vardiyaya yazılır.
- **Doğrulama Testleri:** Bağımlılıksız çekirdek kural testlerini çalıştırmak için:

```bash
node --test scripts/verify-logic.mjs
```
