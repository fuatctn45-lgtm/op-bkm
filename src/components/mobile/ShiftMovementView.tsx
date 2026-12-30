import { useMemo } from 'react';
import { formatTrDuration } from '../../lib/googleSheets';
import { sameOperatorName } from '../../lib/maintenanceService';
import type {
  ArchivedFaultRecord,
  FaultRecord,
  MaintenanceOperator,
  PerformanceLogRecord,
} from '../../types/app';

interface ShiftMovementViewProps {
  currentOperator: MaintenanceOperator;
  activeFault: FaultRecord | null;
  archivedFaults: ArchivedFaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  onOpenActiveFault: (fault: FaultRecord) => void;
  onRequestBreakResume: (fault: FaultRecord) => void;
  onGoHome: () => void;
}

const TR_WEEKDAYS = [
  'PAZAR',
  'PAZARTESİ',
  'SALI',
  'ÇARŞAMBA',
  'PERŞEMBE',
  'CUMA',
  'CUMARTESİ',
];

function isSameCalendarDay(date: Date | null, target: Date): boolean {
  if (!date || Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === target.getFullYear() &&
    date.getMonth() === target.getMonth() &&
    date.getDate() === target.getDate()
  );
}

function formatDateDot(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}.${d.getFullYear()}`;
}

function shortDiscTag(discipline: string): { label: string; color: string } | null {
  const up = (discipline || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ELEKTR') || up.includes('OTOMASYON') || up.includes('PLC')) {
    return { label: 'ELK', color: '#FFFF00' };
  }
  if (up.includes('MEKAN') || up.includes('HİDROL') || up.includes('PNÖMAT')) {
    return { label: 'MEK', color: '#4CB8C4' };
  }
  if (up.includes('ADMIN')) {
    return { label: 'ADM', color: '#F59E0B' };
  }
  return null;
}

function GlossySmiley({ pct }: { pct: number }) {
  if (pct >= 75) {
    return (
      <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
        <defs>
          <radialGradient id="pf-gHappy" cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFF59D" />
            <stop offset="45%" stopColor="#FFD43B" />
            <stop offset="85%" stopColor="#F59F00" />
            <stop offset="100%" stopColor="#D97706" />
          </radialGradient>
          <radialGradient id="pf-gGlossH" cx="50%" cy="20%" r="55%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.65" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="pf-gCheek" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#FF6B6B" stopOpacity="0.55" />
            <stop offset="100%" stopColor="#FF6B6B" stopOpacity="0" />
          </radialGradient>
          <clipPath id="pf-mouthClip">
            <path d="M 27 52 Q 48 56 69 52 Q 67 77 48 77 Q 29 77 27 52 Z" />
          </clipPath>
        </defs>
        <ellipse cx="48" cy="88" rx="28" ry="5" fill="#000" opacity="0.35" />
        <circle cx="48" cy="46" r="40" fill="url(#pf-gHappy)" />
        <ellipse cx="40" cy="24" rx="24" ry="13" fill="url(#pf-gGlossH)" />
        <ellipse cx="26" cy="54" rx="10" ry="7" fill="url(#pf-gCheek)" />
        <ellipse cx="70" cy="54" rx="10" ry="7" fill="url(#pf-gCheek)" />
        <ellipse cx="34" cy="38" rx="6.5" ry="7.8" fill="#4A2E05" />
        <ellipse cx="62" cy="38" rx="6.5" ry="7.8" fill="#4A2E05" />
        <circle cx="31.5" cy="35" r="2.6" fill="#FFFFFF" />
        <circle cx="59.5" cy="35" r="2.6" fill="#FFFFFF" />
        <circle cx="36" cy="41" r="1.2" fill="#FFFFFF" opacity="0.7" />
        <circle cx="64" cy="41" r="1.2" fill="#FFFFFF" opacity="0.7" />
        <path d="M 27 52 Q 48 56 69 52 Q 67 77 48 77 Q 29 77 27 52 Z" fill="#5A2A08" />
        <g clipPath="url(#pf-mouthClip)">
          <path d="M 25 51 Q 48 55 71 51 L 71 60 Q 48 63 25 60 Z" fill="#FFFFFF" />
          <ellipse cx="48" cy="76" rx="15" ry="10" fill="#FF6B81" />
        </g>
      </svg>
    );
  }

  if (pct >= 50) {
    return (
      <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
        <defs>
          <radialGradient id="pf-gMid" cx="35%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#FFF3BF" />
            <stop offset="48%" stopColor="#FFC043" />
            <stop offset="88%" stopColor="#E67700" />
            <stop offset="100%" stopColor="#C25900" />
          </radialGradient>
          <radialGradient id="pf-gGlossM" cx="50%" cy="20%" r="55%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </radialGradient>
        </defs>
        <ellipse cx="48" cy="88" rx="28" ry="5" fill="#000" opacity="0.35" />
        <circle cx="48" cy="46" r="40" fill="url(#pf-gMid)" />
        <ellipse cx="40" cy="24" rx="24" ry="13" fill="url(#pf-gGlossM)" />
        <path d="M 26 28 Q 34 25 41 28" fill="none" stroke="#6B3E08" strokeWidth="3" strokeLinecap="round" opacity="0.65" />
        <path d="M 55 28 Q 62 25 70 28" fill="none" stroke="#6B3E08" strokeWidth="3" strokeLinecap="round" opacity="0.65" />
        <ellipse cx="34" cy="39" rx="6" ry="7" fill="#4A2E05" />
        <ellipse cx="62" cy="39" rx="6" ry="7" fill="#4A2E05" />
        <circle cx="31.8" cy="36.2" r="2.3" fill="#FFFFFF" />
        <circle cx="59.8" cy="36.2" r="2.3" fill="#FFFFFF" />
        <path d="M 33 60 Q 48 66 63 60" fill="none" stroke="#5A2A08" strokeWidth="4.5" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg width="96" height="96" viewBox="0 0 96 96" aria-hidden="true">
      <defs>
        <radialGradient id="pf-gSad" cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#FFE066" />
          <stop offset="48%" stopColor="#FFA94D" />
          <stop offset="86%" stopColor="#E8590C" />
          <stop offset="100%" stopColor="#C92A2A" />
        </radialGradient>
        <radialGradient id="pf-gGlossS" cx="50%" cy="20%" r="55%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.58" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="pf-gTear" cx="35%" cy="30%" r="70%">
          <stop offset="0%" stopColor="#E3FAFC" />
          <stop offset="55%" stopColor="#4DABF7" />
          <stop offset="100%" stopColor="#1971C2" />
        </radialGradient>
      </defs>
      <ellipse cx="48" cy="88" rx="28" ry="5" fill="#000" opacity="0.35" />
      <circle cx="48" cy="46" r="40" fill="url(#pf-gSad)" />
      <ellipse cx="40" cy="24" rx="24" ry="13" fill="url(#pf-gGlossS)" />
      <path d="M 24 33 Q 31 29 39 24" fill="none" stroke="#5A2406" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M 72 33 Q 65 29 57 24" fill="none" stroke="#5A2406" strokeWidth="3.4" strokeLinecap="round" />
      <ellipse cx="34" cy="41" rx="6" ry="6.8" fill="#4A2E05" />
      <ellipse cx="62" cy="41" rx="6" ry="6.8" fill="#4A2E05" />
      <circle cx="31.8" cy="38.2" r="2.3" fill="#FFFFFF" />
      <circle cx="59.8" cy="38.2" r="2.3" fill="#FFFFFF" />
      <path d="M 28 47 C 24 53 22 59 27 61 C 32 61 32 54 28 47 Z" fill="url(#pf-gTear)" />
      <path d="M 33 67 Q 48 53 63 67" fill="none" stroke="#5A2406" strokeWidth="4.5" strokeLinecap="round" />
    </svg>
  );
}

export function ShiftMovementView({
  currentOperator,
  performanceLogs,
}: ShiftMovementViewProps) {
  const yesterday = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    d.setDate(d.getDate() - 1);
    return d;
  }, []);

  const stats = useMemo(() => {
    let closedCount = 0;
    let primaryMinutes = 0;
    let helperMinutes = 0;
    let breakMinutes = 0;
    let handoverOrUrgentCount = 0;

    for (const log of performanceLogs) {
      if (!sameOperatorName(log.operator, currentOperator.name)) continue;
      if (!isSameCalendarDay(log.createdAt, yesterday)) continue;

      const mins = Math.max(0, Math.round(log.minutes || 0));
      const upAction = (log.action || '').trim().toLocaleUpperCase('tr-TR');

      if (log.role === 'Mola') {
        breakMinutes += mins;
        continue;
      }

      if (log.role === 'Yardımcı') {
        helperMinutes += mins;
      } else {
        primaryMinutes += mins;
      }

      if (upAction === 'ARIZAYI KAPATTI') {
        closedCount += 1;
      } else if (upAction.includes('DEVRET') || upAction.includes('ACİL') || upAction.includes('ACIL')) {
        handoverOrUrgentCount += 1;
      }
    }

    const totalWorkMinutes = primaryMinutes + helperMinutes;
    const shiftTarget = 480; // 8 hours
    const fillPct = Math.min(100, Math.round((totalWorkMinutes / shiftTarget) * 100));
    const helperSharePct =
      totalWorkMinutes > 0 ? Math.round((helperMinutes / totalWorkMinutes) * 100) : 0;

    const maxBar = Math.max(shiftTarget, totalWorkMinutes + breakMinutes);
    const primaryBarPct = (primaryMinutes / maxBar) * 100;
    const helperBarPct = (helperMinutes / maxBar) * 100;
    const breakBarPct = (breakMinutes / maxBar) * 100;
    const overtimeMinutes = Math.max(0, totalWorkMinutes - shiftTarget);

    return {
      closedCount,
      primaryMinutes,
      helperMinutes,
      breakMinutes,
      handoverOrUrgentCount,
      totalWorkMinutes,
      fillPct,
      helperSharePct,
      primaryBarPct,
      helperBarPct,
      breakBarPct,
      overtimeMinutes,
    };
  }, [performanceLogs, currentOperator.name, yesterday]);

  const weekdayTitle = `${TR_WEEKDAYS[yesterday.getDay()]} PERFORMANS`;
  const discTag = shortDiscTag(currentOperator.discipline);

  const moodMeta =
    stats.fillPct >= 75
      ? {
          color: '#46D678',
          bg: 'rgba(70,214,120,0.09)',
          border: 'rgba(70,214,120,0.45)',
          label: 'Harika Tempo',
        }
      : stats.fillPct >= 50
        ? {
            color: '#F59E0B',
            bg: 'rgba(245,158,11,0.09)',
            border: 'rgba(245,158,11,0.45)',
            label: 'Orta Seviye',
          }
        : {
            color: '#FB7185',
            bg: 'rgba(251,113,133,0.10)',
            border: 'rgba(251,113,133,0.45)',
            label: 'Düşük Doluluk',
          };

  return (
    <div className="mx-auto w-full max-w-md space-y-3 font-mono">
      {/* Header Card (normal flow — top & bottom app menus remain visible) */}
      <div className="overflow-hidden rounded-2xl border border-[#17363C] bg-[#071417] p-3.5 space-y-3">
        <div className="flex items-center justify-between gap-2 border-b border-[#17363C] pb-2.5">
          <div className="min-w-0">
            <h2 className="truncate text-sm sm:text-base font-extrabold tracking-wide text-[#D7E8A5]">
              {weekdayTitle}
            </h2>
            <div className="mt-0.5 truncate text-[10.5px] text-[#7EA5A2] tabular-nums">
              {formatDateDot(yesterday)} · {currentOperator.name}
            </div>
          </div>
          {discTag && (
            <span
              className="shrink-0 rounded px-2 py-0.5 text-[10px] font-bold"
              style={{ color: discTag.color, background: `${discTag.color}22` }}
            >
              {discTag.label}
            </span>
          )}
        </div>

        {/* Dynamic Realistic 3D Smiley Hero */}
        <div
          className="flex items-center justify-center gap-4 rounded-2xl border p-3.5"
          style={{ background: moodMeta.bg, borderColor: moodMeta.border }}
        >
          <div className="shrink-0">
            <GlossySmiley pct={stats.fillPct} />
          </div>
          <div className="text-left">
            <div
              className="text-3xl sm:text-4xl font-black leading-none tabular-nums"
              style={{ color: moodMeta.color }}
            >
              %{stats.fillPct}
            </div>
            <div
              className="mt-1 text-xs font-extrabold uppercase tracking-wider"
              style={{ color: moodMeta.color }}
            >
              {moodMeta.label}
            </div>
            <div className="mt-0.5 text-[10.5px] text-[#7EA5A2]">
              8 sa vardiya doluluğu
            </div>
          </div>
        </div>

        {/* 4 Personal KPI Cards */}
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-2xl border border-[#46D678]/35 bg-[#092119] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#46D678]/85">
              Kapatılan Arıza
            </div>
            <div className="mt-1 text-2xl font-black text-[#46D678] tabular-nums">
              {stats.closedCount}
            </div>
            <div className="mt-0.5 text-[10px] text-[#7EA5A2]">tamamlanan iş</div>
          </div>

          <div className="rounded-2xl border border-[#17363C] bg-[#061114] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#D7E8A5]/80">
              Toplam Çalışma
            </div>
            <div className="mt-1 text-lg sm:text-xl font-black text-[#D7E8A5] tabular-nums">
              {formatTrDuration(stats.totalWorkMinutes)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#7EA5A2]">
              {stats.overtimeMinutes > 0
                ? `+${formatTrDuration(stats.overtimeMinutes)} mesai`
                : 'Ana + Yardımcı'}
            </div>
          </div>

          <div className="rounded-2xl border border-[#FFFF00]/30 bg-[#1B1A07] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#FFFF00]/85">
              Yardımcı Bakım
            </div>
            <div className="mt-1 text-lg sm:text-xl font-black text-[#FFFF00] tabular-nums">
              {formatTrDuration(stats.helperMinutes)}
            </div>
            <div className="mt-0.5 text-[10px] text-[#7EA5A2]">
              {stats.totalWorkMinutes > 0
                ? `çalışmanın %${stats.helperSharePct}'i`
                : 'kayıt yok'}
            </div>
          </div>

          <div className="rounded-2xl border border-[#17363C] bg-[#061114] p-3">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#FBBF24]/90">
              Mola / Devir
            </div>
            <div className="mt-1 flex items-baseline gap-1.5">
              <span className="text-lg font-black text-[#FBBF24] tabular-nums">
                {formatTrDuration(stats.breakMinutes)}
              </span>
              <span className="text-xs text-[#7EA5A2]">/</span>
              <span
                className={`text-lg font-black tabular-nums ${
                  stats.handoverOrUrgentCount > 0 ? 'text-[#FB7185]' : 'text-[#7EA5A2]'
                }`}
              >
                {stats.handoverOrUrgentCount}
              </span>
            </div>
            <div className="mt-0.5 text-[10px] text-[#7EA5A2]">mola · devir/acil</div>
          </div>
        </div>

        {/* Stacked Duration Breakdown Bar */}
        <div className="rounded-2xl border border-[#17363C] bg-[#061114] p-3 space-y-2">
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-bold text-[#D7E8A5]">Süre Dağılımı</span>
            <span className="text-[#7EA5A2] tabular-nums">
              {formatTrDuration(stats.totalWorkMinutes + stats.breakMinutes)} / 8 sa
            </span>
          </div>
          <div className="flex h-3.5 w-full overflow-hidden rounded-full border border-[#17363C] bg-[#040E11]">
            {stats.primaryBarPct > 0 && (
              <div style={{ width: `${stats.primaryBarPct}%`, background: '#46D678' }} />
            )}
            {stats.helperBarPct > 0 && (
              <div style={{ width: `${stats.helperBarPct}%`, background: '#FFFF00' }} />
            )}
            {stats.breakBarPct > 0 && (
              <div style={{ width: `${stats.breakBarPct}%`, background: '#FBBF24' }} />
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] tabular-nums">
            <span className="inline-flex items-center gap-1 text-[#46D678]">
              <i className="h-2 w-2 rounded-sm bg-[#46D678]" />
              Ana: <strong>{formatTrDuration(stats.primaryMinutes)}</strong>
            </span>
            <span className="inline-flex items-center gap-1 text-[#FFFF00]">
              <i className="h-2 w-2 rounded-sm bg-[#FFFF00]" />
              Yrd: <strong>{formatTrDuration(stats.helperMinutes)}</strong>
            </span>
            <span className="inline-flex items-center gap-1 text-[#FBBF24]">
              <i className="h-2 w-2 rounded-sm bg-[#FBBF24]" />
              Mola: <strong>{formatTrDuration(stats.breakMinutes)}</strong>
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
