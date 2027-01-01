import {
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  HardDrive,
  Minus,
  Plus,
  RotateCcw,
  Settings,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  clearTempCache,
  formatBytesTr,
  measureTempCache,
  type TempCacheClearResult,
  type TempCacheStats,
} from '../../lib/cacheManager';
import {
  DEFAULT_FONT_SCALE,
  FONT_SCALE_PRESETS,
  clampFontScale,
} from '../../lib/fontScaleSettings';
import type { MaintenanceOperator } from '../../types/app';

interface FontSizeModalProps {
  operator: MaintenanceOperator;
  currentScale: number;
  onChangeScale: (percent: number) => void;
  pushPermission: 'granted' | 'denied' | 'default' | 'unsupported';
  pushMode: 'fcm' | 'local-only' | 'none';
  enablingPush: boolean;
  onTogglePush: () => void;
  onClose: () => void;
}

export function FontSizeModal({
  operator,
  currentScale,
  onChangeScale,
  pushPermission,
  pushMode,
  enablingPush,
  onTogglePush,
  onClose,
}: FontSizeModalProps) {
  const [cacheStats, setCacheStats] = useState<TempCacheStats | null>(null);
  const [clearingCache, setClearingCache] = useState(false);
  const [clearResult, setClearResult] = useState<TempCacheClearResult | null>(null);

  useEffect(() => {
    let active = true;
    void measureTempCache().then((stats) => {
      if (active) setCacheStats(stats);
    });
    return () => {
      active = false;
    };
  }, []);

  const handleClearCache = async () => {
    if (clearingCache) return;
    setClearingCache(true);
    setClearResult(null);
    try {
      const result = await clearTempCache();
      setClearResult(result);
      setCacheStats(result.remaining);
    } finally {
      setClearingCache(false);
    }
  };

  const stepDown = () => onChangeScale(clampFontScale(currentScale - 6));
  const stepUp = () => onChangeScale(clampFontScale(currentScale + 6));

  const pushLabel =
    pushPermission === 'granted'
      ? pushMode === 'fcm'
        ? 'Kilit ekranı ve sesli bildirimler aktif'
        : 'Tarayıcı anlık bildirimleri aktif'
      : pushPermission === 'denied'
        ? 'Engelli — tarayıcı site ayarlarından izin verin'
        : pushPermission === 'unsupported'
          ? 'Bu tarayıcıda desteklenmiyor'
          : 'Arıza ve uyarı bildirimleri kapalı';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="font-size-modal-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-[#17363C] bg-[#0B171A] text-zinc-100 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22D3EE]/35 bg-[#22D3EE]/12">
              <Settings className="h-4.5 w-4.5 text-[#22D3EE]" aria-hidden="true" />
            </div>
            <div>
              <h2 id="font-size-modal-title" className="text-sm font-extrabold text-white">
                Ayarlar
              </h2>
              <p className="text-[11px] text-[#7EA5A2]">
                {operator.name} · Kişisel cihaz ayarları
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="space-y-4 overflow-y-auto p-4 pb-safe-sheet">
          {/* Bildirimler (Çan buradan kontrol edilir) */}
          <div className="flex items-center justify-between gap-3 rounded-xl border border-[#17363C] bg-[#071417] p-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <div
                className={`relative flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                  pushPermission === 'granted'
                    ? pushMode === 'fcm'
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#22D3EE]/35 bg-[#22D3EE]/12 text-[#22D3EE]'
                    : pushPermission === 'denied'
                      ? 'border-white/10 bg-[#14171A] text-zinc-500'
                      : 'border-amber-400/45 bg-amber-500/15 text-amber-300'
                }`}
              >
                {pushPermission === 'granted' ? (
                  <BellRing className="h-4.5 w-4.5" aria-hidden="true" />
                ) : pushPermission === 'denied' ? (
                  <BellOff className="h-4.5 w-4.5" aria-hidden="true" />
                ) : (
                  <Bell className="h-4.5 w-4.5" aria-hidden="true" />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-xs font-extrabold text-white">Bildirimler</div>
                <div className="text-[11px] leading-snug text-[#7EA5A2]">{pushLabel}</div>
              </div>
            </div>
            <button
              type="button"
              disabled={enablingPush || pushPermission === 'unsupported'}
              onClick={onTogglePush}
              className={`min-h-[38px] shrink-0 rounded-lg border px-3 text-xs font-bold transition disabled:opacity-50 ${
                pushPermission === 'granted'
                  ? 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                  : 'border-amber-400/55 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
              }`}
            >
              {enablingPush
                ? '...'
                : pushPermission === 'granted'
                  ? 'Yenile'
                  : 'Aç'}
            </button>
          </div>

          {/* Kişisel Yazı Boyutu */}
          <div className="space-y-3 border-t border-white/10 pt-3">
            <div className="text-xs font-bold text-zinc-200">Kişisel Yazı Boyutu</div>

            {/* - / % / + Controls */}
            <div className="flex items-center justify-between gap-2 rounded-xl border border-[#17363C] bg-[#071417] p-2.5">
              <button
                type="button"
                onClick={stepDown}
                disabled={currentScale <= 90}
                aria-label="Yazıyı küçült"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-[#0D2B31] text-white hover:bg-[#123A42] disabled:opacity-40"
              >
                <Minus className="h-5 w-5" aria-hidden="true" />
              </button>
              <div className="text-center">
                <div className="font-mono text-2xl font-black tabular-nums text-[#D7E8A5]">
                  %{currentScale}
                </div>
                <div className="font-mono text-[10px] font-semibold text-[#7EA5A2]">
                  {FONT_SCALE_PRESETS.find((p) => p.value === currentScale)?.label || 'Özel Boyut'}
                </div>
              </div>
              <button
                type="button"
                onClick={stepUp}
                disabled={currentScale >= 160}
                aria-label="Yazıyı büyüt"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-[#22D3EE]/50 bg-[#0D2B31] text-[#22D3EE] hover:bg-[#123A42] disabled:opacity-40"
              >
                <Plus className="h-5 w-5" aria-hidden="true" />
              </button>
            </div>

            {/* Hazır Boyut Seçenekleri */}
            <div className="grid grid-cols-5 gap-1.5">
              {FONT_SCALE_PRESETS.map((preset) => {
                const active = currentScale === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => onChangeScale(preset.value)}
                    className={`flex min-h-[48px] flex-col items-center justify-center rounded-xl border px-1 py-1.5 text-center transition ${
                      active
                        ? 'border-[#22D3EE] bg-[#0D2B31] text-[#D7E8A5]'
                        : 'border-white/10 bg-[#071417] text-[#7EA5A2] hover:bg-[#0B2024]'
                    }`}
                  >
                    <span className="font-mono text-xs font-extrabold tabular-nums">
                      %{preset.value}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Kaydırıcı (İnce Ayar) */}
            <div className="space-y-1">
              <input
                type="range"
                min={90}
                max={160}
                step={2}
                value={currentScale}
                onChange={(e) => onChangeScale(Number(e.target.value))}
                aria-label="Yazı boyutu kaydırıcısı"
                className="h-2 w-full cursor-pointer appearance-none rounded-lg bg-[#17363C] accent-[#22D3EE]"
              />
              <div className="flex justify-between font-mono text-[10px] text-[#7EA5A2]">
                <span>Küçük (%90)</span>
                <span>Normal (%100)</span>
                <span>Çok Büyük (%160)</span>
              </div>
            </div>

            {/* Canlı Önizleme */}
            <div className="rounded-xl border border-[#4CB8C4]/45 bg-[#081A1E] p-3 font-mono">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[15px] font-bold text-[#4CB8C4]">
                  MAZAK VTC-20C CNC
                </span>
                <span className="text-[11px] font-bold tabular-nums text-[#7EA5A2]">
                  10:24
                </span>
              </div>
              <div className="mt-1 text-xs font-bold text-[#46D678]">
                M.Acar · Müdahalede
              </div>
              <div className="mt-0.5 text-xs text-zinc-300">
                Örnek arıza açıklaması bu boyutta görünecektir.
              </div>
            </div>
          </div>

          {/* Geçici Bellek (Önbellek Temizleme) */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex items-center justify-between gap-3 rounded-xl border border-[#17363C] bg-[#071417] p-3">
              <div className="flex min-w-0 items-center gap-2.5">
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${
                    clearResult
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                      : 'border-[#22D3EE]/35 bg-[#22D3EE]/12 text-[#22D3EE]'
                  }`}
                >
                  {clearResult ? (
                    <CheckCircle2 className="h-4.5 w-4.5" aria-hidden="true" />
                  ) : (
                    <HardDrive className="h-4.5 w-4.5" aria-hidden="true" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-white">Geçici Bellek</div>
                  <div className="font-mono text-[11px] leading-snug text-[#7EA5A2] tabular-nums">
                    {!cacheStats
                      ? 'Hesaplanıyor...'
                      : cacheStats.totalBytes > 0
                        ? `${formatBytesTr(cacheStats.totalBytes)} · ${cacheStats.cacheStorageEntries} dosya · ${cacheStats.storageKeys} kayıt`
                        : '0 KB · Temiz'}
                  </div>
                </div>
              </div>
              <button
                type="button"
                disabled={clearingCache || !cacheStats || cacheStats.totalBytes <= 0}
                onClick={() => void handleClearCache()}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 text-xs font-bold text-amber-200 transition hover:bg-amber-500/25 disabled:opacity-40"
              >
                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{clearingCache ? 'Siliniyor...' : 'Temizle'}</span>
              </button>
            </div>
            {clearResult && (
              <div className="rounded-lg border border-emerald-400/35 bg-emerald-500/10 px-3 py-2 font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                {clearResult.clearedBytes > 0
                  ? `✓ ${formatBytesTr(clearResult.clearedBytes)} geçici bellek temizlendi (${clearResult.clearedCacheEntries} dosya · ${clearResult.clearedStorageKeys} kayıt)`
                  : '✓ Geçici bellek zaten temiz (0 KB)'}
              </div>
            )}
            <p className="px-0.5 text-[10px] text-[#7EA5A2]">
              Giriş bilginiz, yazı boyutunuz ve bildirim ayarınız korunur.
            </p>
          </div>

          {/* Sıfırla & Tamam */}
          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() => onChangeScale(DEFAULT_FONT_SCALE)}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-zinc-200 hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Normal (%100)</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex min-h-[44px] flex-1 items-center justify-center rounded-xl bg-[#22D3EE] px-3 text-xs font-extrabold text-[#070A0D] hover:bg-[#22D3EE]/90"
            >
              Tamam
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
