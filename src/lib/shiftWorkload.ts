import { formatTrDate, formatTrDateTime } from './googleSheets';
import { sameOperatorName } from './maintenanceService';
import { buildOperatorShiftGantt, type GanttBarItem } from './operatorBreakdown';
import { resolveOperatorScheduledStatus } from './shiftSchedule';
import type {
  ArchivedFaultRecord,
  FaultRecord,
  MaintenanceOperator,
  OvertimeOperatorEntry,
  PerformanceLogRecord,
  ShiftScheduleConfig,
  ShiftWorkloadConfig,
} from '../types/app';

export type PlantShiftId = 'v1' | 'v2' | 'v3';

export interface PlantShiftInfo {
  id: PlantShiftId;
  key: string; // e.g. '2026-12-19_v2'
  dateStr: string; // DD.MM.YYYY
  label: string; // e.g. '2. Vardiya (08:00 - 16:00)'
  shortLabel: string; // e.g. '2. Vardiya'
  start: Date;
  end: Date;
  minutesRemaining: number;
  secondsRemaining: number;
  isWithinTwoMinWarningWindow: boolean;
}

export const DEFAULT_SHIFT_WORKLOAD_SHEET_NAME = 'bakım op iş yükü';

export const DEFAULT_SHIFT_WORKLOAD_CONFIG: ShiftWorkloadConfig = {
  sheetName: DEFAULT_SHIFT_WORKLOAD_SHEET_NAME,
  lastResetAt: null,
  lastClosedShiftKey: null,
  lastManualExportAt: null,
  lastWarningAt: null,
  lastWarningShiftKey: null,
  lastWarningBy: null,
  autoTwoMinWarning: true,
  overtimeEntries: [],
  manualOvertimeShiftKeys: [],
  manualNormalShiftKeys: [],
};

export const SHIFT_WORKLOAD_HEADERS = [
  'TARİH',
  'VARDİYA',
  'OPERATÖR',
  'BÖLÜM',
  'TOPLAM SÜRE (DK)',
  'KAPATILAN İŞ',
  'KAPATILAN MAKİNELER',
  'DİĞER HAREKETLER',
  'KAYIT TÜRÜ',
  'GÖNDERİM ZAMANI',
  'VARDİYA AKIŞ LOGU',
] as const;

export type OvertimeDetectionSource =
  | 'none'
  | 'active_overtime'
  | 'manual_tag'
  | 'planned_overtime'
  | 'outside_planned_shift'
  | 'auto_multi_shift';

export interface ActiveOperatorJobInfo {
  operator: MaintenanceOperator;
  fault: FaultRecord;
  role: 'Ana Operatör' | 'Yardımcı';
  status: string;
  isOnBreak: boolean;
  breakReason: string | null;
  liveMinutes: number;
  isMarkedOvertime: boolean;
  overtimeEntry: OvertimeOperatorEntry | null;
}

