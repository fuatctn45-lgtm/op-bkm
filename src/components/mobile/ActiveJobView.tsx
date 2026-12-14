import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  LogOut,
  Package,
  QrCode,
  RefreshCw,
  Truck,
  Users,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { buildBakimLoguText, formatTrDateAndTime, formatTrDuration } from '../../lib/googleSheets';
import { getJobTypeCardTheme } from '../../lib/jobTypeColors';
import {
  diffMinutes,
  formatShortOperatorName,
  sameOperatorName,
  type PauseVariationKey,
} from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator } from '../../types/app';

interface ActiveJobViewProps {
  currentOperator: MaintenanceOperator;
  activeFault: FaultRecord | null;
  isSecondQrUnlocked: boolean;
  onRequestSecondQr: (fault: FaultRecord) => void;
  onOpenCloseSheet: (fault: FaultRecord, mode?: 'fault' | 'planned') => void;
  onApplyVariation: (
    fault: FaultRecord,
    variation: PauseVariationKey,
    note?: string,
  ) => Promise<void>;
  onLeaveAsHelper: (fault: FaultRecord) => Promise<void>;
  onGoToFaults: () => void;
}

const PAUSE_OPTIONS: {
  key: PauseVariationKey;
  number: string;
  label: string;
  icon: typeof AlertCircle;
  textClass: string;
  iconBoxClass: string;
  rowClass: string;
}[] = [
  {
    key: 'urgent',
    number: '2',
    label: 'Acil Başka Arızaya Gitti',
    icon: AlertCircle,
    textClass: 'text-rose-400',
    iconBoxClass: 'border-rose-500/40 bg-rose-500/15 text-rose-400',
    rowClass: 'bg-rose-950/20 hover:bg-rose-950/35 active:bg-rose-950/45',
  },
  {
    key: 'part',
    number: '3',
    label: 'Yedek Parça Bekliyor',
    icon: Package,
    textClass: 'text-cyan-300',
    iconBoxClass: 'border-cyan-400/40 bg-cyan-500/15 text-cyan-300',
    rowClass: 'bg-cyan-950/20 hover:bg-cyan-950/35 active:bg-cyan-950/45',
  },
  {
    key: 'external',
    number: '4',
    label: 'Dış Servis Bekliyor',
    icon: Truck,
    textClass: 'text-sky-400',
    iconBoxClass: 'border-sky-400/40 bg-sky-500/15 text-sky-400',
    rowClass: 'bg-sky-950/20 hover:bg-sky-950/35 active:bg-sky-950/45',
  },
  {
    key: 'shift',
    number: '5',
    label: 'Vardiya Bitti (Vardiya Devri)',
    icon: RefreshCw,
    textClass: 'text-violet-300',
    iconBoxClass: 'border-violet-400/40 bg-violet-500/15 text-violet-300',
    rowClass: 'bg-violet-950/20 hover:bg-violet-950/35 active:bg-violet-950/45',
  },
  {
    key: 'handover',
    number: '6',
    label: 'Arıza Devri (Başka Bakımcı / Branş)',
    icon: ArrowRightLeft,
    textClass: 'text-yellow-300',
    iconBoxClass: 'border-yellow-400/40 bg-yellow-500/15 text-yellow-300',
    rowClass: 'bg-yellow-950/20 hover:bg-yellow-950/35 active:bg-yellow-950/45',
  },
];

