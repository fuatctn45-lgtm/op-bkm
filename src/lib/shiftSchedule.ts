import type {
  Discipline,
  MaintenanceOperator,
  ScheduleDayCode,
  ShiftScheduleConfig,
  ShiftSlotCode,
  WeekendOvertimeEntry,
  WeeklyShiftPlan,
} from '../types/app';
import type { PlantShiftId } from './shiftWorkload';

export const DEFAULT_SHIFT_SCHEDULE_CONFIG: ShiftScheduleConfig = {
  weeks: {},
  savedEmails: [],
  lastUsedEmail: null,
  updatedBy: null,
};

export const SHIFT_SLOT_META: Record<
  ShiftSlotCode,
  {
    code: ShiftSlotCode;
    label: string;
    shortLabel: string;
    hours: string;
    badgeText: string;
  }
> = {
  v1: {
    code: 'v1',
    label: '1. Vardiya (Gece)',
    shortLabel: '1. Vardiya',
    hours: '00:00 – 08:00',
    badgeText: '1. Vardiya 00/08',
  },
  v2: {
    code: 'v2',
    label: '2. Vardiya (Gündüz)',
    shortLabel: '2. Vardiya',
    hours: '08:00 – 16:00',
    badgeText: '2. Vardiya 08/16',
  },
  v3: {
    code: 'v3',
    label: '3. Vardiya (Akşam)',
    shortLabel: '3. Vardiya',
    hours: '16:00 – 24:00',
    badgeText: '3. Vardiya 16/24',
  },
  g0818: {
    code: 'g0818',
    label: 'Gündüz (Sabit Mesai)',
    shortLabel: 'Gündüz (08-18)',
    hours: '08:00 – 18:00',
    badgeText: '08/18',
  },
  off: {
    code: 'off',
    label: 'İzinli / Plan Dışı',
    shortLabel: 'İzin / Yok',
    hours: '—',
    badgeText: 'İzinli',
  },
};

export const SCHEDULE_DAYS: {
  code: ScheduleDayCode;
  label: string;
  shortLabel: string;
  offsetFromMonday: number;
  isWeekend: boolean;
}[] = [
  { code: 'sat', label: 'Cumartesi', shortLabel: 'Cmt', offsetFromMonday: 5, isWeekend: true },
  { code: 'sun', label: 'Pazar', shortLabel: 'Paz', offsetFromMonday: 6, isWeekend: true },
  { code: 'mon', label: 'Pazartesi', shortLabel: 'Pzt', offsetFromMonday: 0, isWeekend: false },
  { code: 'tue', label: 'Salı', shortLabel: 'Sal', offsetFromMonday: 1, isWeekend: false },
  { code: 'wed', label: 'Çarşamba', shortLabel: 'Çar', offsetFromMonday: 2, isWeekend: false },
  { code: 'thu', label: 'Perşembe', shortLabel: 'Per', offsetFromMonday: 3, isWeekend: false },
  { code: 'fri', label: 'Cuma', shortLabel: 'Cum', offsetFromMonday: 4, isWeekend: false },
];

export const SCHEDULE_DAY_MAP: Record<
  ScheduleDayCode,
  { label: string; shortLabel: string; offsetFromMonday: number; isWeekend: boolean }