export interface OperatorShiftSummaryRow {
  operator: MaintenanceOperator;
  completedMinutes: number;
  liveMinutes: number;
  totalMinutes: number;
  closedJobsCount: number;
  closedMachines: string[];
  movementLabels: string[];
  activeJob: ActiveOperatorJobInfo | null;
  /** True when the operator has an open job started before or during this past shift and never closed/handed over */
  forgottenOpenMachine: string | null;
  /** True when actively marked as ongoing overtime in overtimeEntries */
  isMarkedOvertime: boolean;
  /** True when this operator's work in this shift should be labeled MESAİ (planned overtime, off-shift, multi-shift, active overtime, or manual Admin tag) */
  isOvertimeForShift: boolean;
  overtimeSource: OvertimeDetectionSource;
  overtimeEntry: OvertimeOperatorEntry | null;
  /** Operator's planned status for this shift according to Admin 2-week Vardiya Planı */
  scheduledStatus: 'planned_shift' | 'planned_overtime' | 'off_shift' | 'unscheduled';
  scheduledLabel: string;
  hasAnyActivity: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function localDateIsoKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getShiftIdForDate(date: Date): PlantShiftId {
  const h = date.getHours();
  if (h < 8) return 'v1';
  if (h < 16) return 'v2';
  return 'v3';
}

export function getShiftMetaById(id: PlantShiftId): {
  label: string;
  shortLabel: string;
  startHour: number;
  endHour: number;
} {
  if (id === 'v1') {
    return {
      label: '1. Vardiya (00:00 - 08:00)',
      shortLabel: '1. Vardiya',
      startHour: 0,
      endHour: 8,
    };
  }
  if (id === 'v2') {
    return {
      label: '2. Vardiya (08:00 - 16:00)',
      shortLabel: '2. Vardiya',
      startHour: 8,
      endHour: 16,
    };
  }
  return {
    label: '3. Vardiya (16:00 - 24:00)',
    shortLabel: '3. Vardiya',
    startHour: 16,
    endHour: 24,
  };
}

export function getPlantShiftWindow(
  dayOffset: 0 | -1,
  shiftId: PlantShiftId,
  now: Date = new Date(),
): PlantShiftInfo {
  const meta = getShiftMetaById(shiftId);
  const start = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + dayOffset,
    meta.startHour,
    0,
    0,
    0,
  );
  const end = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + dayOffset,
    0,
    0,
    0,
    0,
  );
  if (meta.endHour === 24) {
    end.setDate(end.getDate() + 1);
    end.setHours(0, 0, 0, 0);
  } else {
    end.setHours(meta.endHour, 0, 0, 0);
  }

  const msRemaining = Math.max(0, end.getTime() - now.getTime());
  const secondsRemaining = Math.ceil(msRemaining / 1000);
  const minutesRemaining = Math.ceil(msRemaining / 60000);
  const isWithinTwoMinWarningWindow =
    now.getTime() >= start.getTime() && secondsRemaining > 0 && secondsRemaining <= 125;

  return {
    id: shiftId,
    key: `${localDateIsoKey(start)}_${shiftId}`,
    dateStr: formatTrDate(start),
    label: meta.label,
    shortLabel: meta.shortLabel,
    start,
    end,
    minutesRemaining,
    secondsRemaining,
    isWithinTwoMinWarningWindow,
  };
}

export function getPlantShiftInfo(now: Date = new Date()): PlantShiftInfo {
  return getPlantShiftWindow(0, getShiftIdForDate(now), now);
}

export function makeShiftOperatorTagKey(shiftKey: string, operatorId: string): string {
  return `${shiftKey}::${operatorId}`;
}

function isClosureAction(action: string): boolean {
  const up = action.toLocaleUpperCase('tr-TR');
  return (
    up.includes('KAPAT') ||
    up.includes('TAMAMLA') ||
    up.includes('ARIZAYI GİDERDİ') ||
    up.includes('ARIZAYI GIDERDI')
  );
}

function classifyMovementAction(action: string): string {
  const up = action.toLocaleUpperCase('tr-TR');
  if (up.includes('VARDİYA') || up.includes('VARDIYA')) return 'Vardiya Devri';
  if (up.includes('ARIZA DEVRİ') || up.includes('ARIZAYI DEVRETTİ') || up.includes('DEVRETTI'))
    return 'Arıza Devri';
  if (up.includes('PARÇA') || up.includes('PARCA')) return 'Parça Bekliyor';
  if (up.includes('DIŞ SERVİS') || up.includes('DIS SERVIS')) return 'Dış Servis';
  if (up.includes('ACİL') || up.includes('ACIL')) return 'Acil Geçiş';
  if (up.includes('YARDIMCI')) return 'Yardımcı Destek';
  if (up.includes('MOLA')) return 'Mola';
  if (up.includes('PLANLI')) return 'Planlı Bakım';
  return action.trim() || 'Müdahale';
}

