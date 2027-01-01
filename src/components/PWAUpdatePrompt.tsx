import { RefreshCw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';

declare const __APP_BUILD_ID__: string | undefined;

const CURRENT_BUILD_ID =
  typeof __APP_BUILD_ID__ === 'string' && __APP_BUILD_ID__.trim()
    ? __APP_BUILD_ID__.trim()
    : '';

const AUTO_UPDATE_SESSION_KEY = 'bakim_auto_updated_build_v3';
const MAX_AUTO_RELOAD_ATTEMPTS = 3;
const AUTO_RELOAD_RETRY_GAP_MS = 15_000;
const AUTO_UPDATE_COUNTDOWN_SECONDS = 15;

interface AutoUpdateAttemptState {
  buildId: string;
  attempts: number;
  ts: number;
}

function readAutoUpdateState(): AutoUpdateAttemptState | null {
  try {
    const raw = sessionStorage.getItem(AUTO_UPDATE_SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<AutoUpdateAttemptState>;
    if (
      typeof parsed?.buildId === 'string' &&
      typeof parsed?.attempts === 'number' &&
      typeof parsed?.ts === 'number'
    ) {
      return { buildId: parsed.buildId, attempts: parsed.attempts, ts: parsed.ts };
    }
    return null;
  } catch {
    return null;
  }
}

function writeAutoUpdateState(state: AutoUpdateAttemptState | null): void {
  try {
    if (!state) {
      sessionStorage.removeItem(AUTO_UPDATE_SESSION_KEY);
    } else {
      sessionStorage.setItem(AUTO_UPDATE_SESSION_KEY, JSON.stringify(state));
    }
  } catch {
    // Ignore storage restrictions
  }
}

function canAutoApplyBuild(marker: string): boolean {
  const prev = readAutoUpdateState();
  if (!prev || prev.buildId !== marker) return true;
  if (prev.attempts >= MAX_AUTO_RELOAD_ATTEMPTS) return false;
  return Date.now() - prev.ts >= AUTO_RELOAD_RETRY_GAP_MS;
}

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

async function bypassHttpCacheForIndex(): Promise<void> {
  const normalizedBase = getNormalizedBase();
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? window.setTimeout(() => controller.abort(), 2500) : undefined;
  try {
    await Promise.all([
      fetch(`${normalizedBase}`, {
        cache: 'reload',
        signal: controller?.signal,
      }).catch(() => {}),
      fetch(`${normalizedBase}index.html`, {
        cache: 'reload',
        signal: controller?.signal,
      }).catch(() => {}),
    ]);
  } finally {
    if (timer !== undefined) window.clearTimeout(timer);
  }
}

export function PWAUpdatePrompt() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [countdown, setCountdown] = useState<number>(AUTO_UPDATE_COUNTDOWN_SECONDS);
  const countdownTimerRef = useRef<number | undefined>(undefined);
  const registrationRef = useRef<ServiceWorkerRegistration | undefined>(undefined);
  const latestRemoteBuildRef = useRef<string>('');
  const pendingAutoBuildRef = useRef<string>('');
  const dismissedRef = useRef(false);
  const applyingRef = useRef(false);
  const bootedAtRef = useRef<number>(Date.now());

  const applyUpdateNow = async (
    targetBuildId?: string,
    options?: { alreadyActivated?: boolean },
  ) => {
    if (applyingRef.current) return;
    applyingRef.current = true;
    pendingAutoBuildRef.current = '';
    setIsUpdating(true);

    const buildMarker = targetBuildId || latestRemoteBuildRef.current || String(Date.now());
    const prevState = readAutoUpdateState();
    const nextAttempts =
      prevState && prevState.buildId === buildMarker ? prevState.attempts + 1 : 1;
    writeAutoUpdateState({
      buildId: buildMarker,
      attempts: nextAttempts,
      ts: Date.now(),
    });

    let reloaded = false;
    const hardNavigateFresh = async () => {
      if (reloaded) return;
      reloaded = true;
      await bypassHttpCacheForIndex();
      try {
        const normalizedBase = getNormalizedBase();
        const rootUrl = new URL(normalizedBase, window.location.origin);
        rootUrl.searchParams.set('_v', String(Date.now()));
        window.location.replace(rootUrl.toString());
      } catch {
        window.location.reload();
      }
    };

    if (options?.alreadyActivated) {
      await hardNavigateFresh();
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
      await hardNavigateFresh();
    };

    const fallbackTimer = window.setTimeout(() => {
      void clearWorkboxCachesAndReload();
    }, 9000);

    try {
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        const appRegs = regs.filter(isAppServiceWorker);
        const fcmRegs = regs.filter(isFcmServiceWorker);

        // Also nudge FCM SW so Android notification click updates roll out together
        fcmRegs.forEach((fcmReg) => {
          void fcmReg.update().catch(() => {});
        });

        // Attach controllerchange BEFORE reg.update() so immediate skipWaiting activations
        // never race and accidentally trigger unregister() on the brand-new SW.
        let controllerSwitched = false;
        const onControllerReady = () => {
          if (controllerSwitched) return;
          controllerSwitched = true;
          window.clearTimeout(fallbackTimer);
          void hardNavigateFresh();
        };
        navigator.serviceWorker.addEventListener('controllerchange', onControllerReady, {
          once: true,
        });

        // Give the browser one fresh cache-bypassing update check first
        await Promise.all(appRegs.map((reg) => reg.update().catch(() => {})));

        if (controllerSwitched) {
          return;
        }

        let activatedOrInstalling = false;
        for (const reg of appRegs) {
          if (reg.waiting) {
            activatedOrInstalling = true;
            reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          } else if (reg.installing) {
            activatedOrInstalling = true;
            const installingWorker = reg.installing;
            installingWorker.addEventListener('statechange', () => {
              if (installingWorker.state === 'activated') {
                onControllerReady();
              } else if (installingWorker.state === 'redundant' && !controllerSwitched) {
                window.clearTimeout(fallbackTimer);
                navigator.serviceWorker.removeEventListener('controllerchange', onControllerReady);
                void clearWorkboxCachesAndReload();
              }
            });
          }
        }

        if (activatedOrInstalling) {
          // Wait for controllerchange / activated; fallbackTimer guarantees reload never hangs
          return;
        }

        // Wait briefly in case skipWaiting activation is finishing in the background
        await new Promise((resolve) => window.setTimeout(resolve, 600));
        navigator.serviceWorker.removeEventListener('controllerchange', onControllerReady);
        if (controllerSwitched) {
          return;
        }

        // Stale active SW did not find an update even though version.json changed -> unregister it
        await Promise.all(appRegs.map((reg) => reg.unregister().catch(() => false)));
      }

      window.clearTimeout(fallbackTimer);
      await clearWorkboxCachesAndReload();
    } catch {
      window.clearTimeout(fallbackTimer);
      await hardNavigateFresh();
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
    let retryTimerId: number | undefined;
    let initialTimerId: number | undefined;
    let lastVersionCheckAt = 0;
    const normalizedBase = getNormalizedBase();
    const hadControllerAtBoot = Boolean(
      'serviceWorker' in navigator && navigator.serviceWorker.controller,
    );

    const schedulePendingRetry = () => {
      if (cancelled || retryTimerId !== undefined || !pendingAutoBuildRef.current) return;
      retryTimerId = window.setTimeout(() => {
        retryTimerId = undefined;
        const pendingMarker = pendingAutoBuildRef.current;
        if (!pendingMarker || cancelled || applyingRef.current) return;
        if (isSafeToAutoReload(bootedAtRef.current) && canAutoApplyBuild(pendingMarker)) {
          void applyUpdateNow(pendingMarker);
        } else {
          schedulePendingRetry();
        }
      }, 5000);
    };

    const triggerUpdateOrAutoApply = (
      remoteBuildId?: string,
      opts?: { alreadyActivated?: boolean },
    ) => {
      if (cancelled || applyingRef.current) return;
      if (remoteBuildId) {
        latestRemoteBuildRef.current = remoteBuildId;
      }

      const marker = remoteBuildId || latestRemoteBuildRef.current || 'sw-update';

      if (canAutoApplyBuild(marker)) {
        dismissedRef.current = false;
        setNeedRefresh(true);
        if (countdownTimerRef.current !== undefined) return;
        setCountdown(AUTO_UPDATE_COUNTDOWN_SECONDS);
        countdownTimerRef.current = window.setInterval(() => {
          if (cancelled || applyingRef.current) {
            if (countdownTimerRef.current !== undefined) {
              window.clearInterval(countdownTimerRef.current);
              countdownTimerRef.current = undefined;
            }
            return;
          }
          setCountdown((prev) => {
            if (prev <= 1) {
              if (countdownTimerRef.current !== undefined) {
                window.clearInterval(countdownTimerRef.current);
                countdownTimerRef.current = undefined;
              }
              if (isSafeToAutoReload(bootedAtRef.current)) {
                pendingAutoBuildRef.current = '';
                void applyUpdateNow(marker, opts);
              } else {
                pendingAutoBuildRef.current = marker;
                schedulePendingRetry();
              }
              return 0;
            }
            return prev - 1;
          });
        }, 1000);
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
        if (!remoteBuildId) return;
        if (remoteBuildId === CURRENT_BUILD_ID) {
          // Clear previous auto-update tracking once the running bundle matches live version.json
          writeAutoUpdateState(null);
          pendingAutoBuildRef.current = '';
          return;
        }
        checkServiceWorkers();
        dismissedRef.current = false;
        triggerUpdateOrAutoApply(remoteBuildId);
      } catch {
        // Ignore transient network or offline errors
      }
    };

    const handleControllerChange = () => {
      if (cancelled || !hadControllerAtBoot || applyingRef.current) return;
      triggerUpdateOrAutoApply(
        latestRemoteBuildRef.current || CURRENT_BUILD_ID || 'sw-controller-change',
        {
          alreadyActivated: true,
        },
      );
    };

    const handleFocusOut = () => {
      const pendingMarker = pendingAutoBuildRef.current;
      if (!pendingMarker || cancelled || applyingRef.current) return;
      window.setTimeout(() => {
        if (
          !cancelled &&
          !applyingRef.current &&
          pendingAutoBuildRef.current === pendingMarker &&
          isSafeToAutoReload(bootedAtRef.current) &&
          canAutoApplyBuild(pendingMarker)
        ) {
          void applyUpdateNow(pendingMarker);
        }
      }, 250);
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
    // cache headers never block desktop/mobile browsers from receiving sw.js updates.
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
    document.addEventListener('focusout', handleFocusOut);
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
      if (retryTimerId !== undefined) {
        window.clearTimeout(retryTimerId);
      }
      if (countdownTimerRef.current !== undefined) {
        window.clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = undefined;
      }
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('controllerchange', handleControllerChange);
      }
      document.removeEventListener('visibilitychange', handleCheckNow);
      document.removeEventListener('focusout', handleFocusOut);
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
      role="status"
      aria-live="polite"
      className="fixed bottom-20 right-4 left-4 z-[90] mx-auto max-w-sm overflow-hidden rounded-xl border border-[#22D3EE]/50 bg-[#0D1013]/95 text-white shadow-[0_0_24px_rgba(34,211,238,0.22)] backdrop-blur-md sm:left-auto md:bottom-4"
    >
      <div className="flex items-center gap-3 px-4 py-3">
        <RefreshCw
          className="h-5 w-5 shrink-0 animate-spin text-[#22D3EE]"
          aria-hidden="true"
        />
        <div className="min-w-0 flex-1">
          <div className="text-xs font-extrabold text-[#FFFF00]">
            Admin sistemde değişiklik yaptı
          </div>
          <div className="mt-0.5 font-mono text-[11px] font-bold text-[#D7E8A5] tabular-nums">
            {isUpdating || countdown <= 0
              ? 'Sistem güncelleniyor...'
              : `Sistem güncelleniyor · ${countdown} sn`}
          </div>
        </div>
        <span className="shrink-0 rounded-lg border border-[#22D3EE]/40 bg-[#0D2B31] px-2.5 py-1 font-mono text-sm font-black tabular-nums text-[#22D3EE]">
          {isUpdating || countdown <= 0 ? '…' : countdown}
        </span>
      </div>
      <div className="h-1 w-full bg-white/10">
        <div
          className="h-full bg-[#22D3EE] transition-all duration-1000 linear"
          style={{
            width:
              isUpdating || countdown <= 0
                ? '100%'
                : `${(countdown / AUTO_UPDATE_COUNTDOWN_SECONDS) * 100}%`,
          }}
        />
      </div>
    </div>
  );
}
