import {
  diffMinutes,
  isOperatorBreakPausedOnFault,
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

export function extractHelperActionNote(action?: string | null): string | undefined {
  const raw = (action || '').trim();
  if (!raw) return undefined;
  const match = /^YARDIMCI\s+OLDU\s*[:\-–—]\s*(.+)$/i.exec(raw);
  const extracted = match?.[1]?.trim();
  return extracted ? extracted : undefined;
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

function resolveHelperBreakExitedAt(
  helperExitedAt: Record<string, string> | undefined,
  operatorName: string,
): Date | null {
  if (!helperExitedAt) return null;
  for (const [k, v] of Object.entries(helperExitedAt)) {
    if (sameOperatorName(k, operatorName)) {
      return parseIsoOrNull(v);
    }
  }
  return null;
}

function isBreakAttributedToOperator(
  fault: FaultRecord,
  breakStartMs: number,
  breakEndMs: number | null,
  pausedBy: string,
  operatorName: string,
  helperExitedAt?: Record<string, string>,
  breakOperator?: string,
): boolean {
  // Per-operator independent break: attribute ONLY to that exact operator
  if (breakOperator && breakOperator.trim()) {
    return sameOperatorName(breakOperator, operatorName);
  }

  if (sameOperatorName(pausedBy, operatorName)) return true;
  if (resolveHelperBreakExitedAt(helperExitedAt, operatorName)) return true;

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
    for (const b of fault.breakLogs) {
      addCandidate(b.operator);
      addCandidate(b.pausedBy);
      if (b.helperExitedAt) {
        for (const k of Object.keys(b.helperExitedAt)) addCandidate(k);
      }
    }
    if (fault.pausedOperators) {
      for (const k of Object.keys(fault.pausedOperators)) addCandidate(k);
    }

    for (const b of fault.breakLogs) {
      const bStart = parseIsoOrNull(b.startedAt);
      if (!bStart) continue;
      const bEnd = parseIsoOrNull(b.resumedAt);
      const isPerOpBreak = Boolean(b.operator && b.operator.trim());
      const isLive = !bEnd
        ? isPerOpBreak
          ? isOperatorBreakPausedOnFault(fault, b.operator!)
          : fault.status === 'Duraklatıldı'
        : false;
      const upperBoundMs = bEnd ? bEnd.getTime() : now.getTime();
      const defaultMins =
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
            b.helperExitedAt,
            b.operator,
          )
        ) {
          const helperExit = resolveHelperBreakExitedAt(b.helperExitedAt, opName);
          if (helperExit && helperExit.getTime() < upperBoundMs) {
            const trimmedMins = diffMinutes(bStart, helperExit);
            if (trimmedMins <= 0) continue;
            recordBreak(
              opName,
              fault.machine,
              b.reason,
              bStart,
              helperExit,
              trimmedMins,
              false,
              fault.shift,
            );
          } else {
            recordBreak(
              opName,
              fault.machine,
              b.reason,
              bStart,
              bEnd,
              defaultMins,
              isLive,
              fault.shift,
            );
          }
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

/**
 * When a fault is closed or paused-with-variation after one or more tea/meal breaks,
 * `performansLoglari` stores a single combined net-work duration at the closing timestamp,
 * while each break is stored separately with `role: 'Mola'` at its own exact clock window.
 *
 * Reconstructing the combined work log simply as `[end - netWork, end]` causes two artifacts:
 * 1) A false gap before the work block equal to the break duration, and
 * 2) The work block overlapping right on top of the break bar (disconnecting break arrows).
 *
 * This helper restores the exact wall-clock start (`end - netWork - sum(breaks)`) and splits
 * the combined `perf-work` block cleanly around each same-machine break so total net minutes
 * stay identical while every break connects seamlessly with outgoing/incoming transition arrows.
 */
function splitCombinedPerfWorkAroundBreaks(
  rawEvents: OperatorTimelineEvent[],
): OperatorTimelineEvent[] {
  const allBreaks = rawEvents
    .filter(
      (e) =>
        (e.kind === 'break-tea' || e.kind === 'break-meal') &&
        e.startedAt !== null &&
        e.endedAt !== null &&
        e.endedAt.getTime() > e.startedAt.getTime(),
    )
    .sort((a, b) => a.startedAt!.getTime() - b.startedAt!.getTime());

  if (allBreaks.length === 0) return rawEvents;

  const perfWorkEvents = rawEvents
    .filter(
      (e) =>
        e.id.startsWith('perf-work::') &&
        e.startedAt !== null &&
        e.endedAt !== null &&
        e.minutes > 0,
    )
    .sort((a, b) => a.endedAt!.getTime() - b.endedAt!.getTime());

  if (perfWorkEvents.length === 0) return rawEvents;

  const usedBreakIds = new Set<string>();
  const prevEndByMachine = new Map<string, number>();
  const replacements = new Map<string, OperatorTimelineEvent[]>();

  for (const ev of perfWorkEvents) {
    const machineNorm = (ev.machine || '').trim().toLocaleUpperCase('tr-TR');
    const endMs = ev.endedAt!.getTime();
    const workMs = ev.minutes * 60_000;
    const prevMachineEndMs = prevEndByMachine.get(machineNorm) ?? Number.NEGATIVE_INFINITY;
    prevEndByMachine.set(machineNorm, Math.max(prevMachineEndMs, endMs));

    let spanStartMs = endMs - workMs;
    const matchedBreaks: OperatorTimelineEvent[] = [];

    let foundMore = true;
    while (foundMore) {
      foundMore = false;
      for (let i = allBreaks.length - 1; i >= 0; i -= 1) {
        const br = allBreaks[i];
        if (usedBreakIds.has(br.id)) continue;
        const brMachineNorm = (br.machine || '').trim().toLocaleUpperCase('tr-TR');
        if (brMachineNorm && brMachineNorm !== machineNorm) continue;

        const brStartMs = br.startedAt!.getTime();
        const brEndMs = br.endedAt!.getTime();

        // Break must finish at or before this work log ended (90s clock/rounding tolerance)
        if (brEndMs > endMs + 90_000) continue;
        // Break must not belong to an earlier work log on the same machine
        if (brStartMs < prevMachineEndMs - 90_000) continue;
        // Break must intersect the current reconstructed wall-clock span
        if (brEndMs <= spanStartMs - 60_000) continue;

        matchedBreaks.push(br);
        usedBreakIds.add(br.id);
        spanStartMs -= brEndMs - brStartMs;
        foundMore = true;
        break;
      }
    }

    if (matchedBreaks.length === 0) continue;

    matchedBreaks.sort((a, b) => a.startedAt!.getTime() - b.startedAt!.getTime());

    // Build non-overlapping work slices around each matched break
    const rawSlices: { startMs: number; endMs: number; pauseAction: string | null }[] = [];
    let cursorMs = spanStartMs;

    for (const br of matchedBreaks) {
      const brStartMs = Math.max(cursorMs, Math.min(br.startedAt!.getTime(), endMs));
      const brEndMs = Math.max(brStartMs, Math.min(br.endedAt!.getTime(), endMs));
      if (brStartMs - cursorMs >= 30_000) {
        rawSlices.push({
          startMs: cursorMs,
          endMs: brStartMs,
          pauseAction:
            br.kind === 'break-meal'
              ? 'YEMEK MOLASI DURAKLATILDI'
              : 'ÇAY MOLASI DURAKLATILDI',
        });
      }
      cursorMs = Math.max(cursorMs, brEndMs);
    }

    if (endMs - cursorMs >= 30_000) {
      rawSlices.push({
        startMs: cursorMs,
        endMs,
        pauseAction: null,
      });
    }

    if (rawSlices.length === 0) continue;

    // Distribute exact total ev.minutes across slices so totals remain 100% lossless
    const sliceMins = rawSlices.map((s) =>
      Math.max(1, Math.round((s.endMs - s.startMs) / 60_000)),
    );
    const totalSliceMins = sliceMins.reduce((sum, m) => sum + m, 0);
    const diff = ev.minutes - totalSliceMins;
    if (diff !== 0) {
      let longestIdx = 0;
      for (let i = 1; i < sliceMins.length; i += 1) {
        if (sliceMins[i] > sliceMins[longestIdx]) longestIdx = i;
      }
      sliceMins[longestIdx] = Math.max(1, sliceMins[longestIdx] + diff);
    }

    const splitEvents: OperatorTimelineEvent[] = rawSlices.map((slice, idx) => {
      const isLast = idx === rawSlices.length - 1;
      const segStart = new Date(slice.startMs);
      const segEnd = new Date(slice.endMs);
      return {
        ...ev,
        id: `${ev.id}::part-${idx}`,
        action: isLast ? ev.action : (slice.pauseAction ?? ev.action),
        note: isLast ? ev.note : undefined,
        minutes: sliceMins[idx],
        startedAt: segStart,
        endedAt: segEnd,
        shift: resolveShiftFromWindow(segStart, segEnd, ev.shift),
        sortMs: slice.startMs,
      };
    });

    replacements.set(ev.id, splitEvents);
  }

  if (replacements.size === 0) return rawEvents;

  const out: OperatorTimelineEvent[] = [];
  for (const ev of rawEvents) {
    const repl = replacements.get(ev.id);
    if (repl) out.push(...repl);
    else out.push(ev);
  }
  return out;
}

function getTimelineEventWindowMs(
  ev: OperatorTimelineEvent,
  nowMs: number,
): { startMs: number; endMs: number } | null {
  let startMs = ev.startedAt ? ev.startedAt.getTime() : null;
  let endMs = ev.endedAt ? ev.endedAt.getTime() : ev.isLive ? nowMs : null;
  if (startMs === null && endMs !== null) {
    startMs = endMs - Math.max(0, ev.minutes) * 60_000;
  } else if (endMs === null && startMs !== null) {
    endMs = startMs + Math.max(0, ev.minutes) * 60_000;
  }
  if (startMs === null || endMs === null) return null;
  if (endMs < startMs) endMs = startMs;
  return { startMs, endMs };
}

/**
 * Universal break-vs-work overlap trimmer for a single operator.
 * Ensures a break from an old fault (e.g. a helper who left during a break and scanned QR
 * onto another machine) never overlaps the operator's own work blocks.
 */
function trimBreaksAgainstOperatorWork(
  events: OperatorTimelineEvent[],
  nowMs: number,
): OperatorTimelineEvent[] {
  const workWindows: { startMs: number; endMs: number; isLive: boolean }[] = [];
  for (const ev of events) {
    if (ev.kind !== 'work-primary' && ev.kind !== 'work-helper') continue;
    const win = getTimelineEventWindowMs(ev, nowMs);
    if (!win) continue;
    workWindows.push({ startMs: win.startMs, endMs: win.endMs, isLive: ev.isLive });
  }
  if (workWindows.length === 0) return events;

  const out: OperatorTimelineEvent[] = [];
  for (const ev of events) {
    if (ev.kind !== 'break-tea' && ev.kind !== 'break-meal') {
      out.push(ev);
      continue;
    }
    const bWin = getTimelineEventWindowMs(ev, nowMs);
    if (!bWin) {
      out.push(ev);
      continue;
    }

    const bStart = bWin.startMs;
    let bEnd = bWin.endMs;
    let trimmed = false;
    let dropped = false;

    for (const w of workWindows) {
      const bCheckEnd = ev.isLive && bEnd === bStart ? bStart + 60_000 : bEnd;
      const wCheckEnd = w.isLive && w.endMs === w.startMs ? w.startMs + 60_000 : w.endMs;
      if (w.startMs < bCheckEnd && wCheckEnd > bStart) {
        if (w.startMs > bStart) {
          if (w.startMs < bEnd || ev.isLive) {
            bEnd = Math.min(bEnd, w.startMs);
            trimmed = true;
          }
        } else {
          // Work started at or before break start: ignore tiny <=45s rounding seam from prior completed work
          if (w.isLive || wCheckEnd - bStart > 45_000) {
            dropped = true;
            break;
          }
        }
      }
    }

    if (dropped) continue;
    if (trimmed) {
      const newMins = Math.round((bEnd - bStart) / 60_000);
      if (newMins <= 0) continue;
      const newEndedAt = new Date(bEnd);
      out.push({
        ...ev,
        endedAt: newEndedAt,
        minutes: newMins,
        isLive: false,
        shift: resolveShiftFromWindow(ev.startedAt, newEndedAt, ev.shift),
      });
    } else {
      out.push(ev);
    }
  }
  return out;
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

      const segHelperNote =
        seg.role === 'Yardımcı'
          ? seg.note?.trim() || extractHelperActionNote(seg.action)
          : undefined;
      const minReq = seg.role === 'Yardımcı' ? helperMinLogMinutes : primaryMinLogMinutes;
      const hasValidDuration = mins > 0 && (minReq <= 0 || mins >= minReq);
      if (!hasValidDuration && !segHelperNote) return;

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
        note: seg.note || segHelperNote,
        minutes: mins,
        startedAt,
        endedAt,
        isLive: false,
        shift,
        sortMs: (startedAt ?? endedAt ?? refDate ?? now).getTime(),
      });
    });

    // 1b. Currently active LIVE work session on this open fault (aligned with shiftWorkload.ts)
    if (
      fault.status === 'Müdahalede' &&
      dayFilter !== 'yesterday' &&
      !isOperatorBreakPausedOnFault(fault, operatorName)
    ) {
      const primarySince = fault.activeStartedAt ?? fault.startedAt ?? fault.createdAt ?? now;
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
      const rawEnd = parseIsoOrNull(b.resumedAt);
      const isPerOpBreak = Boolean(b.operator && b.operator.trim());
      const rawIsLive = !rawEnd
        ? isPerOpBreak
          ? isOperatorBreakPausedOnFault(fault, b.operator!)
          : fault.status === 'Duraklatıldı'
        : false;

      if (
        !isBreakAttributedToOperator(
          fault,
          bStart.getTime(),
          rawEnd ? rawEnd.getTime() : null,
          b.pausedBy,
          operatorName,
          b.helperExitedAt,
          b.operator,
        )
      ) {
        return;
      }

      const helperExit = resolveHelperBreakExitedAt(b.helperExitedAt, operatorName);
      const upperBoundMs = rawEnd ? rawEnd.getTime() : now.getTime();
      const useHelperExit = Boolean(helperExit && helperExit.getTime() < upperBoundMs);
      const bEnd = useHelperExit ? helperExit : rawEnd;
      const isLive = useHelperExit ? false : rawIsLive;

      const refDate = bEnd ?? bStart;
      if (!matchesDayFilter(refDate, dayFilter, now)) return;
      const shift = resolveShiftFromWindow(bStart, bEnd ?? (isLive ? now : null), fault.shift);
      if (shiftFilter !== 'all' && shift !== shiftFilter) return;

      const mins =
        useHelperExit && helperExit
          ? diffMinutes(bStart, helperExit)
          : bEnd
            ? typeof b.minutes === 'number' && b.minutes > 0
              ? b.minutes
              : diffMinutes(bStart, bEnd)
            : isLive
              ? diffMinutes(bStart, now)
              : typeof b.minutes === 'number'
                ? b.minutes
                : 0;

      if (useHelperExit && mins <= 0) return;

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
    const helperActionNote =
      log.role === 'Yardımcı' ? extractHelperActionNote(log.action) : undefined;
    const minReq = log.role === 'Yardımcı' ? helperMinLogMinutes : primaryMinLogMinutes;
    const hasValidDuration = log.minutes > 0 && (minReq <= 0 || log.minutes >= minReq);
    if (!hasValidDuration && !helperActionNote) continue;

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
      note: helperActionNote || matchedArchive?.workDone || undefined,
      minutes: Math.max(0, Math.round(log.minutes)),
      startedAt: startDate,
      endedAt: endDate,
      isLive: false,
      shift,
      sortMs: (startDate ?? endDate ?? now).getTime(),
    });
  }

  // Split combined closed-fault perf logs around their intervening tea/meal breaks,
  // then trim/drop any break overlapping this operator's own work blocks (e.g. helper exited during break)
  // Sort chronologically (earliest -> latest) so Admin reads the shift story top-to-bottom
  const splitEvents = splitCombinedPerfWorkAroundBreaks(events);
  const resolvedEvents = [...trimBreaksAgainstOperatorWork(splitEvents, now.getTime())].sort(
    (a, b) => a.sortMs - b.sortMs,
  );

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

  for (const ev of resolvedEvents) {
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
    events: resolvedEvents,
    totalWorkMinutes,
    primaryWorkMinutes,
    helperWorkMinutes,
    liveWorkMinutes,
    workSessionCount,
    breaks,
    shiftWork,
  };
}

