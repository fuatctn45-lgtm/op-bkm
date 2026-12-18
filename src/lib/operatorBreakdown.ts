import {
  diffMinutes,
  normalizeOperatorName,
  resolveHelperJoinedAt,
  sameOperatorName,
} from './maintenanceService';
import type {
  ArchivedFaultRecord,
  FaultRecord,
  PerformanceLogRecord,
} from '../types/app';

export type ShiftKey = 'v1' | 'v2' | 'v3';
export type BreakdownDayFilter = 'today' | 'yesterday' | 'all';

export interface OperatorTimelineEvent {
  id: string;
  kind: 'work-primary' | 'work-helper' | 'break-tea' | 'break-meal';
  machine: string;
  jobType: string;
  action: string;
  note?: string;
  minutes: number;
  startedAt: Date | null;
  endedAt: Date | null;
  isLive: boolean;
  shift: ShiftKey;
  sortMs: number;
  pausedBy?: string;
}

export interface OperatorBreakSummary {
  teaCount: number;
  teaMinutes: number;
  mealCount: number;
  mealMinutes: number;
  totalBreakCount: number;
  totalBreakMinutes: number;
  activeBreakReason: string | null;
}

export interface OperatorDailyBreakdown {
  operatorName: string;
  events: OperatorTimelineEvent[];
  totalWorkMinutes: number;
  primaryWorkMinutes: number;
  helperWorkMinutes: number;
  liveWorkMinutes: number;
  workSessionCount: number;
  breaks: OperatorBreakSummary;
  shiftWork: Record<ShiftKey, number>;
}

function isSameLocalDay(date: Date | null | undefined, ref: Date): boolean {
  if (!date || Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === ref.getFullYear() &&
    date.getMonth() === ref.getMonth() &&
    date.getDate() === ref.getDate()
  );
}

function resolveShiftFromDate(date: Date): ShiftKey {
  const h = date.getHours();
  if (h < 8) return 'v1';
  if (h < 16) return 'v2';
  return 'v3';
}

function resolveShiftFromWindow(
  startedAt: Date | null,
  endedAt: Date | null,
  fallbackShift?: string,
): ShiftKey {
  if (startedAt && endedAt) {
    const mid = new Date((startedAt.getTime() + endedAt.getTime()) / 2);
    return resolveShiftFromDate(mid);
  }
  const ref = endedAt ?? startedAt;
  if (ref) return resolveShiftFromDate(ref);
  const raw = (fallbackShift || '').toUpperCase();
  if (raw.includes('2.VARD') || raw.includes('08:00')) return 'v2';
  if (raw.includes('3.VARD') || raw.includes('16:00')) return 'v3';
  return 'v1';
}

