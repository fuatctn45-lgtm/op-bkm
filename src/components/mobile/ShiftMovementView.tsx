import { Clock, X } from 'lucide-react';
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
  workMinutes: number;
  timeRangeText: string;
  shortEndText: string;
  note: string;
  shiftLabel: string;
}

const SHIFT_DEFS: Record<ShiftId, { id: ShiftId; short: string; label: string; startHour: number }> = {
  1: { id: 1, short: '1. Vrd', label: '1. Vardiya', startHour: 0 },
  2: { id: 2, short: '2. Vrd', label: '2. Vardiya', startHour: 8 },
  3: { id: 3, short: '3. Vrd', label: '3. Vardiya', startHour: 16 },
};

const PLANNED_BREAK_GUIDES: Partial<
  Record<ShiftId, { startMin: number; endMin: number; label: string }[]>
> = {
  2: [
    { startMin: 120, endMin: 135, label: 'Çay Molası' },   // 10:00–10:15
    { startMin: 240, endMin: 270, label: 'Yemek Molası' }, // 12:00–12:30
    { startMin: 360, endMin: 375, label: 'Çay Molası' },   // 14:00–14:15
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

function classifyAction(action: string, isClosed: boolean, isHelper: boolean, isBreak: boolean): { label: string; color: string } {
  if (isBreak) return { label: 'MOLA', color: '#FFFF00' };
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

export function ShiftMovementView({
  currentOperator,
  activeFault,
  archivedFaults,
  performanceLogs,
  onOpenActiveFault,
  onRequestBreakResume,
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
    const allowOvertimeEndMs = shiftEndMs + 4 * 60 * 60 * 1000; // allow up to +4h visual overtime window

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

      // Include log if its time overlaps this shift (or continuous overtime right after shift end)
      const isRightShiftTag =
        (log.shift || '').includes(`${shiftId}.`) ||
        (endMs > shiftStartMs && startMs < shiftEndMs);
      if (!isSameCalendarDay(log.createdAt, targetDate) && !(startMs >= shiftStartMs && startMs < shiftEndMs)) {
        continue;
      }
      if (!isRightShiftTag) continue;
      if (endMs <= shiftStartMs || startMs >= allowOvertimeEndMs) continue;

      // Avoid double-counting logs strictly belonging to another shift day
      const rawStartMin = (startMs - shiftStartMs) / 60000;
      const rawEndMin = (endMs - shiftStartMs) / 60000;
      if (rawEndMin <= 0 || rawStartMin >= 720) continue;

      const clampedStartMin = Math.max(0, rawStartMin);
      const clampedEndMin = Math.max(clampedStartMin + 2, Math.min(720, rawEndMin));

      const matchedArch = log.faultId ? archivedByFaultId.get(log.faultId) : undefined;
      const archRow = matchedArch?.row ?? [];
      const workDone = isClosed && archRow[14] && archRow[14] !== '-' ? archRow[14].trim() : helperNote;
      const desc = isClosed && archRow[6] && archRow[6] !== '-' ? archRow[6].trim() : '';

      const jobType = isBreak ? 'MOLA' : (log.jobType || 'GENEL ARIZA').trim();
      const breakLabel = upperAction.includes('YEMEK') ? 'Yemek Molası' : 'Çay Molası';
      const actionMeta = classifyAction(upperAction, isClosed, isHelper, isBreak);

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
        workMinutes: isBreak ? 0 : Math.max(0, Math.round(log.minutes || 0)),
        timeRangeText: `${formatTrTime(new Date(startMs))}–${formatTrTime(new Date(endMs))}`,
        shortEndText: formatTrTime(new Date(endMs)),
        note: isBreak ? (log.machine || 'Mola') : (workDone || desc || (isHelper ? 'Yardımcı destek' : upperAction)),
        shiftLabel: shiftDef.label,
      });
    }

    // Live active fault segment extending up to now (only on today's matching shift or continuous overtime)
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
            const liveColor = isBreakNow ? '#FFFF00' : getJobTypeColor(activeFault.jobType, false);
            list.push({
              id: `live-${activeFault.id}`,
              startMin: Math.max(0, rawStart),
              endMin: Math.max(Math.max(0, rawStart) + 6, Math.min(720, rawEnd)),
              label: isBreakNow
                ? `${myBreak?.reason || 'Mola'} · ${activeFault.machine}`
                : activeFault.machine,
              jobTypeTag: isBreakNow ? 'MOLA' : getShortJobTag(activeFault.jobType),
              actionLabel: isBreakNow ? 'MOLA' : 'DEVAM',
              actionColor: isBreakNow ? '#FFFF00' : '#46D678',
              color: liveColor,
              isBreak: isBreakNow,
              isLive: true,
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

  const gapConnectors = useMemo(() => {
    const list: { id: string; startMin: number; endMin: number; mins: number }[] = [];
    for (let i = 1; i < segments.length; i++) {
      const prev = segments[i - 1];
      const cur = segments[i];
      const gap = Math.round(cur.startMin - prev.endMin);
      if (gap >= 2) {
        list.push({
          id: `gap-${prev.id}-${cur.id}`,
          startMin: prev.endMin,
          endMin: cur.startMin,
          mins: gap,
        });
      }
    }
    return list;
  }, [segments]);

  const selectedSeg = useMemo(
    () => (selectedSegId ? segments.find((s) => s.id === selectedSegId) ?? null : null),
    [selectedSegId, segments],
  );

  const canvasHeight = maxEndMin > 480 ? Math.round((maxEndMin / 480) * 440) : 440;
  const topCss = (min: number) => `calc(10px + (100% - 20px) * ${min / maxEndMin})`;
  const heightCss = (mins: number) => `calc((100% - 20px) * ${mins / maxEndMin})`;

  const myBreakInfo = activeFault ? getOperatorBreakInfo(activeFault, currentOperator.name) : null;
  const isMePaused = Boolean(myBreakInfo);
  const isMyPrimary = activeFault ? sameOperatorName(activeFault.assignedTo, currentOperator.name) : false;

  const totalHoursCount = maxEndMin / 60;
  const ticks: number[] = [];
  for (let m = 0; m <= maxEndMin; m += 30) ticks.push(m);

  const totalGapMins = gapConnectors.reduce((s, g) => s + g.mins, 0);

  return (
    <div className="mx-auto w-full max-w-lg space-y-3 font-mono">
      {/* Compact Header: Operator Name + Day Toggle + Shift Toggle */}
      <div className="rounded-2xl border border-[#17363C] bg-[#071417] p-3 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <Clock className="h-4 w-4 shrink-0 text-[#46D678]" aria-hidden="true" />
            <div className="min-w-0">
              <div className="truncate text-sm font-extrabold text-[#D7E8A5]">
                {currentOperator.name}
              </div>
              <div className="text-[10.5px] text-[#7EA5A2]">
                Vardiya Hareket · {shiftDef.label}
              </div>
            </div>
          </div>

          <div className="grid shrink-0 grid-cols-2 gap-1 rounded-xl border border-[#17363C] bg-[#061114] p-0.5 text-[11px]">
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
                className={`min-h-[30px] rounded-lg px-2.5 font-bold transition-colors ${
                  dayScope === d.id
                    ? 'bg-[#0D2B31] text-[#D7E8A5]'
                    : 'text-[#7EA5A2] hover:text-[#D7E8A5]'
                }`}
              >
                {d.label}
              </button>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-3 gap-1 text-[11px]">
          {([1, 2, 3] as ShiftId[]).map((sid) => {
            const on = shiftId === sid;
            return (
              <button
                key={sid}
                type="button"
                onClick={() => {
                  setShiftId(sid);
                  setSelectedSegId(null);
                }}
                className={`min-h-[32px] rounded-lg border font-bold transition-colors ${
                  on
                    ? 'border-[#46D678]/55 bg-[#0B2A1E] text-[#46D678]'
                    : 'border-[#17363C] bg-[#061114] text-[#7EA5A2] hover:text-[#D7E8A5]'
                }`}
              >
                {SHIFT_DEFS[sid].short}
              </button>
            );
          })}
        </div>
      </div>

      {/* Compact Pinned Active Job Bar (replaces Aktif İş tab friction seamlessly) */}
      {activeFault && (
        <div
          className={`flex items-center justify-between gap-2 rounded-2xl border px-3 py-2.5 ${
            isMePaused
              ? 'border-amber-400/50 bg-[#1F1707]'
              : 'border-[#46D678]/45 bg-[#092119]'
          }`}
        >
          <div className="min-w-0">
            <div
              className={`flex items-center gap-1.5 text-[10.5px] font-extrabold ${
                isMePaused ? 'text-amber-300' : 'text-[#46D678]'
              }`}
            >
              <span
                className={`h-2 w-2 rounded-full animate-pulse ${
                  isMePaused ? 'bg-amber-300' : 'bg-[#46D678]'
                }`}
              />
              <span>
                {isMePaused
                  ? `MOLADASINIZ · ${myBreakInfo?.reason || 'Mola'}`
                  : `AKTİF İŞİM · ${isMyPrimary ? 'ANA' : 'YRD'}`}
              </span>
            </div>
            <div
              className="truncate text-sm font-bold"
              style={{ color: getJobTypeColor(activeFault.jobType, false) }}
            >
              {activeFault.machine}
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              isMePaused ? onRequestBreakResume(activeFault) : onOpenActiveFault(activeFault)
            }
            className={`shrink-0 rounded-xl px-3 py-2 text-xs font-black transition-opacity active:opacity-80 ${
              isMePaused ? 'bg-amber-400 text-[#070A0D]' : 'bg-[#46D678] text-[#061A14]'
            }`}
          >
            {isMePaused ? 'Devam Et' : 'İşi Yönet'}
          </button>
        </div>
      )}

      {/* Vertical 08-16 Ruler (no :00 on full hours, :30 on half hours) */}
      <div className="rounded-2xl border border-[#17363C] bg-[#071417] p-3">
        <div className="mb-2 flex items-center justify-between text-[10.5px] text-[#7EA5A2]">
          <span>{segments.length} hareket</span>
          <div className="flex items-center gap-2.5">
            {totalGapMins > 0 && (
              <span className="font-bold text-[#7BA4FF]">Ara: {totalGapMins}dk</span>
            )}
            <span className="inline-flex items-center gap-1">
              <span className="inline-block h-2 w-2 rounded-full bg-[#FFFF00]" />
              Mola
            </span>
          </div>
        </div>

        <div className="relative w-full" style={{ height: `${canvasHeight}px` }}>
          {/* Base vertical ruler spine */}
          <div className="absolute left-[48px] top-[10px] bottom-[10px] w-[1.5px] bg-[#2B5860]" />

          {/* Planned tea/meal break yellow guide lines (2. Vardiya: 10:00, 12:00, 14:00) */}
          {(PLANNED_BREAK_GUIDES[shiftId] ?? []).map((pb) => {
            const overlapsRealBreak = segments.some(
              (s) => s.isBreak && s.startMin < pb.endMin && s.endMin > pb.startMin,
            );
            return (
              <div
                key={`pb-${pb.startMin}`}
                className="pointer-events-none absolute left-0 right-0 flex items-center"
                style={{
                  top: topCss(pb.startMin),
                  height: heightCss(pb.endMin - pb.startMin),
                  minHeight: '14px',
                }}
              >
                <div
                  className="absolute left-[46px] top-0 bottom-0 w-[4px] rounded-full"
                  style={{
                    background: '#FFFF00',
                    opacity: overlapsRealBreak ? 0.15 : 0.42,
                  }}
                />
                {!overlapsRealBreak && (
                  <div className="ml-[64px] text-[10px] font-semibold text-[#FFFF00]/65">
                    {pb.label}
                  </div>
                )}
              </div>
            );
          })}

          {/* Overtime zone shading when shift extends past 8h */}
          {totalHoursCount > 8 && (
            <div
              className="pointer-events-none absolute left-[48px] right-0 bottom-[10px] border-t border-dashed border-[#F59E0B]/70"
              style={{ top: topCss(480), background: 'rgba(245,158,11,0.05)' }}
            >
              <span className="absolute right-1.5 top-1 text-[9px] font-extrabold text-[#F59E0B]/85">
                MESAİ
              </span>
            </div>
          )}

          {/* Hour & half-hour ticks (no :00 on full hours) */}
          {ticks.map((m) => {
            const absHour = (shiftDef.startHour + Math.floor(m / 60)) % 24;
            const isHalf = m % 60 === 30;
            const label = isHalf
              ? `${String(absHour).padStart(2, '0')}:30`
              : String(absHour).padStart(2, '0');
            const isBoundary = m === 480 && totalHoursCount > 8;
            return (
              <div
                key={`t-${m}`}
                className="pointer-events-none absolute left-0 flex items-center -translate-y-1/2"
                style={{ top: topCss(m) }}
              >
                <span
                  className={`w-[40px] text-right tabular-nums leading-none ${
                    isBoundary
                      ? 'text-[11px] font-extrabold text-[#F59E0B]'
                      : isHalf
                        ? 'text-[9.5px] font-medium text-[#527A78]'
                        : 'text-[11px] font-bold text-[#D7E8A5]'
                  }`}
                >
                  {label}
                </span>
                <span
                  className={`ml-[8px] ${
                    isBoundary
                      ? 'h-[2px] w-[14px] bg-[#F59E0B]'
                      : isHalf
                        ? 'h-[1px] w-[6px] bg-[#2B5860]'
                        : 'h-[1.5px] w-[12px] bg-[#7EA5A2]'
                  }`}
                />
              </div>
            );
          })}

          {/* #0000FF vertical gap lines & durations between consecutive movements */}
          {gapConnectors.map((g) => {
            const mid = (g.startMin + g.endMin) / 2;
            const gapPx = ((g.endMin - g.startMin) / maxEndMin) * (canvasHeight - 20);
            return (
              <div key={g.id} className="pointer-events-none">
                <div
                  className="absolute left-[48px] w-[2px] -translate-x-[0.25px]"
                  style={{
                    top: topCss(g.startMin),
                    height: heightCss(g.endMin - g.startMin),
                    background: '#0000FF',
                  }}
                />
                {gapPx >= 14 && (
                  <span
                    className="absolute left-[64px] -translate-y-1/2 text-[10px] font-extrabold text-[#7BA4FF] tabular-nums"
                    style={{ top: topCss(mid) }}
                  >
                    {g.mins >= 60
                      ? `${Math.floor(g.mins / 60)}s${g.mins % 60 > 0 ? `${g.mins % 60}d` : ''}`
                      : `${g.mins}dk`}
                  </span>
                )}
              </div>
            );
          })}

          {/* Job & yellow break vertical lines directly on the ruler */}
          {segments.map((seg) => {
            const isSelected = selectedSegId === seg.id;
            const segPx = ((seg.endMin - seg.startMin) / maxEndMin) * (canvasHeight - 20);
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setSelectedSegId((prev) => (prev === seg.id ? null : seg.id))}
                className="group absolute left-0 right-0 flex items-center text-left"
                style={{
                  top: topCss(seg.startMin),
                  height: heightCss(seg.endMin - seg.startMin),
                  minHeight: '16px',
                }}
              >
                <div
                  className={`absolute left-[46px] top-0 bottom-0 w-[5px] rounded-full transition-transform ${
                    seg.isLive ? 'animate-pulse' : ''
                  } ${isSelected ? 'scale-x-125' : ''}`}
                  style={{
                    background: seg.color,
                    boxShadow: `0 0 ${isSelected ? '12px' : '7px'} ${seg.color}66`,
                  }}
                />
                <div
                  className={`ml-[64px] min-w-0 flex-1 flex items-center justify-between gap-2 rounded-lg px-1.5 py-0.5 leading-tight transition-colors ${
                    isSelected ? 'bg-[#0D2B31]' : 'group-hover:bg-[#0B1E23]/70'
                  }`}
                >
                  <div className="min-w-0">
                    <div
                      className="truncate text-[11px] font-bold"
                      style={{ color: seg.color }}
                    >
                      {seg.label}
                    </div>
                    {segPx >= 26 && (
                      <div className="truncate text-[9.5px] text-[#7EA5A2]">
                        {seg.isBreak
                          ? isAdmin
                            ? seg.timeRangeText
                            : 'Mola'
                          : isAdmin
                            ? `${seg.jobTypeTag} · ${seg.timeRangeText} · ${formatTrDuration(seg.workMinutes)}`
                            : seg.jobTypeTag}
                      </div>
                    )}
                  </div>
                  {!seg.isBreak && (
                    <span
                      className="shrink-0 text-[9.5px] font-extrabold"
                      style={{ color: seg.actionColor }}
                    >
                      {seg.actionLabel}
                    </span>
                  )}
                </div>
              </button>
            );
          })}

          {segments.length === 0 && (
            <div className="absolute left-[64px] right-2 top-1/2 -translate-y-1/2 rounded-xl border border-dashed border-[#17363C] px-3 py-4 text-center text-[11px] text-[#7EA5A2]">
              Bu vardiyada kayıtlı hareketiniz bulunmuyor.
            </div>
          )}
        </div>
      </div>

      {/* Selected Segment Detail Drawer */}
      {selectedSeg && (
        <div className="rounded-2xl border border-[#22D3EE]/35 bg-[#0A1B1F] p-3 space-y-1.5 text-xs">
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
            <div className="rounded-lg border border-[#17363C] bg-[#061114] px-2.5 py-2 text-[11px] text-[#D7E8A5]/90">
              {selectedSeg.note}
            </div>
          )}
          <div className="text-[10px] text-[#7EA5A2]">
            {formatShortOperatorName(currentOperator.name)}
          </div>
        </div>
      )}
    </div>
  );
}
