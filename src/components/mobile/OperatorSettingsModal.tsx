import { Check, KeyRound, Palette, RotateCcw, X } from 'lucide-react';
import { useState } from 'react';
import {
  BG_COLOR_PRESETS,
  DEFAULT_BG_COLOR,
  isLightBackground,
  normalizeHexColor,
} from '../../lib/themeSettings';
import type { MaintenanceOperator } from '../../types/app';

interface OperatorSettingsModalProps {
  operator: MaintenanceOperator;
  currentBgColor: string;
  onChangeBgColor: (hex: string) => void;
  onSwitchOperator: () => void;
  onClose: () => void;
}

export function OperatorSettingsModal({
  operator,
  currentBgColor,
  onChangeBgColor,
  onSwitchOperator,
  onClose,
}: OperatorSettingsModalProps) {
  const [hexDraft, setHexDraft] = useState(currentBgColor);
  const [hexError, setHexError] = useState<string | null>(null);

  const previewIsLight = isLightBackground(currentBgColor);

  const handleSelectPreset = (hex: string) => {
    setHexDraft(hex);
    setHexError(null);
    onChangeBgColor(hex);
  };

  const handleApplyHex = () => {
    const norm = normalizeHexColor(hexDraft);
    if (!norm) {
      setHexError('Geçerli bir hex kodu girin (örn: #FFFF00 veya #E8F2C1).');
      return;
    }
    setHexError(null);
    setHexDraft(norm);
    onChangeBgColor(norm);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="operator-settings-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-t-3xl border border-white/15 bg-[#14171A] text-zinc-100 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-white/10 px-4 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-[#22D3EE]/35 bg-[#22D3EE]/12">
              <Palette className="h-4.5 w-4.5 text-[#22D3EE]" aria-hidden="true" />
            </div>
            <div>
              <h2 id="operator-settings-title" className="text-sm font-extrabold text-white">
                Operatör Ayarları
              </h2>
              <p className="text-[11px] text-zinc-400">
                {operator.name} · Kişisel görünüm tercihiniz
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
          {/* Hazır Renkler */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200">Arka Plan Rengi</span>
              <span className="font-mono text-[11px] font-semibold text-zinc-400">
                {currentBgColor}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {BG_COLOR_PRESETS.map((preset) => {
                const active = normalizeHexColor(currentBgColor) === preset.hex;
                const light = isLightBackground(preset.hex);
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleSelectPreset(preset.hex)}
                    className={`flex min-h-[54px] items-center justify-between gap-2 rounded-xl border-2 px-3 py-2 text-left transition ${
                      active
                        ? 'border-[#22D3EE] ring-2 ring-[#22D3EE]/30'
                        : 'border-white/15 hover:border-white/35'
                    }`}
                    style={{
                      backgroundColor: preset.hex,
                      color: light ? '#0F172A' : '#F8FAFC',
                    }}
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-extrabold">{preset.label}</div>
                      <div
                        className="font-mono text-[10px] font-semibold"
                        style={{ opacity: 0.78 }}
                      >
                        {preset.hex}
                      </div>
                    </div>
                    {active && (
                      <span
                        className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full"
                        style={{
                          backgroundColor: light ? '#0F172A' : '#22D3EE',
                          color: light ? '#FFFFFF' : '#070A0D',
                        }}
                      >
                        <Check className="h-3.5 w-3.5" aria-hidden="true" />
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Özel Renk Seçici */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <label className="block text-xs font-bold text-zinc-200">
              İstediğin Rengi Seç
            </label>
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Özel arka plan rengi seç"
                value={normalizeHexColor(hexDraft) || currentBgColor}
                onChange={(e) => {
                  const next = e.target.value.toUpperCase();
                  setHexDraft(next);
                  setHexError(null);
                  onChangeBgColor(next);
                }}
                className="h-[44px] w-[52px] shrink-0 cursor-pointer rounded-xl border border-white/20 bg-transparent p-0.5"
              />
              <input
                type="text"
                value={hexDraft}
                maxLength={7}
                onChange={(e) => {
                  setHexDraft(e.target.value);
                  setHexError(null);
                }}
                placeholder="#FFFF00"
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/15 bg-[#0D1013] px-3 font-mono text-xs font-bold uppercase text-white focus:border-[#22D3EE] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleApplyHex}
                className="min-h-[44px] shrink-0 rounded-xl bg-[#22D3EE] px-3.5 text-xs font-extrabold text-[#070A0D] hover:bg-[#22D3EE]/90"
              >
                Uygula
              </button>
            </div>
            {hexError && <p className="text-[11px] font-medium text-red-400">{hexError}</p>}
          </div>

          {/* Canlı Önizleme */}
          <div
            className="rounded-xl border border-white/15 p-3"
            style={{
              backgroundColor: currentBgColor,
              color: previewIsLight ? '#0F172A' : '#F8FAFC',
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider opacity-75">
                Canlı Önizleme
              </span>
              <span
                className="rounded-md px-2 py-0.5 font-mono text-[10px] font-extrabold"
                style={{
                  backgroundColor: '#4CB8C4',
                  color: '#071417',
                }}
              >
                MEK
              </span>
            </div>
            <div className="mt-1 text-xs font-extrabold">ALÜ TEST-1 · Örnek Arıza Kartı</div>
            <div className="mt-0.5 text-[11px] opacity-80">
              Yazı okunabilirliği arka plana göre otomatik ayarlanır.
            </div>
          </div>

          {/* Sıfırla + Operatör Değiştir */}
          <div className="flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={() => handleSelectPreset(DEFAULT_BG_COLOR)}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3 text-xs font-bold text-zinc-200 hover:bg-white/10"
            >
              <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Varsayılan (Koyu)</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onSwitchOperator();
              }}
              className="inline-flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-[#22D3EE]/35 bg-[#22D3EE]/12 px-3 text-xs font-bold text-[#22D3EE] hover:bg-[#22D3EE]/20"
            >
              <KeyRound className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Operatör Değiştir</span>
            </button>
          </div>

          <p className="text-center text-[10px] text-zinc-400">
            Seçtiğiniz renk yalnızca bu cihazda ve kendi hesabınızda kaydedilir.
          </p>
        </div>
      </div>
    </div>
  );
}
