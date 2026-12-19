import { formatTrDate, formatTrDateTime } from './googleSheets';
import { sameOperatorName } from './maintenanceService';
import type {
  FaultRecord,
  MaintenanceOperator,
  OvertimeOperatorEntry,
  PerformanceLogRecord,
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
] as const;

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
  isMarkedOvertime: boolean;
  overtimeEntry: OvertimeOperatorEntry | null;
  hasAnyActivity: boolean;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function localDateIsoKey(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function getPlantShiftInfo(now: Date = new Date()): PlantShiftInfo {
  const hour = now.getHours();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);

  let id: PlantShiftId;
  let label: string;
  let shortLabel: string;

  if (hour < 8) {
    id = 'v1';
    label = '1. Vardiya (00:00 - 08:00)';
    shortLabel = '1. Vardiya';
    start.setHours(0, 0, 0, 0);
    end.setHours(8, 0, 0, 0);
  } else if (hour < 16) {
    id = 'v2';
    label = '2. Vardiya (08:00 - 16:00)';
    shortLabel = '2. Vardiya';
    start.setHours(8, 0, 0, 0);
    end.setHours(16, 0, 0, 0);
  } else {
    id = 'v3';
    label = '3. Vardiya (16:00 - 24:00)';
    shortLabel = '3. Vardiya';
    start.setHours(16, 0, 0, 0);
    end.setDate(end.getDate() + 1);
    end.setHours(0, 0, 0, 0);
  }

  const msRemaining = Math.max(0, end.getTime() - now.getTime());
  const secondsRemaining = Math.ceil(msRemaining / 1000);
  const minutesRemaining = Math.ceil(msRemaining / 60000);
  const isWithinTwoMinWarningWindow = secondsRemaining > 0 && secondsRemaining <= 125;

  return {
    id,
    key: `${localDateIsoKey(start)}_${id}`,
    dateStr: formatTrDate(start),
    label,
    shortLabel,
    start,
    end,
    minutesRemaining,
    secondsRemaining,
    isWithinTwoMinWarningWindow,
  };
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

function computeLiveFaultMinutes(
  fault: FaultRecord,
  operatorName: string,
  role: 'Ana Operatör' | 'Yardımcı',
  nowMs: number,
): number {
  if (fault.status === 'Duraklatıldı' && fault.breakPausedAt) {
    // Pause duration is excluded; active segment already saved up to breakPausedAt or paused at break start
    const baseStart =
      role === 'Ana Operatör'
        ? fault.activeStartedAt?.getTime() ?? fault.startedAt?.getTime() ?? null
        : parseIsoMs(
            Object.entries(fault.helperJoinedAt).find(([k]) =>
              sameOperatorName(k, operatorName),
            )?.[1],
          );
    if (!baseStart) return 0;
    const endMs = Math.min(nowMs, fault.breakPausedAt.getTime());
    return Math.max(0, Math.round((endMs - baseStart) / 60000));
  }

  if (role === 'Ana Operatör') {
    const startMs = fault.activeStartedAt?.getTime() ?? fault.startedAt?.getTime() ?? null;
    if (!startMs) return 0;
    return Math.max(1, Math.round((nowMs - startMs) / 60000));
  }

  const joinedIso = Object.entries(fault.helperJoinedAt).find(([k]) =>
    sameOperatorName(k, operatorName),
  )?.[1];
  const joinedMs = parseIsoMs(joinedIso) ?? fault.activeStartedAt?.getTime() ?? null;
  if (!joinedMs) return 0;
  return Math.max(1, Math.round((nowMs - joinedMs) / 60000));
}

export function buildShiftWorkloadReport(input: {
  operators: MaintenanceOperator[];
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  config: ShiftWorkloadConfig;
  now?: Date;
}): {
  shift: PlantShiftInfo;
  rows: OperatorShiftSummaryRow[];
  activeUnhandledJobs: ActiveOperatorJobInfo[];
  overtimeRows: OperatorShiftSummaryRow[];
  readyToExportRows: OperatorShiftSummaryRow[];
  totalShiftMinutes: number;
  totalClosedJobs: number;
} {
  const now = input.now ?? new Date();
  const nowMs = now.getTime();
  const shift = getPlantShiftInfo(now);

  const globalResetMs = parseIsoMs(input.config.lastResetAt);
  // Default baseline is the latest of: last official shift-end reset OR start of current shift
  const defaultBaselineMs =
    globalResetMs !== null ? Math.max(globalResetMs, shift.start.getTime()) : shift.start.getTime();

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
          liveMinutes: computeLiveFaultMinutes(fault, op.name, 'Ana Operatör', nowMs),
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
          liveMinutes: computeLiveFaultMinutes(fault, op.name, 'Yardımcı', nowMs),
          isMarkedOvertime: Boolean(ot),
          overtimeEntry: ot,
        });
      }
    }
  }

  const rows: OperatorShiftSummaryRow[] = input.operators.map((op) => {
    const overtimeEntry = overtimeByOpId.get(op.id) ?? null;
    const isMarkedOvertime = Boolean(overtimeEntry);

    // Overtime operators preserve their pre-reset baseline until their overtime report is submitted
    const opBaselineMs =
      overtimeEntry && parseIsoMs(overtimeEntry.baseResetAt) !== null
        ? (parseIsoMs(overtimeEntry.baseResetAt) as number)
        : overtimeEntry && parseIsoMs(overtimeEntry.markedAt) !== null
          ? Math.min(defaultBaselineMs, parseIsoMs(overtimeEntry.markedAt) as number)
          : defaultBaselineMs;

    let completedMinutes = 0;
    let closedJobsCount = 0;
    const closedMachineSet = new Set<string>();
    const movementCountMap = new Map<string, number>();

    // 1. Completed performance logs after operator's baseline
    for (const log of input.performanceLogs) {
      if (!sameOperatorName(log.operator, op.name)) continue;
      const logMs = log.createdAt?.getTime() ?? 0;
      if (logMs <= opBaselineMs) continue;

      const mins = Math.max(0, Math.round(log.minutes || 0));
      completedMinutes += mins;

      if (isClosureAction(log.action)) {
        closedJobsCount += 1;
        if (log.machine) closedMachineSet.add(log.machine);
      } else {
        const label = classifyMovementAction(log.action);
        movementCountMap.set(label, (movementCountMap.get(label) ?? 0) + 1);
      }
    }

    // 2. Pending intervention segments held on still-open faults (e.g. Parça Bekliyor / Vardiya Devri / Acil Geçiş)
    for (const fault of input.faults) {
      for (const entry of fault.interventions) {
        if (!entry.pendingPerformanceLog) continue;
        if (!sameOperatorName(entry.operator, op.name)) continue;
        const endMs = parseIsoMs(entry.endedAt) ?? parseIsoMs(entry.startedAt) ?? 0;
        if (endMs <= opBaselineMs) continue;

        const mins = Math.max(0, Math.round(entry.minutes || 0));
        completedMinutes += mins;
        const label = classifyMovementAction(entry.action);
        movementCountMap.set(label, (movementCountMap.get(label) ?? 0) + 1);
      }
    }

    const activeJob = activeJobByOpId.get(op.id) ?? null;
    const liveMinutes = activeJob ? activeJob.liveMinutes : 0;
    const totalMinutes = completedMinutes + liveMinutes;

    const movementLabels = Array.from(movementCountMap.entries()).map(([label, count]) =>
      count > 1 ? `${label} (${count})` : label,
    );

    const hasAnyActivity =
      completedMinutes > 0 ||
      liveMinutes > 0 ||
      closedJobsCount > 0 ||
      movementLabels.length > 0 ||
      Boolean(activeJob) ||
      isMarkedOvertime;

    return {
      operator: op,
      completedMinutes,
      liveMinutes,
      totalMinutes,
      closedJobsCount,
      closedMachines: Array.from(closedMachineSet),
      movementLabels,
      activeJob,
      isMarkedOvertime,
      overtimeEntry,
      hasAnyActivity,
    };
  });

  // Sort: active/unhandled first, then by totalMinutes desc, then name
  rows.sort((a, b) => {
    const aActive = a.activeJob && !a.isMarkedOvertime ? 1 : 0;
    const bActive = b.activeJob && !b.isMarkedOvertime ? 1 : 0;
    if (aActive !== bActive) return bActive - aActive;
    if (b.totalMinutes !== a.totalMinutes) return b.totalMinutes - a.totalMinutes;
    return a.operator.name.localeCompare(b.operator.name, 'tr');
  });

  const activeUnhandledJobs = rows
    .filter((r) => r.activeJob && !r.isMarkedOvertime)
    .map((r) => r.activeJob as ActiveOperatorJobInfo);

  const overtimeRows = rows.filter((r) => r.isMarkedOvertime);

  // Ready to export for standard shift-end report: all non-overtime operators who had movement/duration
  const readyToExportRows = rows.filter((r) => !r.isMarkedOvertime && r.hasAnyActivity);

  const totalShiftMinutes = rows.reduce((sum, r) => sum + r.totalMinutes, 0);
  const totalClosedJobs = rows.reduce((sum, r) => sum + r.closedJobsCount, 0);

  return {
    shift,
    rows,
    activeUnhandledJobs,
    overtimeRows,
    readyToExportRows,
    totalShiftMinutes,
    totalClosedJobs,
  };
}