export type GanttTransitionKind =
  | 'urgent'
  | 'closed'
  | 'waiting'
  | 'handover'
  | 'to-break'
  | 'from-break'
  | 'helper-done'
  | 'switch';

export interface GanttBarExitMeta {
  kind: GanttTransitionKind;
  shortLabel: string;
  fullLabel: string;
}

export interface GanttTransition {
  id: string;
  fromBarId: string;
  toBarId: string;
  fromLaneId: string;
  toLaneId: string;
  fromMachine: string;
  toMachine: string;
  kind: GanttTransitionKind;
  shortLabel: string;
  fullLabel: string;
  gapMinutes: number;
  rawAction: string;
}

export interface GanttBarItem {
  id: string;
  laneId: string;
  event: OperatorTimelineEvent;
  clippedStart: Date;
  clippedEnd: Date;
  clippedMinutes: number;
  clippedFromStart: boolean;
  clippedFromEnd: boolean;
  /** 0..100 percentage from shift start */
  startPct: number;
  /** Visual width percentage (min 1.0% so short jobs stay tappable on mobile) */
  widthPct: number;
}

export interface GanttLaneRow {
  id: string;
  kind: 'machine' | 'breaks';
  label: string;
  jobType: string;
  totalMinutes: number;
  bars: GanttBarItem[];
  hasLive: boolean;
  firstStartMs: number;
}