> = SCHEDULE_DAYS.reduce(
  (acc, item) => {
    acc[item.code] = {
      label: item.label,
      shortLabel: item.shortLabel,
      offsetFromMonday: item.offsetFromMonday,
      isWeekend: item.isWeekend,
    };
    return acc;
  },
  {} as Record<
    ScheduleDayCode,
    { label: string; shortLabel: string; offsetFromMonday: number; isWeekend: boolean }
  >,
);

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toLocalIsoDate(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

export function parseLocalIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map((p) => Number(p));
  if (!y || !m || !d) return new Date();
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function formatIsoToTrDate(iso: string): string {
  const d = parseLocalIsoDate(iso);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}.${d.getFullYear()}`;
}

export function formatIsoToShortTrDate(iso: string): string {
  const d = parseLocalIsoDate(iso);
  return `${pad2(d.getDate())}.${pad2(d.getMonth() + 1)}`;
}

/** Returns Monday 00:00 local Date for the week containing `refDate`, shifted by `weekOffset` weeks. */
export function getWeekMondayDate(refDate: Date = new Date(), weekOffset: number = 0): Date {
  const d = new Date(refDate.getFullYear(), refDate.getMonth(), refDate.getDate(), 0, 0, 0, 0);
  const jsDay = d.getDay(); // 0=Sun, 1=Mon ... 6=Sat
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay;
  d.setDate(d.getDate() + diffToMonday + weekOffset * 7);
  return d;
}

export function getWeekMondayIso(refDate: Date = new Date(), weekOffset: number = 0): string {
  return toLocalIsoDate(getWeekMondayDate(refDate, weekOffset));
}

export function getDateIsoForWeekDay(weekStartIso: string, day: ScheduleDayCode): string {
  const monday = parseLocalIsoDate(weekStartIso);
  const offset = SCHEDULE_DAY_MAP[day]?.offsetFromMonday ?? 0;
  monday.setDate(monday.getDate() + offset);
  return toLocalIsoDate(monday);
}

const JS_DAY_TO_SCHEDULE_CODE: ScheduleDayCode[] = [
  'sun',
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
];

export function getScheduleDayCodeForIso(dateIso: string): ScheduleDayCode {
  const d = parseLocalIsoDate(dateIso);
  return JS_DAY_TO_SCHEDULE_CODE[d.getDay()] ?? 'sat';
}

export function getAllScheduledOvertimeEntries(
  config: ShiftScheduleConfig,
  minDateIso?: string,
): { weekStartIso: string; entry: WeekendOvertimeEntry }[] {
  const collected: { weekStartIso: string; entry: WeekendOvertimeEntry }[] = [];
  const seenIds = new Set<string>();
  const shiftRank: Record<'v1' | 'v2' | 'v3' | 'g0818', number> = {
    v1: 1,
    v2: 2,
    g0818: 2.5,
    v3: 3,
  };

  for (const [weekKey, plan] of Object.entries(config.weeks || {})) {
    for (const entry of plan?.overtime || []) {
      if (!entry || !entry.dateIso || seenIds.has(entry.id)) continue;
      if (minDateIso && entry.dateIso < minDateIso) continue;
      seenIds.add(entry.id);
      collected.push({ weekStartIso: weekKey, entry });
    }
  }

  return collected.sort((a, b) => {
    if (a.entry.dateIso !== b.entry.dateIso) {
      return a.entry.dateIso.localeCompare(b.entry.dateIso);
    }
    if (a.entry.shift !== b.entry.shift) {
      return shiftRank[a.entry.shift] - shiftRank[b.entry.shift];
    }
    return a.entry.operatorName.localeCompare(b.entry.operatorName, 'tr');
  });
}

export function formatWeekRangeTr(weekStartIso: string): string {
  const monday = parseLocalIsoDate(weekStartIso);
  const sunday = new Date(monday);
  sunday.setDate(sunday.getDate() + 6);
  return `${pad2(monday.getDate())}.${pad2(monday.getMonth() + 1)}.${monday.getFullYear()} – ${pad2(
    sunday.getDate(),
  )}.${pad2(sunday.getMonth() + 1)}.${sunday.getFullYear()}`;
}

export function formatWeekdayRangeTr(weekStartIso: string): string {
  const monday = parseLocalIsoDate(weekStartIso);
  const friday = new Date(monday);
  friday.setDate(friday.getDate() + 4);
  return `${pad2(monday.getDate())}.${pad2(monday.getMonth() + 1)} – ${pad2(
    friday.getDate(),
  )}.${pad2(friday.getMonth() + 1)}.${friday.getFullYear()}`;
}

export function getEmptyWeeklyPlan(weekStartIso: string): WeeklyShiftPlan {
  return {
    weekStartIso,
    assignments: {},
    overtime: [],
    note: '',
  };
}

export function getWeeklyPlanOrEmpty(
  config: ShiftScheduleConfig,
  weekStartIso: string,
): WeeklyShiftPlan {
  const existing = config.weeks[weekStartIso];
  if (!existing) return getEmptyWeeklyPlan(weekStartIso);
  return {
    weekStartIso,
    assignments: { ...(existing.assignments || {}) },
    overtime: Array.isArray(existing.overtime) ? [...existing.overtime] : [],
    note: existing.note || '',
  };
}

/** Rotates shifts by 1 step for the following week: v1 -> v2 -> v3 -> v1 (g0818 and off stay fixed). */
export function rotateShiftSlot(slot: ShiftSlotCode): ShiftSlotCode {
  if (slot === 'v1') return 'v2';
  if (slot === 'v2') return 'v3';
  if (slot === 'v3') return 'v1';
  if (slot === 'g0818') return 'g0818';
  return 'off';
}

export type OperatorScheduledShiftMatch =
  | {
      status: 'planned_shift';
      plannedShift: PlantShiftId;
      label: string;
    }
  | {
      status: 'planned_overtime';
      plannedShift: PlantShiftId;
      overtimeEntry: WeekendOvertimeEntry;
      label: string;
    }
  | {
      status: 'off_shift';
      plannedShift: ShiftSlotCode | null;
      label: string;
    }
  | {
      status: 'unscheduled';
      plannedShift: null;
      label: string;
    };

/**
 * Resolves an operator's scheduled status for a given local date and plant shift (v1/v2/v3)
 * using the Admin 2-week shift & weekend overtime schedule.
 */
export function resolveOperatorScheduledStatus(
  config: ShiftScheduleConfig | null | undefined,
  operatorId: string,
  targetDate: Date,
  targetShiftId: PlantShiftId,
): OperatorScheduledShiftMatch {
  if (!config || !config.weeks) {
    return { status: 'unscheduled', plannedShift: null, label: 'Plansız' };
  }
  const weekStartIso = getWeekMondayIso(targetDate, 0);
  const weekPlan = config.weeks[weekStartIso];
  if (!weekPlan) {
    return { status: 'unscheduled', plannedShift: null, label: 'Plansız' };
  }

  const targetDateIso = toLocalIsoDate(targetDate);
  const overtimeMatch = (weekPlan.overtime || []).find(
    (entry) =>
      entry.operatorId === operatorId &&
      entry.dateIso === targetDateIso &&
      (entry.shift === targetShiftId || (entry.shift === 'g0818' && targetShiftId === 'v2')),
  );
  if (overtimeMatch) {
    return {
      status: 'planned_overtime',
      plannedShift: targetShiftId,
      overtimeEntry: overtimeMatch,
      label: `Planlı Mesai (${SHIFT_SLOT_META[overtimeMatch.shift].shortLabel})`,
    };
  }

  const jsDay = targetDate.getDay(); // 0=Sun, 6=Sat
  const isWeekend = jsDay === 0 || jsDay === 6;
  const assigned = weekPlan.assignments?.[operatorId] ?? null;
  const hasAnyAssignmentsInWeek = Object.keys(weekPlan.assignments || {}).length > 0;

  if (isWeekend) {
    // On Saturday/Sunday, normal weekday shift does NOT apply — any work without a weekend overtime entry is off-shift overtime
    if (hasAnyAssignmentsInWeek || (weekPlan.overtime || []).length > 0) {
      return {
        status: 'off_shift',
        plannedShift: assigned,
        label: 'Hafta Sonu (Plan Dışı)',
      };
    }
    return { status: 'unscheduled', plannedShift: null, label: 'Plansız' };
  }

  if (!assigned) {
    return { status: 'unscheduled', plannedShift: null, label: 'Plansız' };
  }

  if (assigned === 'g0818' && targetShiftId === 'v2') {
    return {
      status: 'planned_shift',
      plannedShift: 'v2',
      label: 'Gündüz (08:00–18:00)',
    };
  }

  if (assigned === targetShiftId) {
    return {
      status: 'planned_shift',
      plannedShift: targetShiftId,
      label: SHIFT_SLOT_META[targetShiftId].shortLabel,
    };
  }

  return {
    status: 'off_shift',
    plannedShift: assigned,
    label:
      assigned === 'off'
        ? 'İzinli (Plan Dışı)'
        : `Planı: ${SHIFT_SLOT_META[assigned].shortLabel}`,
  };
}

/**
 * Returns a compact badge summary of what an operator is scheduled to do right now (or today).
 */
export function getOperatorTodayScheduleTag(
  config: ShiftScheduleConfig | null | undefined,
  operatorId: string,
  now: Date = new Date(),
  liveShiftId?: PlantShiftId,
): {
  isOnDutyNow: boolean;
  isOvertimeNow: boolean;
  shortTag: string;
  plannedShift: ShiftSlotCode | null;
} | null {
  if (!config || !config.weeks) return null;
  const weekStartIso = getWeekMondayIso(now, 0);
  const weekPlan = config.weeks[weekStartIso];
  if (!weekPlan) return null;

  const h = now.getHours();
  const currentShiftId: PlantShiftId = liveShiftId ?? (h < 8 ? 'v1' : h < 16 ? 'v2' : 'v3');
  const todayIso = toLocalIsoDate(now);
  const jsDay = now.getDay();
  const isWeekend = jsDay === 0 || jsDay === 6;

  const todayOvertime = (weekPlan.overtime || []).find(
    (o) => o.operatorId === operatorId && o.dateIso === todayIso,
  );
  if (todayOvertime) {
    if (todayOvertime.shift === 'g0818') {
      const onNow = h >= 8 && h < 18;
      return {
        isOnDutyNow: onNow,
        isOvertimeNow: onNow,
        shortTag: '08-18',
        plannedShift: 'g0818',
      };
    }
    const onNow = todayOvertime.shift === currentShiftId;
    return {
      isOnDutyNow: onNow,
      isOvertimeNow: onNow,
      shortTag: `Mesai ${SHIFT_SLOT_META[todayOvertime.shift].shortLabel.replace('. Vardiya', '. Vrd')}`,
      plannedShift: todayOvertime.shift,
    };
  }

  if (isWeekend) {
    return {
      isOnDutyNow: false,
      isOvertimeNow: false,
      shortTag: 'Hafta Sonu',
      plannedShift: 'off',
    };
  }

  const assigned = weekPlan.assignments?.[operatorId];
  if (!assigned) return null;

  if (assigned === 'off') {
    return {
      isOnDutyNow: false,
      isOvertimeNow: false,
      shortTag: 'İzinli',
      plannedShift: 'off',
    };
  }

  if (assigned === 'g0818') {
    return {
      isOnDutyNow: h >= 8 && h < 18,
      isOvertimeNow: false,
      shortTag: '08-18',
      plannedShift: 'g0818',
    };
  }

  return {
    isOnDutyNow: assigned === currentShiftId,
    isOvertimeNow: false,
    shortTag: SHIFT_SLOT_META[assigned].shortLabel.replace('. Vardiya', '. Vrd'),
    plannedShift: assigned,
  };
}

export type ScheduleReportScope = 'this_week' | 'next_week' | 'both_weeks';

export function isValidEmailAddress(email: string): boolean {
  const cleaned = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(cleaned) && cleaned.length <= 160;
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sortOperatorsForReport(ops: MaintenanceOperator[]): MaintenanceOperator[] {
  const order: Record<Discipline, number> = {
    Mekanik: 0,
    Elektrik: 1,
    Teknisyen: 2,
    Admin: 3,
  };
  return [...ops].sort((a, b) => {
    const diff = (order[a.discipline] ?? 9) - (order[b.discipline] ?? 9);
    if (diff !== 0) return diff;
    return a.name.localeCompare(b.name, 'tr');
  });
}

export function sortOvertimeEntries(entries: WeekendOvertimeEntry[]): WeekendOvertimeEntry[] {
  const shiftRank: Record<'v1' | 'v2' | 'v3' | 'g0818', number> = {
    v1: 1,
    v2: 2,
    g0818: 2.5,
    v3: 3,
  };
  return [...entries].sort((a, b) => {
    if (a.dateIso !== b.dateIso) return a.dateIso.localeCompare(b.dateIso);
    if (a.shift !== b.shift) return shiftRank[a.shift] - shiftRank[b.shift];
    return a.operatorName.localeCompare(b.operatorName, 'tr');
  });
}

export interface BuiltScheduleReport {
  subject: string;
  plainText: string;
  htmlBody: string;
  weekBlocks: {
    title: string;
    weekStartIso: string;
    rangeLabel: string;
    weekdayRangeLabel: string;
    shifts: {
      shiftId: PlantShiftId | 'g0818';
      label: string;
      hours: string;
      operators: MaintenanceOperator[];
    }[];
    offOperators: MaintenanceOperator[];
    overtime: WeekendOvertimeEntry[];
    note: string;
  }[];
}

export function buildShiftScheduleReport(input: {
  config: ShiftScheduleConfig;
  operators: MaintenanceOperator[];
  scope: ScheduleReportScope;
  includeCurrentWeekendOvertime?: boolean;
  now?: Date;
  preparedBy?: string;
}): BuiltScheduleReport {
  const now = input.now ?? new Date();
  const thisWeekIso = getWeekMondayIso(now, 0);
  const nextWeekIso = getWeekMondayIso(now, 1);

  const selectedWeeks: { title: string; iso: string }[] =
    input.scope === 'this_week'
      ? [{ title: 'Bu Hafta Vardiya ve Mesai Planı', iso: thisWeekIso }]
      : input.scope === 'next_week'
        ? [{ title: 'Önümüzdeki Hafta Vardiya ve Mesai Planı', iso: nextWeekIso }]
        : [
            { title: '1. Hafta (Bu Hafta)', iso: thisWeekIso },
            { title: '2. Hafta (Önümüzdeki Hafta)', iso: nextWeekIso },
          ];

  const allPersonnel = sortOperatorsForReport(input.operators);

  const thisWeekSatIso = getDateIsoForWeekDay(thisWeekIso, 'sat');
  const thisWeekSunIso = getDateIsoForWeekDay(thisWeekIso, 'sun');

  const weekBlocks = selectedWeeks.map((w) => {
    const plan = getWeeklyPlanOrEmpty(input.config, w.iso);
    const baseShiftIds: (PlantShiftId | 'g0818')[] = ['v1', 'v2', 'v3', 'g0818'];
    const shifts = baseShiftIds
      .map((shiftId) => ({
        shiftId,
        label: SHIFT_SLOT_META[shiftId].label,
        hours: SHIFT_SLOT_META[shiftId].hours,
        operators: allPersonnel.filter((op) => plan.assignments[op.id] === shiftId),
      }))
      .filter((sh) => sh.shiftId !== 'g0818' || sh.operators.length > 0);
    const offOperators = allPersonnel.filter((op) => plan.assignments[op.id] === 'off');

    let combinedOvertime = [...(plan.overtime || [])];
    if (
      input.scope === 'next_week' &&
      input.includeCurrentWeekendOvertime &&
      w.iso === nextWeekIso
    ) {
      const thisWeekPlan = getWeeklyPlanOrEmpty(input.config, thisWeekIso);
      const currentWeekendOt = (thisWeekPlan.overtime || []).filter(
        (ot) =>
          ot.day === 'sat' ||
          ot.day === 'sun' ||
          ot.dateIso === thisWeekSatIso ||
          ot.dateIso === thisWeekSunIso,
      );
      const existingIds = new Set(combinedOvertime.map((e) => e.id));
      for (const ot of currentWeekendOt) {
        if (!existingIds.has(ot.id)) {
          combinedOvertime.push(ot);
          existingIds.add(ot.id);
        }
      }
    }

    const overtime = sortOvertimeEntries(combinedOvertime);
    return {
      title: w.title,
      weekStartIso: w.iso,
      rangeLabel: formatWeekRangeTr(w.iso),
      weekdayRangeLabel: formatWeekdayRangeTr(w.iso),
      shifts,
      offOperators,
      overtime,
      note: (plan.note || '').trim(),
    };
  });

  const subject =
    input.scope === 'this_week'
      ? `Bakım Vardiya ve Mesai Planı — Bu Hafta (${formatWeekRangeTr(thisWeekIso)})`
      : input.scope === 'next_week'
        ? `Bakım Vardiya ve Mesai Planı — Önümüzdeki Hafta (${formatWeekRangeTr(nextWeekIso)})`
        : `2 Haftalık Bakım Vardiya ve Mesai Planı (${formatIsoToShortTrDate(thisWeekIso)} – ${formatIsoToTrDate(getDateIsoForWeekDay(nextWeekIso, 'sun'))})`;

  const lines: string[] = [subject, '=================================================='];
  if (input.preparedBy) {
    lines.push(`Hazırlayan: ${input.preparedBy}`);
  }
  lines.push(`Tarih: ${formatIsoToTrDate(toLocalIsoDate(now))}`);
  lines.push('');

  for (const block of weekBlocks) {
    lines.push(`${block.title} (${block.rangeLabel})`);
    lines.push('--------------------------------------------------');
    lines.push(`Hafta İçi Vardiyalar (${block.weekdayRangeLabel}):`);
    for (const sh of block.shifts) {
      const names =
        sh.operators.length > 0
          ? sh.operators.map((op) => `${op.name} (${op.discipline})`).join(', ')
          : 'Atama yok';
      lines.push(`  • ${sh.label} [${sh.hours}]: ${names}`);
    }
    if (block.offOperators.length > 0) {
      lines.push(
        `  • İzinli / Plan Dışı: ${block.offOperators.map((op) => op.name).join(', ')}`,
      );
    }
    lines.push('');
    lines.push('Hafta Sonu / Ek Mesai Planı:');
    if (block.overtime.length === 0) {
      lines.push('  • Planlanmış mesai yok.');
    } else {
      for (const ot of block.overtime) {
        const dayLabel = SCHEDULE_DAY_MAP[ot.day]?.label || ot.day;
        const shiftMeta = SHIFT_SLOT_META[ot.shift];
        lines.push(
          `  • ${formatIsoToTrDate(ot.dateIso)} (${dayLabel}) · ${shiftMeta.shortLabel} [${shiftMeta.hours}] — ${ot.operatorName} (${ot.discipline})${ot.note ? ` — ${ot.note}` : ''}`,
        );
      }
    }
    if (block.note) {
      lines.push('');
      lines.push(`Not: ${block.note}`);
    }
    lines.push('');
  }

  const htmlSections = weekBlocks
    .map((block) => {
      const shiftRows = block.shifts
        .map((sh) => {
          const opsHtml =
            sh.operators.length > 0
              ? sh.operators
                  .map(
                    (op) =>
                      `<span style="display:inline-block;margin:2px 6px 2px 0;padding:3px 8px;border:1px solid #cbd5e1;border-radius:4px;background:#f8fafc;font-size:12px;"><strong>${escapeHtml(
                        op.name,
                      )}</strong> <span style="color:#64748b;">(${escapeHtml(
                        op.discipline,
                      )})</span></span>`,
                  )
                  .join('')
              : '<span style="color:#94a3b8;font-size:12px;">Atama yapılmadı</span>';
          return `<tr>
            <td style="padding:10px 12px;border:1px solid #cbd5e1;font-weight:700;background:#f8fafc;width:210px;vertical-align:top;">
              <div>${escapeHtml(sh.label)}</div>
              <div style="font-size:11px;font-weight:400;color:#475569;margin-top:2px;">${escapeHtml(sh.hours)}</div>
            </td>
            <td style="padding:10px 12px;border:1px solid #cbd5e1;vertical-align:top;">${opsHtml}</td>
            <td style="padding:10px 12px;border:1px solid #cbd5e1;text-align:center;font-weight:700;width:64px;vertical-align:top;">${sh.operators.length}</td>
          </tr>`;
        })
        .join('');

      const offRow =
        block.offOperators.length > 0
          ? `<tr>
              <td style="padding:8px 12px;border:1px solid #cbd5e1;font-weight:600;background:#f8fafc;color:#475569;">İzinli / Plan Dışı</td>
              <td colspan="2" style="padding:8px 12px;border:1px solid #cbd5e1;font-size:12px;color:#475569;">${block.offOperators
                .map((op) => escapeHtml(op.name))
                .join(', ')}</td>
            </tr>`
          : '';

      const overtimeRows =
        block.overtime.length > 0
          ? block.overtime
              .map((ot) => {
                const dayLabel = SCHEDULE_DAY_MAP[ot.day]?.label || ot.day;
                const shiftMeta = SHIFT_SLOT_META[ot.shift];
                return `<tr>
                  <td style="padding:8px 10px;border:1px solid #cbd5e1;font-size:12px;white-space:nowrap;"><strong>${escapeHtml(
                    formatIsoToTrDate(ot.dateIso),
                  )}</strong> (${escapeHtml(dayLabel)})</td>
                  <td style="padding:8px 10px;border:1px solid #cbd5e1;font-size:12px;white-space:nowrap;">${escapeHtml(
                    shiftMeta.shortLabel,
                  )} (${escapeHtml(shiftMeta.hours)})</td>
                  <td style="padding:8px 10px;border:1px solid #cbd5e1;font-size:12px;font-weight:700;">${escapeHtml(
                    ot.operatorName,
                  )}</td>
                  <td style="padding:8px 10px;border:1px solid #cbd5e1;font-size:12px;">${escapeHtml(
                    ot.discipline,
                  )}</td>
                  <td style="padding:8px 10px;border:1px solid #cbd5e1;font-size:12px;color:#475569;">${escapeHtml(
                    ot.note || '—',
                  )}</td>
                </tr>`;
              })
              .join('')
          : `<tr><td colspan="5" style="padding:10px 12px;border:1px solid #cbd5e1;font-size:12px;color:#64748b;text-align:center;">Bu hafta için planlanmış hafta sonu / ek mesai bulunmuyor.</td></tr>`;

      const noteHtml = block.note
        ? `<div style="margin-top:8px;padding:8px 12px;background:#fefce8;border:1px solid #fde047;border-radius:6px;font-size:12px;color:#713f12;"><strong>Not:</strong> ${escapeHtml(
            block.note,
          )}</div>`
        : '';

      return `<div style="margin-bottom:24px;">
        <h2 style="margin:0 0 4px 0;font-size:16px;color:#0f172a;">${escapeHtml(block.title)}</h2>
        <div style="margin:0 0 10px 0;font-size:12px;color:#475569;">Dönem: <strong>${escapeHtml(
          block.rangeLabel,
        )}</strong></div>

        <table style="width:100%;border-collapse:collapse;margin-bottom:14px;">
          <thead>
            <tr style="background:#0f172a;color:#ffffff;font-size:12px;">
              <th style="padding:8px 12px;border:1px solid #0f172a;text-align:left;">Vardiya (Pzt – Cum)</th>
              <th style="padding:8px 12px;border:1px solid #0f172a;text-align:left;">Görevli Bakım Operatörleri</th>
              <th style="padding:8px 12px;border:1px solid #0f172a;text-align:center;">Kişi</th>
            </tr>
          </thead>
          <tbody>
            ${shiftRows}
            ${offRow}
          </tbody>
        </table>

        <h3 style="margin:0 0 6px 0;font-size:13px;color:#92400e;">Hafta Sonu &amp; Ek Mesai Listesi</h3>
        <table style="width:100%;border-collapse:collapse;">
          <thead>
            <tr style="background:#fef3c7;color:#78350f;font-size:12px;">
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;">Tarih / Gün</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;">Vardiya</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;">Operatör</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;">Bölüm</th>
              <th style="padding:7px 10px;border:1px solid #cbd5e1;text-align:left;">Açıklama</th>
            </tr>
          </thead>
          <tbody>
            ${overtimeRows}
          </tbody>
        </table>
        ${noteHtml}
      </div>`;
    })
    .join('');

  const htmlBody = `<div style="font-family:Arial,Helvetica,sans-serif;color:#0f172a;max-width:780px;margin:0 auto;padding:16px;">
    <div style="border-bottom:2px solid #0f172a;padding-bottom:10px;margin-bottom:16px;">
      <div style="font-size:18px;font-weight:700;color:#0f172a;">Bakım Takip — Vardiya ve Mesai Planı</div>
      <div style="font-size:12px;color:#475569;margin-top:4px;">
        Oluşturma: ${escapeHtml(formatIsoToTrDate(toLocalIsoDate(now)))}${
          input.preparedBy ? ` · Hazırlayan: ${escapeHtml(input.preparedBy)}` : ''
        }
      </div>
    </div>
    ${htmlSections}
    <div style="margin-top:16px;padding-top:10px;border-top:1px solid #e2e8f0;font-size:11px;color:#64748b;">
      Bu rapor Bakım Takip sistemi üzerinden otomatik oluşturulmuştur.
    </div>
  </div>`;

  return {
    subject,
    plainText: lines.join('\n'),
    htmlBody,
    weekBlocks,
  };
}