function parseIsoOrNull(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isMealBreakReason(reason: string): boolean {
  const upper = reason.toLocaleUpperCase('tr-TR');
  return upper.includes('YEMEK');
}

function matchesDayFilter(
  refDate: Date | null,
  dayFilter: BreakdownDayFilter,
  now: Date,
): boolean {
  if (dayFilter === 'all') return true;
  if (!refDate) return false;
  if (dayFilter === 'today') return isSameLocalDay(refDate, now);
  const yesterday = new Date(now);
  yesterday.setDate(yesterday.getDate() - 1);
  return isSameLocalDay(refDate, yesterday);
}

function isBreakAttributedToOperator(
  fault: FaultRecord,
  breakStartMs: number,
  breakEndMs: number | null,
  pausedBy: string,
  operatorName: string,
): boolean {
  if (sameOperatorName(pausedBy, operatorName)) return true;

  // Currently paused on this exact open break
  if (
    breakEndMs === null &&
    fault.status === 'Duraklatıldı' &&
    (sameOperatorName(fault.assignedTo, operatorName) ||
      fault.helpers.some((h) => sameOperatorName(h, operatorName)))
  ) {
    return true;
  }

  // Helper whose intervention segment ended at the exact break start (±20s)
  // or resumed at the exact break end (±20s)
  for (const seg of fault.interventions) {
    if (!sameOperatorName(seg.operator, operatorName)) continue;
    const segEnd = parseIsoOrNull(seg.endedAt);
    if (segEnd && Math.abs(segEnd.getTime() - breakStartMs) <= 20_000) {
      return true;
    }
    if (breakEndMs !== null) {
      const segStart = parseIsoOrNull(seg.startedAt);
      if (segStart && Math.abs(segStart.getTime() - breakEndMs) <= 20_000) {
        return true;
      }
    }
  }
  return false;
}

function buildArchiveNoteIndex(archivedFaults: ArchivedFaultRecord[]) {
  return archivedFaults.map((a) => ({
    machineNorm: (a.machine || '').trim().toLocaleUpperCase('tr-TR'),
    closedMs: a.closedAt?.getTime() ?? 0,
    workDone: (a.row[14] && a.row[14] !== '-' ? a.row[14] : '').trim(),
  }));
}

export function buildOperatorBreakSummaryMap(params: {
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  dayFilter: BreakdownDayFilter;
  shiftFilter: 'all' | ShiftKey;
  now?: Date;
}): Map<string, OperatorBreakSummary> {
  const { faults, performanceLogs, dayFilter, shiftFilter } = params;
  const now = params.now ?? new Date();
  const map = new Map<string, OperatorBreakSummary>();

  const ensure = (opName: string): OperatorBreakSummary => {
    const key = normalizeOperatorName(opName) || opName;
    let s = map.get(key);
    if (!s) {
      s = {
        teaCount: 0,
        teaMinutes: 0,
        mealCount: 0,
        mealMinutes: 0,
        totalBreakCount: 0,
        totalBreakMinutes: 0,
        activeBreakReason: null,
      };
      map.set(key, s);
    }
    return s;
  };

  // Track open-fault break keys so saved 'Mola' logs from the same fault are never double-counted
  const seenBreakKeys: { opKey: string; machineNorm: string; refMs: number; isMeal: boolean }[] = [];

  const recordBreak = (
    opName: string,
    machine: string,
    reason: string,
    startedAt: Date | null,
    endedAt: Date | null,
    minutes: number,
    isLive: boolean,
    fallbackShift?: string,
  ) => {
    const refDate = endedAt ?? startedAt ?? (isLive ? now : null);
    if (!matchesDayFilter(refDate, dayFilter, now)) return;
    const shift = resolveShiftFromWindow(startedAt, endedAt ?? (isLive ? now : null), fallbackShift);
    if (shiftFilter !== 'all' && shift !== shiftFilter) return;

    const opKey = normalizeOperatorName(opName);
    if (!opKey) return;
    const machineNorm = (machine || '').trim().toLocaleUpperCase('tr-TR');
    const isMeal = isMealBreakReason(reason);
    const refMs = (endedAt ?? startedAt ?? now).getTime();

    const duplicate = seenBreakKeys.some(
      (k) =>
        k.opKey === opKey &&
        k.machineNorm === machineNorm &&
        k.isMeal === isMeal &&
        Math.abs(k.refMs - refMs) <= 180_000,
    );
    if (duplicate) return;
    seenBreakKeys.push({ opKey, machineNorm, refMs, isMeal });

    const summary = ensure(opName);
    const safeMins = Math.max(0, Math.round(minutes));
    summary.totalBreakCount += 1;
    summary.totalBreakMinutes += safeMins;
    if (isMeal) {
      summary.mealCount += 1;
      summary.mealMinutes += safeMins;
    } else {
      summary.teaCount += 1;
      summary.teaMinutes += safeMins;
    }
    if (isLive) {
      summary.activeBreakReason = isMeal ? 'Yemek Molası' : 'Çay Molası';
    }
  };

  // 1. Open faults breakLogs (exact timestamps for primary + helpers)
  for (const fault of faults) {
    if (!fault.breakLogs || fault.breakLogs.length === 0) continue;

    // Candidate operators involved in this fault
    const opNames = new Map<string, string>();
    const addCandidate = (n: string | null | undefined) => {
      const k = normalizeOperatorName(n);
      if (k && n && !opNames.has(k)) opNames.set(k, n);
    };
    addCandidate(fault.assignedTo);
    for (const h of fault.helpers) addCandidate(h);
    for (const seg of fault.interventions) addCandidate(seg.operator);
    for (const b of fault.breakLogs) addCandidate(b.pausedBy);

    for (const b of fault.breakLogs) {
      const bStart = parseIsoOrNull(b.startedAt);
      if (!bStart) continue;
      const bEnd = parseIsoOrNull(b.resumedAt);
      const isLive = !bEnd && fault.status === 'Duraklatıldı';
      const mins =
        bEnd
          ? typeof b.minutes === 'number' && b.minutes > 0
            ? b.minutes
            : diffMinutes(bStart, bEnd)
          : isLive
            ? diffMinutes(bStart, now)
            : typeof b.minutes === 'number'
              ? b.minutes
              : 0;

      for (const opName of opNames.values()) {
        if (
          isBreakAttributedToOperator(
            fault,
            bStart.getTime(),
            bEnd ? bEnd.getTime() : null,
            b.pausedBy,
            opName,
          )
        ) {
          recordBreak(opName, fault.machine, b.reason, bStart, bEnd, mins, isLive, fault.shift);
        }
      }
    }
  }

  // 2. Persisted break logs in performansLoglari (role === 'Mola') — covers already-closed faults!
  for (const log of performanceLogs) {
    if (log.role !== 'Mola') continue;
    const endDate = log.createdAt;
    const startDate =
      endDate && log.minutes > 0
        ? new Date(endDate.getTime() - log.minutes * 60_000)
        : endDate;
    recordBreak(
      log.operator,
      log.machine,
      log.action || 'Mola',
      startDate,
      endDate,
      log.minutes,
      false,
      log.shift,
    );
  }

  return map;
}

export function buildOperatorDailyBreakdown(params: {
  operatorName: string;
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  archivedFaults: ArchivedFaultRecord[];
  dayFilter: BreakdownDayFilter;
  shiftFilter: 'all' | ShiftKey;
  helperMinLogMinutes: number;
  primaryMinLogMinutes: number;
  now?: Date;
}): OperatorDailyBreakdown {
  const {
    operatorName,
    faults,
    performanceLogs,
    archivedFaults,
    dayFilter,
    shiftFilter,
    helperMinLogMinutes,
    primaryMinLogMinutes,
  } = params;
  const now = params.now ?? new Date();
  const events: OperatorTimelineEvent[] = [];
  const archiveNotes = buildArchiveNoteIndex(archivedFaults);

  // Track exact open-fault work segments & break windows so we never double-count against performansLoglari
  const openWorkSignatures: { machineNorm: string; role: string; endMs: number }[] = [];
  const openBreakSignatures: { machineNorm: string; isMeal: boolean; refMs: number }[] = [];

  // 1. Detailed timed work segments + breaks + live sessions from OPEN faults
  for (const fault of faults) {
    if (fault.status === 'Kapandı') continue;
    const machineNorm = (fault.machine || '').trim().toLocaleUpperCase('tr-TR');

    // 1a. Completed intervention segments on open faults (exact start -> end clock times!)
    fault.interventions.forEach((seg, idx) => {
      if (!sameOperatorName(seg.operator, operatorName)) return;
      const startedAt = parseIsoOrNull(seg.startedAt);
      const endedAt = parseIsoOrNull(seg.endedAt);
      const mins =
        startedAt && endedAt
          ? Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60_000))
          : Math.max(0, Math.round(seg.minutes || 0));

      const minReq = seg.role === 'Yardımcı' ? helperMinLogMinutes : primaryMinLogMinutes;
      if (mins <= 0 || (minReq > 0 && mins < minReq)) return;

      const refDate = endedAt ?? startedAt ?? fault.startedAt ?? fault.createdAt;
      if (!matchesDayFilter(refDate, dayFilter, now)) return;
      const shift = resolveShiftFromWindow(startedAt, endedAt, fault.shift);
      if (shiftFilter !== 'all' && shift !== shiftFilter) return;

      if (endedAt) {
        openWorkSignatures.push({
          machineNorm,
          role: seg.role,
          endMs: endedAt.getTime(),
        });
      }

      events.push({
        id: `open-seg::${fault.id}::${idx}`,
        kind: seg.role === 'Yardımcı' ? 'work-helper' : 'work-primary',
        machine: fault.machine,
        jobType: fault.jobType,
        action: seg.action,
        note: seg.note,
        minutes: mins,
        startedAt,
        endedAt,
        isLive: false,
        shift,
        sortMs: (startedAt ?? endedAt ?? refDate ?? now).getTime(),
      });
    });

    // 1b. Currently active LIVE work session on this open fault
    if (fault.status === 'Müdahalede' && !fault.breakPausedAt && dayFilter !== 'yesterday') {
      const primarySince = fault.activeStartedAt ?? fault.startedAt;
      if (sameOperatorName(fault.assignedTo, operatorName) && primarySince) {
        const mins = diffMinutes(primarySince, now);
        const shift = resolveShiftFromWindow(primarySince, now, fault.shift);
        if (shiftFilter === 'all' || shift === shiftFilter) {
          events.push({
            id: `live-primary::${fault.id}`,
            kind: 'work-primary',
            machine: fault.machine,
            jobType: fault.jobType,
            action: 'CANLI MÜDAHALEDE',
            minutes: mins,
            startedAt: primarySince,
            endedAt: null,
            isLive: true,
            shift,
            sortMs: primarySince.getTime(),
          });
        }
      } else if (fault.helpers.some((h) => sameOperatorName(h, operatorName))) {
        const helperSince =
          resolveHelperJoinedAt(fault.helperJoinedAt, operatorName) ?? primarySince;
        if (helperSince) {
          const mins = diffMinutes(helperSince, now);
          const shift = resolveShiftFromWindow(helperSince, now, fault.shift);
          if (shiftFilter === 'all' || shift === shiftFilter) {
            events.push({
              id: `live-helper::${fault.id}`,
              kind: 'work-helper',
              machine: fault.machine,
              jobType: fault.jobType,
              action: 'CANLI YARDIMCI',
              minutes: mins,
              startedAt: helperSince,
              endedAt: null,
              isLive: true,
              shift,
              sortMs: helperSince.getTime(),
            });
          }
        }
      }
    }

    // 1c. Exact Tea & Meal breaks on this open fault
    fault.breakLogs.forEach((b, idx) => {
      const bStart = parseIsoOrNull(b.startedAt);
      if (!bStart) return;
      const bEnd = parseIsoOrNull(b.resumedAt);
      const isLive = !bEnd && fault.status === 'Duraklatıldı';

      if (
        !isBreakAttributedToOperator(
          fault,
          bStart.getTime(),
          bEnd ? bEnd.getTime() : null,
          b.pausedBy,
          operatorName,
        )
      ) {
        return;
      }

      const refDate = bEnd ?? bStart;
      if (!matchesDayFilter(refDate, dayFilter, now)) return;
      const shift = resolveShiftFromWindow(bStart, bEnd ?? (isLive ? now : null), fault.shift);
      if (shiftFilter !== 'all' && shift !== shiftFilter) return;

      const mins = bEnd
        ? typeof b.minutes === 'number' && b.minutes > 0
          ? b.minutes
          : diffMinutes(bStart, bEnd)
        : isLive
          ? diffMinutes(bStart, now)
          : typeof b.minutes === 'number'
            ? b.minutes
            : 0;

      const isMeal = isMealBreakReason(b.reason);
      openBreakSignatures.push({
        machineNorm,
        isMeal,
        refMs: (bEnd ?? bStart).getTime(),
      });

      events.push({
        id: `open-break::${fault.id}::${idx}`,
        kind: isMeal ? 'break-meal' : 'break-tea',
        machine: fault.machine,
        jobType: fault.jobType,
        action: isMeal ? 'YEMEK MOLASI' : 'ÇAY MOLASI',
        minutes: mins,
        startedAt: bStart,
        endedAt: bEnd,
        isLive,
        shift,
        sortMs: bStart.getTime(),
        pausedBy: !sameOperatorName(b.pausedBy, operatorName) ? b.pausedBy : undefined,
      });
    });
  }

  // 2. Persisted performansLoglari records (closed faults + persisted breaks)
  for (const log of performanceLogs) {
    if (!sameOperatorName(log.operator, operatorName)) continue;
    const endDate = log.createdAt;
    if (!matchesDayFilter(endDate, dayFilter, now)) continue;
    const startDate =
      endDate && log.minutes > 0
        ? new Date(endDate.getTime() - log.minutes * 60_000)
        : endDate;
    const shift = resolveShiftFromWindow(startDate, endDate, log.shift);
    if (shiftFilter !== 'all' && shift !== shiftFilter) continue;

    const machineNorm = (log.machine || '').trim().toLocaleUpperCase('tr-TR');

    if (log.role === 'Mola') {
      const isMeal = isMealBreakReason(log.action || '');
      const endMs = endDate?.getTime() ?? 0;
      const alreadyCovered = openBreakSignatures.some(
        (sig) =>
          sig.machineNorm === machineNorm &&
          sig.isMeal === isMeal &&
          Math.abs(sig.refMs - endMs) <= 180_000,
      );
      if (alreadyCovered) continue;

      events.push({
        id: `perf-break::${log.id}`,
        kind: isMeal ? 'break-meal' : 'break-tea',
        machine: log.machine,
        jobType: log.jobType,
        action: isMeal ? 'YEMEK MOLASI' : 'ÇAY MOLASI',
        minutes: Math.max(0, Math.round(log.minutes)),
        startedAt: startDate,
        endedAt: endDate,
        isLive: false,
        shift,
        sortMs: (startDate ?? endDate ?? now).getTime(),
      });
      continue;
    }

    // Work log: skip if already represented with exact segments from an open fault
    const minReq = log.role === 'Yardımcı' ? helperMinLogMinutes : primaryMinLogMinutes;
    if (log.minutes <= 0 || (minReq > 0 && log.minutes < minReq)) continue;

    const endMs = endDate?.getTime() ?? 0;
    const alreadyCoveredByOpenFault = openWorkSignatures.some(
      (sig) =>
        sig.machineNorm === machineNorm &&
        sig.role === log.role &&
        Math.abs(sig.endMs - endMs) <= 240_000,
    );
    if (alreadyCoveredByOpenFault) continue;

    const matchedArchive = archiveNotes.find(
      (a) => a.machineNorm === machineNorm && Math.abs(a.closedMs - endMs) <= 180_000,
    );

    events.push({
      id: `perf-work::${log.id}`,
      kind: log.role === 'Yardımcı' ? 'work-helper' : 'work-primary',
      machine: log.machine,
      jobType: log.jobType,
      action: log.action,
      note: matchedArchive?.workDone || undefined,
      minutes: Math.max(0, Math.round(log.minutes)),
      startedAt: startDate,
      endedAt: endDate,
      isLive: false,
      shift,
      sortMs: (startDate ?? endDate ?? now).getTime(),
    });
  }

  // Sort chronologically (earliest -> latest) so Admin reads the shift story top-to-bottom
  events.sort((a, b) => a.sortMs - b.sortMs);

  let totalWorkMinutes = 0;
  let primaryWorkMinutes = 0;
  let helperWorkMinutes = 0;
  let liveWorkMinutes = 0;
  let workSessionCount = 0;
  const shiftWork: Record<ShiftKey, number> = { v1: 0, v2: 0, v3: 0 };
  const breaks: OperatorBreakSummary = {
    teaCount: 0,
    teaMinutes: 0,
    mealCount: 0,
    mealMinutes: 0,
    totalBreakCount: 0,
    totalBreakMinutes: 0,
    activeBreakReason: null,
  };

  for (const ev of events) {
    if (ev.kind === 'work-primary' || ev.kind === 'work-helper') {
      if (ev.isLive) {
        liveWorkMinutes += ev.minutes;
      } else {
        totalWorkMinutes += ev.minutes;
        shiftWork[ev.shift] += ev.minutes;
        workSessionCount += 1;
        if (ev.kind === 'work-helper') helperWorkMinutes += ev.minutes;
        else primaryWorkMinutes += ev.minutes;
      }
    } else if (ev.kind === 'break-tea') {
      breaks.teaCount += 1;
      breaks.teaMinutes += ev.minutes;
      breaks.totalBreakCount += 1;
      breaks.totalBreakMinutes += ev.minutes;
      if (ev.isLive) breaks.activeBreakReason = 'Çay Molası';
    } else if (ev.kind === 'break-meal') {
      breaks.mealCount += 1;
      breaks.mealMinutes += ev.minutes;
      breaks.totalBreakCount += 1;
      breaks.totalBreakMinutes += ev.minutes;
      if (ev.isLive) breaks.activeBreakReason = 'Yemek Molası';
    }
  }

  return {
    operatorName,
    events,
    totalWorkMinutes,
    primaryWorkMinutes,
    helperWorkMinutes,
    liveWorkMinutes,
    workSessionCount,
    breaks,
    shiftWork,
  };
}
