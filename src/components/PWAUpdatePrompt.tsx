import { RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export function PWAUpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);

  useEffect(() => {
    const isNativeCapacitor = Boolean(
      (
        window as unknown as {
          Capacitor?: { isNativePlatform?: () => boolean };
        }
      ).Capacitor?.isNativePlatform?.()
    );
    if (isNativeCapacitor || typeof navigator === 'undefined') {
      return;
    }

    if (import.meta.env.DEV) {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((registrations) => {
            registrations.forEach((reg) => {
              const scriptUrl =
                reg.active?.scriptURL ||
                reg.waiting?.scriptURL ||
                reg.installing?.scriptURL ||
                '';
              if (scriptUrl.includes('dev-sw.js')) {
                void reg.unregister();
              }
            });
          })
          .catch(() => {});
      }
      return;
    }

    let intervalId: number | undefined;
    let registrationRef: ServiceWorkerRegistration | undefined;

    const safeUpdate = (registration: ServiceWorkerRegistration | undefined) => {
      if (!registration) return;
      registration.update().catch(() => {
        // Ignore transient offline or proxy update errors
      });
    };

    const handleVisibilityOrOnline = () => {
      if (document.visibilityState === 'visible' && registrationRef) {
        safeUpdate(registrationRef);
      }
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        registrationRef = registration;
        intervalId = window.setInterval(() => {
          if (navigator.onLine) {
            safeUpdate(registration);
          }
        }, 60 * 1000);
      },
      onRegisterError() {
        // Ignore registration errors in restricted iframe contexts
      },
    });

    updateSWRef.current = updateSW;
    document.addEventListener('visibilitychange', handleVisibilityOrOnline);
    window.addEventListener('online', handleVisibilityOrOnline);

    return () => {
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
      document.removeEventListener('visibilitychange', handleVisibilityOrOnline);
      window.removeEventListener('online', handleVisibilityOrOnline);
    };
  }, []);

  if (!needRefresh) {
    return null;
  }

  const handleApplyUpdate = async () => {
    setIsUpdating(true);
    try {
      if (updateSWRef.current) {
        await updateSWRef.current(true);
      } else {
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed bottom-20 right-4 left-4 z-50 mx-auto flex max-w-md flex-wrap items-center justify-between gap-3 rounded-xl border border-[#22D3EE]/35 bg-[#14171A] px-4 py-3 text-white shadow-2xl sm:left-auto md:bottom-4"
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#22D3EE]/15 text-[#22D3EE]">
          <RefreshCw
            className={`h-4 w-4 ${isUpdating ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </div>
        <div>
          <div className="text-xs font-semibold text-white">
            Yeni Güncelleme Hazır
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
            Uygulamanın yeni sürümü yayınlandı. En güncel sürümü yüklemek için güncelleyin.
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={isUpdating}
          onClick={handleApplyUpdate}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#22D3EE] px-3 py-1.5 text-xs font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`} aria-hidden="true" />
          <span>{isUpdating ? 'Yükleniyor...' : 'Güncelle'}</span>
        </button>
        <button
          type="button"
          onClick={() => setNeedRefresh(false)}
          aria-label="Güncelleme uyarısını kapat"
          className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
