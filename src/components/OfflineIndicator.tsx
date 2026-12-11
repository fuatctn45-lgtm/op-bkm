import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] left-3 right-3 z-50 flex items-center justify-center gap-2 rounded-xl border border-amber-300/60 bg-amber-600/95 px-3.5 py-2.5 text-xs font-semibold text-white shadow-lg sm:left-4 sm:right-auto md:bottom-4"
    >
      <WifiOff className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">Çevrimdışı Mod — Önbellekteki veriler gösteriliyor</span>
    </div>
  );
}
