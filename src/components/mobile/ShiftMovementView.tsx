import { Home, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { formatTrDuration, formatTrTime } from '../../lib/googleSheets';
import {
  formatShortOperatorName,
  getOperatorBreakInfo,
  isFaultBreakPaused,
  sameOperatorName,
} from '../../lib/maintenanceService';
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

type DayScope = 'today' | 'yesterday';
type ShiftId = 1 | 2 | 3;

interface TimelineSegment {
  id: string;
  startMin: number; // minutes from shift start (0 .. 480+)
  endMin: number;
  label: string;
  jobTypeTag: string;
  actionLabel: string;
  actionColor: string;
  color: string;
  isBreak: boolean;
  isLive?: boolean;
  isOvertime?: boolean;
  workMinutes: number;
  timeRangeText: string;
  shortEndText: string;
  note: string;
  shiftLabel: string;
}

const SHIFT_DEFS: Record<ShiftId, { id: ShiftId; short: string; label: string; startHour: number }> = {
  1: { id: 1, short: '1', label: '1. Vardiya', startHour: 0 },
  2: { id: 2, short: '2', label: '2. Vardiya', startHour: 8 },
  3: { id: 3, short: '3', label: '3. Vardiya', startHour: 16 },
};

// Fixed planned break windows for 2. Vardiya (08:00–16:00)
const PLANNED_BREAK_GUIDES: Partial<
  Record<ShiftId, { startMin: number; endMin: number; label: string }[]>
> = {
  2: [
    { startMin: 120, endMin: 130, label: 'ÇAY' },   // 10:00–10:10
    { startMin: 220, endMin: 250, label: 'YEMEK' }, // 11:40–12:10
    { startMin: 360, endMin: 370, label: 'ÇAY' },   // 14:00–14:10
  ],
};

function getCurrentShiftId(date: Date = new Date()): ShiftId {
  const h = date.getHours();
  if (h >= 0 && h < 8) return 1;
  if (h >= 8 && h < 16) return 2;
  return 3;
}

function isSameCalendarDay(date: Date | null, target: Date): boolean {
  if (!date || Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === target.getFullYear() &&
    date.getMonth() === target.getMonth() &&
    date.getDate() === target.getDate()
  );
}

function getJobTypeColor(jobType: string, isBreak: boolean): string {
  if (isBreak) return '#FFFF00';
  const up = (jobType || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ELEKTR') || up.includes('OTOMASYON') || up.includes('PLC')) return '#FFFF00';
  if (up.includes('MEKAN') || up.includes('HİDROL') || up.includes('HIDROL') || up.includes('PNÖMAT')) {
    return '#4CB8C4';
  }
  if (up.includes('GÜVENL') || up.includes('GUVENL') || up.includes('İSG') || up.includes('ISG')) {
    return '#FB7185';
  }
  if (up.includes('PLANLI')) return '#F59E0B';
  if (up.includes('TEKRAR')) return '#C084FC';
  return '#94A3B8';
}

function getShortJobTag(jobType: string): string {
  const up = (jobType || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ELEKTR') || up.includes('OTOMASYON') || up.includes('PLC')) return 'ELK';
  if (up.includes('MEKAN') || up.includes('HİDROL') || up.includes('HIDROL') || up.includes('PNÖMAT')) {
    return 'MEK';
  }
  if (up.includes('PLANLI')) return 'PLN';
  if (up.includes('GÜVENL') || up.includes('GUVENL') || up.includes('İSG') || up.includes('ISG')) {
    return 'İSG';
  }
  if (up.includes('TEKRAR')) return 'TKR';
  return 'DİĞ';
}

function classifyAction(
  action: string,
  isClosed: boolean,
  isHelper: boolean,
  isBreak: boolean,
  isOvertime: boolean,
): { label: string; color: string } {
  if (isBreak) return { label: 'MOLA', color: '#FFFF00' };
  if (isOvertime && !isClosed) return { label: 'MESAİ', color: '#F59E0B' };
  if (isClosed) return { label: 'KAPATTI', color: '#46D678' };
  const up = (action || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ACİL') || up.includes('ACIL')) return { label: 'ACİL', color: '#FB7185' };
  if (up.includes('DEVRET') || up.includes('DEVR') || up.includes('VARDİYA') || up.includes('VARDIYA')) {
    return { label: 'DEVİR', color: '#A5B4FC' };
  }
  if (up.includes('PARÇA') || up.includes('PARCA')) return { label: 'PARÇA', color: '#FB923C' };
  if (up.includes('SERVİS') || up.includes('SERVIS')) return { label: 'SERVİS', color: '#FB923C' };
  if (isHelper || up.includes('YARDIMCI')) return { label: 'YARDIMCI', color: '#2DD4BF' };
  return { label: 'KAYIT', color: '#4CB8C4' };
}

function extractHelperNote(action: string): string {
  const m = String(action || '').match(/YARDIMCI\s+OLDU\s*:\s*(.+)$/i);
  return m && m[1] ? m[1].trim() : '';
}

const HOUR_TEXT_SHADOW = '0 0 4px #071417, 0 0 8px #071417, 0 1px 2px #071417';

export function ShiftMovementView({
  currentOperator,
  activeFault,
  archivedFaults,
  performanceLogs,
  onOpenActiveFault,
  onRequestBreakResume,
  onGoHome,
}: ShiftMovementViewProps) {
  const isAdmin =
    currentOperator.role === 'admin' || currentOperator.discipline === 'Admin';
  const [dayScope, setDayScope] = useState<DayScope>('today');
  const [shiftId, setShiftId] = useState<ShiftId>(() => getCurrentShiftId());
  const [selectedSegId, setSelectedSegId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState<number>(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowTick(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const shiftDef = SHIFT_DEFS[shiftId];

  const targetDate = useMemo(() => {
    const d = new Date(nowTick);
    d.setHours(0, 0, 0, 0);
    if (dayScope === 'yesterday') d.setDate(d.getDate() - 1);
    return d;
  }, [dayScope, nowTick]);

  const shiftStartMs = useMemo(() => {
    const d = new Date(targetDate);
    d.setHours(shiftDef.startHour, 0, 0, 0);
    return d.getTime();
  }, [targetDate, shiftDef.startHour]);

  const shiftEndMs = shiftStartMs + 8 * 60 * 60 * 1000;

  const archivedByFaultId = useMemo(() => {
    const map = new Map<string, ArchivedFaultRecord>();
    for (const rec of archivedFaults) {
      if (rec.faultId) map.set(rec.faultId, rec);
    }
    return map;
  }, [archivedFaults]);

  const segments = useMemo<TimelineSegment[]>(() => {
    const list: TimelineSegment[] = [];
    const allowOvertimeEndMs = shiftEndMs + 4 * 60 * 60 * 1000;

    for (const log of performanceLogs) {
      if (!sameOperatorName(log.operator, currentOperator.name)) continue;
      if (!log.createdAt || Number.isNaN(log.createdAt.getTime())) continue;

      const isBreak = log.role === 'Mola';
      const isHelper = log.role === 'Yardımcı';
      const upperAction = (log.action || '').trim().toLocaleUpperCase('tr-TR');
      const isClosed = upperAction === 'ARIZAYI KAPATTI';
      const helperNote = extractHelperNote(log.action);
      if (!isBreak && !isClosed && (log.minutes ?? 0) <= 0 && !helperNote) continue;

      const endMs = log.createdAt.getTime();
      const durMins = Math.max(1, Math.round(log.minutes || 0));
      const startMs = endMs - durMins * 60000;

      const isRightShiftTag =
        (log.shift || '').includes(`${shiftId}.`) ||
        (endMs > shiftStartMs && startMs < shiftEndMs);
      if (
        !isSameCalendarDay(log.createdAt, targetDate) &&
        !(startMs >= shiftStartMs && startMs < shiftEndMs)
      ) {
        continue;
      }
      if (!isRightShiftTag) continue;
      if (endMs <= shiftStartMs || startMs >= allowOvertimeEndMs) continue;

      const rawStartMin = (startMs - shiftStartMs) / 60000;
      const rawEndMin = (endMs - shiftStartMs) / 60000;
      if (rawEndMin <= 0 || rawStartMin >= 720) continue;

      const clampedStartMin = Math.max(0, rawStartMin);
      const clampedEndMin = Math.max(clampedStartMin + 4, Math.min(720, rawEndMin));
      const isOvertime = clampedEndMin > 480 || upperAction.includes('MESAİ') || upperAction.includes('MESAI');

      const matchedArch = log.faultId ? archivedByFaultId.get(log.faultId) : undefined;
      const archRow = matchedArch?.row ?? [];
      const workDone =
        isClosed && archRow[14] && archRow[14] !== '-' ? archRow[14].trim() : helperNote;
      const desc = isClosed && archRow[6] && archRow[6] !== '-' ? archRow[6].trim() : '';

      const jobType = isBreak ? 'MOLA' : (log.jobType || 'GENEL ARIZA').trim();
      const breakLabel = upperAction.includes('YEMEK') ? 'YEMEK' : 'ÇAY';
      const actionMeta = classifyAction(upperAction, isClosed, isHelper, isBreak, isOvertime);

      list.push({
        id: `seg-${log.id}`,
        startMin: clampedStartMin,
        endMin: clampedEndMin,
        label: isBreak ? breakLabel : (log.machine || 'Makine').trim(),
        jobTypeTag: isBreak ? 'MOLA' : getShortJobTag(jobType),
        actionLabel: actionMeta.label,
        actionColor: actionMeta.color,
        color: getJobTypeColor(jobType, isBreak),
        isBreak,
        isOvertime,
        workMinutes: isBreak ? 0 : Math.max(0, Math.round(log.minutes || 0)),
        timeRangeText: `${formatTrTime(new Date(startMs))}–${formatTrTime(new Date(endMs))}`,
        shortEndText: formatTrTime(new Date(endMs)),
        note: isBreak
          ? (log.machine || 'Mola')
          : workDone || desc || (isHelper ? 'Yardımcı destek' : upperAction),
        shiftLabel: shiftDef.label,
      });
    }

    if (
      dayScope === 'today' &&
      activeFault &&
      (activeFault.status === 'Müdahalede' || activeFault.status === 'Duraklatıldı')
    ) {
      const refStart = activeFault.activeStartedAt ?? activeFault.startedAt ?? activeFault.createdAt;
      if (refStart && !Number.isNaN(refStart.getTime())) {
        const startMs = refStart.getTime();
        const isCurrentShift = getCurrentShiftId(new Date(nowTick)) === shiftId;
        const overlapsShift = startMs < shiftEndMs && nowTick > shiftStartMs;
        if (isCurrentShift || overlapsShift) {
          const rawStart = (Math.max(startMs, shiftStartMs) - shiftStartMs) / 60000;
          const rawEnd = (Math.min(nowTick, shiftEndMs + 4 * 60 * 60 * 1000) - shiftStartMs) / 60000;
          if (rawEnd > 0 && rawStart < 720) {
            const myBreak = getOperatorBreakInfo(activeFault, currentOperator.name);
            const isBreakNow = Boolean(myBreak) || isFaultBreakPaused(activeFault);
            const isOtNow = rawEnd > 480;
            list.push({
              id: `live-${activeFault.id}`,
              startMin: Math.max(0, rawStart),
              endMin: Math.max(Math.max(0, rawStart) + 8, Math.min(720, rawEnd)),
              label: isBreakNow
                ? (myBreak?.reason?.toLocaleUpperCase('tr-TR').includes('YEMEK') ? 'YEMEK' : 'ÇAY')
                : activeFault.machine,
              jobTypeTag: isBreakNow ? 'MOLA' : getShortJobTag(activeFault.jobType),
              actionLabel: isBreakNow ? 'MOLA' : isOtNow ? 'MESAİ' : 'DEVAM',
              actionColor: isBreakNow ? '#FFFF00' : isOtNow ? '#F59E0B' : '#46D678',
              color: isBreakNow ? '#FFFF00' : getJobTypeColor(activeFault.jobType, false),
              isBreak: isBreakNow,
              isLive: true,
              isOvertime: isOtNow,
              workMinutes: Math.max(0, Math.round((nowTick - startMs) / 60000)),
              timeRangeText: `${formatTrTime(refStart)}–Şimdi`,
              shortEndText: formatTrTime(new Date(nowTick)),
              note: activeFault.description || 'Aktif müdahale devam ediyor',
              shiftLabel: shiftDef.label,
            });
          }
        }
      }
    }

    return list.sort((a, b) => a.startMin - b.startMin);
  }, [
    performanceLogs,
    archivedByFaultId,
    currentOperator.name,
    shiftStartMs,
    shiftEndMs,
    shiftId,
    shiftDef.label,
    targetDate,
    dayScope,
    activeFault,
    nowTick,
  ]);

  const maxEndMin = useMemo(() => {
    const segMax = segments.reduce((m, s) => Math.max(m, s.endMin), 480);
    if (segMax <= 480) return 480;
    return Math.min(720, Math.ceil(segMax / 60) * 60);
  }, [segments]);

  const jobSegments = useMemo(() => segments.filter((s) => !s.isBreak), [segments]);
  const breakSegments = useMemo(() => segments.filter((s) => s.isBreak), [segments]);

  const selectedSeg = useMemo(
    () => (selectedSegId ? segments.find((s) => s.id === selectedSegId) ?? null : null),
    [selectedSegId, segments],
  );

  const topCss = (min: number) => `calc(14px + (100% - 44px) * ${min / maxEndMin})`;
  const heightCss = (mins: number) => `calc((100% - 44px) * ${mins / maxEndMin})`;

  const myBreakInfo = activeFault ? getOperatorBreakInfo(activeFault, currentOperator.name) : null;
  const isMePaused = Boolean(myBreakInfo);
  const isMyPrimary = activeFault ? sameOperatorName(activeFault.assignedTo, currentOperator.name) : false;

  const totalHoursCount = maxEndMin / 60;
  const ticks: number[] = [];
  for (let m = 0; m <= maxEndMin; m += 30) ticks.push(m);

  return (
    <div className="fixed inset-0 z-[45] flex flex-col overflow-hidden bg-[#071417] font-mono pt-safe pb-safe">
      {/* Compact Fullscreen Top Bar: Home Icon ONLY on left, Day/Shift in middle, Op Name on right */}
      <div className="flex shrink-0 items-center justify-between gap-2 border-b border-[#17363C] bg-[#061114] px-2.5 py-2">
        <button
          type="button"
          onClick={onGoHome}
          aria-label="Ana Sayfa (Arızalar)"
          title="Ana Sayfa (Arızalar)"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#17363C] bg-[#071417] text-[#D7E8A5] transition-colors hover:border-[#22D3EE]/50 hover:bg-[#0D2B31]"
        >
          <Home className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-1.5 min-w-0">
          <div className="flex rounded-lg border border-[#17363C] bg-[#071417] p-0.5 text-[10px]">
            {(
              [
                { id: 'today', label: 'Bugün' },
                { id: 'yesterday', label: 'Dün' },
              ] as const
            ).map((d) => (
              <button
                key={d.id}
                type="button"
                onClick={() => {
                  setDayScope(d.id);
                  setSelectedSegId(null);
                }}
                className={`rounded-md px-2 py-1 font-bold transition-colors ${
                  dayScope === d.id
                    ? 'bg-[#0D2B31] text-[#D7E8A5]'
                    : 'text-[#7EA5A2] hover:text-[#D7E8A5]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>

          <div className="flex rounded-lg border border-[#17363C] bg-[#071417] p-0.5 text-[10px]">
            {([1, 2, 3] as ShiftId[]).map((sid) => (
              <button
                key={sid}
                type="button"
                onClick={() => {
                  setShiftId(sid);
                  setSelectedSegId(null);
                }}
                className={`min-w-[24px] rounded-md px-1.5 py-1 font-bold transition-colors ${
                  shiftId === sid
                    ? 'bg-[#0B2A1E] text-[#46D678]'
                    : 'text-[#7EA5A2] hover:text-[#D7E8A5]'
                }`}
              >
                {SHIFT_DEFS[sid].short}
              </button>
            ))}
          </div>
        </div>

        <span className="truncate text-[11px] sm:text-xs font-bold text-[#D7E8A5] text-right">
          {formatShortOperatorName(currentOperator.name)}
        </span>
      </div>

      {/* Slim Pinned Active Job Strip (only when active) */}
      {activeFault && (
        <div
          className={`flex shrink-0 items-center justify-between gap-2 border-b px-3 py-1.5 ${
            isMePaused
              ? 'border-amber-400/40 bg-[#1F1707]'
              : 'border-[#46D678]/35 bg-[#092119]'
          }`}
        >
          <div className="min-w-0 flex items-center gap-2 text-[11px]">
            <span
              className={`h-2 w-2 shrink-0 rounded-full animate-pulse ${
                isMePaused ? 'bg-amber-300' : 'bg-[#46D678]'
              }`}
            />
            <span
              className="truncate font-bold"
              style={{ color: getJobTypeColor(activeFault.jobType, false) }}
            >
              {activeFault.machine}
            </span>
            <span className="shrink-0 text-[10px] font-bold text-[#7EA5A2]">
              ({isMePaused ? 'MOLA' : isMyPrimary ? 'ANA' : 'YRD'})
            </span>
          </div>
          <button
            type="button"
            onClick={() =>
              isMePaused ? onRequestBreakResume(activeFault) : onOpenActiveFault(activeFault)
            }
            className={`shrink-0 rounded-lg px-2.5 py-1 text-[10.5px] font-black ${
              isMePaused ? 'bg-amber-400 text-[#070A0D]' : 'bg-[#46D678] text-[#061A14]'
            }`}
          >
            {isMePaused ? 'Devam Et' : 'İşi Yönet'}
          </button>
        </div>
      )}

      {/* Fullscreen Center-Spine Vertical Timeline */}
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pt-2 pb-6">
        <div
          className="relative mx-auto w-full max-w-lg"
          style={{
            height: totalHoursCount > 8 ? `${Math.round((totalHoursCount / 8) * 100)}%` : '100%',
            minHeight: totalHoursCount > 8 ? '620px' : '500px',
          }}
        >
          {/* Overtime zone shading below shift end */}
          {totalHoursCount > 8 && (
            <div
              className="pointer-events-none absolute left-0 right-0 bottom-7 z-0 border-t border-dashed border-[#F59E0B]/70"
              style={{ top: topCss(480), background: 'rgba(245,158,11,0.05)' }}
            >
              <span className="absolute left-1.5 top-0.5 text-[9px] font-extrabold tracking-wider text-[#F59E0B]">
                MESAİ
              </span>
            </div>
          )}

          {/* Layer 1 (muted background z-10): Planned tea & meal break bars on 2. Vardiya */}
          {(PLANNED_BREAK_GUIDES[shiftId] ?? []).map((pb) => {
            const overlapsRealBreak = breakSegments.some(
              (s) => s.startMin < pb.endMin && s.endMin > pb.startMin,
            );
            if (overlapsRealBreak) return null;
            return (
              <div
                key={`pb-${pb.startMin}`}
                className="pointer-events-none absolute left-0 right-0 z-[8]"
                style={{
                  top: topCss(pb.startMin),
                  height: heightCss(pb.endMin - pb.startMin),
                  minHeight: '10px',
                }}
              >
                <div
                  className="absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-[12px] rounded-full opacity-45"
                  style={{ background: '#FFFF00' }}
                />
                <div className="absolute right-[calc(50%+24px)] top-1/2 -translate-y-1/2 text-[10px] font-extrabold text-[#FFFF00]/90 leading-none">
                  {pb.label}
                </div>
              </div>
            );
          })}

          {/* Layer 1 (background z-10): Real QR break segments */}
          {breakSegments.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setSelectedSegId((prev) => (prev === b.id ? null : b.id))}
              className="absolute left-0 right-0 z-[8]"
              style={{
                top: topCss(b.startMin),
                height: heightCss(b.endMin - b.startMin),
                minHeight: '10px',
              }}
            >
              <div
                className={`absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-[12px] rounded-full opacity-65 ${
                  b.isLive ? 'animate-pulse' : ''
                }`}
                style={{ background: '#FFFF00' }}
              />
              <div className="absolute right-[calc(50%+24px)] top-1/2 -translate-y-1/2 text-[10px] font-extrabold text-[#FFFF00] leading-none">
                {b.label}
              </div>
            </button>
          ))}

          {/* Layer bottom (z-[5]): Alternating RIGHT / LEFT job text with centered red/yellow blocks behind hour spine */}
          {(() => {
            let colorIndex = 0;
            let prevMachineKey = '';
            return jobSegments.map((seg, idx) => {
              const machineKey = seg.label.trim().toLocaleUpperCase('tr-TR');
              if (idx > 0 && machineKey !== prevMachineKey) {
                colorIndex += 1;
              }
              prevMachineKey = machineKey;
              const blockColor = colorIndex % 2 === 0 ? '#FF0000' : '#FFFF00';
              const isRight = idx % 2 === 0;
              const isSelected = selectedSegId === seg.id;
              return (
                <button
                  key={seg.id}
                  type="button"
                  onClick={() => setSelectedSegId((prev) => (prev === seg.id ? null : seg.id))}
                  className="absolute left-0 right-0 z-[5] flex items-center text-left"
                  style={{
                    top: topCss(seg.startMin),
                    height: heightCss(seg.endMin - seg.startMin),
                    minHeight: '28px',
                  }}
                >
                  {/* Centered sharp-corner #FF0000/#FFFF00 block with thin black border directly under spine */}
                  <div
                    className={`pointer-events-none absolute left-1/2 -translate-x-1/2 top-0 bottom-0 w-[18px] rounded-none border border-black ${
                      seg.isLive ? 'animate-pulse' : ''
                    } ${isSelected ? 'opacity-95' : 'opacity-75'}`}
                    style={{ background: blockColor }}
                  />

                  {isRight ? (
                    <div
                      className={`absolute left-[calc(50%+18px)] right-0 min-w-0 rounded-md px-1 py-0.5 leading-tight transition-colors ${
                        isSelected ? 'bg-[#0D2B31]/90' : ''
                      }`}
                    >
                      <div
                        className="truncate text-[12.5px] sm:text-[14px] font-bold"
                        style={{ color: seg.color }}
                      >
                        {seg.label}
                      </div>
                      <div className="flex items-center justify-between gap-1 text-[9.5px] sm:text-[10.5px]">
                        <span className="truncate text-[#7EA5A2]">
                          {isAdmin
                            ? `${seg.jobTypeTag} · ${seg.timeRangeText}`
                            : seg.jobTypeTag}
                        </span>
                        <span
                          className="shrink-0 font-extrabold"
                          style={{ color: seg.actionColor }}
                        >
                          {seg.actionLabel}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div
                      className={`absolute left-0 right-[calc(50%+18px)] min-w-0 rounded-md px-1 py-0.5 text-right leading-tight transition-colors ${
                        isSelected ? 'bg-[#0D2B31]/90' : ''
                      }`}
                    >
                      <div
                        className="truncate text-[12.5px] sm:text-[14px] font-bold"
                        style={{ color: seg.color }}
                      >
                        {seg.label}
                      </div>
                      <div className="flex items-center justify-end gap-1.5 text-[9.5px] sm:text-[10.5px]">
                        <span
                          className="shrink-0 font-extrabold"
                          style={{ color: seg.actionColor }}
                        >
                          {seg.actionLabel}
                        </span>
                        <span className="truncate text-[#7EA5A2]">
                          {isAdmin
                            ? `${seg.jobTypeTag} · ${seg.timeRangeText}`
                            : seg.jobTypeTag}
                        </span>
                      </div>
                    </div>
                  )}
                </button>
              );
            });
          })()}

          {/* Layer TOP (foreground z-30/z-40): Center hour spine + crisp hour labels */}
          <div className="pointer-events-none absolute left-1/2 -translate-x-1/2 top-3.5 bottom-7 z-30 w-[1.5px] bg-[#5EA8A4]/80" />

          {ticks.map((m) => {
            const absHour = (shiftDef.startHour + Math.floor(m / 60)) % 24;
            const isHalf = m % 60 === 30;
            const isOt = m > 480;
            const isBoundary = totalHoursCount > 8 && m === 480;
            const label = isHalf
              ? `${String(absHour).padStart(2, '0')}:30`
              : String(absHour).padStart(2, '0');
            return (
              <div
                key={`t-${m}`}
                className="pointer-events-none absolute left-1/2 -translate-x-1/2 -translate-y-1/2 z-40 flex items-center justify-center"
                style={{ top: topCss(m) }}
              >
                <span
                  className={`px-1 tabular-nums leading-none ${
                    isBoundary
                      ? 'text-[17px] sm:text-[18px] font-extrabold text-[#F59E0B]'
                      : isOt
                        ? isHalf
                          ? 'text-[11px] text-[#F59E0B]/80'
                          : 'text-[15px] sm:text-[16px] font-bold text-[#F59E0B]'
                        : isHalf
                          ? 'text-[11.5px] sm:text-[12px] font-semibold text-[#9AC2BF]'
                          : 'text-[16px] sm:text-[17px] font-extrabold text-[#D7E8A5]'
                  }`}
                  style={{ textShadow: HOUR_TEXT_SHADOW }}
                >
                  {label}
                </span>
              </div>
            );
          })}

          {segments.length === 0 && (
            <div className="pointer-events-none absolute inset-x-6 top-[22%] z-20 rounded-xl border border-dashed border-[#17363C] bg-[#071417]/80 px-3 py-3 text-center text-[11px] text-[#7EA5A2]">
              Bu vardiyada kayıtlı hareketiniz yok.
            </div>
          )}
        </div>
      </div>

      {/* Selected Segment Bottom Detail Bar */}
      {selectedSeg && (
        <div className="shrink-0 border-t border-[#22D3EE]/35 bg-[#0A1B1F] px-3 py-2.5 space-y-1 text-xs">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <div className="truncate text-sm font-bold" style={{ color: selectedSeg.color }}>
                {selectedSeg.label}
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[#7EA5A2]">
                <span className="font-bold" style={{ color: selectedSeg.actionColor }}>
                  {selectedSeg.actionLabel}
                </span>
                <span>· {selectedSeg.shiftLabel}</span>
                {isAdmin && (
                  <span className="text-[#D7E8A5] tabular-nums">
                    · {selectedSeg.timeRangeText} ({formatTrDuration(selectedSeg.workMinutes)})
                  </span>
                )}
                {!isAdmin && selectedSeg.shortEndText && (
                  <span className="tabular-nums">· {selectedSeg.shortEndText}</span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelectedSegId(null)}
              aria-label="Kapat"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[#17363C] text-[#7EA5A2] hover:text-white"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          {selectedSeg.note && (
            <div className="rounded-lg border border-[#17363C] bg-[#061114] px-2.5 py-1.5 text-[11px] text-[#D7E8A5]/90">
              {selectedSeg.note}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
