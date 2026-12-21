import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface BakimInstallWindow extends Window {
  __BAKIM_DEFERRED_PROMPT__?: BeforeInstallPromptEvent | null;
  __BAKIM_APP_INSTALLED__?: boolean;
  Capacitor?: { isNativePlatform?: () => boolean };
}

function getInstallWindow(): BakimInstallWindow | null {
  return typeof window !== 'undefined' ? (window as unknown as BakimInstallWindow) : null;
}

function detectStandaloneInstalled(): boolean {
  const win = getInstallWindow();
  if (!win) return false;
  if (win.__BAKIM_APP_INSTALLED__) return true;
  if (win.Capacitor?.isNativePlatform?.()) return true;
  if (
    typeof win.matchMedia === 'function' &&
    (win.matchMedia('(display-mode: standalone)').matches ||
      win.matchMedia('(display-mode: minimal-ui)').matches ||
      win.matchMedia('(display-mode: fullscreen)').matches)
  ) {
    return true;
  }
  if ((win.navigator as unknown as { standalone?: boolean }).standalone === true) {
    return true;
  }
  if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
    return true;
  }
  return false;
}

function detectInAppBrowser(userAgent: string): boolean {
  return /whatsapp|instagram|fban|fbav|fb_iab|messenger|line\/|telegram|snapchat|micromessenger|; wv\)/i.test(
    userAgent,
  );
}

export function usePWAInstall() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(() => {
    const win = getInstallWindow();
    return win?.__BAKIM_DEFERRED_PROMPT__ ?? null;
  });
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectStandaloneInstalled());
  const [isIOS, setIsIOS] = useState(false);
  const [isAndroid, setIsAndroid] = useState(false);
  const [isInAppBrowser, setIsInAppBrowser] = useState(false);

  useEffect(() => {
    const win = getInstallWindow();
    if (!win) return;

    setIsInstalled(detectStandaloneInstalled());
    if (win.__BAKIM_DEFERRED_PROMPT__) {
      setDeferredPrompt(win.__BAKIM_DEFERRED_PROMPT__);
    }

    const userAgent = win.navigator.userAgent.toLowerCase();
    const isIOSDevice =
      /iphone|ipad|ipod/.test(userAgent) ||
      (win.navigator.platform === 'MacIntel' && win.navigator.maxTouchPoints > 1);
    const isAndroidDevice = /android/.test(userAgent);
    setIsIOS(isIOSDevice);
    setIsAndroid(isAndroidDevice);
    setIsInAppBrowser(detectInAppBrowser(userAgent));

    const syncFromWindow = () => {
      setDeferredPrompt(win.__BAKIM_DEFERRED_PROMPT__ ?? null);
    };

    const handleBeforeInstallPrompt = (e: Event) => {
      e.preventDefault();
      const promptEvent = e as BeforeInstallPromptEvent;
      win.__BAKIM_DEFERRED_PROMPT__ = promptEvent;
      setDeferredPrompt(promptEvent);
    };

    const handleAppInstalled = () => {
      win.__BAKIM_APP_INSTALLED__ = true;
      win.__BAKIM_DEFERRED_PROMPT__ = null;
      setIsInstalled(true);
      setDeferredPrompt(null);
    };

    const standaloneQuery =
      typeof win.matchMedia === 'function'
        ? win.matchMedia('(display-mode: standalone)')
        : null;
    const handleDisplayModeChange = () => {
      if (detectStandaloneInstalled()) {
        setIsInstalled(true);
        setDeferredPrompt(null);
      }
    };

    win.addEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
    win.addEventListener('bakim:installpromptready', syncFromWindow);
    win.addEventListener('appinstalled', handleAppInstalled);
    win.addEventListener('bakim:appinstalled', handleAppInstalled);
    if (standaloneQuery) {
      if (typeof standaloneQuery.addEventListener === 'function') {
        standaloneQuery.addEventListener('change', handleDisplayModeChange);
      } else if (typeof standaloneQuery.addListener === 'function') {
        standaloneQuery.addListener(handleDisplayModeChange);
      }
    }

    return () => {
      win.removeEventListener('beforeinstallprompt', handleBeforeInstallPrompt);
      win.removeEventListener('bakim:installpromptready', syncFromWindow);
      win.removeEventListener('appinstalled', handleAppInstalled);
      win.removeEventListener('bakim:appinstalled', handleAppInstalled);
      if (standaloneQuery) {
        if (typeof standaloneQuery.removeEventListener === 'function') {
          standaloneQuery.removeEventListener('change', handleDisplayModeChange);
        } else if (typeof standaloneQuery.removeListener === 'function') {
          standaloneQuery.removeListener(handleDisplayModeChange);
        }
      }
    };
  }, []);

  const install = async (): Promise<'accepted' | 'dismissed' | 'unavailable'> => {
    const win = getInstallWindow();
    const promptEvent = deferredPrompt || win?.__BAKIM_DEFERRED_PROMPT__ || null;
    if (!promptEvent) return 'unavailable';

    // Chrome allows calling prompt() only once per BeforeInstallPromptEvent;
    // clear it immediately so subsequent taps don't throw InvalidStateError.
    if (win) {
      win.__BAKIM_DEFERRED_PROMPT__ = null;
    }
    setDeferredPrompt(null);

    try {
      await promptEvent.prompt();
      const { outcome } = await promptEvent.userChoice;
      if (outcome === 'accepted') {
        if (win) {
          win.__BAKIM_APP_INSTALLED__ = true;
        }
        setIsInstalled(true);
        return 'accepted';
      }
      return 'dismissed';
    } catch {
      return 'unavailable';
    }
  };

  return {
    isInstallable: Boolean(deferredPrompt),
    isInstalled,
    isIOS,
    isAndroid,
    isInAppBrowser,
    install,
  };
}