export interface OperatorShiftGanttData {
  operatorName: string;
  dayOffset: 0 | -1;
  shiftId: ShiftKey;
  shiftLabel: string;
  shiftShortLabel: string;
  dateStr: string;
  windowStart: Date;
  windowEnd: Date;
  hourTicks: { hourLabel: string; pct: number }[];
  isCurrentShift: boolean;
  isFutureShift: boolean;
  nowPct: number | null;
  elapsedShiftMinutes: number;
  bars: GanttBarItem[];
  lanes: GanttLaneRow[];
  transitions: GanttTransition[];
  totalWorkMinutes: number;
  primaryWorkMinutes: number;
  helperWorkMinutes: number;
  liveWorkMinutes: number;
  workSessionCount: number;
  breaks: OperatorBreakSummary;
  coveredWorkMinutes: number;
  coveredBreakMinutes: number;
  idleMinutes: number;
  utilizationPct: number;
}

export function getGanttBarExitMeta(event: OperatorTimelineEvent): GanttBarExitMeta | null {
  if (event.isLive) return null;
  if (event.kind === 'break-meal') {
    return {
      kind: 'from-break',
      shortLabel: 'Moladan Döndü',
      fullLabel: 'Yemek molasından döndü',
    };
  }
  if (event.kind === 'break-tea') {
    return {
      kind: 'from-break',
      shortLabel: 'Moladan Döndü',
      fullLabel: 'Çay molasından döndü',
    };
  }

  const upper = (event.action || '').toLocaleUpperCase('tr-TR');
  if (upper.includes('ACİL') || upper.includes('ACIL')) {
    return {
      kind: 'urgent',
      shortLabel: 'Acil Geçiş',
      fullLabel: 'Acil başka arızaya geçti',
    };
  }
  if (upper.includes('KAPAT')) {
    return {
      kind: 'closed',
      shortLabel: 'Arızayı Kapattı',
      fullLabel: 'Arızayı kapattı',
    };
  }
  if (upper.includes('TAMAMLA')) {
    return {
      kind: 'closed',
      shortLabel: 'Bakım Bitti',
      fullLabel: 'Planlı bakımı tamamladı',
    };
  }
  if (upper.includes('PARÇA') || upper.includes('PARCA')) {
    return {
      kind: 'waiting',
      shortLabel: 'Parça Bekliyor',
      fullLabel: 'Parça bekliyor durumuna aldı',
    };
  }
  if (upper.includes('DIŞ SERVİS') || upper.includes('DIS SERVIS')) {
    return {
      kind: 'waiting',
      shortLabel: 'Dış Servis',
      fullLabel: 'Dış servis bekliyor durumuna aldı',
    };
  }
  if (upper.includes('VARDİYA') && upper.includes('DEVRET')) {
    return {
      kind: 'handover',
      shortLabel: 'Vardiya Devri',
      fullLabel: 'Vardiyaya devretti',
    };
  }
  if (upper.includes('DEVRET')) {
    return {
      kind: 'handover',
      shortLabel: 'Arıza Devri',
      fullLabel: 'Arızayı devretti',
    };
  }
  if (upper.includes('YEMEK')) {
    return {
      kind: 'to-break',
      shortLabel: 'Yemek Molası',
      fullLabel: 'Yemek molasına çıktı',
    };
  }
  if (upper.includes('ÇAY') || upper.includes('CAY') || upper.includes('MOLA')) {
    return {
      kind: 'to-break',
      shortLabel: 'Çay Molası',
      fullLabel: 'Çay molasına çıktı',
    };
  }
  if (event.kind === 'work-helper' || upper.includes('YARDIMCI')) {
    return {
      kind: 'helper-done',
      shortLabel: 'Yardım Bitti',
      fullLabel: 'Yardımcı desteğini tamamladı',
    };
  }
  return {
    kind: 'switch',
    shortLabel: 'Diğer İşe Geçti',
    fullLabel: event.action ? event.action : 'Sonraki işe geçti',
  };
}