export function ActiveJobView({
  currentOperator,
  activeFault,
  isSecondQrUnlocked,
  onRequestSecondQr,
  onOpenCloseSheet,
  onApplyVariation,
  onLeaveAsHelper,
  onGoToFaults,
}: ActiveJobViewProps) {
  const [tick, setTick] = useState(0);
  const [pendingVariation, setPendingVariation] = useState<PauseVariationKey | null>(null);
  const [variationNote, setVariationNote] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => t + 1), 15000);
    return () => window.clearInterval(id);
  }, []);

  if (!activeFault) {
    return (
      <div className="mx-auto max-w-xl rounded-xl border border-white/10 bg-[#14171A] p-6 text-center">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-white/10 bg-[#0D1013] text-[#22D3EE]">
          <Wrench className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-base font-bold text-white">
          Üzerinizde Aktif <span className="text-[#22D3EE]">İş Yok</span>
        </h2>
        <p className="mt-1.5 text-sm text-zinc-400">
          Kilidiniz boşta. Arızalar listesinden bir makine seçerek bakım başlatabilir veya devam eden bir arızaya yardımcı olarak katılabilirsiniz.
        </p>
        <button
          type="button"
          onClick={onGoToFaults}
          className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] hover:bg-[#22D3EE]/90"
        >
          Canlı Arızaları Gör
        </button>
      </div>
    );
  }

  const isPrimary = sameOperatorName(activeFault.assignedTo, currentOperator.name);
  const isHelper =
    !isPrimary && activeFault.helpers.some((h) => sameOperatorName(h, currentOperator.name));
  const helperJoinedKey = Object.keys(activeFault.helperJoinedAt).find((k) =>
    sameOperatorName(k, currentOperator.name),
  );
  const startRef = isHelper
    ? helperJoinedKey && activeFault.helperJoinedAt[helperJoinedKey]
      ? new Date(activeFault.helperJoinedAt[helperJoinedKey])
      : activeFault.activeStartedAt
    : activeFault.activeStartedAt ?? activeFault.startedAt;
  const currentSessionMins = diffMinutes(startRef);
  void tick;

  const handleConfirmVariation = async () => {
    if (!pendingVariation) return;
    setBusy(true);
    try {
      await onApplyVariation(activeFault, pendingVariation, variationNote);
      setPendingVariation(null);
      setVariationNote('');
    } finally {
      setBusy(false);
    }
  };

  const handleHelperExit = async () => {
    setBusy(true);
    try {
      await onLeaveAsHelper(activeFault);
    } finally {
      setBusy(false);
    }
  };

  const pendingMeta = PAUSE_OPTIONS.find((p) => p.key === pendingVariation);
  const theme = getJobTypeCardTheme(activeFault.jobType);

  return (
    <div className="mx-auto max-w-2xl space-y-4 sm:space-y-5">
      {/* Active Fault Summary Card */}
      <section className={`rounded-2xl border p-4 sm:p-5 ${theme.cardClass}`}>
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.06em]">
            <span className={`inline-block h-2 w-2 rounded-[2px] ${theme.squareClass}`} aria-hidden="true" />
            <span className={`font-semibold ${theme.accentTextClass}`}>
              {isPrimary ? 'ANA OPERATÖR MÜDAHALESİ' : 'YARDIMCI DESTEK'}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-white">
            <Clock className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>Bu oturum: {formatTrDuration(currentSessionMins)}</span>
          </span>
        </div>

        <h2 className="mt-2 text-lg sm:text-xl font-bold text-white">{activeFault.machine}</h2>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-400">
          {activeFault.createdAt && (
            <>
              <span className="font-mono font-semibold text-zinc-200 tabular-nums">
                Açılış: {formatTrDateAndTime(activeFault.createdAt)}
              </span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
            </>
          )}
          <span className="font-mono">{activeFault.costCenter}</span>
          <span aria-hidden="true" className="text-zinc-600">·</span>
          <span className={`font-semibold ${theme.accentTextClass}`}>{activeFault.jobType}</span>
          {activeFault.userName && (
            <>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span>Bildiren: {formatShortOperatorName(activeFault.userName)}</span>
            </>
          )}
        </div>

        {activeFault.description && (
          <div className={`mt-3 rounded-lg px-3.5 py-2.5 text-sm ${theme.messageBoxClass}`}>
            <div className="font-mono text-[10px] tracking-[0.08em] uppercase text-zinc-400">
              Arıza Formu Mesajı
            </div>
            <p className="mt-1 text-zinc-100">{activeFault.description}</p>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-white/10 pt-3 text-xs text-zinc-300">
          <span>
            Ana Op.:{' '}
            <strong className="text-white">
              {formatShortOperatorName(activeFault.assignedTo) || '-'}
            </strong>
          </span>
          <span className="inline-flex items-center gap-1">
            <Users className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            <span>
              Yardımcılar:{' '}
              <strong className="text-white">
                {activeFault.helpers.length > 0
                  ? activeFault.helpers.map(formatShortOperatorName).join(', ')
                  : 'Yok'}
              </strong>
            </span>
          </span>
        </div>
      </section>

      {/* 2ND QR GATE: Require 2nd machine QR scan before revealing close / pause / exit options */}
      {!isSecondQrUnlocked ? (
        <section className="rounded-xl border border-emerald-400/40 bg-[#09231B] p-5 text-center space-y-4">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-400/35 bg-emerald-500/15 text-emerald-300">
            <QrCode className="h-6 w-6" aria-hidden="true" />
          </div>
          <div>
            <div className="font-mono text-[11px] font-semibold tracking-[0.06em] text-emerald-300">
              BAKIM DEVAM EDİYOR · 1. QR OKUTULDU
            </div>
            <h3 className="mt-1 text-base font-bold text-white">
              {isHelper
                ? 'Yardımcılıktan Çıkmak İçin 2. QR Okutun'
                : 'İşlem Seçeneklerini Açmak İçin 2. QR Okutun'}
            </h3>
            <p className="mt-1.5 text-xs leading-relaxed text-emerald-100/80">
              {isHelper
                ? 'Desteğiniz bittiğinde makine üzerindeki QR kodunu tekrar okutarak yardımcılıktan çıkış yapabilirsiniz.'
                : 'Arızayı kapatmak, devretmek, parça/dış servis beklemeye almak veya planlı bakım kapatmak için makine QR kodunu 2. kez okutun.'}
            </p>
          </div>
          <button
            type="button"
            onClick={() => onRequestSecondQr(activeFault)}
            className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 active:scale-[0.99]"
          >
            <QrCode className="h-5 w-5" aria-hidden="true" />
            <span>
              {isHelper ? '2. QR Okut · Yardımcılıktan Çık' : '2. QR Okut · İşlem Seçeneklerini Aç'}
            </span>
          </button>
          <button
            type="button"
            onClick={onGoToFaults}
            className="min-h-[42px] w-full rounded-xl border border-white/15 bg-black/25 px-4 text-xs font-semibold text-zinc-200 hover:bg-black/40"
          >
            Arızalar Listesine Dön
          </button>
        </section>
      ) : isHelper ? (
        <section className="rounded-xl border border-white/10 bg-[#14171A] p-5">
          <h3 className="text-sm font-bold text-white">Yardımcı Bakımcı İşlemi</h3>
          <p className="mt-1 text-xs leading-relaxed text-zinc-400">
            Desteğiniz tamamlandığında ana operatörden bağımsız çıkış yapabilirsiniz. Çalıştığınız süre tutulur ve arıza kapatıldığında işlenir; yalnızca sizin kilidiniz açılır. (Ana operatör arızayı kapatırsa siz de otomatik kapatılırsınız.)
          </p>
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleHelperExit()}
            className="mt-4 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 disabled:opacity-50"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Çıkış yapılıyor...' : 'Yardımcılıktan Çık & Süremi Kaydet'}</span>
          </button>
        </section>
      ) : (
        /* PRIMARY OPERATOR OPTIONS — "1. ARIZAYI KAPAT" STRICTLY AT THE VERY TOP */
        <section className="space-y-3">
          <button
            type="button"
            onClick={() => onOpenCloseSheet(activeFault, 'fault')}
            className="flex min-h-[64px] w-full items-center justify-center gap-2.5 rounded-xl bg-emerald-400 px-5 py-3.5 text-[#070A0D] transition-colors hover:bg-emerald-300 active:scale-[0.99]"
          >
            <CheckCircle2 className="h-6 w-6 shrink-0" aria-hidden="true" />
            <span className="text-lg sm:text-xl font-extrabold tracking-tight">
              1. Arızayı Kapat
            </span>
          </button>

          <div className="overflow-hidden rounded-xl border border-white/10 bg-[#14171A] divide-y divide-white/10">
            <div className="px-4 py-3 font-mono text-[11px] font-semibold tracking-[0.06em] text-zinc-400">
              DİĞER MÜDAHALE SEÇENEKLERİ · SÜRE KAYDEDİLİR
            </div>
            {PAUSE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              return (
                <button
                  key={opt.key}
                  type="button"
                  onClick={() => {
                    setPendingVariation(opt.key);
                    setVariationNote('');
                  }}
                  className={`flex min-h-[62px] w-full items-center gap-3.5 px-4 py-3.5 text-left transition-colors ${opt.rowClass}`}
                >
                  <div
                    className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border ${opt.iconBoxClass}`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  <div className={`min-w-0 flex-1 text-base sm:text-[17px] font-bold leading-snug ${opt.textClass}`}>
                    {opt.number}. {opt.label}
                  </div>
                </button>
              );
            })}

            <button
              type="button"
              onClick={() => onOpenCloseSheet(activeFault, 'planned')}
              className="flex min-h-[62px] w-full items-center gap-3.5 bg-[#1B140C]/90 px-4 py-3.5 text-left transition-colors hover:bg-[#261C10] active:bg-[#302313]"
            >
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-[#FFA500]/45 bg-[#FFA500]/15 text-[#FFA500]">
                <ClipboardCheck className="h-5 w-5" aria-hidden="true" />
              </div>
              <div className="min-w-0 flex-1 text-base sm:text-[17px] font-bold leading-snug text-[#FFA500]">
                7. Planlı Bakım Kapat
              </div>
            </button>
          </div>
        </section>
      )}

      {/* Existing BAKIM LOGU History (only duration-based summary entries) */}
      {(() => {
        const previousLogText = buildBakimLoguText(activeFault.interventions);
        if (!previousLogText) return null;
        return (
          <section className="rounded-xl border border-white/10 bg-[#14171A] p-4">
            <div className="font-mono text-[11px] font-semibold tracking-[0.06em] text-zinc-400">
              ÖNCEKİ MÜDAHALE LOGLARI (BAKIM LOGU)
            </div>
            <pre className="mt-2 whitespace-pre-wrap font-mono text-xs leading-relaxed text-zinc-200">
              {previousLogText}
            </pre>
          </section>
        );
      })()}

      {/* Pause / Handover Confirmation Bottom Sheet */}
      {pendingMeta && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
        >
          <div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-white/10 bg-[#14171A] p-5 pb-safe-sheet shadow-2xl sm:rounded-2xl sm:pb-6">
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-700 sm:hidden" />
            <h3 className={`text-lg font-bold ${pendingMeta.textClass}`}>
              {pendingMeta.number}. {pendingMeta.label}
            </h3>

            {activeFault.helpers.length > 0 && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-[#22D3EE]/30 bg-[#22D3EE]/10 p-3 text-xs text-zinc-200">
                <Users className="mt-0.5 h-4 w-4 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                <div>
                  Aktif yardımcı bakımcıların (
                  <strong className="text-white">
                    {activeFault.helpers.map(formatShortOperatorName).join(', ')}
                  </strong>
                  ) bu oturumdaki süreleri tutulacak, kilitleri açılacak ve arıza kapatıldığında topluca işlenecektir.
                </div>
              </div>
            )}

            <div className="mt-4">
              <label
                htmlFor="variation-note"
                className="block text-xs font-medium text-zinc-300"
              >
                Not / Parça veya Devir Açıklaması (Opsiyonel)
              </label>
              <textarea
                id="variation-note"
                rows={3}
                value={variationNote}
                onChange={(e) => setVariationNote(e.target.value)}
                placeholder="Örn: 24mm conta sipariş edildi veya sonraki vardiyaya bilgi..."
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0D1013] p-3 text-sm text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/20"
              />
            </div>

            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingVariation(null)}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-white/15 bg-[#0D1013] text-sm font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmVariation()}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-xl bg-[#22D3EE] text-sm font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-50"
              >
                {busy ? 'Kaydediliyor...' : 'Onayla & Kilidi Aç'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
