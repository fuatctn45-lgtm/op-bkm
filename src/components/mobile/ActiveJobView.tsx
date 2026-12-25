import {
  AlertCircle,
  ArrowRightLeft,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Coffee,
  Lock,
  LogOut,
  Package,
  PauseCircle,
  Play,
  QrCode,
  RefreshCw,
  Truck,
  Users,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { buildBakimLoguText, formatTrDateAndTime, formatTrDuration } from '../../lib/googleSheets';
import { getJobTypeCardTheme } from '../../lib/jobTypeColors';
import {
  diffMinutes,
  formatShortOperatorName,
  getOperatorAccumulatedWorkMinutes,
  getOperatorBreakInfo,
  resolveHelperJoinedAt,
  sameOperatorName,
  type PauseVariationKey,
} from '../../lib/maintenanceService';
import type { BreakPauseReason, FaultRecord, MaintenanceOperator } from '../../types/app';

interface ActiveJobViewProps {
  currentOperator: MaintenanceOperator;
  activeFault: FaultRecord | null;
  canBypassQr: boolean;
  isSecondQrUnlocked: boolean;
  onRequestSecondQr: (fault: FaultRecord) => void;
  onRequestBreakPause: (fault: FaultRecord, reason: BreakPauseReason) => void;
  onRequestBreakResume: (fault: FaultRecord) => void;
  onOpenCloseSheet: (fault: FaultRecord, mode?: 'fault' | 'planned') => void;
  onApplyVariation: (
    fault: FaultRecord,
    variation: PauseVariationKey,
    note?: string,
  ) => Promise<void>;
  onLeaveAsHelper: (fault: FaultRecord, helperNote?: string) => Promise<void>;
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

function formatElapsedClock(start: Date | null, nowMs: number): string {
  if (!start) return '00:00';
  const totalSec = Math.max(0, Math.floor((nowMs - start.getTime()) / 1000));
  const hrs = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  const mm = String(mins).padStart(2, '0');
  const ss = String(secs).padStart(2, '0');
  if (hrs > 0) {
    return `${hrs}:${mm}:${ss}`;
  }
  return `${mm}:${ss}`;
}

const MIN_HELPER_NOTE_LEN = 10;

function validateHelperWorkNote(raw: string): {
  valid: boolean;
  cleaned: string;
  reason: string | null;
} {
  const cleaned = raw.trim().replace(/\s+/g, ' ');
  if (cleaned.length < MIN_HELPER_NOTE_LEN) {
    return {
      valid: false,
      cleaned,
      reason: `Çıkış için en az ${MIN_HELPER_NOTE_LEN} karakter anlamlı iş açıklaması yazın (${cleaned.length}/${MIN_HELPER_NOTE_LEN}).`,
    };
  }
  const compact = cleaned.replace(/\s+/g, '').toLocaleLowerCase('tr-TR');
  const freq = new Map<string, number>();
  let maxCount = 0;
  for (const ch of compact) {
    const count = (freq.get(ch) ?? 0) + 1;
    freq.set(ch, count);
    if (count > maxCount) maxCount = count;
  }
  const hasLetter = /[a-zçğıöşü]/i.test(compact);
  if (!hasLetter || freq.size < 4 || maxCount / compact.length > 0.55) {
    return {
      valid: false,
      cleaned,
      reason: 'Tekrarlı veya anlamsız karakterler yerine yaptığınız işi kısaca açıklayın.',
    };
  }
  return { valid: true, cleaned, reason: null };
}

export function ActiveJobView({
  currentOperator,
  activeFault,
  canBypassQr,
  isSecondQrUnlocked,
  onRequestSecondQr,
  onRequestBreakPause,
  onRequestBreakResume,
  onOpenCloseSheet,
  onApplyVariation,
  onLeaveAsHelper,
  onGoToFaults,
}: ActiveJobViewProps) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [pendingVariation, setPendingVariation] = useState<PauseVariationKey | null>(null);
  const [variationNote, setVariationNote] = useState('');
  const [helperNote, setHelperNote] = useState('');
  const [showBreakPicker, setShowBreakPicker] = useState(false);
  const [busy, setBusy] = useState(false);

  const myBreakInfo = activeFault
    ? getOperatorBreakInfo(activeFault, currentOperator.name)
    : null;
  const isBreakPaused = Boolean(myBreakInfo);

  useEffect(() => {
    setHelperNote('');
  }, [activeFault?.id]);

  useEffect(() => {
    setNowMs(Date.now());
    const intervalMs = isBreakPaused ? 1000 : 15000;
    const id = window.setInterval(() => setNowMs(Date.now()), intervalMs);
    return () => window.clearInterval(id);
  }, [isBreakPaused, activeFault?.id, activeFault?.status, myBreakInfo?.startedAt]);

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
  const isHelper = !isPrimary;
  const helperJoinedDate = isHelper
    ? resolveHelperJoinedAt(activeFault.helperJoinedAt, currentOperator.name)
    : null;
  const startRef = isBreakPaused
    ? null
    : isHelper
      ? helperJoinedDate ?? new Date(nowMs)
      : activeFault.activeStartedAt ?? activeFault.startedAt;

  const priorWorkedMins = getOperatorAccumulatedWorkMinutes(activeFault, currentOperator.name);
  const currentSessionMins = isBreakPaused ? 0 : diffMinutes(startRef, new Date(nowMs));
  const totalWorkedMins = priorWorkedMins + currentSessionMins;
  const myBreakStartDate = myBreakInfo
    ? new Date(myBreakInfo.startedAt)
    : activeFault.breakPausedAt;
  const myBreakReason = myBreakInfo?.reason || activeFault.breakReason || 'MOLA';
  const breakClockText = formatElapsedClock(myBreakStartDate, nowMs);

  const renderOpBreakTag = (opName: string | null) => {
    if (!opName) return null;
    const info = getOperatorBreakInfo(activeFault, opName);
    if (info) {
      const label = info.reason.toLocaleUpperCase('tr-TR').includes('YEMEK')
        ? 'Yemekte'
        : 'Çayda';
      return (
        <span className="ml-1 inline-flex items-center rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300">
          {label}
        </span>
      );
    }
    return (
      <span className="ml-1 inline-flex items-center rounded bg-emerald-400/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
        Çalışıyor
      </span>
    );
  };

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

  const helperNoteCheck = validateHelperWorkNote(helperNote);

  const handleHelperExit = async () => {
    if (!helperNoteCheck.valid) return;
    setBusy(true);
    try {
      await onLeaveAsHelper(activeFault, helperNoteCheck.cleaned);
      setHelperNote('');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectBreakReason = (reason: BreakPauseReason) => {
    setShowBreakPicker(false);
    onRequestBreakPause(activeFault, reason);
  };

  const pendingMeta = PAUSE_OPTIONS.find((p) => p.key === pendingVariation);
  const theme = getJobTypeCardTheme(activeFault.jobType);

  return (
    <div className="mx-auto max-w-2xl space-y-4 sm:space-y-5">
      {/* Active / Paused Fault Summary Card */}
      <section
        className={`rounded-2xl border p-4 sm:p-5 ${
          isBreakPaused
            ? 'border-amber-400/60 bg-[#1B1307]'
            : theme.cardClass
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.06em]">
            {isBreakPaused ? (
              <span className="inline-flex items-center gap-1.5 rounded-md bg-amber-400 px-2 py-0.5 text-[11px] font-black tracking-wider text-[#070A0D]">
                <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>DURAKLATILDI</span>
              </span>
            ) : (
              <>
                <span
                  className={`inline-block h-2 w-2 rounded-[2px] ${theme.squareClass}`}
                  aria-hidden="true"
                />
                <span className={`font-semibold ${theme.accentTextClass}`}>
                  {isPrimary ? 'ANA OPERATÖR MÜDAHALESİ' : 'YARDIMCI DESTEK'}
                </span>
              </>
            )}
          </div>
          {isBreakPaused ? (
            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-amber-300">
              <Clock className="h-3.5 w-3.5 text-amber-400" aria-hidden="true" />
              <span>Süre durdu · Çalışılan: {formatTrDuration(priorWorkedMins)}</span>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 font-mono text-xs font-bold tabular-nums text-white">
              <Clock className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>
                {priorWorkedMins > 0
                  ? `Toplam: ${formatTrDuration(totalWorkedMins)} (Oturum: ${formatTrDuration(currentSessionMins)})`
                  : `Bu oturum: ${formatTrDuration(currentSessionMins)}`}
              </span>
            </span>
          )}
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

        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-white/10 pt-3 text-xs text-zinc-300">
          <span className="inline-flex flex-wrap items-center">
            Ana Op.:{' '}
            <strong className="ml-1 text-white">
              {formatShortOperatorName(activeFault.assignedTo) || '-'}
            </strong>
            {renderOpBreakTag(activeFault.assignedTo)}
          </span>
          <span className="inline-flex flex-wrap items-center gap-1">
            <Users className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
            <span>Yardımcılar:</span>
            {activeFault.helpers.length > 0 ? (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                {activeFault.helpers.map((h) => (
                  <span key={h} className="inline-flex items-center">
                    <strong className="text-white">{formatShortOperatorName(h)}</strong>
                    {renderOpBreakTag(h)}
                  </span>
                ))}
              </span>
            ) : (
              <strong className="text-white">Yok</strong>
            )}
          </span>
        </div>
      </section>

      {/* CASE 1: PERSONAL BREAK PAUSED STATE ("DURAKLATILDI") */}
      {isBreakPaused ? (
        <section className="rounded-2xl border-2 border-amber-400/70 bg-gradient-to-b from-amber-950/60 to-[#14110B] p-5 text-center space-y-4 shadow-[0_0_32px_rgba(251,191,36,0.16)]">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-400/50 bg-amber-400/15 text-amber-300">
            <PauseCircle className="h-8 w-8" aria-hidden="true" />
          </div>

          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-1.5 rounded-lg bg-amber-400 px-3 py-1 font-mono text-xs font-black uppercase tracking-[0.14em] text-[#070A0D]">
              <span>{myBreakReason}</span>
            </div>
            <h3 className="text-2xl sm:text-3xl font-black tracking-wide text-amber-300">
              DURAKLATILDI
            </h3>
            <p className="text-xs leading-relaxed text-amber-100/85">
              Çay / yemek molası nedeniyle yalnızca sizin çalışma süreniz durduruldu; arızada çalışan diğer ekip arkadaşları kesintisiz devam eder. Dönüşte makine QR kodunu okutarak kaldığınız yerden devam edin.
            </p>
          </div>

          {/* Live Break Clock + Frozen Work Clock */}
          <div className="grid grid-cols-2 gap-2.5 text-left">
            <div className="rounded-xl border border-amber-400/30 bg-black/35 px-3 py-2.5">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-300/85">
                Mola Süreniz
              </div>
              <div className="mt-0.5 font-mono text-lg font-black tabular-nums text-amber-300">
                {breakClockText}
              </div>
            </div>
            <div className="rounded-xl border border-white/10 bg-black/35 px-3 py-2.5">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-400">
                Durdurulan Süreniz
              </div>
              <div className="mt-0.5 font-mono text-lg font-black tabular-nums text-white">
                {formatTrDuration(priorWorkedMins)}
              </div>
            </div>
          </div>

          {/* Lock Notice */}
          <div className="flex items-start gap-2 rounded-xl border border-amber-400/30 bg-black/35 px-3 py-2.5 text-left text-[11px] text-amber-100/85">
            <Lock className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div>
              <strong className="text-amber-200">Bireysel Mola Kilidi Aktif:</strong> Mola süresince başka bir arızaya müdahale edilemez; yalnızca sizin süreniz durduruldu.
              {isHelper && (
                <span>
                  {' '}
                  İsterseniz aşağıdan moladan dönüp devam edebilir veya yardımcılıktan çıkış yapabilirsiniz; mola öncesi süreniz korunur.
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onRequestBreakResume(activeFault)}
            className="flex min-h-[56px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-base font-extrabold text-[#070A0D] transition-colors hover:bg-emerald-300 active:scale-[0.99]"
          >
            {canBypassQr ? (
              <>
                <Play className="h-5 w-5" aria-hidden="true" />
                <span>Moladan Dön · Bakıma Devam Et (QR’sız)</span>
              </>
            ) : (
              <>
                <QrCode className="h-5 w-5" aria-hidden="true" />
                <span>Mola Bitti · QR ile Devam Et</span>
              </>
            )}
          </button>

          {isHelper && (
            <div className="pt-0.5 space-y-2.5">
              {canBypassQr || isSecondQrUnlocked ? (
                <div className="space-y-2.5 rounded-xl border border-[#22D3EE]/35 bg-black/35 p-3 text-left">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="helper-break-exit-note"
                      className="text-xs font-bold text-white"
                    >
                      Yaptığınız İş Açıklaması{' '}
                      <span className="text-amber-300">(Zorunlu · en az 10 karakter)</span>
                    </label>
                    <span
                      className={`font-mono text-[11px] font-bold tabular-nums ${
                        helperNoteCheck.valid ? 'text-emerald-300' : 'text-amber-300'
                      }`}
                    >
                      {helperNoteCheck.cleaned.length}/120
                    </span>
                  </div>
                  <textarea
                    id="helper-break-exit-note"
                    rows={2}
                    maxLength={120}
                    value={helperNote}
                    onChange={(e) => setHelperNote(e.target.value)}
                    disabled={busy}
                    placeholder="Örn: Kayış gerginliği ayarlandı, rulman sökümüne yardım edildi..."
                    className="w-full rounded-xl border border-white/15 bg-[#0D1013] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
                  />
                  {!helperNoteCheck.valid && helperNoteCheck.reason && (
                    <p className="text-[11px] font-medium text-amber-300">
                      {helperNoteCheck.reason}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={busy || !helperNoteCheck.valid}
                    onClick={() => void handleHelperExit()}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#22D3EE]/50 bg-[#22D3EE]/15 px-4 text-sm font-extrabold text-[#22D3EE] transition-colors hover:bg-[#22D3EE]/25 active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{busy ? 'Çıkış yapılıyor...' : 'Yardımcılıktan Çık & Süremi Kaydet'}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onRequestSecondQr(activeFault)}
                  className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#22D3EE]/50 bg-[#22D3EE]/15 px-4 text-sm font-extrabold text-[#22D3EE] transition-colors hover:bg-[#22D3EE]/25 active:scale-[0.99]"
                >
                  <QrCode className="h-5 w-5" aria-hidden="true" />
                  <span>2. QR Okut · Yardımcılıktan Çık</span>
                </button>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={onGoToFaults}
            className="min-h-[42px] w-full rounded-xl border border-white/15 bg-black/25 px-4 text-xs font-semibold text-zinc-200 hover:bg-black/40"
          >
            Arızalar Listesine Dön
          </button>
        </section>
      ) : !isSecondQrUnlocked ? (
        /* CASE 2: ACTIVE INTERVENTION — 2ND QR GATE + QUICK TEA/MEAL BREAK PAUSE FOR PRIMARY */
        <section className="rounded-xl border border-emerald-400/40 bg-[#09231B] p-5 text-center space-y-3.5">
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
                ? 'Desteğiniz bittiğinde 2. QR okutarak yardımcılıktan çıkış yapabilir; çay veya yemek molası için aşağıdaki mola butonunu kullanabilirsiniz.'
                : 'Arızayı kapatmak, devretmek, parça/dış servis beklemeye almak için 2. QR okutun; çay veya yemek molası için aşağıdaki mola butonunu kullanın.'}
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
            onClick={() => setShowBreakPicker(true)}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border border-amber-400/55 bg-amber-500/20 px-4 text-sm font-extrabold text-amber-200 transition-colors hover:bg-amber-500/30 active:scale-[0.99]"
          >
            <Coffee className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>Çay / Yemek Molası · Duraklat (QR)</span>
          </button>

          <button
            type="button"
            onClick={onGoToFaults}
            className="min-h-[42px] w-full rounded-xl border border-white/15 bg-black/25 px-4 text-xs font-semibold text-zinc-200 hover:bg-black/40"
          >
            Arızalar Listesine Dön
          </button>
        </section>
      ) : !isPrimary ? (
        <section className="rounded-xl border border-white/10 bg-[#14171A] p-5 space-y-3.5">
          <div>
            <h3 className="text-sm font-bold text-white">Yardımcı Bakımcı İşlemi</h3>
            <p className="mt-1 text-xs leading-relaxed text-zinc-400">
              Desteğiniz tamamlandığında yaptığınız işi kısaca yazarak çıkış yapabilir veya çay/yemek molasına çıkabilirsiniz. Molaya çıktığınızda yalnızca sizin süreniz durur, ekip arkadaşlarınız kesintisiz devam eder.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="helper-exit-work-note"
                className="text-xs font-bold text-white"
              >
                Yaptığınız İş Açıklaması{' '}
                <span className="text-amber-300">(Zorunlu · en az 10 karakter)</span>
              </label>
              <span
                className={`font-mono text-[11px] font-bold tabular-nums ${
                  helperNoteCheck.valid ? 'text-emerald-300' : 'text-amber-300'
                }`}
              >
                {helperNoteCheck.cleaned.length}/120
              </span>
            </div>
            <textarea
              id="helper-exit-work-note"
              rows={3}
              maxLength={120}
              value={helperNote}
              onChange={(e) => setHelperNote(e.target.value)}
              disabled={busy}
              placeholder="Örn: Sensör kablosu yenilendi, motor sökümüne ve temizliğe yardım edildi..."
              className="w-full rounded-xl border border-white/15 bg-[#0D1013] px-3.5 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none disabled:opacity-50"
            />
            {!helperNoteCheck.valid && helperNoteCheck.reason && (
              <p className="text-[11px] font-medium text-amber-300">
                {helperNoteCheck.reason}
              </p>
            )}
          </div>
          <button
            type="button"
            disabled={busy || !helperNoteCheck.valid}
            onClick={() => void handleHelperExit()}
            className="flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 disabled:cursor-not-allowed disabled:opacity-45"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>{busy ? 'Çıkış yapılıyor...' : 'Yardımcılıktan Çık & Süremi Kaydet'}</span>
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => setShowBreakPicker(true)}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl border border-amber-400/55 bg-amber-500/20 px-4 text-sm font-extrabold text-amber-200 transition-colors hover:bg-amber-500/30 active:scale-[0.99] disabled:opacity-50"
          >
            <Coffee className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
            <span>Çay / Yemek Molası · Duraklat</span>
          </button>
        </section>
      ) : (
        /* PRIMARY OPERATOR OPTIONS — "1. ARIZAYI KAPAT" STRICTLY AT THE VERY TOP + BREAK PAUSE */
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

          <button
            type="button"
            onClick={() => setShowBreakPicker(true)}
            className="flex min-h-[56px] w-full items-center justify-center gap-2.5 rounded-xl border border-amber-400/60 bg-amber-500/20 px-5 py-3 text-amber-200 transition-colors hover:bg-amber-500/30 active:scale-[0.99]"
          >
            <Coffee className="h-5 w-5 shrink-0 text-amber-300" aria-hidden="true" />
            <span className="text-base sm:text-lg font-extrabold tracking-tight">
              Çay / Yemek Molası · Duraklat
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

      {/* Tea / Meal Break Reason Picker Modal */}
      {showBreakPicker && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="break-picker-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setShowBreakPicker(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border border-amber-400/40 bg-[#14171A] p-5 pb-safe-sheet shadow-2xl sm:rounded-2xl sm:pb-6"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-700 sm:hidden" />
            <div className="flex items-center gap-2 text-amber-300">
              <PauseCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h3 id="break-picker-title" className="text-lg font-extrabold text-white">
                Molaya Çık · Süremi Duraklat
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-300">
              Mola türünü seçin. Yalnızca sizin çalışma süreniz durdurulacak; arızadaki diğer ekip arkadaşları kesintisiz çalışmaya devam edecektir. Ekranda <strong className="text-amber-300">DURAKLATILDI</strong> yazacak ve mola boyunca başka işe bakılamayacaktır.
            </p>
            {!canBypassQr && (
              <p className="mt-1.5 text-[11px] font-semibold text-amber-300/90">
                {isSecondQrUnlocked
                  ? 'Dönüşte tekrar başlamak için makine QR kodunu okutacaksınız.'
                  : 'Duraklatmak ve dönüşte tekrar başlamak için makine QR kodunu okutacaksınız.'}
              </p>
            )}

            <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => handleSelectBreakReason('Çay Molası')}
                className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-xl border border-amber-400/50 bg-amber-500/20 px-4 py-3 text-amber-200 transition-colors hover:bg-amber-500/30 active:scale-[0.99]"
              >
                <Coffee className="h-6 w-6 text-amber-300" aria-hidden="true" />
                <span className="text-sm font-extrabold">Çay Molası</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectBreakReason('Yemek Molası')}
                className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-xl border border-orange-400/50 bg-orange-500/20 px-4 py-3 text-orange-200 transition-colors hover:bg-orange-500/30 active:scale-[0.99]"
              >
                <UtensilsCrossed className="h-6 w-6 text-orange-300" aria-hidden="true" />
                <span className="text-sm font-extrabold">Yemek Molası</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowBreakPicker(false)}
              className="mt-3 flex min-h-[46px] w-full items-center justify-center rounded-xl border border-white/15 bg-[#0D1013] text-sm font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              Vazgeç
            </button>
          </div>
        </div>
      )}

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
                  ) bu oturumdaki çalışma süreleri performans kayıtlarına anlık olarak işlenecek ve kilitleri açılacaktır.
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