function getShiftStartHour(shiftId: ShiftKey): number {
  if (shiftId === 'v1') return 0;
  if (shiftId === 'v2') return 8;
  return 16;
}

function getShiftLabels(shiftId: ShiftKey): { label: string; shortLabel: string } {
  if (shiftId === 'v1') {
    return { label: '1. Vardiya (00:00 – 08:00)', shortLabel: '1. Vardiya' };
  }
  if (shiftId === 'v2') {
    return { label: '2. Vardiya (08:00 – 16:00)', shortLabel: '2. Vardiya' };
  }
  return { label: '3. Vardiya (16:00 – 24:00)', shortLabel: '3. Vardiya' };
}

function mergeIntervalMinutes(intervals: [number, number][]): number {
  if (intervals.length === 0) return 0;
  const sorted = [...intervals].sort((a, b) => a[0] - b[0]);
  let totalMs = 0;
  let [curStart, curEnd] = sorted[0];
  for (let i = 1; i < sorted.length; i += 1) {
    const [s, e] = sorted[i];
    if (s <= curEnd) {
      if (e > curEnd) curEnd = e;
    } else {
      totalMs += Math.max(0, curEnd - curStart);
      curStart = s;
      curEnd = e;
    }
  }
  totalMs += Math.max(0, curEnd - curStart);
  return Math.max(0, Math.round(totalMs / 60_000));
}

