import { RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

declare const __APP_BUILD_ID__: string | undefined;

const CURRENT_BUILD_ID =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__.trim()
    : '';

function isAppServiceWorker(reg: ServiceWorkerRegistration): boolean {
  const url =
    reg.active?.scriptURL ||
    reg.waiting?.scriptURL ||
    reg.installing?.scriptURL ||
    '';
  return Boolean(url) && !url.includes('firebase-messaging-sw.js');
}

export function PWAUpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const updateSWRef = useRef<((reloadPage?: boolean) => Promise<void>) | null>(null);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const dismissedRef = useRef(false);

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

    let cancelled = false;
    let intervalId: number | undefined;
    let initialTimerId: number | undefined;
    let lastVersionCheckAt = 0;

    const triggerUpdateBanner = () => {
      if (cancelled || dismissedRef.current) return;
      setNeedRefresh(true);
    };

    const watchRegistration = (registration: ServiceWorkerRegistration) => {
      if (!isAppServiceWorker(registration)) return;
      if (registration.waiting) {
        triggerUpdateBanner();
      }
      if (registrationRef.current === registration) return;
      registrationRef.current = registration;

      registration.addEventListener('updatefound', () => {
        const installing = registration.installing;
        if (!installing) return;
        installing.addEventListener('statechange', () => {
          if (
            installing.state === 'installed' &&
            navigator.serviceWorker.controller
          ) {
            triggerUpdateBanner();
          }
        });
      });
    };

    const safeSwUpdate = () => {
      if (!navigator.onLine) return;
      if (registrationRef.current) {
        registrationRef.current.update().catch(() => {});
        if (registrationRef.current.waiting) {
          triggerUpdateBanner();
        }
        return;
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker
          .getRegistrations()
          .then((regs) => {
            const appReg = regs.find(isAppServiceWorker);
            if (!appReg) return;
            watchRegistration(appReg);
            appReg.update().catch(() => {});
          })
          .catch(() => {});
      }
    };

    const checkRemoteVersion = async (force = false) => {
      if (cancelled || !navigator.onLine || !CURRENT_BUILD_ID) return;
      const now = Date.now();
      if (!force && now - lastVersionCheckAt < 25_000) return;
      lastVersionCheckAt = now;

      try {
        const baseUrl = import.meta.env.BASE_URL || '/';
        const normalizedBase = baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
        const res = await fetch(`${normalizedBase}version.json?t=${now}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: unknown };
        if (
          typeof data?.buildId === 'string' &&
          data.buildId.trim() &&
          data.buildId.trim() !== CURRENT_BUILD_ID
        ) {
          safeSwUpdate();
          dismissedRef.current = false;
          triggerUpdateBanner();
        }
      } catch {
        // Ignore transient network or offline errors
      }
    };

    const handleCheckNow = () => {
      if (document.visibilityState === 'visible') {
        safeSwUpdate();
        void checkRemoteVersion(false);
      }
    };

    const handleOnline = () => {
      safeSwUpdate();
      void checkRemoteVersion(true);
    };

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh() {
        dismissedRef.current = false;
        triggerUpdateBanner();
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        watchRegistration(registration);
      },
      onRegisterError() {
        // Ignore registration errors in restricted iframe contexts
      },
    });

    updateSWRef.current = updateSW;

    // Also inspect any already-registered app service worker immediately
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          const appReg = regs.find(isAppServiceWorker);
          if (appReg) {
            watchRegistration(appReg);
          }
        })
        .catch(() => {});
    }

    initialTimerId = window.setTimeout(() => {
      safeSwUpdate();
      void checkRemoteVersion(true);
    }, 3000);

    intervalId = window.setInterval(() => {
      if (navigator.onLine && document.visibilityState === 'visible') {
        safeSwUpdate();
        void checkRemoteVersion(false);
      }
    }, 2 * 60 * 1000);

    document.addEventListener('visibilitychange', handleCheckNow);
    window.addEventListener('focus', handleCheckNow);
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      if (initialTimerId !== undefined) {
        window.clearTimeout(initialTimerId);
      }
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
      document.removeEventListener('visibilitychange', handleCheckNow);
      window.removeEventListener('focus', handleCheckNow);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  if (!needRefresh) {
    return null;
  }

  const handleApplyUpdate = async () => {
    setIsUpdating(true);

    let reloaded = false;
    const reloadOnce = () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    };

    // Failsafe so the button never stays stuck on "Yükleniyor..."
    const fallbackTimer = window.setTimeout(reloadOnce, 2800);

    try {
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.addEventListener('controllerchange', reloadOnce, {
          once: true,
        });

        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        const appReg = registrationRef.current || regs.find(isAppServiceWorker);

        if (appReg && !appReg.waiting) {
          await appReg.update().catch(() => {});
        }

        if (appReg?.waiting) {
          appReg.waiting.postMessage({ type: 'SKIP_WAITING' });
          if (updateSWRef.current) {
            await updateSWRef.current(true).catch(() => {});
          }
          return;
        }
      }

      if (updateSWRef.current) {
        await updateSWRef.current(true).catch(() => {});
      }

      // If update was detected via version.json without a waiting SW yet, clear precaches and reload cleanly
      if (typeof window !== 'undefined' && 'caches' in window) {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(
          keys
            .filter((k) => k.includes('workbox-precache'))
            .map((k) => caches.delete(k).catch(() => false)),
        );
      }
      window.clearTimeout(fallbackTimer);
      reloadOnce();
    } catch {
      window.clearTimeout(fallbackTimer);
      reloadOnce();
    }
  };

  return (
    <div
      role="alert"
      aria-live="assertive"
      className="fixed bottom-20 right-4 left-4 z-[90] mx-auto flex max-w-md flex-wrap items-center justify-between gap-3 rounded-xl border border-[#22D3EE]/50 bg-[#14171A] px-4 py-3 text-white shadow-[0_0_24px_rgba(34,211,238,0.22)] sm:left-auto md:bottom-4"
    >
      <div className="flex items-start gap-2.5">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#22D3EE]/15 text-[#22D3EE]">
          <RefreshCw
            className={`h-4 w-4 ${isUpdating ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
        </div>
        <div>
          <div className="text-xs font-bold text-white">
            Sistem Güncellemesi Hazır
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
            Uygulamanın yeni sürümü yayınlandı. Güncel sürümü yüklemek için dokunun.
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
          <RefreshCw
            className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isUpdating ? 'Güncelleniyor...' : 'Şimdi Güncelle'}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            dismissedRef.current = true;
            setNeedRefresh(false);
          }}
          aria-label="Sistem güncellemesi uyarısını kapat"
          className="rounded-lg p-1.5 text-zinc-400 transition-colors hover:bg-white/10 hover:text-white"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </div>
  );
}