export function formatShiftWorkloadSheetRows(input: {
  rows: OperatorShiftSummaryRow[];
  shift: PlantShiftInfo;
  recordType: 'Vardiya Sonu' | 'Manuel Ara Kayıt' | 'Mesai';
  includeLiveMinutes: boolean;
  exportedAt?: Date;
}): string[][] {
  const exportedAt = input.exportedAt ?? new Date();
  const exportedAtStr = formatTrDateTime(exportedAt);

  return input.rows.map((r) => {
    const mins = input.includeLiveMinutes ? r.totalMinutes : r.completedMinutes;
    const closedCell =
      r.closedJobsCount > 0 ? `Kapatılan İş (${r.closedJobsCount})` : '-';
    const closedMachinesCell =
      r.closedMachines.length > 0 ? r.closedMachines.join(', ') : '-';

    const extraMovements = [...r.movementLabels];
    if (input.includeLiveMinutes && r.activeJob) {
      extraMovements.push(`Açık İş: ${r.activeJob.fault.machine} (${r.liveMinutes} dk)`);
    }
    const movementsCell = extraMovements.length > 0 ? extraMovements.join(', ') : '-';

    return [
      input.shift.dateStr,
      input.shift.label,
      r.operator.name,
      r.operator.discipline,
      String(mins),
      closedCell,
      closedMachinesCell,
      movementsCell,
      input.recordType,
      exportedAtStr,
    ];
  });
}
