import { Check, Copy, Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface PWAInstallButtonProps {
  variant?: 'header' | 'banner';
}

export function PWAInstallButton({ variant = 'header' }: PWAInstallButtonProps) {
  const { isInstallable, isInstalled, isIOS, isAndroid, isInAppBrowser, install } =
    usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      const outcome = await install();
      if (outcome === 'accepted') {
        return;
      }
      // If user dismissed or browser refused prompt, show step-by-step guide
      setShowGuide(true);
      return;
    }
    setShowGuide(true);
  };

  const handleCopyLink = async () => {
    try {
      const baseUrl = import.meta.env.BASE_URL || '/';
      const cleanUrl = new URL(baseUrl, window.location.origin).href;
      await navigator.clipboard.writeText(cleanUrl);
      setCopiedUrl(true);
      window.setTimeout(() => setCopiedUrl(false), 2500);
    } catch {
      // Fallback copy via hidden input
      try {
        const input = document.createElement('input');
        input.value = window.location.href;
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
        setCopiedUrl(true);
        window.setTimeout(() => setCopiedUrl(false), 2500);
      } catch {
        // Ignore clipboard restrictions
      }
    }
  };

  const iosSection = (
    <div
      key="ios"
      className={`rounded-xl border p-3.5 ${
        isIOS
          ? 'border-[#22D3EE]/50 bg-[#22D3EE]/10'
          : 'border-white/10 bg-[#0D1013]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white">
        <span className="inline-flex items-center gap-2">
          <Share className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
          <span>iOS (iPhone / iPad — Safari)</span>
        </span>
        {isIOS && (
          <span className="font-mono text-[10px] font-bold text-[#22D3EE]">
            BU CİHAZ
          </span>
        )}
      </div>
      <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-zinc-300">
        <li>
          Sayfayı <strong className="text-white">Safari</strong> ile açın ve alt çubuktaki{' '}
          <strong className="text-white">Paylaş</strong> simgesine dokunun.
        </li>
        <li>
          Listede <strong className="text-white">Ana Ekrana Ekle</strong> seçeneğine dokunun.
        </li>
        <li>
          Sağ üstten <strong className="text-white">Ekle</strong> diyerek kurulumu tamamlayın.
        </li>
      </ol>
    </div>
  );

  const androidSection = (
    <div
      key="android"
      className={`rounded-xl border p-3.5 ${
        isAndroid
          ? 'border-[#22D3EE]/50 bg-[#22D3EE]/10'
          : 'border-white/10 bg-[#0D1013]'
      }`}
    >
      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-white">
        <span className="inline-flex items-center gap-2">
          <Download className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
          <span>Android (Google Chrome)</span>
        </span>
        {isAndroid && (
          <span className="font-mono text-[10px] font-bold text-emerald-400">
            BU CİHAZ
          </span>
        )}
      </div>

      {isAndroid && isInAppBrowser && (
        <div className="mt-2.5 rounded-lg border border-amber-400/40 bg-amber-500/10 p-2.5 text-[11px] leading-relaxed text-amber-200">
          <strong className="text-amber-100">Uygulama içi tarayıcıdasınız (ör. WhatsApp).</strong>{' '}
          Kurulum için sağ üstteki <strong className="text-white">⋮</strong> menüsünden{' '}
          <strong className="text-white">Chrome’da aç</strong> deyin veya bağlantıyı kopyalayıp
          Google Chrome’a yapıştırın.
        </div>
      )}

      <ol className="mt-2 list-decimal space-y-1.5 pl-4 text-xs text-zinc-300">
        <li>
          Sayfanın <strong className="text-white">Google Chrome</strong> ile açık olduğundan emin olun.
        </li>
        <li>
          Sağ üstteki <strong className="text-white">üç nokta (⋮)</strong> menüsüne dokunun.
        </li>
        <li>
          <strong className="text-white">Ana ekrana ekle</strong> veya{' '}
          <strong className="text-white">Uygulamayı yükle</strong> seçeneğine dokunun; açılan pencerede{' '}
          <strong className="text-white">Yükle</strong> (Kısayol oluştur değil) seçeneğini seçin.
        </li>
      </ol>

      {isAndroid && (
        <button
          type="button"
          onClick={() => void handleCopyLink()}
          className="mt-3 inline-flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#14171A] px-3 py-1.5 text-xs font-semibold text-zinc-100 transition-colors hover:border-[#22D3EE]/50 hover:text-white"
        >
          {copiedUrl ? (
            <>
              <Check className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
              <span>Bağlantı Kopyalandı — Chrome’a Yapıştırabilirsiniz</span>
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>Chrome’da Açmak İçin Bağlantıyı Kopyala</span>
            </>
          )}
        </button>
      )}
    </div>
  );

  return (
    <>
      {variant === 'banner' ? (
        <button
          type="button"
          onClick={() => void handleClick()}
          className="mt-3 flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border border-[#22D3EE]/35 bg-[#14171A] px-4 py-2.5 text-xs font-semibold text-[#22D3EE] transition-colors hover:border-[#22D3EE]/60 hover:bg-[#191E22] active:scale-[0.99]"
        >
          {isInstallable ? (
            <Download className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Smartphone className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
          <span>
            {isInstallable
              ? 'Uygulamayı Telefona Kur (Tek Dokunuş)'
              : 'Android & iOS Telefona Kurulum'}
          </span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => void handleClick()}
          aria-label={isInstallable ? 'Uygulamayı Kur' : 'Telefona Kur'}
          title={isInstallable ? 'Uygulamayı Kur' : 'Telefona Kur'}
          className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#14171A] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[#22D3EE] transition-colors hover:border-[#22D3EE]/50 hover:bg-[#191E22] whitespace-nowrap shrink-0"
        >
          {isInstallable ? (
            <Download className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          ) : (
            <Smartphone className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
          )}
          <span className="hidden sm:inline">
            {isInstallable ? 'Uygulamayı Kur' : 'Telefona Kur'}
          </span>
        </button>
      )}

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          onClick={() => setShowGuide(false)}
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-3 pt-[max(1rem,env(safe-area-inset-top))] pb-4 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[88dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/15 bg-[#14171A] p-5 text-zinc-100 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="pwa-install-guide-title" className="text-base font-bold text-white">
                  Android & iOS Telefona Kurulum
                </h3>
                <p className="mt-1 text-xs text-zinc-400">
                  Ana ekranınıza eklediğinizde tam ekran uygulama gibi açılır, kamera QR okuyucuyla çalışır ve yeni sürümlerde otomatik güncellenir.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Kapat"
                className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              {isAndroid ? (
                <>
                  {androidSection}
                  {iosSection}
                </>
              ) : (
                <>
                  {iosSection}
                  {androidSection}
                </>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[46px] w-full rounded-xl bg-[#22D3EE] text-sm font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90"
            >
              Anladım, Kapat
            </button>
          </div>
        </div>
      )}
    </>
  );
}
