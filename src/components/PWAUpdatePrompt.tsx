import { RefreshCw, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

declare const __APP_BUILD_ID__: string | undefined;

const CURRENT_BUILD_ID =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__.trim()
    : '';

const AUTO_UPDATE_SESSION_KEY = 'bakim_auto_updated_build_v2';

function isAppServiceWorker(reg: ServiceWorkerRegistration): boolean {
  const url =
    reg.active?.scriptURL ||
    reg.waiting?.scriptURL ||
    reg.installing?.scriptURL ||
    '';
  return Boolean(url) && !url.includes('firebase-messaging-sw.js');
}

function isFcmServiceWorker(reg: ServiceWorkerRegistration): boolean {
  const url =
    reg.active?.scriptURL ||
    reg.waiting?.scriptURL ||
    reg.installing?.scriptURL ||
    '';
  return url.includes('firebase-messaging-sw.js');
}

function isSafeToAutoReload(bootedAtMs: number): boolean {
  if (typeof document === 'undefined') return false;
  // Never interrupt an active QR camera feed
  if (document.querySelector('video')) return false;
  // Never interrupt while user is typing into a form field
  const active = document.activeElement;
  if (
    active &&
    (active.tagName === 'INPUT' ||
      active.tagName === 'TEXTAREA' ||
      active.tagName === 'SELECT' ||
      (active as HTMLElement).isContentEditable)
  ) {
    return false;
  }
  // Safe right after app launch or anytime user isn't editing/scanning
  return Date.now() - bootedAtMs >= 0;
}

function getNormalizedBase(): string {
  const baseUrl = import.meta.env.BASE_URL || '/';
  return baseUrl.endsWith('/') ? baseUrl : `${baseUrl}/`;
}

export function PWAUpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const latestRemoteBuildRef = useRef<string>('');
  const dismissedRef = useRef(false);
  const applyingRef = useRef(false);
  const bootedAtRef = useRef<number>(Date.now());

  const applyUpdateNow = async (
    targetBuildId?: string,
    options?: { alreadyActivated?: boolean },
  ) => {
    if (applyingRef.current) return;
    applyingRef.current = true;
    setIsUpdating(true);

    const buildMarker = targetBuildId || latestRemoteBuildRef.current || String(Date.now());
    try {
      sessionStorage.setItem(AUTO_UPDATE_SESSION_KEY, buildMarker);
    } catch {
      // Ignore storage restrictions
    }

    let reloaded = false;
    const hardNavigateFresh = () => {
      if (reloaded) return;
      reloaded = true;
      try {
        const nextUrl = new URL(window.location.href);
        nextUrl.searchParams.set('_v', String(Date.now()));
        window.location.replace(nextUrl.toString());
      } catch {
        window.location.reload();
      }
    };

    if (options?.alreadyActivated) {
      hardNavigateFresh();
      return;
    }

    const clearWorkboxCachesAndReload = async () => {
      try {
        if (typeof window !== 'undefined' && 'caches' in window) {
          const keys = await caches.keys().catch(() => []);
          await Promise.all(
            keys
              .filter((k) => k.includes('workbox'))
              .map((k) => caches.delete(k).catch(() => false)),
          );
        }
      } catch {
        // Ignore cache API failures
      }
      hardNavigateFresh();
    };

    const fallbackTimer = window.setTimeout(() => {
      void clearWorkboxCachesAndReload();
    }, 9500);

    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        const appRegs = regs.filter(isAppServiceWorker);
        const fcmRegs = regs.filter(isFcmServiceWorker);

        // Also nudge FCM SW so Android notification click updates roll out together
        fcmRegs.forEach((fcmReg) => {
          void fcmReg.update().catch(() => {});
        });

        // Give the browser one fresh cache-bypassing update check first
        await Promise.all(appRegs.map((reg) => reg.update().catch(() => {})));

        let activatedOrInstalling = false;
        const onControllerReady = () => {
          window.clearTimeout(fallbackTimer);
          hardNavigateFresh();
        };

        for (const reg of appRegs) {
          if (reg.waiting) {
            activatedOrInstalling = true;
            navigator.serviceWorker.addEventListener('controllerchange', onControllerReady, {
              once: true,
            });
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          } else if (reg.installing) {
            activatedOrInstalling = true;
            navigator.serviceWorker.addEventListener('controllerchange', onControllerReady, {
              once: true,
            });
            const installingWorker = reg.installing;
            installingWorker.addEventListener('statechange', () => {
              if (installingWorker.state === 'activated') {
                onControllerReady();
              } else if (installingWorker.state === 'redundant') {
                window.clearTimeout(fallbackTimer);
                void clearWorkboxCachesAndReload();
              }
            });
          } else {
            // Stale active SW did not find an update even though version.json changed -> unregister it
            await reg.unregister().catch(() => false);
          }
        }

        if (activatedOrInstalling) {
          // Wait for controllerchange / activated; fallbackTimer guarantees reload never hangs
          return;
        }
      }

      window.clearTimeout(fallbackTimer);
      await clearWorkboxCachesAndReload();
    } catch {
      window.clearTimeout(fallbackTimer);
      hardNavigateFresh();
    }
  };

  useEffect(() => {
    const isNativeCapacitor = Boolean(
      (
        window as unknown as {
          Capacitor?: { isNativePlatform?: () => boolean };
        }
      ).Capacitor?.isNativePlatform?.(),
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
    const normalizedBase = getNormalizedBase();
    const hadControllerAtBoot = Boolean(
      'serviceWorker' in navigator && navigator.serviceWorker.controller,
    );

    const triggerUpdateOrAutoApply = (
      remoteBuildId?: string,
      opts?: { alreadyActivated?: boolean },
    ) => {
      if (cancelled) return;
      if (remoteBuildId) {
        latestRemoteBuildRef.current = remoteBuildId;
      }

      const marker = remoteBuildId || latestRemoteBuildRef.current || 'sw-update';
      let alreadyAutoApplied = false;
      try {
        alreadyAutoApplied = sessionStorage.getItem(AUTO_UPDATE_SESSION_KEY) === marker;
      } catch {
        // Ignore storage errors
      }

      if (!alreadyAutoApplied && isSafeToAutoReload(bootedAtRef.current)) {
        dismissedRef.current = false;
        setNeedRefresh(true);
        window.setTimeout(() => {
          if (!cancelled && isSafeToAutoReload(bootedAtRef.current)) {
            void applyUpdateNow(marker, opts);
          }
        }, 450);
        return;
      }

      if (!dismissedRef.current) {
        setNeedRefresh(true);
      }
    };

    const watchRegistration = (registration: ServiceWorkerRegistration) => {
      if (!isAppServiceWorker(registration)) return;
      if (registration.waiting) {
        triggerUpdateOrAutoApply();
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
            triggerUpdateOrAutoApply();
          }
        });
      });
    };

    const checkServiceWorkers = () => {
      if (!navigator.onLine || !('serviceWorker' in navigator)) return;
      navigator.serviceWorker
        .getRegistrations()
        .then((regs) => {
          for (const reg of regs) {
            if (isAppServiceWorker(reg)) {
              watchRegistration(reg);
              reg.update().catch(() => {});
            } else if (isFcmServiceWorker(reg)) {
              reg.update().catch(() => {});
            }
          }
        })
        .catch(() => {});
    };

    const checkRemoteVersion = async (force = false) => {
      if (cancelled || !navigator.onLine || !CURRENT_BUILD_ID) return;
      const now = Date.now();
      if (!force && now - lastVersionCheckAt < 20_000) return;
      lastVersionCheckAt = now;

      try {
        const res = await fetch(`${normalizedBase}version.json?t=${now}`, {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as { buildId?: unknown };
        const remoteBuildId =
          typeof data?.buildId === 'string' ? data.buildId.trim() : '';
        if (remoteBuildId && remoteBuildId !== CURRENT_BUILD_ID) {
          checkServiceWorkers();
          dismissedRef.current = false;
          triggerUpdateOrAutoApply(remoteBuildId);
        }
      } catch {
        // Ignore transient network or offline errors
      }
    };

    const handleControllerChange = () => {
      if (cancelled || !hadControllerAtBoot) return;
      triggerUpdateOrAutoApply(
        latestRemoteBuildRef.current || CURRENT_BUILD_ID || 'sw-controller-change',
        {
          alreadyActivated: true,
        },
      );
    };

    const handleCheckNow = () => {
      if (document.visibilityState === 'visible') {
        checkServiceWorkers();
        void checkRemoteVersion(true);
      }
    };

    const handleOnline = () => {
      checkServiceWorkers();
      void checkRemoteVersion(true);
    };

    // Register main app SW with updateViaCache: 'none' so GitHub Pages HTTP
    // cache headers never block Android phones from receiving sw.js updates.
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('controllerchange', handleControllerChange);
      navigator.serviceWorker
        .register(`${normalizedBase}sw.js`, {
          scope: normalizedBase,
          updateViaCache: 'none',
        })
        .then((reg) => {
          if (cancelled) return;
          watchRegistration(reg);
          void reg.update().catch(() => {});
        })
        .catch(() => {
          // Ignore registration errors in restricted iframe contexts
        });
    }

    initialTimerId = window.setTimeout(() => {
      checkServiceWorkers();
      void checkRemoteVersion(true);
    }, 800);

    intervalId = window.setInterval(() => {
      if (navigator.onLine && document.visibilityState === 'visible') {
        checkServiceWorkers();
        void checkRemoteVersion(false);
      }
    }, 60 * 1000);

    document.addEventListener('visibilitychange', handleCheckNow);
    window.addEventListener('focus', handleCheckNow);
    window.addEventListener('pageshow', handleCheckNow);
    window.addEventListener('online', handleOnline);

    return () => {
      cancelled = true;
      if (initialTimerId !== undefined) {
        window.clearTimeout(initialTimerId);
      }
      if (intervalId !== undefined) {
        window.clearInterval(intervalId);
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
      document.removeEventListener('visibilitychange', handleCheckNow);
      window.removeEventListener('focus', handleCheckNow);
      window.removeEventListener('pageshow', handleCheckNow);
      window.removeEventListener('online', handleOnline);
    };
  }, []);

  if (!needRefresh) {
    return null;
  }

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
            {isUpdating ? 'Yeni Sürüm Yükleniyor...' : 'Sistem Güncellemesi Hazır'}
          </div>
          <p className="mt-0.5 text-[11px] leading-snug text-zinc-400">
            {isUpdating
              ? 'Güncel uygulama dosyaları indiriliyor, sayfa yenilenecek.'
              : 'Uygulamanın yeni sürümü yayınlandı. Güncel sürümü yüklemek için dokunun.'}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2">
        <button
          type="button"
          disabled={isUpdating}
          onClick={() => void applyUpdateNow()}
          className="inline-flex items-center gap-1.5 rounded-lg bg-[#22D3EE] px-3 py-1.5 text-xs font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 disabled:opacity-60 whitespace-nowrap"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${isUpdating ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>{isUpdating ? 'Güncelleniyor...' : 'Şimdi Güncelle'}</span>
        </button>
        {!isUpdating && (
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
        )}
      </div>
    </div>
  );
}