export function buildOperatorShiftGantt(params: {
  operatorName: string;
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  archivedFaults: ArchivedFaultRecord[];
  dayOffset: 0 | -1;
  shiftId: ShiftKey;
  helperMinLogMinutes: number;
  primaryMinLogMinutes: number;
  now?: Date;
}): OperatorShiftGanttData {
  const now = params.now ?? new Date();
  const startHour = getShiftStartHour(params.shiftId);
  const windowStart = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + params.dayOffset,
    startHour,
    0,
    0,
    0,
  );
  const windowEnd = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate() + params.dayOffset,
    startHour + 8,
    0,
    0,
    0,
  );
  const windowStartMs = windowStart.getTime();
  const windowEndMs = windowEnd.getTime();
  const totalWindowMs = windowEndMs - windowStartMs; // 480 min

  const nowMs = now.getTime();
  const isCurrentShift = nowMs >= windowStartMs && nowMs < windowEndMs;
  const isFutureShift = nowMs < windowStartMs;
  const nowPct = isCurrentShift
    ? Math.max(0, Math.min(100, ((nowMs - windowStartMs) / totalWindowMs) * 100))
    : null;
  const elapsedShiftMinutes = isFutureShift
    ? 0
    : isCurrentShift
      ? Math.max(0, Math.min(480, Math.round((nowMs - windowStartMs) / 60_000)))
      : 480;

  const hourTicks: { hourLabel: string; pct: number }[] = [];
  for (let h = 0; h <= 8; h += 1) {
    const absHour = startHour + h;
    const label = absHour === 24 ? '24:00' : `${String(absHour).padStart(2, '0')}:00`;
    hourTicks.push({ hourLabel: label, pct: (h / 8) * 100 });
  }

  // Pull all 2-day events without day/shift pre-filtering so cross-shift intervals are clipped accurately
  const raw = buildOperatorDailyBreakdown({
    operatorName: params.operatorName,
    faults: params.faults,
    performanceLogs: params.performanceLogs,
    archivedFaults: params.archivedFaults,
    dayFilter: 'all',
    shiftFilter: 'all',
    helperMinLogMinutes: params.helperMinLogMinutes,
    primaryMinLogMinutes: params.primaryMinLogMinutes,
    now,
  });

  const bars: GanttBarItem[] = [];
  let totalWorkMinutes = 0;
  let primaryWorkMinutes = 0;
  let helperWorkMinutes = 0;
  let liveWorkMinutes = 0;
  let workSessionCount = 0;
  const breaks: OperatorBreakSummary = {
    teaCount: 0,
    teaMinutes: 0,
    mealCount: 0,
    mealMinutes: 0,
    totalBreakCount: 0,
    totalBreakMinutes: 0,
    activeBreakReason: null,
  };

  const workIntervals: [number, number][] = [];
  const breakIntervals: [number, number][] = [];

  for (const ev of raw.events) {
    let evStartMs: number | null = ev.startedAt ? ev.startedAt.getTime() : null;
    let evEndMs: number | null = ev.endedAt
      ? ev.endedAt.getTime()
      : ev.isLive
        ? nowMs
        : null;

    if (evStartMs === null && evEndMs !== null) {
      evStartMs = evEndMs - Math.max(1, ev.minutes) * 60_000;
    } else if (evEndMs === null && evStartMs !== null) {
      evEndMs = evStartMs + Math.max(1, ev.minutes) * 60_000;
    }
    if (evStartMs === null || evEndMs === null) continue;
    if (evEndMs < evStartMs) evEndMs = evStartMs;

    // For active live jobs or sub-minute helper exits with notes, ensure visible sliver inside shift
    const effectiveEndMs =
      evEndMs === evStartMs && (ev.isLive || ev.kind === 'work-helper')
        ? evStartMs + (ev.isLive ? 60_000 : 1_000)
        : evEndMs;

    if (effectiveEndMs <= windowStartMs || evStartMs >= windowEndMs) continue;

    const clipStartMs = Math.max(evStartMs, windowStartMs);
    const clipEndMs = Math.min(effectiveEndMs, windowEndMs);
    if (clipEndMs <= clipStartMs) continue;

    const clippedFromStart = evStartMs < windowStartMs;
    const clippedFromEnd = effectiveEndMs > windowEndMs;

    const clippedMinutes =
      clippedFromStart || clippedFromEnd
        ? Math.max(1, Math.round((clipEndMs - clipStartMs) / 60_000))
        : ev.isLive
          ? Math.max(1, Math.round(ev.minutes))
          : Math.max(0, Math.round(ev.minutes));

    const startPct = ((clipStartMs - windowStartMs) / totalWindowMs) * 100;
    const rawWidthPct = ((clipEndMs - clipStartMs) / totalWindowMs) * 100;
    const widthPct = Math.min(100 - startPct, Math.max(rawWidthPct, 1.0));

    const laneId =
      ev.kind === 'break-tea' || ev.kind === 'break-meal'
        ? 'breaks::all'
        : `machine::${(ev.machine || 'Bilinmeyen Makine').trim().toLocaleUpperCase('tr-TR')}`;

    const bar: GanttBarItem = {
      id: ev.id,
      laneId,
      event: {
        ...ev,
        shift: params.shiftId,
        minutes: clippedMinutes,
      },
      clippedStart: new Date(clipStartMs),
      clippedEnd: new Date(clipEndMs),
      clippedMinutes,
      clippedFromStart,
      clippedFromEnd,
      startPct,
      widthPct,
    };
    bars.push(bar);

    if (ev.kind === 'work-primary' || ev.kind === 'work-helper') {
      workIntervals.push([clipStartMs, clipEndMs]);
      if (ev.isLive) {
        liveWorkMinutes += clippedMinutes;
      } else {
        totalWorkMinutes += clippedMinutes;
        workSessionCount += 1;
        if (ev.kind === 'work-helper') helperWorkMinutes += clippedMinutes;
        else primaryWorkMinutes += clippedMinutes;
      }
    } else if (ev.kind === 'break-tea') {
      breakIntervals.push([clipStartMs, clipEndMs]);
      breaks.teaCount += 1;
      breaks.teaMinutes += clippedMinutes;
      breaks.totalBreakCount += 1;
      breaks.totalBreakMinutes += clippedMinutes;
      if (ev.isLive) breaks.activeBreakReason = 'Çay Molası';
    } else if (ev.kind === 'break-meal') {
      breakIntervals.push([clipStartMs, clipEndMs]);
      breaks.mealCount += 1;
      breaks.mealMinutes += clippedMinutes;
      breaks.totalBreakCount += 1;
      breaks.totalBreakMinutes += clippedMinutes;
      if (ev.isLive) breaks.activeBreakReason = 'Yemek Molası';
    }
  }

  bars.sort(
    (a, b) =>
      a.clippedStart.getTime() - b.clippedStart.getTime() ||
      a.clippedEnd.getTime() - b.clippedEnd.getTime(),
  );

  // Build Gantt lanes: one lane per machine + optional dedicated breaks lane
  const machineLaneMap = new Map<string, GanttLaneRow>();
  const breakBars: GanttBarItem[] = [];

  for (const bar of bars) {
    if (bar.event.kind === 'break-tea' || bar.event.kind === 'break-meal') {
      breakBars.push(bar);
      continue;
    }
    const machineLabel = (bar.event.machine || 'Bilinmeyen Makine').trim();
    const key = machineLabel.toLocaleUpperCase('tr-TR');
    let lane = machineLaneMap.get(key);
    if (!lane) {
      lane = {
        id: `machine::${key}`,
        kind: 'machine',
        label: machineLabel,
        jobType: bar.event.jobType || '',
        totalMinutes: 0,
        bars: [],
        hasLive: false,
        firstStartMs: bar.clippedStart.getTime(),
      };
      machineLaneMap.set(key, lane);
    }
    lane.bars.push(bar);
    lane.totalMinutes += bar.clippedMinutes;
    if (bar.event.isLive) lane.hasLive = true;
    if (!lane.jobType && bar.event.jobType) lane.jobType = bar.event.jobType;
    if (bar.clippedStart.getTime() < lane.firstStartMs) {
      lane.firstStartMs = bar.clippedStart.getTime();
    }
  }

  const lanes: GanttLaneRow[] = Array.from(machineLaneMap.values()).sort(
    (a, b) => a.firstStartMs - b.firstStartMs,
  );

  if (breakBars.length > 0) {
    lanes.push({
      id: 'breaks::all',
      kind: 'breaks',
      label: 'Çay & Yemek Molaları',
      jobType: '',
      totalMinutes: breakBars.reduce((sum, b) => sum + b.clippedMinutes, 0),
      bars: breakBars,
      hasLive: breakBars.some((b) => b.event.isLive),
      firstStartMs: breakBars[0].clippedStart.getTime(),
    });
  }

  // Build chronological transitions (arrows) connecting consecutive activities
  const transitions: GanttTransition[] = [];
  let prevChainBar: GanttBarItem | null = null;
  for (const nextBar of bars) {
    if (!prevChainBar) {
      prevChainBar = nextBar;
      continue;
    }
    // Skip only same-lane nested duplicate intervals; never drop breaks or cross-lane work
    const nextIsBreak =
      nextBar.event.kind === 'break-meal' || nextBar.event.kind === 'break-tea';
    if (
      !nextIsBreak &&
      nextBar.laneId === prevChainBar.laneId &&
      nextBar.clippedStart.getTime() < prevChainBar.clippedEnd.getTime() &&
      nextBar.clippedEnd.getTime() <= prevChainBar.clippedEnd.getTime()
    ) {
      continue;
    }
    if (!prevChainBar.event.isLive) {
      const fromExit = getGanttBarExitMeta(prevChainBar.event);
      const fromIsBreak =
        prevChainBar.event.kind === 'break-meal' || prevChainBar.event.kind === 'break-tea';
      const toIsMeal = nextBar.event.kind === 'break-meal';
      const toIsTea = nextBar.event.kind === 'break-tea';
      const toIsBreak = toIsMeal || toIsTea;

      let kind: GanttTransitionKind = fromExit?.kind ?? 'switch';
      let shortLabel = fromExit?.shortLabel ?? 'Geçiş';
      let fullLabel = fromExit?.fullLabel ?? 'Sonraki işe geçti';

      if (fromIsBreak) {
        kind = 'from-break';
        shortLabel = 'Moladan Döndü';
        fullLabel =
          prevChainBar.event.kind === 'break-meal'
            ? 'Yemek molasından döndü'
            : 'Çay molasından döndü';
      } else if (toIsBreak) {
        if (fromExit?.kind === 'closed') {
          kind = 'closed';
          shortLabel = toIsMeal ? 'Kapattı → Yemek' : 'Kapattı → Çay';
          fullLabel = `${fromExit.fullLabel}, ardından ${toIsMeal ? 'yemek molasına' : 'çay molasına'} çıktı`;
        } else if (fromExit?.kind === 'urgent') {
          kind = 'urgent';
          shortLabel = 'Acil Geçiş';
          fullLabel = fromExit.fullLabel;
        } else {
          kind = 'to-break';
          shortLabel = toIsMeal ? 'Yemek Molası' : 'Çay Molası';
          fullLabel = toIsMeal ? 'Yemek molasına çıktı' : 'Çay molasına çıktı';
        }
      } else if (fromExit?.kind === 'to-break') {
        kind = 'switch';
        shortLabel = 'Diğer İşe Geçti';
        fullLabel = fromExit.fullLabel;
      }

      const gapMinutes = Math.max(
        0,
        Math.round((nextBar.clippedStart.getTime() - prevChainBar.clippedEnd.getTime()) / 60_000),
      );
      const fromMachineLabel = fromIsBreak
        ? prevChainBar.event.kind === 'break-meal'
          ? 'Yemek Molası'
          : 'Çay Molası'
        : prevChainBar.event.machine;
      const toMachineLabel = toIsBreak
        ? toIsMeal
          ? 'Yemek Molası'
          : 'Çay Molası'
        : nextBar.event.machine;

      transitions.push({
        id: `tr::${prevChainBar.id}::${nextBar.id}`,
        fromBarId: prevChainBar.id,
        toBarId: nextBar.id,
        fromLaneId: prevChainBar.laneId,
        toLaneId: nextBar.laneId,
        fromMachine: fromMachineLabel,
        toMachine: toMachineLabel,
        kind,
        shortLabel,
        fullLabel,
        gapMinutes,
        rawAction: prevChainBar.event.action,
      });
    }
    prevChainBar = nextBar;
  }

  const coveredWorkMinutes = mergeIntervalMinutes(workIntervals);
  const coveredBreakMinutes = mergeIntervalMinutes(breakIntervals);
  const idleMinutes = Math.max(
    0,
    elapsedShiftMinutes - Math.min(elapsedShiftMinutes, coveredWorkMinutes + coveredBreakMinutes),
  );
  const utilizationPct =
    elapsedShiftMinutes > 0
      ? Math.min(100, Math.round((coveredWorkMinutes / elapsedShiftMinutes) * 100))
      : 0;

  const dd = String(windowStart.getDate()).padStart(2, '0');
  const mm = String(windowStart.getMonth() + 1).padStart(2, '0');
  const yyyy = windowStart.getFullYear();
  const { label: shiftLabel, shortLabel: shiftShortLabel } = getShiftLabels(params.shiftId);

  return {
    operatorName: params.operatorName,
    dayOffset: params.dayOffset,
    shiftId: params.shiftId,
    shiftLabel,
    shiftShortLabel,
    dateStr: `${dd}.${mm}.${yyyy}`,
    windowStart,
    windowEnd,
    hourTicks,
    isCurrentShift,
    isFutureShift,
    nowPct,
    elapsedShiftMinutes,
    bars,
    lanes,
    transitions,
    totalWorkMinutes,
    primaryWorkMinutes,
    helperWorkMinutes,
    liveWorkMinutes,
    workSessionCount,
    breaks,
    coveredWorkMinutes,
    coveredBreakMinutes,
    idleMinutes,
    utilizationPct,
  };
}
