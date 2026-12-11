import { Download, Share, Smartphone, X } from 'lucide-react';
import { useState } from 'react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, isAndroid, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const handleClick = async () => {
    if (isInstallable) {
      await install();
      return;
    }
    setShowGuide(true);
  };

  return (
    <>
      <button
        type="button"
        onClick={handleClick}
        aria-label={isInstallable ? 'Uygulamayı Kur' : 'Telefona Kur'}
        title={isInstallable ? 'Uygulamayı Kur' : 'Telefona Kur'}
        className="inline-flex min-h-[40px] min-w-[40px] items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#14171A] px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[#22D3EE] transition-colors hover:border-[#22D3EE]/50 hover:bg-[#191E22] whitespace-nowrap shrink-0"
      >
        {isInstallable ? (
          <Download className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        ) : (
          <Smartphone className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
        )}
        <span className="hidden sm:inline">{isInstallable ? 'Uygulamayı Kur' : 'Telefona Kur'}</span>
      </button>

      {showGuide && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pwa-install-guide-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-[#14171A] p-5 pb-safe-sheet text-zinc-100 shadow-2xl sm:rounded-xl sm:p-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-700 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 id="pwa-install-guide-title" className="text-base font-bold text-white">
                  Telefona Uygulama Olarak Kur
                </h3>
                <p className="mt-1 text-xs text-zinc-400">
                  Android ve iOS ana ekranınıza ekleyerek tam ekran uygulama gibi kullanın; güncellemelerde ekranda otomatik uyarı çıkar.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                aria-label="Kapat"
                className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 space-y-3">
              <div
                className={`rounded-xl border p-3.5 ${
                  isIOS
                    ? 'border-[#22D3EE]/40 bg-[#22D3EE]/10'
                    : 'border-white/10 bg-[#0D1013]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Share className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
                  <span>iOS (iPhone / iPad — Safari)</span>
                </div>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-zinc-300">
                  <li>Safari’de bu sayfayı açın ve alt çubuktaki <strong className="text-white">Paylaş</strong> simgesine dokunun.</li>
                  <li>Listede aşağı kaydırıp <strong className="text-white">Ana Ekrana Ekle</strong> seçeneğine dokunun.</li>
                  <li>Sağ üstten <strong className="text-white">Ekle</strong> diyerek kurulumu tamamlayın.</li>
                </ol>
              </div>

              <div
                className={`rounded-xl border p-3.5 ${
                  isAndroid
                    ? 'border-[#22D3EE]/40 bg-[#22D3EE]/10'
                    : 'border-white/10 bg-[#0D1013]'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-semibold text-white">
                  <Download className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
                  <span>Android (Chrome)</span>
                </div>
                <ol className="mt-2 list-decimal space-y-1 pl-4 text-xs text-zinc-300">
                  <li>Chrome sağ üstteki <strong className="text-white">üç nokta (⋮)</strong> menüsüne dokunun.</li>
                  <li><strong className="text-white">Uygulamayı yükle</strong> veya <strong className="text-white">Ana ekrana ekle</strong> seçeneğini seçin.</li>
                  <li>Onayladığınızda uygulama simgesi ana ekranınıza eklenir.</li>
                </ol>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 min-h-[48px] w-full rounded-xl bg-[#22D3EE] text-sm font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90"
            >
              Anladım, Kapat
            </button>
          </div>
        </div>
      )}
    </>
  );
}
