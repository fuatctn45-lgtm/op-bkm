import {
  ChevronDown,
  ChevronRight,
  Coffee,
  Lock,
  LogOut,
  PauseCircle,
  Play,
  QrCode,
  Users,
  UtensilsCrossed,
  Wrench,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { buildBakimLoguText, formatTrDateAndTime, formatTrDuration } from '../../lib/googleSheets';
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
  isAdmin?: boolean;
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
  color: string;
}[] = [
  { key: 'urgent', number: '2', label: 'Acil Başka Arıza', color: '#FB7185' },
  { key: 'part', number: '3', label: 'Yedek Parça', color: '#22D3EE' },
  { key: 'external', number: '4', label: 'Dış Servis', color: '#38BDF8' },
  { key: 'shift', number: '5', label: 'Vardiya Devri', color: '#A78BFA' },
  { key: 'handover', number: '6', label: 'Arıza Devri', color: '#FACC15' },
];

function getJobTypeAccentHex(jobType: string | null | undefined): string {
  const norm = (jobType ?? '').trim().toLocaleUpperCase('tr-TR');
  if (norm.includes('ELEKTRİK') || norm.includes('ELEKTRIK')) return '#E2D86A';
  if (norm.includes('MEKANİK') || norm.includes('MEKANIK')) return '#67CCD6';
  if (
    norm.includes('GÜVENL') ||
    norm.includes('GUVENL') ||
    norm.includes('İSG') ||
    norm.includes('ISG')
  ) {
    return '#E06C6C';
  }
  if (norm.includes('PLANLI')) return '#E2A85C';
  if (norm.includes('TEKRAR') || norm.includes('EKRAR')) return '#D698D6';
  if (norm.includes('HAKKINDA') || norm.includes('BAKIM HAK')) return '#CBD2D9';
  return '#22D3EE';
}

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
  isAdmin = false,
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
  const [logsOpen, setLogsOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const myBreakInfo = activeFault
    ? getOperatorBreakInfo(activeFault, currentOperator.name)
    : null;
  const isBreakPaused = Boolean(myBreakInfo);

  useEffect(() => {
    setHelperNote('');
    setLogsOpen(false);
  }, [activeFault?.id]);

  useEffect(() => {
    setNowMs(Date.now());
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [isBreakPaused, activeFault?.id, activeFault?.status, myBreakInfo?.startedAt]);

  if (!activeFault) {
    return (
      <div
        className="mx-auto max-w-xl rounded-2xl p-6 text-center font-mono"
        style={{
          background: 'var(--app-surface, #081A1E)',
          border: '1px solid rgba(126,165,162,0.18)',
          color: '#D7E8A5',
        }}
      >
        <div
          className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border"
          style={{
            borderColor: 'rgba(34,211,238,0.35)',
            background: 'rgba(34,211,238,0.1)',
            color: '#22D3EE',
          }}
        >
          <Wrench className="h-6 w-6" aria-hidden="true" />
        </div>
        <h2 className="mt-4 text-base font-bold" style={{ color: '#D7E8A5' }}>
          Üzerinizde Aktif <span style={{ color: '#22D3EE' }}>İş Yok</span>
        </h2>
        <p className="mt-1.5 text-xs leading-relaxed sm:text-sm" style={{ color: '#7EA5A2' }}>
          Kilidiniz boşta. Arızalar listesinden bir makine seçerek bakım başlatabilir veya devam eden bir arızaya yardımcı olarak katılabilirsiniz.
        </p>
        <button
          type="button"
          onClick={onGoToFaults}
          className="mt-5 flex min-h-[48px] w-full items-center justify-center rounded-xl px-4 text-sm font-bold transition-opacity active:opacity-80"
          style={{ background: '#46D678', color: '#061A14' }}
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
  const sessionClockText = formatElapsedClock(startRef, nowMs);
  const jobAccent = getJobTypeAccentHex(activeFault.jobType);

  const renderOpBreakTag = (opName: string | null) => {
    if (!opName) return null;
    const info = getOperatorBreakInfo(activeFault, opName);
    if (info) {
      const label = info.reason.toLocaleUpperCase('tr-TR').includes('YEMEK')
        ? 'Yemekte'
        : 'Çayda';
      return (
        <span
          className="ml-1 inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
          style={{ background: 'rgba(251,191,36,0.16)', color: '#FBBF24' }}
        >
          {label}
        </span>
      );
    }
    return (
      <span
        className="ml-1 inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-bold"
        style={{ background: 'rgba(70,214,120,0.14)', color: '#46D678' }}
      >
        Çalışıyor
      </span>
    );
  };

  const isUrgentVariation = pendingVariation === 'urgent';
  const urgentNoteCheck = validateHelperWorkNote(variationNote);

  const handleConfirmVariation = async () => {
    if (!pendingVariation) return;
    if (pendingVariation === 'urgent' && !urgentNoteCheck.valid) return;
    setBusy(true);
    try {
      await onApplyVariation(
        activeFault,
        pendingVariation,
        pendingVariation === 'urgent' ? urgentNoteCheck.cleaned : variationNote,
      );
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
  const previousLogText = buildBakimLoguText(activeFault.interventions);

  const statusColor = isBreakPaused ? '#FBBF24' : isPrimary ? '#46D678' : '#38BDF8';
  const statusText = isBreakPaused
    ? `DURAKLATILDI · ${myBreakReason.toLocaleUpperCase('tr-TR')}`
    : isPrimary
      ? 'ANA OPERATÖR · MÜDAHALEDE'
      : 'YARDIMCI DESTEK · ÇALIŞIYOR';

  return (
    <div
      className="mx-auto flex w-full max-w-xl flex-col gap-4 rounded-2xl px-4 py-5 font-mono sm:px-6 sm:py-6"
      style={{
        background: 'var(--app-surface, #081A1E)',
        color: '#D7E8A5',
        border: '1px solid rgba(126,165,162,0.16)',
      }}
    >
      {/* 1. Active Fault Header (NO department / costCenter line) */}
      <section
        className="space-y-3 border-b pb-4"
        style={{ borderColor: 'rgba(126,165,162,0.16)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-bold tracking-wide">
              <span
                className="h-2 w-2 shrink-0 rounded-full animate-pulse"
                style={{ background: statusColor }}
                aria-hidden="true"
              />
              <span className="truncate" style={{ color: statusColor }}>
                {statusText}
              </span>
              {canBypassQr && (
                <span
                  className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold"
                  style={{
                    background: 'rgba(251,191,36,0.16)',
                    color: '#FBBF24',
                    border: '1px solid rgba(251,191,36,0.35)',
                  }}
                >
                  QR MUAF
                </span>
              )}
            </div>
            <h2
              className="mt-1.5 text-xl sm:text-2xl font-bold leading-tight break-words"
              style={{ color: jobAccent }}
            >
              {activeFault.machine}
            </h2>
            <div
              className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs"
              style={{ color: '#7EA5A2' }}
            >
              <span className="font-bold" style={{ color: jobAccent }}>
                {activeFault.jobType}
              </span>
              {activeFault.createdAt && (
                <>
                  <span>·</span>
                  <span className="tabular-nums">
                    Açılış: {formatTrDateAndTime(activeFault.createdAt)}
                  </span>
                </>
              )}
              {activeFault.userName && (
                <>
                  <span>·</span>
                  <span>Bildiren: {formatShortOperatorName(activeFault.userName)}</span>
                </>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right">
            <div
              className="text-xl sm:text-2xl font-bold leading-tight tabular-nums"
              style={{ color: isBreakPaused ? '#FBBF24' : '#BFEAE3' }}
            >
              {isBreakPaused ? breakClockText : sessionClockText}
            </div>
            <div
              className="mt-0.5 text-[11px] font-bold"
              style={{ color: statusColor }}
            >
              {isBreakPaused
                ? 'MOLA SÜRESİ'
                : priorWorkedMins > 0
                  ? `TOP ${formatTrDuration(totalWorkedMins)}`
                  : 'OTURUM'}
            </div>
          </div>
        </div>

        {activeFault.description && (
          <div
            className="rounded-lg border px-3 py-2 text-xs leading-relaxed sm:text-sm"
            style={{
              background: 'rgba(14,35,40,0.65)',
              color: '#E2EFEA',
              borderColor: 'rgba(126,165,162,0.14)',
            }}
          >
            {activeFault.description}
          </div>
        )}

        <div
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs"
          style={{ color: '#7EA5A2' }}
        >
          <span className="inline-flex flex-wrap items-center">
            Ana:{' '}
            <strong className="ml-1" style={{ color: '#D7E8A5' }}>
              {formatShortOperatorName(activeFault.assignedTo) || '-'}
            </strong>
            {renderOpBreakTag(activeFault.assignedTo)}
          </span>
          <span className="inline-flex flex-wrap items-center gap-1">
            <Users className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Yrd:</span>
            {activeFault.helpers.length > 0 ? (
              <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
                {activeFault.helpers.map((h) => (
                  <span key={h} className="inline-flex items-center">
                    <strong style={{ color: '#D7E8A5' }}>{formatShortOperatorName(h)}</strong>
                    {renderOpBreakTag(h)}
                  </span>
                ))}
              </span>
            ) : (
              <strong style={{ color: '#D7E8A5' }}>Yok</strong>
            )}
          </span>
        </div>
      </section>

      {/* 2. Dynamic Action Area */}
      {isBreakPaused ? (
        <section
          className="space-y-4 rounded-xl border p-4 text-center"
          style={{
            background: 'rgba(251,191,36,0.08)',
            borderColor: 'rgba(251,191,36,0.45)',
          }}
        >
          <div>
            <div className="text-xl sm:text-2xl font-bold tracking-wide" style={{ color: '#FBBF24' }}>
              DURAKLATILDI
            </div>
            <p className="mt-1 text-xs leading-relaxed" style={{ color: '#D7E8A5', opacity: 0.85 }}>
              Yalnızca sizin çalışma süreniz durduruldu; diğer ekip arkadaşları kesintisiz devam eder.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2.5 text-left text-xs">
            <div
              className="rounded-lg border p-3"
              style={{ background: 'var(--app-surface, #081A1E)', borderColor: 'rgba(251,191,36,0.3)' }}
            >
              <div style={{ color: '#FBBF24' }}>MOLA</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums" style={{ color: '#FDE047' }}>
                {breakClockText}
              </div>
            </div>
            <div
              className="rounded-lg border p-3"
              style={{ background: 'var(--app-surface, #081A1E)', borderColor: 'rgba(126,165,162,0.2)' }}
            >
              <div style={{ color: '#7EA5A2' }}>DURDURULAN</div>
              <div className="mt-0.5 text-lg font-bold tabular-nums" style={{ color: '#BFEAE3' }}>
                {formatTrDuration(priorWorkedMins)}
              </div>
            </div>
          </div>

          <div
            className="flex items-start gap-2 rounded-lg border px-3 py-2 text-left text-[11px]"
            style={{
              background: 'rgba(8,26,30,0.75)',
              borderColor: 'rgba(251,191,36,0.28)',
              color: '#FDE68A',
            }}
          >
            <Lock className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: '#FBBF24' }} aria-hidden="true" />
            <span>Mola süresince başka bir arızaya müdahale edilemez.</span>
          </div>

          <button
            type="button"
            onClick={() => onRequestBreakResume(activeFault)}
            className="flex min-h-[50px] w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-opacity active:opacity-80"
            style={{ background: '#46D678', color: '#061A14' }}
          >
            {isAdmin ? (
              <>
                <Play className="h-4 w-4" aria-hidden="true" />
                <span>Moladan Dön · Devam Et</span>
              </>
            ) : (
              <>
                <QrCode className="h-4 w-4" aria-hidden="true" />
                <span>Mola Bitti · QR ile Devam Et</span>
              </>
            )}
          </button>

          {isHelper && (
            <div className="space-y-2.5 pt-1">
              {canBypassQr || isSecondQrUnlocked ? (
                <div
                  className="space-y-2.5 rounded-xl border p-3 text-left"
                  style={{
                    background: 'rgba(8,26,30,0.75)',
                    borderColor: 'rgba(56,189,248,0.35)',
                  }}
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-bold">
                    <label htmlFor="helper-break-exit-note" style={{ color: '#38BDF8' }}>
                      YAPTIĞINIZ İŞ (EN AZ 10 KARAKTER)
                    </label>
                    <span
                      className="tabular-nums"
                      style={{ color: helperNoteCheck.valid ? '#46D678' : '#FBBF24' }}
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
                    className="w-full rounded-xl border px-3 py-2 text-xs sm:text-sm outline-none disabled:opacity-50"
                    style={{
                      background: 'var(--app-surface, #081A1E)',
                      borderColor: 'rgba(126,165,162,0.28)',
                      color: '#E2EFEA',
                    }}
                  />
                  {!helperNoteCheck.valid && helperNoteCheck.reason && (
                    <p className="text-[11px]" style={{ color: '#FBBF24' }}>
                      {helperNoteCheck.reason}
                    </p>
                  )}
                  <button
                    type="button"
                    disabled={busy || !helperNoteCheck.valid}
                    onClick={() => void handleHelperExit()}
                    className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border px-4 text-xs font-bold disabled:opacity-45"
                    style={{
                      borderColor: 'rgba(56,189,248,0.5)',
                      background: 'rgba(56,189,248,0.14)',
                      color: '#38BDF8',
                    }}
                  >
                    <LogOut className="h-4 w-4" aria-hidden="true" />
                    <span>{busy ? 'Çıkış yapılıyor...' : 'Yardımcılıktan Çık & Kaydet'}</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => onRequestSecondQr(activeFault)}
                  className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border px-4 text-xs font-bold"
                  style={{
                    borderColor: 'rgba(56,189,248,0.5)',
                    background: 'rgba(56,189,248,0.12)',
                    color: '#38BDF8',
                  }}
                >
                  <QrCode className="h-4 w-4" aria-hidden="true" />
                  <span>2. QR Okut · Yardımcılıktan Çık</span>
                </button>
              )}
            </div>
          )}
        </section>
      ) : !isSecondQrUnlocked ? (
        <section
          className="space-y-3 rounded-xl border p-4 text-center"
          style={{
            background: 'rgba(70,214,120,0.06)',
            borderColor: 'rgba(70,214,120,0.38)',
          }}
        >
          <div>
            <div className="text-[11px] font-bold tracking-wide" style={{ color: '#46D678' }}>
              1. QR OKUTULDU
            </div>
            <h3 className="mt-1 text-base font-bold" style={{ color: '#D7E8A5' }}>
              {isHelper
                ? 'Yardımcılıktan Çıkmak İçin 2. QR Okutun'
                : 'İşlem Seçeneklerini Açmak İçin 2. QR Okutun'}
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              type="button"
              onClick={() => onRequestSecondQr(activeFault)}
              className="flex min-h-[60px] items-center justify-center gap-2.5 rounded-xl px-4 py-2.5 text-center text-sm sm:text-base font-extrabold leading-tight transition-opacity active:opacity-80"
              style={{ background: '#FACC15', color: '#061A14' }}
            >
              <QrCode className="h-7 w-7 shrink-0" aria-hidden="true" />
              <span>{isHelper ? '2. QR · Çıkış Yap' : 'Kapatma ve Devir Seçenekleri'}</span>
            </button>
            <button
              type="button"
              onClick={() => setShowBreakPicker(true)}
              className="flex min-h-[60px] items-center justify-center gap-2 rounded-xl border px-4 py-2.5 text-xs sm:text-sm font-bold transition-opacity active:opacity-80"
              style={{
                borderColor: 'rgba(251,191,36,0.55)',
                background: 'rgba(251,191,36,0.12)',
                color: '#FBBF24',
              }}
            >
              <Coffee className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Çay / Yemek Molası</span>
            </button>
          </div>
        </section>
      ) : !isPrimary ? (
        <section
          className="space-y-3 rounded-xl border p-4"
          style={{
            background: 'rgba(14,35,40,0.55)',
            borderColor: 'rgba(56,189,248,0.35)',
          }}
        >
          <div className="flex items-center justify-between gap-2 text-xs font-bold">
            <label htmlFor="helper-exit-work-note" style={{ color: '#38BDF8' }}>
              YAPTIĞINIZ İŞ (EN AZ 10 KARAKTER)
            </label>
            <span
              className="tabular-nums"
              style={{ color: helperNoteCheck.valid ? '#46D678' : '#FBBF24' }}
            >
              {helperNoteCheck.cleaned.length}/120
            </span>
          </div>
          <textarea
            id="helper-exit-work-note"
            rows={2}
            maxLength={120}
            value={helperNote}
            onChange={(e) => setHelperNote(e.target.value)}
            disabled={busy}
            placeholder="Örn: Sensör kablosu yenilendi, söküme yardım edildi..."
            className="w-full rounded-xl border px-3 py-2 text-xs sm:text-sm outline-none disabled:opacity-50"
            style={{
              background: 'var(--app-surface, #081A1E)',
              borderColor: 'rgba(126,165,162,0.28)',
              color: '#E2EFEA',
            }}
          />
          {!helperNoteCheck.valid && helperNoteCheck.reason && (
            <p className="text-[11px]" style={{ color: '#FBBF24' }}>
              {helperNoteCheck.reason}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 text-xs font-bold">
            <button
              type="button"
              disabled={busy || !helperNoteCheck.valid}
              onClick={() => void handleHelperExit()}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl px-2 disabled:opacity-45"
              style={{
                background: helperNoteCheck.valid ? '#38BDF8' : 'rgba(56,189,248,0.25)',
                color: helperNoteCheck.valid ? '#061A1E' : '#7EA5A2',
              }}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>{busy ? 'Kaydediliyor...' : 'Çık & Kaydet'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setShowBreakPicker(true)}
              className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-xl border px-2 disabled:opacity-50"
              style={{
                borderColor: 'rgba(251,191,36,0.5)',
                background: 'rgba(251,191,36,0.1)',
                color: '#FBBF24',
              }}
            >
              <Coffee className="h-4 w-4" aria-hidden="true" />
              <span>Mola Ver</span>
            </button>
          </div>
        </section>
      ) : (
        /* PRIMARY OPERATOR: Compact top pair (1. Arızayı Kapat + Mola) + 2-column grid WITHOUT subtitles */
        <section className="space-y-3">
          <div className="grid grid-cols-2 gap-2.5 text-xs sm:text-sm font-bold">
            <button
              type="button"
              onClick={() => onOpenCloseSheet(activeFault, 'fault')}
              className="flex min-h-[54px] items-center justify-center rounded-xl px-3 py-2 text-center leading-tight transition-opacity active:opacity-80"
              style={{ background: '#46D678', color: '#061A14' }}
            >
              <span className="text-sm sm:text-base font-bold">1. Arızayı Kapat</span>
            </button>
            <button
              type="button"
              onClick={() => setShowBreakPicker(true)}
              className="flex min-h-[54px] items-center justify-center rounded-xl border px-3 py-2 text-center leading-tight transition-opacity active:opacity-80"
              style={{
                borderColor: 'rgba(251,191,36,0.55)',
                background: 'rgba(251,191,36,0.12)',
                color: '#FBBF24',
              }}
            >
              <span className="text-sm sm:text-base font-bold">Çay / Yemek Molası</span>
            </button>
          </div>

          <div className="flex items-center gap-2.5 pt-1 text-xs font-bold tracking-wide">
            <span style={{ color: '#7EA5A2' }}>DİĞER SEÇENEKLER</span>
            <div className="h-px flex-1" style={{ background: 'rgba(126,165,162,0.2)' }} />
          </div>

          <div className="grid grid-cols-2 gap-2">
            {PAUSE_OPTIONS.map((opt) => (
              <button
                key={opt.key}
                type="button"
                onClick={() => {
                  setPendingVariation(opt.key);
                  setVariationNote('');
                }}
                className="flex min-h-[52px] items-center justify-center rounded-xl border px-3 py-2.5 text-center transition-opacity active:opacity-75"
                style={{
                  background: `${opt.color}12`,
                  borderColor: `${opt.color}40`,
                }}
              >
                <span
                  className="text-xs sm:text-sm font-bold leading-snug"
                  style={{ color: opt.color }}
                >
                  {opt.number}. {opt.label}
                </span>
              </button>
            ))}

            <button
              type="button"
              onClick={() => onOpenCloseSheet(activeFault, 'planned')}
              className="flex min-h-[52px] items-center justify-center rounded-xl border px-3 py-2.5 text-center transition-opacity active:opacity-75"
              style={{
                background: 'rgba(251,146,60,0.08)',
                borderColor: 'rgba(251,146,60,0.35)',
              }}
            >
              <span
                className="text-xs sm:text-sm font-bold leading-snug"
                style={{ color: '#FB923C' }}
              >
                7. Planlı Bakım
              </span>
            </button>
          </div>
        </section>
      )}

      {/* 3. Collapsible Previous Logs */}
      {previousLogText && (
        <section
          className="rounded-xl border"
          style={{
            background: 'rgba(14,35,40,0.35)',
            borderColor: 'rgba(126,165,162,0.16)',
          }}
        >
          <button
            type="button"
            aria-expanded={logsOpen}
            onClick={() => setLogsOpen((prev) => !prev)}
            className="flex w-full items-center justify-between px-3.5 py-2.5 text-xs font-bold"
          >
            <span style={{ color: '#7EA5A2' }}>
              ÖNCEKİ MÜDAHALE LOGLARI ({activeFault.interventions.length})
            </span>
            {logsOpen ? (
              <ChevronDown className="h-4 w-4" style={{ color: '#7EA5A2' }} aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" style={{ color: '#7EA5A2' }} aria-hidden="true" />
            )}
          </button>
          {logsOpen && (
            <pre
              className="whitespace-pre-wrap border-t px-3.5 pb-3 pt-2 font-mono text-xs leading-relaxed"
              style={{ borderColor: 'rgba(126,165,162,0.14)', color: '#BFEAE3' }}
            >
              {previousLogText}
            </pre>
          )}
        </section>
      )}

      {/* 4. Back Link */}
      <button
        type="button"
        onClick={onGoToFaults}
        className="min-h-[42px] w-full rounded-xl border text-xs font-bold transition-opacity active:opacity-75"
        style={{
          borderColor: 'rgba(126,165,162,0.22)',
          color: '#7EA5A2',
        }}
      >
        ← Arızalar Listesine Dön
      </button>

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
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border p-5 pb-safe-sheet shadow-2xl sm:rounded-2xl sm:pb-6"
            style={{
              background: 'var(--app-surface-2, #0B2126)',
              borderColor: 'rgba(251,191,36,0.45)',
            }}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/15 sm:hidden" />
            <div className="flex items-center gap-2" style={{ color: '#FBBF24' }}>
              <PauseCircle className="h-5 w-5 shrink-0" aria-hidden="true" />
              <h3 id="break-picker-title" className="text-base sm:text-lg font-bold">
                Molaya Çık · Süremi Duraklat
              </h3>
            </div>
            <p className="mt-1.5 text-xs leading-relaxed" style={{ color: '#7EA5A2' }}>
              Yalnızca sizin çalışma süreniz durdurulur; arızadaki diğer ekip arkadaşları kesintisiz çalışmaya devam eder.
            </p>
            {!canBypassQr && (
              <p className="mt-1.5 text-[11px] font-semibold" style={{ color: '#FBBF24' }}>
                {isSecondQrUnlocked
                  ? 'Dönüşte tekrar başlamak için makine QR kodunu okutacaksınız.'
                  : 'Duraklatmak ve dönüşte tekrar başlamak için makine QR kodunu okutacaksınız.'}
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2.5 text-sm font-bold">
              <button
                type="button"
                onClick={() => handleSelectBreakReason('Çay Molası')}
                className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-xl border px-3 py-3 transition-opacity active:opacity-80"
                style={{
                  borderColor: 'rgba(251,191,36,0.5)',
                  background: 'rgba(251,191,36,0.12)',
                  color: '#FDE047',
                }}
              >
                <Coffee className="h-5 w-5" aria-hidden="true" />
                <span>Çay Molası</span>
              </button>

              <button
                type="button"
                onClick={() => handleSelectBreakReason('Yemek Molası')}
                className="flex min-h-[68px] flex-col items-center justify-center gap-1.5 rounded-xl border px-3 py-3 transition-opacity active:opacity-80"
                style={{
                  borderColor: 'rgba(251,146,60,0.5)',
                  background: 'rgba(251,146,60,0.12)',
                  color: '#FDBA74',
                }}
              >
                <UtensilsCrossed className="h-5 w-5" aria-hidden="true" />
                <span>Yemek Molası</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowBreakPicker(false)}
              className="mt-3 flex min-h-[42px] w-full items-center justify-center rounded-xl border text-xs font-bold"
              style={{
                borderColor: 'rgba(126,165,162,0.28)',
                color: '#7EA5A2',
              }}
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
          onClick={() => {
            if (!busy) setPendingVariation(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-t-3xl border p-5 pb-safe-sheet shadow-2xl sm:rounded-2xl sm:pb-6"
            style={{
              background: 'var(--app-surface-2, #0B2126)',
              borderColor: `${pendingMeta.color}66`,
            }}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-white/15 sm:hidden" />
            <h3 className="text-base sm:text-lg font-bold" style={{ color: pendingMeta.color }}>
              {pendingMeta.number}. {pendingMeta.label}
            </h3>

            {activeFault.helpers.length > 0 && (
              <div
                className="mt-3 flex items-start gap-2 rounded-xl border p-3 text-xs"
                style={{
                  borderColor: 'rgba(34,211,238,0.35)',
                  background: 'rgba(34,211,238,0.1)',
                  color: '#E2EFEA',
                }}
              >
                <Users className="mt-0.5 h-4 w-4 shrink-0" style={{ color: '#22D3EE' }} aria-hidden="true" />
                <div>
                  Aktif yardımcı bakımcıların (
                  <strong>
                    {activeFault.helpers.map(formatShortOperatorName).join(', ')}
                  </strong>
                  ) bu oturumdaki çalışma süreleri performans kayıtlarına işlenecek ve kilitleri açılacaktır.
                </div>
              </div>
            )}

            <div className="mt-4">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="variation-note"
                  className="block text-xs font-bold"
                  style={{ color: isUrgentVariation ? '#FB7185' : '#7EA5A2' }}
                >
                  {isUrgentVariation
                    ? 'Neden acil geçiş yapıyorsunuz? (Zorunlu)'
                    : 'Not / Parça veya Devir Açıklaması (Opsiyonel)'}
                </label>
                {isUrgentVariation && (
                  <span
                    className="font-mono text-[10px] font-bold tabular-nums"
                    style={{ color: urgentNoteCheck.valid ? '#46D678' : '#FB7185' }}
                  >
                    {urgentNoteCheck.cleaned.length}/120
                  </span>
                )}
              </div>
              <textarea
                id="variation-note"
                rows={3}
                maxLength={120}
                value={variationNote}
                onChange={(e) => setVariationNote(e.target.value)}
                placeholder={
                  isUrgentVariation
                    ? 'Örn: SPANZET MAK-8 arızasına acil geçiliyor...'
                    : 'Örn: 24mm conta sipariş edildi veya sonraki vardiyaya bilgi...'
                }
                className="mt-1.5 w-full rounded-xl border p-3 text-xs sm:text-sm outline-none"
                style={{
                  background: 'var(--app-surface, #081A1E)',
                  borderColor: isUrgentVariation
                    ? urgentNoteCheck.valid
                      ? 'rgba(70,214,120,0.5)'
                      : 'rgba(251,113,133,0.55)'
                    : 'rgba(126,165,162,0.28)',
                  color: '#E2EFEA',
                }}
              />
              {isUrgentVariation && !urgentNoteCheck.valid && (
                <p className="mt-1 text-[11px] font-semibold" style={{ color: '#FB7185' }}>
                  {variationNote.trim().length < MIN_HELPER_NOTE_LEN
                    ? `Acil geçiş nedeni en az ${MIN_HELPER_NOTE_LEN} karakter olmalı (${urgentNoteCheck.cleaned.length}/${MIN_HELPER_NOTE_LEN}).`
                    : urgentNoteCheck.reason}
                </p>
              )}
            </div>

            <div className="mt-4 grid grid-cols-2 gap-2.5 text-xs font-bold">
              <button
                type="button"
                disabled={busy}
                onClick={() => setPendingVariation(null)}
                className="flex min-h-[44px] items-center justify-center rounded-xl border"
                style={{
                  borderColor: 'rgba(126,165,162,0.28)',
                  color: '#7EA5A2',
                }}
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={busy || (isUrgentVariation && !urgentNoteCheck.valid)}
                onClick={() => void handleConfirmVariation()}
                className="flex min-h-[44px] items-center justify-center rounded-xl disabled:opacity-50"
                style={{ background: pendingMeta.color, color: '#061A14' }}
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
