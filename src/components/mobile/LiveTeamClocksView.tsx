import { useEffect, useMemo, useState } from 'react';
import {
  formatShortOperatorName,
  getOperatorBreakInfo,
  resolveHelperJoinedAt,
  sameOperatorName,
} from '../../lib/maintenanceService';
import {
  SHIFT_SLOT_META,
  getOperatorTodayScheduleTag,
  getWeekMondayIso,
} from '../../lib/shiftSchedule';
import type { PlantShiftId } from '../../lib/shiftWorkload';
import type {
  FaultRecord,
  MaintenanceOperator,
  ShiftScheduleConfig,
  ShiftSlotCode,
} from '../../types/app';

interface LiveTeamClocksViewProps {
  operators: MaintenanceOperator[];
  faults: FaultRecord[];
  shiftScheduleConfig?: ShiftScheduleConfig | null;
  onOpenFault?: (fault: FaultRecord) => void;
}

type ShiftGroupKey = ShiftSlotCode | 'unscheduled';
type RowVisualState = 'working' | 'break' | 'idle' | 'scheduled' | 'off';
type StatusFilterKey = 'all' | 'working' | 'break' | 'idle';

interface ShiftGroupMeta {
  id: ShiftGroupKey;
  title: string;
  pillLabel: string;
  hours: string;
  startHm: string;
  current: boolean;
  accent: string;
}

interface OperatorLiveRow {
  operator: MaintenanceOperator;
  displayName: string;
  machine: string;
  roleLabel: string;
  state: RowVisualState;
  shiftGroup: ShiftGroupKey;
  startedAt: Date | null;
  fault: FaultRecord | null;
  isHelper: boolean;
  isOffShiftActive: boolean;
  isPlannedOvertime: boolean;
  isWeekend: boolean;
}