function parseIsoMs(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const ms = new Date(raw).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function overlapMinutes(
  segStartMs: number,
  segEndMs: number,
  winStartMs: number,
  winEndMs: number,
): number {
  const start = Math.max(segStartMs, winStartMs);
  const end = Math.min(segEndMs, winEndMs);
  if (end <= start) return 0;
  return Math.max(0, Math.round((end - start) / 60000));
}

function computeLiveFaultMinutes(
  fault: FaultRecord,
  operatorName: string,
  role: 'Ana Operatör' | 'Yardımcı',
  nowMs: number,
  windowStartMs: number,
  windowEndMs: number,
): number {
  // When paused for tea/meal break, pauseFaultForBreak already persisted all pre-break work
  // into fault.interventions (pendingPerformanceLog: true) and cleared activeStartedAt.
  // Break time itself is never work time, so live work minutes must be 0.
  if (fault.status === 'Duraklatıldı') {
    return 0;
  }

  let startMs: number | null = null;
  if (role === 'Ana Operatör') {
    startMs = fault.activeStartedAt?.getTime() ?? fault.startedAt?.getTime() ?? null;
  } else {
    const joinedIso = Object.entries(fault.helperJoinedAt).find(([k]) =>
      sameOperatorName(k, operatorName),
    )?.[1];
    startMs = parseIsoMs(joinedIso) ?? fault.activeStartedAt?.getTime() ?? null;
  }

  if (!startMs) return 0;

  // If a job has been left abandoned open for > 12h before this shift even began,
  // do not inflate the current shift's work minutes with stale forgotten time.
  if (startMs < windowStartMs - 12 * 60 * 60 * 1000) {
    return 0;
  }

  const clampedStart = Math.max(startMs, windowStartMs);
  const clampedEnd = Math.min(nowMs, windowEndMs);
  if (clampedEnd <= clampedStart) return 0;
  return Math.max(1, Math.round((clampedEnd - clampedStart) / 60000));
}

export function buildShiftWorkloadReport(input: {
  operators: MaintenanceOperator[];
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  config: ShiftWorkloadConfig;
  scheduleConfig?: ShiftScheduleConfig | null;
  now?: Date;
  targetShift?: PlantShiftInfo;
}): {
  shift: PlantShiftInfo;
  currentShift: PlantShiftInfo;
  isCurrentShift: boolean;
  isFutureShift: boolean;
  rows: OperatorShiftSummaryRow[];
  activeUnhandledJobs: ActiveOperatorJobInfo[];
  overtimeRows: OperatorShiftSummaryRow[];
  readyToExportRows: OperatorShiftSummaryRow[];
  totalShiftMinutes: number;
  totalClosedJobs: number;
} {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const currentShift = getPlantShiftInfo(now);
  const shift = input.targetShift ?? currentShift;
  const isCurrentShift = shift.key === currentShift.key;
  const isFutureShift = shift.start.getTime() > nowMs;

  const shiftStartMs = shift.start.getTime();
  const shiftEndMs = shift.end.getTime();
  const globalResetMs = parseIsoMs(input.config.lastResetAt);

  // Only apply an intra-shift manual reset when inspecting the live current shift.
  // Past shifts always display their complete [shift.start, shift.end) window for Admin verification.
  const defaultWindowStartMs =
    isCurrentShift &&
    globalResetMs !== null &&
    globalResetMs > shiftStartMs &&
    globalResetMs < shiftEndMs
      ? globalResetMs
      : shiftStartMs;

  const manualOvertimeSet = new Set(input.config.manualOvertimeShiftKeys ?? []);
  const manualNormalSet = new Set(input.config.manualNormalShiftKeys ?? []);

  const overtimeByOpId = new Map<string, OvertimeOperatorEntry>();
  for (const entry of input.config.overtimeEntries) {
    overtimeByOpId.set(entry.operatorId, entry);
  }

  // Locate every operator's currently active (in-progress or on-break) fault
  const activeJobByOpId = new Map<string, ActiveOperatorJobInfo>();
  for (const fault of input.faults) {
    if (fault.status !== 'Müdahalede' && fault.status !== 'Duraklatıldı') continue;

    if (fault.assignedTo) {
      const op = input.operators.find((o) => sameOperatorName(o.name, fault.assignedTo || ''));
      if (op) {
        const ot = overtimeByOpId.get(op.id) ?? null;
        activeJobByOpId.set(op.id, {
          operator: op,
          fault,
          role: 'Ana Operatör',
          status: fault.status,
          isOnBreak: fault.status === 'Duraklatıldı',
          breakReason: fault.breakReason,
          liveMinutes: computeLiveFaultMinutes(
            fault,
            op.name,
            'Ana Operatör',
            nowMs,
            defaultWindowStartMs,
            shiftEndMs,
          ),
          isMarkedOvertime: Boolean(ot),
          overtimeEntry: ot,
        });
      }
    }

    for (const helperName of fault.helpers) {
      const op = input.operators.find((o) => sameOperatorName(o.name, helperName));
      if (op && !activeJobByOpId.has(op.id)) {
        const ot = overtimeByOpId.get(op.id) ?? null;
        activeJobByOpId.set(op.id, {
          operator: op,
          fault,
          role: 'Yardımcı',
          status: fault.status,
          isOnBreak: fault.status === 'Duraklatıldı',
          breakReason: fault.breakReason,
          liveMinutes: computeLiveFaultMinutes(
            fault,
            op.name,
            'Yardımcı',
            nowMs,
            defaultWindowStartMs,
            shiftEndMs,
          ),
          isMarkedOvertime: Boolean(ot),
          overtimeEntry: ot,
        });
      }
    }
  }

  // Lookback window (18h prior to shift.start) to auto-detect multi-shift overtime
  // e.g. Engin worked 2. Vardiya (08:00-16:00) and was called from home at 02:30 (1. Vardiya) or stayed in 3. Vardiya
  const multiShiftLookbackStartMs = shiftStartMs - 18 * 60 * 60 * 1000;

  const rows: OperatorShiftSummaryRow[] = input.operators.map((op) => {
    const overtimeEntry = overtimeByOpId.get(op.id) ?? null;
    const isMarkedOvertime = Boolean(overtimeEntry);

    const opWindowStartMs =
      isCurrentShift && overtimeEntry && parseIsoMs(overtimeEntry.baseResetAt) !== null
        ? Math.min(defaultWindowStartMs, parseIsoMs(overtimeEntry.baseResetAt) as number)
        : defaultWindowStartMs;

    let completedMinutes = 0;
    let closedJobsCount = 0;
    const closedMachineSet = new Set<string>();
    const movementCountMap = new Map<string, number>();
    let workedOtherShiftRecently = false;

    // 1. Completed performance logs inside target shift window (+ multi-shift lookback check)
    for (const log of input.performanceLogs) {
      if (!sameOperatorName(log.operator, op.name)) continue;
      // Exclude Tea/Meal break logs (role === 'Mola') — break duration is NOT work time
      if (log.role === 'Mola') continue;
      const logDate = log.createdAt;
      const logMs = logDate?.getTime() ?? 0;
      if (!logDate || logMs <= 0) continue;

      const rawMins = Math.max(0, Math.round(log.minutes || 0));

      // Multi-shift overtime check: worked a DIFFERENT shift ID within previous 18 hours
      if (logMs >= multiShiftLookbackStartMs && logMs < shiftStartMs) {
        const prevShiftId = getShiftIdForDate(logDate);
        if (prevShiftId !== shift.id && rawMins > 0) {
          workedOtherShiftRecently = true;
        }
      }

      // Compute overlap with target shift window so cross-shift work (e.g. 15:00-16:30)
      // credits prior-shift minutes without losing them, while closure/movement counts stay in the ending shift.
      const segStartMs = logMs - rawMins * 60000;
      const mins = rawMins > 0 ? overlapMinutes(segStartMs, logMs, opWindowStartMs, shiftEndMs) : 0;
      const endedInWindow = logMs >= opWindowStartMs && logMs < shiftEndMs;
      if (!endedInWindow && mins <= 0) continue;

      completedMinutes += mins;

      if (endedInWindow) {
        if (isClosureAction(log.action)) {
          closedJobsCount += 1;
          if (log.machine) closedMachineSet.add(log.machine);
        } else {
          const label = classifyMovementAction(log.action);
          movementCountMap.set(label, (movementCountMap.get(label) ?? 0) + 1);
        }
      }
    }

    // 2. Pending intervention segments held on still-open faults overlapping target shift window
    for (const fault of input.faults) {
      for (const entry of fault.interventions) {
        if (!entry.pendingPerformanceLog) continue;
        if (!sameOperatorName(entry.operator, op.name)) continue;
        const endMs = parseIsoMs(entry.endedAt) ?? parseIsoMs(entry.startedAt) ?? 0;
        if (endMs <= 0) continue;

        const rawMins = Math.max(0, Math.round(entry.minutes || 0));

        if (endMs >= multiShiftLookbackStartMs && endMs < shiftStartMs) {
          const prevShiftId = getShiftIdForDate(new Date(endMs));
          if (prevShiftId !== shift.id && rawMins > 0) {
            workedOtherShiftRecently = true;
          }
        }

        const startMs = parseIsoMs(entry.startedAt) ?? endMs - rawMins * 60000;
        const mins = rawMins > 0 ? overlapMinutes(startMs, endMs, opWindowStartMs, shiftEndMs) : 0;
        const endedInWindow = endMs >= opWindowStartMs && endMs < shiftEndMs;
        if (!endedInWindow && mins <= 0) continue;

        completedMinutes += mins;
        if (endedInWindow) {
          const label = classifyMovementAction(entry.action);
          movementCountMap.set(label, (movementCountMap.get(label) ?? 0) + 1);
        }
      }
    }

    const rawActiveJob = activeJobByOpId.get(op.id) ?? null;
    const activeJob: ActiveOperatorJobInfo | null = rawActiveJob
      ? {
          ...rawActiveJob,
          liveMinutes: computeLiveFaultMinutes(
            rawActiveJob.fault,
            op.name,
            rawActiveJob.role,
            nowMs,
            opWindowStartMs,
            shiftEndMs,
          ),
        }
      : null;

    // Detect if this operator's currently-open job was started during a past shift and left unclosed
    let forgottenOpenMachine: string | null = null;
    if (!isCurrentShift && !isFutureShift && activeJob) {
      const startMs =
        activeJob.fault.activeStartedAt?.getTime() ??
        activeJob.fault.startedAt?.getTime() ??
        0;
      if (startMs >= shiftStartMs && startMs < shiftEndMs) {
        forgottenOpenMachine = activeJob.fault.machine;
      }
    }

    const liveMinutes = isCurrentShift && activeJob ? activeJob.liveMinutes : 0;
    const totalMinutes = completedMinutes + liveMinutes;

    const movementLabels = Array.from(movementCountMap.entries()).map(([label, count]) =>
      count > 1 ? `${label} (${count})` : label,
    );

    const hasAnyActivity =
      completedMinutes > 0 ||
      liveMinutes > 0 ||
      closedJobsCount > 0 ||
      movementLabels.length > 0 ||
      Boolean(forgottenOpenMachine) ||
      (isCurrentShift && (Boolean(activeJob) || isMarkedOvertime));

    const scheduledMatch = resolveOperatorScheduledStatus(
      input.scheduleConfig,
      op.id,
      shift.start,
      shift.id,
    );

    // Resolve overtime classification for this shift
    const tagKey = makeShiftOperatorTagKey(shift.key, op.id);
    let overtimeSource: OvertimeDetectionSource = 'none';
    if (manualNormalSet.has(tagKey)) {
      overtimeSource = 'none';
    } else if (manualOvertimeSet.has(tagKey)) {
      overtimeSource = 'manual_tag';
    } else if (
      overtimeEntry &&
      (isCurrentShift || overtimeEntry.shiftKey === shift.key)
    ) {
      overtimeSource = 'active_overtime';
    } else if (scheduledMatch.status === 'planned_overtime') {
      overtimeSource = 'planned_overtime';
    } else if (hasAnyActivity && scheduledMatch.status === 'off_shift') {
      overtimeSource = 'outside_planned_shift';
    } else if (hasAnyActivity && workedOtherShiftRecently) {
      overtimeSource = 'auto_multi_shift';
    }

    const isOvertimeForShift = overtimeSource !== 'none';

    return {
      operator: op,
      completedMinutes,
      liveMinutes,
      totalMinutes,
      closedJobsCount,
      closedMachines: Array.from(closedMachineSet),
      movementLabels,
      activeJob: isCurrentShift ? activeJob : null,
      forgottenOpenMachine,
      isMarkedOvertime,
      isOvertimeForShift,
      overtimeSource,
      overtimeEntry,
      scheduledStatus: scheduledMatch.status,
      scheduledLabel: scheduledMatch.label,
      hasAnyActivity,
    };
  });

  // Sort: unhandled active / forgotten first, then totalMinutes desc, then planned-on-shift, then name
  rows.sort((a, b) => {
    const aAlert = (a.activeJob && !a.isMarkedOvertime) || a.forgottenOpenMachine ? 1 : 0;
    const bAlert = (b.activeJob && !b.isMarkedOvertime) || b.forgottenOpenMachine ? 1 : 0;
    if (aAlert !== bAlert) return bAlert - aAlert;
    if (b.totalMinutes !== a.totalMinutes) return b.totalMinutes - a.totalMinutes;
    const aPlanned =
      a.scheduledStatus === 'planned_shift' || a.scheduledStatus === 'planned_overtime' ? 1 : 0;
    const bPlanned =
      b.scheduledStatus === 'planned_shift' || b.scheduledStatus === 'planned_overtime' ? 1 : 0;
    if (aPlanned !== bPlanned) return bPlanned - aPlanned;
    return a.operator.name.localeCompare(b.operator.name, 'tr');
  });

  const activeUnhandledJobs = isCurrentShift
    ? rows
        .filter((r) => r.activeJob && !r.isMarkedOvertime)
        .map((r) => r.activeJob as ActiveOperatorJobInfo)
    : Array.from(activeJobByOpId.values()).filter((job) => !job.isMarkedOvertime);

  const overtimeRows = rows.filter((r) => r.isOvertimeForShift);

  // Ready to export: everyone who had activity in this shift (overtime rows get labeled 'Mesai')
  const readyToExportRows = rows.filter((r) => r.hasAnyActivity);

  const totalShiftMinutes = rows.reduce((sum, r) => sum + r.totalMinutes, 0);
  const totalClosedJobs = rows.reduce((sum, r) => sum + r.closedJobsCount, 0);

  return {
    shift,
    currentShift,
    isCurrentShift,
    isFutureShift,
    rows,
    activeUnhandledJobs,
    overtimeRows,
    readyToExportRows,
    totalShiftMinutes,
    totalClosedJobs,
  };
}

export interface ShiftFlowLogContext {
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  archivedFaults?: ArchivedFaultRecord[];
  dayOffset?: 0 | -1;
  helperMinLogMinutes?: number;
  primaryMinLogMinutes?: number;
  now?: Date;
}

function formatFlowHHmm(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

function formatFlowActionLabel(action: string, isHelper: boolean, isLive: boolean): string {
  if (isLive) return 'Müdahalede';
  const up = (action || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ACİL') || up.includes('ACIL')) return 'Acil Geçiş';
  if (
    up.includes('KAPAT') ||
    up.includes('TAMAMLA') ||
    up.includes('ARIZAYI GİDERDİ') ||
    up.includes('ARIZAYI GIDERDI')
  ) {
    return 'Arızayı Kapattı';
  }
  if (up.includes('PARÇA') || up.includes('PARCA')) return 'Parça Bekliyor';
  if (up.includes('DIŞ SERVİS') || up.includes('DIS SERVIS')) return 'Dış Servis';
  if (up.includes('VARDİYA') || up.includes('VARDIYA')) return 'Vardiya Devri';
  if (up.includes('DEVRET') || up.includes('ARIZA DEVR')) return 'Arıza Devri';
  if (up.includes('YEMEK')) return 'Yemek Molası';
  if (up.includes('ÇAY') || up.includes('CAY') || up.includes('MOLA')) return 'Çay Molası';
  if (isHelper || up.includes('YARDIMCI')) return 'Yardım Bitti';
  return 'Müdahalede';
}

function formatGanttBarFlowLine(bar: GanttBarItem): string {
  const startTxt = formatFlowHHmm(bar.clippedStart);
  const endTxt =
    bar.event.isLive && !bar.clippedFromEnd ? 'Devam' : formatFlowHHmm(bar.clippedEnd);
  const mins = Math.max(0, Math.round(bar.clippedMinutes));

  if (bar.event.kind === 'break-tea') {
    return `${startTxt} - ${endTxt} | ÇAY MOLASI (${mins} dk)`;
  }
  if (bar.event.kind === 'break-meal') {
    return `${startTxt} - ${endTxt} | YEMEK MOLASI (${mins} dk)`;
  }

  const machine = (bar.event.machine || 'Makine').trim() || 'Makine';
  const isHelper = bar.event.kind === 'work-helper';
  const actionLabel = formatFlowActionLabel(bar.event.action, isHelper, bar.event.isLive);

  if (isHelper) {
    return `${startTxt} - ${endTxt} | ${machine} (${mins} dk) [Yardımcı] - ${actionLabel}`;
  }
  return `${startTxt} - ${endTxt} | ${machine} (${mins} dk) - ${actionLabel}`;
}

export function buildOperatorShiftFlowLogText(input: {
  operatorName: string;
  shift: PlantShiftInfo;
  includeLiveMinutes: boolean;
  flowContext?: ShiftFlowLogContext;
  exportedAt: Date;
}): string {
  const ctx = input.flowContext;
  if (!ctx) return '-';

  const refNow = ctx.now ?? input.exportedAt;
  const todayMidnightMs = new Date(
    refNow.getFullYear(),
    refNow.getMonth(),
    refNow.getDate(),
  ).getTime();
  const shiftMidnightMs = new Date(
    input.shift.start.getFullYear(),
    input.shift.start.getMonth(),
    input.shift.start.getDate(),
  ).getTime();
  const resolvedDayOffset: 0 | -1 =
    ctx.dayOffset ?? (shiftMidnightMs < todayMidnightMs ? -1 : 0);

  const gantt = buildOperatorShiftGantt({
    operatorName: input.operatorName,
    faults: ctx.faults,
    performanceLogs: ctx.performanceLogs,
    archivedFaults: ctx.archivedFaults ?? [],
    dayOffset: resolvedDayOffset,
    shiftId: input.shift.id,
    helperMinLogMinutes: ctx.helperMinLogMinutes ?? 0,
    primaryMinLogMinutes: ctx.primaryMinLogMinutes ?? 0,
    now: refNow,
  });

  const lines: string[] = [];
  for (const bar of gantt.bars) {
    const isWork = bar.event.kind === 'work-primary' || bar.event.kind === 'work-helper';
    if (!input.includeLiveMinutes && bar.event.isLive && isWork) {
      continue;
    }
    lines.push(formatGanttBarFlowLine(bar));
  }

  return lines.length > 0 ? lines.join('\n') : '-';
}

export function formatShiftWorkloadSheetRows(input: {
  rows: OperatorShiftSummaryRow[];
  shift: PlantShiftInfo;
  recordType: 'Vardiya Sonu' | 'Manuel Ara Kayıt' | 'Admin Doğrulama' | 'Mesai';
  includeLiveMinutes: boolean;
  exportedAt?: Date;
  flowContext?: ShiftFlowLogContext;
  faults?: FaultRecord[];
  performanceLogs?: PerformanceLogRecord[];
  archivedFaults?: ArchivedFaultRecord[];
  dayOffset?: 0 | -1;
  helperMinLogMinutes?: number;
  primaryMinLogMinutes?: number;
  now?: Date;
}): string[][] {
  const exportedAt = input.exportedAt ?? new Date();
  const exportedAtStr = formatTrDateTime(exportedAt);
  const resolvedFlowContext: ShiftFlowLogContext | undefined =
    input.flowContext ??
    (input.faults && input.performanceLogs
      ? {
          faults: input.faults,
          performanceLogs: input.performanceLogs,
          archivedFaults: input.archivedFaults,
          dayOffset: input.dayOffset,
          helperMinLogMinutes: input.helperMinLogMinutes,
          primaryMinLogMinutes: input.primaryMinLogMinutes,
          now: input.now,
        }
      : undefined);

  return input.rows.map((r) => {
    const mins = input.includeLiveMinutes ? r.totalMinutes : r.completedMinutes;
    const closedCell =
      r.closedJobsCount > 0 ? `Kapatılan İş (${r.closedJobsCount})` : '-';
    const closedMachinesCell =
      r.closedMachines.length > 0 ? r.closedMachines.join(', ') : '-';

    const extraMovements = [...r.movementLabels];
    if (input.includeLiveMinutes && r.activeJob) {
      extraMovements.push(`Açık İş: ${r.activeJob.fault.machine} (${r.liveMinutes} dk)`);
    } else if (r.forgottenOpenMachine) {
      extraMovements.push(`Açık Unutuldu: ${r.forgottenOpenMachine}`);
    }
    const movementsCell = extraMovements.length > 0 ? extraMovements.join(', ') : '-';

    let rowType: string = input.recordType;
    if (r.isOvertimeForShift || input.recordType === 'Mesai') {
      rowType = 'Mesai';
    } else if (r.forgottenOpenMachine) {
      rowType = 'Kontrol Gerekli (Açık Unutuldu)';
    }

    const flowLogCell = buildOperatorShiftFlowLogText({
      operatorName: r.operator.name,
      shift: input.shift,
      includeLiveMinutes: input.includeLiveMinutes,
      flowContext: resolvedFlowContext,
      exportedAt,
    });

    return [
      input.shift.dateStr,
      input.shift.label,
      r.operator.name,
      r.operator.discipline,
      String(mins),
      closedCell,
      closedMachinesCell,
      movementsCell,
      rowType,
      exportedAtStr,
      flowLogCell,
    ];
  });
}
