import { AlertTriangle, RotateCcw } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends Component<Props, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error.message || 'Beklenmeyen bir hata oluştu.',
    };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Uygulama Hatası:', error, info);
  }

  handleClearAndReload = async () => {
    try {
      const hardReset = (window as unknown as { __bakimHardReset?: () => void }).__bakimHardReset;
      if (typeof hardReset === 'function') {
        hardReset();
        return;
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        await Promise.all(regs.map((r) => r.unregister().catch(() => {})));
      }
      if ('caches' in window) {
        const keys = await caches.keys().catch(() => []);
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => {})));
      }
    } catch {
      // Ignore cleanup failures
    }
    window.location.reload();
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="flex min-h-screen items-center justify-center bg-[#070A0D] p-6 text-zinc-100">
          <div className="w-full max-w-md rounded-2xl border border-[#272B30] bg-[#14171A] p-6 shadow-2xl">
            <div className="flex items-center gap-3 text-rose-400">
              <AlertTriangle className="h-6 w-6 shrink-0" aria-hidden="true" />
              <h1 className="text-base font-bold text-white">Bir Hata Oluştu</h1>
            </div>
            <p className="mt-3 rounded-xl border border-[#272B30] bg-[#0D1014] p-3 font-mono text-xs leading-relaxed text-zinc-300 break-words">
              {this.state.message}
            </p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => void this.handleClearAndReload()}
                className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] hover:bg-[#22D3EE]/90"
              >
                <RotateCcw className="h-4 w-4" aria-hidden="true" />
                <span>Önbelleği Temizle & Yenile</span>
              </button>
              <button
                type="button"
                onClick={() => window.location.reload()}
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#272B30] bg-[#1A1F24] px-4 text-sm font-semibold text-zinc-200 hover:bg-[#222830]"
              >
                <span>Sayfayı Yenile</span>
              </button>
            </div>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