function formatHms(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function formatStartHm(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return '--:--';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function parseIsoDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function getCurrentPlantShiftId(date: Date): PlantShiftId {
  const h = date.getHours();
  if (h < 8) return 'v1';
  if (h < 16) return 'v2';
  return 'v3';
}

function buildShiftOrder(nowDate: Date, isWeekend: boolean): ShiftGroupMeta[] {
  const h = nowDate.getHours();
  const isV1Now = !isWeekend && h < 8;
  const isV2Now = !isWeekend && h >= 8 && h < 16;
  const isG0818Now = !isWeekend && h >= 8 && h < 18;
  const isV3Now = !isWeekend && h >= 16;

  const base: Record<ShiftGroupKey, ShiftGroupMeta> = {
    v1: {
      id: 'v1',
      title: '1. VARDİYA',
      pillLabel: '1. Vrd (00-08)',
      hours: SHIFT_SLOT_META.v1.hours,
      startHm: '00:00',
      current: isV1Now,
      accent: '#A78BFA',
    },
    v2: {
      id: 'v2',
      title: '2. VARDİYA',
      pillLabel: '2. Vrd (08-16)',
      hours: SHIFT_SLOT_META.v2.hours,
      startHm: '08:00',
      current: isV2Now,
      accent: '#46D678',
    },
    g0818: {
      id: 'g0818',
      title: 'GÜNDÜZ MESAİ',
      pillLabel: '08-18',
      hours: SHIFT_SLOT_META.g0818.hours,
      startHm: '08:00',
      current: isG0818Now,
      accent: '#38BDF8',
    },
    v3: {
      id: 'v3',
      title: '3. VARDİYA',
      pillLabel: '3. Vrd (16-24)',
      hours: SHIFT_SLOT_META.v3.hours,
      startHm: '16:00',
      current: isV3Now,
      accent: '#FBBF24',
    },
    off: {
      id: 'off',
      title: isWeekend ? 'HAFTA SONU / PLAN DIŞI' : 'İZİNLİ / PLAN DIŞI',
      pillLabel: isWeekend ? 'Hafta Sonu' : 'İzinli',
      hours: '—',
      startHm: '—',
      current: false,
      accent: '#7EA5A2',
    },
    unscheduled: {
      id: 'unscheduled',
      title: 'PLANSIZ',
      pillLabel: 'Plansız',
      hours: '—',
      startHm: '—',
      current: false,
      accent: '#7EA5A2',
    },
  };

  // Put currently active shift(s) first so shop-floor team sees active shift on top
  const sequence: ShiftGroupKey[] =
    h < 8
      ? ['v1', 'v2', 'g0818', 'v3', 'off', 'unscheduled']
      : h < 16
        ? ['v2', 'g0818', 'v3', 'v1', 'off', 'unscheduled']
        : h < 18
          ? ['v3', 'g0818', 'v1', 'v2', 'off', 'unscheduled']
          : ['v3', 'v1', 'v2', 'g0818', 'off', 'unscheduled'];

  return sequence.map((key) => base[key]);
}

function StatusGlyph({
  state,
  isHelper,
  elapsedSec,
}: {
  state: RowVisualState;
  isHelper: boolean;
  elapsedSec: number;
}) {
  if (state === 'working') {
    const isLong = elapsedSec >= 45 * 60;
    const fill = isLong ? '#FB7185' : isHelper ? '#38BDF8' : '#FACC15';
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="5.5" fill={fill} />
        <g stroke={fill} strokeWidth="2" strokeLinecap="round">
          <line x1="12" y1="2.2" x2="12" y2="4.2" />
          <line x1="12" y1="19.8" x2="12" y2="21.8" />
          <line x1="2.2" y1="12" x2="4.2" y2="12" />
          <line x1="19.8" y1="12" x2="21.8" y2="12" />
          <line x1="5.1" y1="5.1" x2="6.5" y2="6.5" />
          <line x1="17.5" y1="17.5" x2="18.9" y2="18.9" />
          <line x1="18.9" y1="5.1" x2="17.5" y2="6.5" />
          <line x1="6.5" y1="17.5" x2="5.1" y2="18.9" />
        </g>
      </svg>
    );
  }
  if (state === 'break') {
    return (
      <svg width="22" height="22" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" fill="#2E1A47" />
        <path d="M14.5 5.2a7 7 0 0 1 0 13.6 7 7 0 1 0 0-13.6z" fill="#FDE047" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" className="shrink-0" aria-hidden="true">
      <circle
        cx="12"
        cy="12"
        r="6"
        fill="none"
        stroke={state === 'idle' ? '#46D678' : '#52706E'}
        strokeWidth="2.2"
      />
    </svg>
  );
}

export function LiveTeamClocksView({
  operators,
  faults,
  shiftScheduleConfig,
  onOpenFault,
}: LiveTeamClocksViewProps) {
  const [shiftFilter, setShiftFilter] = useState<'all' | ShiftGroupKey>('all');
  const [statusFilter, setStatusFilter] = useState<StatusFilterKey>('all');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const nowDate = useMemo(() => new Date(nowMs), [nowMs]);
  const dayKey = `${nowDate.getFullYear()}-${nowDate.getMonth()}-${nowDate.getDate()}-${nowDate.getHours()}`;
  const isWeekend = nowDate.getDay() === 0 || nowDate.getDay() === 6;

  const { hasSchedule, shiftOrder } = useMemo(() => {
    const weekStartIso = getWeekMondayIso(nowDate, 0);
    const weekPlan = shiftScheduleConfig?.weeks?.[weekStartIso];
    const hasPlan = Boolean(
      weekPlan &&
        (Object.keys(weekPlan.assignments || {}).length > 0 ||
          (weekPlan.overtime || []).length > 0),
    );
    return {
      hasSchedule: hasPlan,
      shiftOrder: buildShiftOrder(nowDate, isWeekend),
    };
    // Recompute schedule buckets when the hour/day or config changes (not every second tick)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shiftScheduleConfig, dayKey, isWeekend]);

  const rows = useMemo<OperatorLiveRow[]>(() => {
    const activeFaults = faults.filter(
      (f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı',
    );
    const currentShiftId = getCurrentPlantShiftId(nowDate);
    const metaById = new Map(shiftOrder.map((m) => [m.id, m]));

    return operators.map((op) => {
      const tag = hasSchedule
        ? getOperatorTodayScheduleTag(shiftScheduleConfig, op.id, nowDate, currentShiftId)
        : null;
      const shiftGroup: ShiftGroupKey = hasSchedule
        ? (tag?.plannedShift ?? 'unscheduled')
        : 'unscheduled';
      const shiftMeta = metaById.get(shiftGroup);

      // 1. Primary operator on an active fault
      const primaryFault = activeFaults.find((f) =>
        sameOperatorName(f.assignedTo, op.name),
      );
      if (primaryFault) {
        const brk = getOperatorBreakInfo(primaryFault, op.name);
        const isOffShiftActive = hasSchedule && Boolean(tag && !tag.isOnDutyNow);
        const isPlannedOvertime = hasSchedule && Boolean(tag?.isOvertimeNow);
        if (brk) {
          return {
            operator: op,
            displayName: formatShortOperatorName(op.name),
            machine: primaryFault.machine,
            roleLabel: 'MOLA',
            state: 'break',
            shiftGroup,
            startedAt: parseIsoDate(brk.startedAt) ?? primaryFault.breakPausedAt,
            fault: primaryFault,
            isHelper: false,
            isOffShiftActive,
            isPlannedOvertime,
            isWeekend,
          };
        }
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: primaryFault.machine,
          roleLabel: 'ANA',
          state: 'working',
          shiftGroup,
          startedAt: primaryFault.activeStartedAt ?? primaryFault.startedAt,
          fault: primaryFault,
          isHelper: false,
          isOffShiftActive,
          isPlannedOvertime,
          isWeekend,
        };
      }

      // 2. Helper operator on an active fault
      const helperFault = activeFaults.find((f) =>
        f.helpers.some((h) => sameOperatorName(h, op.name)),
      );
      if (helperFault) {
        const brk = getOperatorBreakInfo(helperFault, op.name);
        const isOffShiftActive = hasSchedule && Boolean(tag && !tag.isOnDutyNow);
        const isPlannedOvertime = hasSchedule && Boolean(tag?.isOvertimeNow);
        if (brk) {
          return {
            operator: op,
            displayName: formatShortOperatorName(op.name),
            machine: helperFault.machine,
            roleLabel: 'MOLA',
            state: 'break',
            shiftGroup,
            startedAt: parseIsoDate(brk.startedAt) ?? helperFault.breakPausedAt,
            fault: helperFault,
            isHelper: true,
            isOffShiftActive,
            isPlannedOvertime,
            isWeekend,
          };
        }
        const joinedAt =
          resolveHelperJoinedAt(helperFault.helperJoinedAt, op.name) ??
          helperFault.activeStartedAt ??
          helperFault.startedAt;
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: helperFault.machine,
          roleLabel: 'YRD',
          state: 'working',
          shiftGroup,
          startedAt: joinedAt,
          fault: helperFault,
          isHelper: true,
          isOffShiftActive,
          isPlannedOvertime,
          isWeekend,
        };
      }

      // 3. Fallback: operator document lock without matching active fault in list.
      // Ignore stale cached fault locks when live faults list is already loaded and that fault was closed/deleted.
      const isGhostCachedFaultLock =
        faults.length > 0 &&
        op.activeJobKind !== 'planned' &&
        Boolean(op.activeFaultId);
      if (op.activeFaultMachine && !isGhostCachedFaultLock) {
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: op.activeFaultMachine,
          roleLabel: op.activeRole === 'helper' ? 'YRD' : 'ANA',
          state: 'working',
          shiftGroup,
          startedAt: null,
          fault: null,
          isHelper: op.activeRole === 'helper',
          isOffShiftActive: hasSchedule && Boolean(tag && !tag.isOnDutyNow),
          isPlannedOvertime: hasSchedule && Boolean(tag?.isOvertimeNow),
          isWeekend,
        };
      }

      // 4. Not currently working: distinguish on-duty idle, scheduled other shift, and off
      if (hasSchedule && shiftGroup === 'off') {
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: isWeekend ? 'Hafta Sonu' : 'İzinli',
          roleLabel: isWeekend ? 'TATİL' : 'İZİN',
          state: 'off',
          shiftGroup,
          startedAt: null,
          fault: null,
          isHelper: false,
          isOffShiftActive: false,
          isPlannedOvertime: false,
          isWeekend,
        };
      }

      if (hasSchedule && tag && !tag.isOnDutyNow && shiftMeta && shiftMeta.startHm !== '—') {
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: `Başlangıç ${shiftMeta.startHm}`,
          roleLabel: shiftGroup === 'v1' ? 'GECE' : 'SIRADA',
          state: 'scheduled',
          shiftGroup,
          startedAt: null,
          fault: null,
          isHelper: false,
          isOffShiftActive: false,
          isPlannedOvertime: false,
          isWeekend,
        };
      }

      return {
        operator: op,
        displayName: formatShortOperatorName(op.name),
        machine: 'Boşta · Hazır',
        roleLabel: 'BOŞTA',
        state: 'idle',
        shiftGroup,
        startedAt: null,
        fault: null,
        isHelper: false,
        isOffShiftActive: false,
        isPlannedOvertime: Boolean(tag?.isOvertimeNow),
        isWeekend,
      };
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operators, faults, shiftScheduleConfig, hasSchedule, shiftOrder, dayKey, isWeekend]);

  const counts = useMemo(() => {
    let working = 0;
    let onBreak = 0;
    let idle = 0;
    const byShift = new Map<ShiftGroupKey, number>();
    for (const r of rows) {
      if (r.state === 'working') working += 1;
      else if (r.state === 'break') onBreak += 1;
      else if (r.state === 'idle') idle += 1;
      byShift.set(r.shiftGroup, (byShift.get(r.shiftGroup) ?? 0) + 1);
    }
    return { working, onBreak, idle, byShift };
  }, [rows]);

  const sortRows = (list: OperatorLiveRow[]) => {
    const rank = (s: RowVisualState) =>
      s === 'working' ? 0 : s === 'break' ? 1 : s === 'idle' ? 2 : s === 'scheduled' ? 3 : 4;
    return [...list].sort((a, b) => {
      if (rank(a.state) !== rank(b.state)) return rank(a.state) - rank(b.state);
      const aLive = a.state === 'working' || a.state === 'break';
      const bLive = b.state === 'working' || b.state === 'break';
      if (aLive && bLive) {
        const secA = a.startedAt ? Math.max(0, (nowMs - a.startedAt.getTime()) / 1000) : 0;
        const secB = b.startedAt ? Math.max(0, (nowMs - b.startedAt.getTime()) / 1000) : 0;
        if (secA !== secB) return sortDir === 'desc' ? secB - secA : secA - secB;
      }
      return a.operator.name.localeCompare(b.operator.name, 'tr');
    });
  };

  const effectiveShiftFilter: 'all' | ShiftGroupKey =
    shiftFilter === 'all' || (counts.byShift.get(shiftFilter) ?? 0) > 0
      ? shiftFilter
      : 'all';

  const visibleShiftGroups = useMemo(() => {
    if (!hasSchedule) return [];
    return shiftOrder
      .filter((s) => (counts.byShift.get(s.id) ?? 0) > 0)
      .filter((s) => effectiveShiftFilter === 'all' || s.id === effectiveShiftFilter)
      .map((shift) => ({
        shift,
        rows: sortRows(rows.filter((r) => r.shiftGroup === shift.id)),
      }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSchedule, shiftOrder, counts.byShift, effectiveShiftFilter, rows, sortDir, nowMs]);

  const flatRows = useMemo(() => {
    if (hasSchedule) return [];
    return sortRows(
      rows.filter((r) => {
        if (statusFilter === 'all') return true;
        return r.state === statusFilter;
      }),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasSchedule, rows, statusFilter, sortDir, nowMs]);

  const nowClockStr = `${String(nowDate.getHours()).padStart(2, '0')}:${String(
    nowDate.getMinutes(),
  ).padStart(2, '0')}:${String(nowDate.getSeconds()).padStart(2, '0')}`;

  const renderOperatorRow = (row: OperatorLiveRow, shiftMeta?: ShiftGroupMeta) => {
    const isLive = row.state === 'working' || row.state === 'break';
    const isBreak = row.state === 'break';
    const isIdle = row.state === 'idle';
    const isOtherShiftOrOff = row.state === 'off' || row.state === 'scheduled';
    const isPassive = !isLive;
    const rowOpacity = isOtherShiftOrOff ? 0.38 : isIdle ? 0.52 : 1;
    const elapsedSec =
      !isLive || !row.startedAt
        ? 0
        : Math.max(0, Math.floor((nowMs - row.startedAt.getTime()) / 1000));
    const isLong = row.state === 'working' && elapsedSec >= 45 * 60;

    const nameColor = isOtherShiftOrOff ? '#7EA5A2' : isIdle ? '#9BB89A' : '#D7E8A5';
    const timeColor = !isLive
      ? isIdle
        ? '#46D678'
        : '#52706E'
      : isBreak
        ? '#FBBF24'
        : isLong
          ? '#FBCFE8'
          : '#BFEAE3';
    const metaColor = row.isOffShiftActive
      ? '#FB7185'
      : isBreak
        ? '#FBBF24'
        : row.isPlannedOvertime && isLive
          ? '#FBBF24'
          : row.state === 'working' || isIdle
            ? '#46D678'
            : '#52706E';

    const timeText = isLive
      ? row.startedAt
        ? formatHms(elapsedSec)
        : '--:--:--'
      : isIdle
        ? '--:--'
        : row.state === 'off'
          ? '—'
          : shiftMeta?.startHm ?? '—';

    const metaText = row.isOffShiftActive
      ? `${row.startedAt ? `${formatStartHm(row.startedAt)} · ` : ''}MESAİ${isBreak ? ' (MOLA)' : ''}`
      : isBreak
        ? `${row.startedAt ? `${formatStartHm(row.startedAt)} · ` : ''}MOLA`
        : row.state === 'working'
          ? `${row.startedAt ? `${formatStartHm(row.startedAt)} · ` : ''}${
              row.isPlannedOvertime ? `EK MESAİ (${row.roleLabel})` : row.roleLabel
            }`
          : isIdle
            ? row.isPlannedOvertime
              ? 'MESAİ HAZIR'
              : 'HAZIR'
            : row.roleLabel;

    const content = isPassive ? (
      <>
        <div className="flex min-w-0 items-center gap-2">
          <StatusGlyph
            state={row.state}
            isHelper={row.isHelper}
            elapsedSec={elapsedSec}
          />
          <div className="flex min-w-0 items-baseline gap-1.5">
            <span
              className="truncate text-xs font-semibold leading-tight sm:text-sm"
              style={{ color: nameColor }}
            >
              {row.displayName}
            </span>
            <span
              className="truncate text-[10px] leading-snug"
              style={{ color: '#648582' }}
            >
              · {row.machine}
            </span>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 text-right">
          <span
            className="text-[10px] font-bold tabular-nums"
            style={{ color: metaColor }}
          >
            {metaText}
          </span>
          <span
            className="text-[11px] font-semibold tabular-nums"
            style={{ color: timeColor }}
          >
            {timeText}
          </span>
        </div>
      </>
    ) : (
      <>
        <div className="flex min-w-0 items-start gap-3">
          <StatusGlyph
            state={row.state}
            isHelper={row.isHelper}
            elapsedSec={elapsedSec}
          />
          <div className="min-w-0">
            <div
              className="truncate text-lg font-bold leading-tight tracking-tight sm:text-xl"
              style={{ color: nameColor }}
            >
              {row.displayName}
            </div>
            <div
              className="mt-0.5 truncate text-xs leading-snug sm:text-sm"
              style={{ color: '#7EA5A2' }}
            >
              {row.machine}
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <div
            className="text-lg font-bold leading-tight tracking-wide tabular-nums sm:text-xl"
            style={{ color: timeColor }}
          >
            {timeText}
          </div>
          <div
            className="mt-0.5 text-[11px] font-bold tabular-nums sm:text-xs"
            style={{ color: metaColor }}
          >
            {metaText}
          </div>
        </div>
      </>
    );

    if (row.fault && onOpenFault) {
      return (
        <button
          key={row.operator.id}
          type="button"
          onClick={() => onOpenFault(row.fault as FaultRecord)}
          className={`flex w-full items-center justify-between text-left transition-opacity active:opacity-75 ${
            isPassive ? 'gap-2 py-0.5' : 'gap-4 py-1'
          }`}
          style={{ opacity: rowOpacity }}
        >
          {content}
        </button>
      );
    }

    return (
      <div
        key={row.operator.id}
        className={`flex w-full items-center justify-between text-left ${
          isPassive ? 'gap-2 py-0.5' : 'gap-4 py-1'
        }`}
        style={{ opacity: rowOpacity }}
      >
        {content}
      </div>
    );
  };

  return (
    <div
      className="flex flex-1 flex-col gap-5 rounded-2xl px-4 py-5 font-mono sm:px-6 sm:py-6"
      style={{ background: 'var(--app-surface, #081A1E)', color: 'var(--app-text, #D7E8A5)' }}
    >
      {/* Top header + horizontal shift filter pills matching approved mockup */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between gap-2 text-[11px] font-bold sm:text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: '#46D678' }} />
            <span className="truncate" style={{ color: '#BFEAE3' }}>
              {hasSchedule ? 'CANLI EKİP · VARDİYA' : 'CANLI EKİP'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
              className="min-h-[32px] rounded-md border px-2.5 py-1"
              style={{
                borderColor: 'rgba(191,234,227,0.35)',
                color: '#BFEAE3',
              }}
            >
              {sortDir === 'desc' ? 'En Uzun ↓' : 'En Yeni ↑'}
            </button>
            <span className="tabular-nums" style={{ color: '#46D678' }}>
              {nowClockStr}
            </span>
          </div>
        </div>

        {hasSchedule ? (
          <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 text-[11px] font-bold sm:text-xs">
            <button
              type="button"
              onClick={() => setShiftFilter('all')}
              className="min-h-[34px] shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 transition-colors"
              style={{
                borderColor: effectiveShiftFilter === 'all' ? '#46D678' : 'rgba(126,165,162,0.3)',
                color: effectiveShiftFilter === 'all' ? '#46D678' : '#7EA5A2',
                background: effectiveShiftFilter === 'all' ? 'rgba(70,214,120,0.12)' : 'transparent',
              }}
            >
              Tümü ({rows.length})
            </button>
            {shiftOrder
              .filter((s) => (counts.byShift.get(s.id) ?? 0) > 0)
              .map((shift) => {
                const active = effectiveShiftFilter === shift.id;
                const count = counts.byShift.get(shift.id) ?? 0;
                return (
                  <button
                    key={shift.id}
                    type="button"
                    onClick={() => setShiftFilter(shift.id)}
                    className="min-h-[34px] shrink-0 whitespace-nowrap rounded-md border px-2.5 py-1 transition-colors"
                    style={{
                      borderColor: active ? shift.accent : 'rgba(126,165,162,0.3)',
                      color: active ? shift.accent : '#7EA5A2',
                      background: active ? `${shift.accent}1A` : 'transparent',
                    }}
                  >
                    {shift.current ? '● ' : ''}
                    {shift.pillLabel} ({count})
                  </button>
                );
              })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold sm:text-xs">
            {(
              [
                { id: 'all', label: `Tümü (${rows.length})`, color: '#46D678' },
                { id: 'working', label: `Çalışıyor (${counts.working})`, color: '#46D678' },
                { id: 'break', label: `Mola (${counts.onBreak})`, color: '#FB7185' },
                { id: 'idle', label: `Boşta (${counts.idle})`, color: '#7EA5A2' },
              ] as const
            ).map((item) => {
              const active = statusFilter === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setStatusFilter(item.id)}
                  className="min-h-[34px] rounded-md border px-2.5 py-1 transition-colors"
                  style={{
                    borderColor: active ? item.color : 'rgba(126,165,162,0.32)',
                    color: active ? item.color : '#7EA5A2',
                    background: active ? `${item.color}18` : 'transparent',
                  }}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Shift-grouped borderless world-clock rows (or flat fallback when no schedule exists) */}
      {hasSchedule ? (
        visibleShiftGroups.length === 0 ? (
          <div
            className="flex flex-1 items-center justify-center py-12 text-center text-sm"
            style={{ color: '#7EA5A2' }}
          >
            Bu vardiyada operatör bulunmuyor.
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-6">
            {visibleShiftGroups.map(({ shift, rows: shiftRows }) => {
              const activeHere = shiftRows.filter(
                (r) => r.state === 'working' || r.state === 'break',
              ).length;
              const rightTag = activeHere > 0 ? `${activeHere} aktif` : `${shiftRows.length} kişi`;
              return (
                <section
                  key={shift.id}
                  className={activeHere > 0 ? 'space-y-2.5' : 'space-y-1.5'}
                >
                  <div
                    className={`flex items-center gap-2.5 font-bold tracking-wide ${
                      activeHere > 0 ? 'text-xs' : 'text-[10px] opacity-55'
                    }`}
                  >
                    <span className="whitespace-nowrap" style={{ color: shift.accent }}>
                      {shift.current ? '● ' : ''}
                      {shift.title}
                      {shift.hours !== '—' && (
                        <span className="font-normal opacity-75"> · {shift.hours}</span>
                      )}
                    </span>
                    <div
                      className="h-px flex-1"
                      style={{ background: 'rgba(126,165,162,0.22)' }}
                    />
                    <span
                      className="whitespace-nowrap"
                      style={{ color: activeHere > 0 ? shift.accent : '#7EA5A2' }}
                    >
                      {rightTag}
                    </span>
                  </div>

                  <div className={activeHere > 0 ? 'space-y-2' : 'space-y-1'}>
                    {shiftRows.map((row) => renderOperatorRow(row, shift))}
                  </div>
                </section>
              );
            })}
          </div>
        )
      ) : flatRows.length === 0 ? (
        <div
          className="flex flex-1 items-center justify-center py-12 text-center text-sm"
          style={{ color: '#7EA5A2' }}
        >
          Bu filtrede operatör bulunmuyor.
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-4">
          {flatRows.map((row) => renderOperatorRow(row))}
        </div>
      )}

      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px] sm:text-xs"
        style={{ borderColor: 'rgba(126,165,162,0.16)', color: '#7EA5A2' }}
      >
        <span>
          {hasSchedule
            ? 'Vardiya dağılımı Haftalık Vardiya Planından (15 dk önbellekli)'
            : 'Haftalık vardiya planı girildiğinde operatörler vardiyaya göre gruplanır'}
        </span>
        <span style={{ color: '#46D678' }}>
          {counts.working} işte · {counts.onBreak} mola · {counts.idle} boşta
        </span>
      </div>
    </div>
  );
}
