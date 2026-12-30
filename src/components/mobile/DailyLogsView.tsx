import { ClipboardList } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatTrDateAndTime, formatTrDuration, formatTrTime } from '../../lib/googleSheets';
import {
  formatShortOperatorName,
  isJobTypeVisibleForDiscipline,
  sameOperatorName,
} from '../../lib/maintenanceService';
import type {
  ArchivedFaultRecord,
  MaintenanceOperator,
  PerformanceLogRecord,
} from '../../types/app';

interface DailyLogsViewProps {
  currentOperator: MaintenanceOperator;
  operators?: MaintenanceOperator[];
  archivedFaults: ArchivedFaultRecord[];
  performanceLogs: PerformanceLogRecord[];
}

type DayScope = 'today' | 'yesterday';
type ViewMode = 'operator' | 'timeline';

type ActionBadgeMeta = {
  label: string;
  color: string;
  bg: string;
};

interface UnifiedDailyLogItem {
  id: string;
  kind: 'closed' | 'pause' | 'break';
  operatorName: string;
  machine: string;
  costCenter: string;
  shift: string;
  jobType: string;
  timeRange: string;
  shortTime: string;
  durationMinutes: number;
  durationText: string;
  operatorBadge: string;
  detailLine: string;
  summaryText: string;
  actionMeta: ActionBadgeMeta;
  jobTypeColor: string;
  openedAtText: string;
  openedBy: string;
  description: string;
  faultReason: string;
  downtimeReason: string;
  workDone: string;
  replacedParts: string;
  timestampMs: number;
}

function isSameCalendarDay(date: Date | null, target: Date): boolean {
  if (!date || Number.isNaN(date.getTime())) return false;
  return (
    date.getFullYear() === target.getFullYear() &&
    date.getMonth() === target.getMonth() &&
    date.getDate() === target.getDate()
  );
}

function normalizeShiftLabel(rawShift: string | null | undefined, refDate: Date | null): string {
  const cleaned = (rawShift ?? '').trim();
  const upper = cleaned.toLocaleUpperCase('tr-TR');

  if (upper && upper !== '-') {
    if (upper.includes('1. VARD') || upper.includes('1.VARD') || upper === '1' || upper === 'V1') {
      return '1. Vardiya';
    }
    if (upper.includes('2. VARD') || upper.includes('2.VARD') || upper === '2' || upper === 'V2') {
      return '2. Vardiya';
    }
    if (upper.includes('3. VARD') || upper.includes('3.VARD') || upper === '3' || upper === 'V3') {
      return '3. Vardiya';
    }
    if (
      upper.includes('00:00') ||
      upper.includes('00-08') ||
      upper.includes('00–08') ||
      upper.includes('GECE')
    ) {
      return '1. Vardiya';
    }
    if (
      upper.includes('08:00') ||
      upper.includes('08-16') ||
      upper.includes('08–16') ||
      upper.includes('GÜNDÜZ') ||
      upper.includes('GUNDUZ') ||
      upper.includes('SABAH')
    ) {
      return '2. Vardiya';
    }
    if (
      upper.includes('16:00') ||
      upper.includes('16-24') ||
      upper.includes('16–24') ||
      upper.includes('AKŞAM') ||
      upper.includes('AKSAM') ||
      upper.includes('ÖĞLE') ||
      upper.includes('OGLE')
    ) {
      return '3. Vardiya';
    }
    if (upper.includes('1')) return '1. Vardiya';
    if (upper.includes('2')) return '2. Vardiya';
    if (upper.includes('3')) return '3. Vardiya';
    return cleaned;
  }

  if (refDate && !Number.isNaN(refDate.getTime())) {
    const h = refDate.getHours();
    if (h >= 0 && h < 8) return '1. Vardiya';
    if (h >= 8 && h < 16) return '2. Vardiya';
    return '3. Vardiya';
  }

  return 'Diğer Vardiya';
}

function getShiftSortRank(shift: string): number {
  if (shift === '1. Vardiya') return 0;
  if (shift === '2. Vardiya') return 1;
  if (shift === '3. Vardiya') return 2;
  return 3;
}

function getJobTypeAccent(jobType: string): string {
  const up = (jobType || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ELEKTRİK') || up.includes('ELEKTRIK') || up.includes('OTOMASYON') || up.includes('PLC')) {
    return '#FFFF00';
  }
  if (up.includes('MEKANİK') || up.includes('MEKANIK') || up.includes('HİDROLİK') || up.includes('PNÖMATİK')) {
    return '#4CB8C4';
  }
  if (up.includes('GÜVENL') || up.includes('GUVENL') || up.includes('İSG') || up.includes('ISG')) {
    return '#FB7185';
  }
  if (up.includes('PLANLI')) {
    return '#F59E0B';
  }
  if (up.includes('TEKRAR') || up.includes('EKRAR')) {
    return '#C084FC';
  }
  if (up.includes('MOLA')) {
    return '#FBBF24';
  }
  return '#94A3B8';
}

function getJobTypeFilterKey(jobType: string): 'ELK' | 'MEK' | 'PLN' | 'ISG' | 'DIG' {
  const up = (jobType || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ELEKTRİK') || up.includes('ELEKTRIK') || up.includes('OTOMASYON') || up.includes('PLC')) {
    return 'ELK';
  }
  if (up.includes('MEKANİK') || up.includes('MEKANIK') || up.includes('HİDROLİK') || up.includes('PNÖMATİK')) {
    return 'MEK';
  }
  if (up.includes('PLANLI')) return 'PLN';
  if (up.includes('GÜVENL') || up.includes('GUVENL') || up.includes('İSG') || up.includes('ISG')) {
    return 'ISG';
  }
  return 'DIG';
}

function classifyActionBadge(action: string, isClosed: boolean, isHelper: boolean, isBreak: boolean): ActionBadgeMeta {
  if (isBreak) {
    return { label: 'MOLA', color: '#FBBF24', bg: 'rgba(251,191,36,0.16)' };
  }
  if (isClosed) {
    return { label: 'KAPATTI', color: '#46D678', bg: 'rgba(70,214,120,0.16)' };
  }
  const up = (action || '').toLocaleUpperCase('tr-TR');
  if (up.includes('ACİL') || up.includes('ACIL')) {
    return { label: 'ACİL', color: '#FB7185', bg: 'rgba(251,113,133,0.16)' };
  }
  if (up.includes('VARDİYA') || up.includes('VARDIYA')) {
    return { label: 'VARDİYA', color: '#A5B4FC', bg: 'rgba(165,180,252,0.16)' };
  }
  if (up.includes('DEVRET') || up.includes('DEVR')) {
    return { label: 'DEVİR', color: '#A5B4FC', bg: 'rgba(165,180,252,0.16)' };
  }
  if (up.includes('PARÇA') || up.includes('PARCA')) {
    return { label: 'PARÇA', color: '#FB923C', bg: 'rgba(251,146,60,0.16)' };
  }
  if (up.includes('DIŞ SERVİS') || up.includes('DIS SERVIS') || up.includes('SERVİS')) {
    return { label: 'SERVİS', color: '#FB923C', bg: 'rgba(251,146,60,0.16)' };
  }
  if (up.includes('MOLA') || up.includes('ÇAY') || up.includes('YEMEK')) {
    return { label: 'MOLA', color: '#FBBF24', bg: 'rgba(251,191,36,0.16)' };
  }
  if (isHelper || up.includes('YARDIMCI')) {
    return { label: 'YARDIMCI', color: '#2DD4BF', bg: 'rgba(45,212,191,0.16)' };
  }
  if (up.includes('ONAY')) {
    return { label: 'ONAY', color: '#F59E0B', bg: 'rgba(245,158,11,0.16)' };
  }
  return { label: 'MÜDAHALE', color: '#4CB8C4', bg: 'rgba(76,184,196,0.16)' };
}

function extractHelperNote(action: string): string {
  const m = String(action || '').match(/YARDIMCI\s+OLDU\s*:\s*(.+)$/i);
  return m && m[1] ? m[1].trim() : '';
}

function shortJobTypeTag(jobType: string): string {
  const key = getJobTypeFilterKey(jobType);
  if (key === 'ELK') return 'ELK';
  if (key === 'MEK') return 'MEK';
  if (key === 'PLN') return 'PLN';
  if (key === 'ISG') return 'İSG';
  return 'DİĞ';
}

function parseMinutesFromText(raw: string): number {
  const s = String(raw || '').toLowerCase();
  const hMatch = s.match(/(\d+)\s*saat/);
  const mMatch = s.match(/(\d+)\s*dk/);
  let total = 0;
  if (hMatch) total += Number(hMatch[1]) * 60;
  if (mMatch) total += Number(mMatch[1]);
  return Number.isFinite(total) ? total : 0;
}

function stripDurationsForOperator(text: string): string {
  return String(text || '')
    .replace(/\s*\(\s*<?\d+\s*(?:dk|saat(?:\s*\d+\s*dk)?)\s*\)/gi, '')
    .trim();
}

function mapDisciplineToFilterKey(discipline: string | null | undefined): 'ELK' | 'MEK' | 'OTHER' {
  const up = (discipline ?? '').trim().toLocaleUpperCase('tr-TR');
  if (up.includes('ELEKTR') || up.includes('OTOMASYON') || up.includes('PLC')) return 'ELK';
  if (
    up.includes('MEKAN') ||
    up.includes('HİDROL') ||
    up.includes('HIDROL') ||
    up.includes('PNÖMAT') ||
    up.includes('PNOMAT')
  ) {
    return 'MEK';
  }
  return 'OTHER';
}

export function DailyLogsView({
  currentOperator,
  operators = [],
  archivedFaults,
  performanceLogs,
}: DailyLogsViewProps) {
  const isAdmin =
    currentOperator.role === 'admin' || currentOperator.discipline === 'Admin';
  const [dayScope, setDayScope] = useState<DayScope>('today');
  const [viewMode, setViewMode] = useState<ViewMode>('operator');
  const [selectedShift, setSelectedShift] = useState<string>('ALL');
  const [selectedOpDiscipline, setSelectedOpDiscipline] = useState<'ALL' | 'ELK' | 'MEK'>('ALL');
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});

  const getOperatorDisciplineKey = (operatorName: string): 'ELK' | 'MEK' | 'OTHER' => {
    const matched = operators.find((op) => sameOperatorName(op.name, operatorName));
    if (matched) return mapDisciplineToFilterKey(matched.discipline);
    if (sameOperatorName(currentOperator.name, operatorName)) {
      return mapDisciplineToFilterKey(currentOperator.discipline);
    }
    return 'OTHER';
  };

  const targetDate = useMemo(() => {
    const d = new Date();
    if (dayScope === 'yesterday') {
      d.setDate(d.getDate() - 1);
    }
    return d;
  }, [dayScope]);

  // Flat timeline items (newest first, deduped against archived faults)
  const timelineItems = useMemo(() => {
    const items: UnifiedDailyLogItem[] = [];
    const closedMachineKeys = new Set<string>();

    for (const rec of archivedFaults) {
      if (!isSameCalendarDay(rec.closedAt, targetDate)) continue;
      const row = rec.row ?? [];
      const jobType = (row[5] && row[5] !== '-' ? row[5] : 'GENEL ARIZA').trim();

      if (
        !isJobTypeVisibleForDiscipline(jobType, currentOperator.discipline) &&
        !sameOperatorName(rec.closedBy, currentOperator.name)
      ) {
        continue;
      }

      const shift = normalizeShiftLabel(row[4], rec.closedAt);
      const machine = (rec.machine || row[3] || 'Bilinmeyen Makine').trim();
      const bakimLogu = (
        row[8] && row[8] !== '-'
          ? row[8]
          : `${formatShortOperatorName(rec.closedBy)} - ARIZAYI KAPATTI`
      ).trim();

      const helperLines = bakimLogu
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l && !l.toLocaleUpperCase('tr-TR').includes('KAPATTI'));
      const operatorBadge = `${formatShortOperatorName(rec.closedBy)}${
        helperLines.length > 0 ? ` +${helperLines.length}` : ''
      }`;
      const workDone = (row[14] && row[14] !== '-' ? row[14] : '').trim();
      const description = (row[6] && row[6] !== '-' ? row[6] : '').trim();
      const durationText = (row[11] && row[11] !== '-' ? row[11] : '0 dk').trim();

      closedMachineKeys.add(`${machine.toLocaleUpperCase('tr-TR')}::${shift}`);

      items.push({
        id: `arch-${rec.id}`,
        kind: 'closed',
        operatorName: rec.closedBy || 'Operatör',
        machine,
        costCenter: (rec.costCenter || row[2] || '').trim(),
        shift,
        jobType,
        timeRange: (row[10] && row[10] !== '-' ? row[10] : rec.closedAt ? formatTrTime(rec.closedAt) : '-').trim(),
        shortTime: rec.closedAt ? formatTrTime(rec.closedAt) : '-',
        durationMinutes: parseMinutesFromText(durationText),
        durationText,
        operatorBadge,
        detailLine: workDone || description || '',
        summaryText: bakimLogu,
        actionMeta: classifyActionBadge('KAPATTI', true, false, false),
        jobTypeColor: getJobTypeAccent(jobType),
        openedAtText: (row[0] && row[0] !== '-' ? row[0] : '-').trim(),
        openedBy: (row[1] && row[1] !== '-' ? row[1] : '-').trim(),
        description,
        downtimeReason: (row[12] && row[12] !== '-' ? row[12] : '-').trim(),
        faultReason: (row[13] && row[13] !== '-' ? row[13] : '-').trim(),
        workDone,
        replacedParts: (row[15] && row[15] !== '-' ? row[15] : '-').trim(),
        timestampMs: rec.closedAt?.getTime() ?? 0,
      });
    }

    for (const log of performanceLogs) {
      if (log.role === 'Mola') continue;
      if (!isSameCalendarDay(log.createdAt, targetDate)) continue;
      const upperAction = log.action.trim().toLocaleUpperCase('tr-TR');
      if (upperAction === 'ARIZAYI KAPATTI' || upperAction === 'YARDIMI TAMAMLADI') continue;
      const helperNote = extractHelperNote(log.action);
      if (log.minutes <= 0 && !helperNote) continue;

      const jobType = (log.jobType || 'GENEL ARIZA').trim();
      if (
        !isJobTypeVisibleForDiscipline(jobType, currentOperator.discipline) &&
        !sameOperatorName(log.operator, currentOperator.name)
      ) {
        continue;
      }

      const shift = normalizeShiftLabel(log.shift, log.createdAt);
      const machine = (log.machine || 'Bilinmeyen Makine').trim();
      const isHelper = log.role === 'Yardımcı';

      if (closedMachineKeys.has(`${machine.toLocaleUpperCase('tr-TR')}::${shift}`)) continue;

      const actionMeta = classifyActionBadge(upperAction, false, isHelper, false);
      const labelAction = isHelper ? 'YARDIMCI OLDU' : upperAction;
      const durText = log.minutes <= 0 ? '<1 dk' : formatTrDuration(log.minutes);

      items.push({
        id: `perf-${log.id}`,
        kind: 'pause',
        operatorName: log.operator || 'Operatör',
        machine,
        costCenter: log.costCenter || '',
        shift,
        jobType,
        timeRange: log.createdAt ? formatTrTime(log.createdAt) : '-',
        shortTime: log.createdAt ? formatTrTime(log.createdAt) : '-',
        durationMinutes: Math.max(0, Math.round(log.minutes)),
        durationText: durText,
        operatorBadge: formatShortOperatorName(log.operator),
        detailLine: helperNote || labelAction,
        summaryText: `${formatShortOperatorName(log.operator)} - ${
          helperNote ? `YARDIMCI OLDU: ${helperNote}` : labelAction
        } (${durText})`,
        actionMeta,
        jobTypeColor: getJobTypeAccent(jobType),
        openedAtText: formatTrDateAndTime(log.createdAt),
        openedBy: '-',
        description: '',
        downtimeReason: '-',
        faultReason: '-',
        workDone: helperNote,
        replacedParts: '-',
        timestampMs: log.createdAt?.getTime() ?? 0,
      });
    }

    return items.sort((a, b) => b.timestampMs - a.timestampMs);
  }, [archivedFaults, performanceLogs, targetDate, currentOperator.discipline, currentOperator.name]);

  // Per-operator complete day movement list (every log including helper exits, closures & breaks — sorted chronologically!)
  const operatorMovements = useMemo(() => {
    const byOp = new Map<string, { name: string; items: UnifiedDailyLogItem[]; workMinutes: number; lastTs: number }>();

    const archivedByFaultId = new Map<string, ArchivedFaultRecord>();
    for (const rec of archivedFaults) {
      if (rec.faultId) archivedByFaultId.set(rec.faultId, rec);
    }

    for (const log of performanceLogs) {
      if (!isSameCalendarDay(log.createdAt, targetDate)) continue;
      const isBreak = log.role === 'Mola';
      const isHelper = log.role === 'Yardımcı';
      const upperAction = log.action.trim().toLocaleUpperCase('tr-TR');
      const isClosed = upperAction === 'ARIZAYI KAPATTI';
      const helperNote = extractHelperNote(log.action);

      if (!isBreak && !isClosed && log.minutes <= 0 && !helperNote) continue;

      const jobType = isBreak ? 'MOLA' : (log.jobType || 'GENEL ARIZA').trim();
      if (
        !isBreak &&
        !isJobTypeVisibleForDiscipline(jobType, currentOperator.discipline) &&
        !sameOperatorName(log.operator, currentOperator.name)
      ) {
        continue;
      }

      const shift = normalizeShiftLabel(log.shift, log.createdAt);
      if (selectedShift !== 'ALL' && shift !== selectedShift) continue;

      const opName = (log.operator || 'Operatör').trim();
      if (
        selectedOpDiscipline !== 'ALL' &&
        getOperatorDisciplineKey(opName) !== selectedOpDiscipline
      ) {
        continue;
      }
      const opKey = opName.toLocaleUpperCase('tr-TR');
      const matchedArch = log.faultId ? archivedByFaultId.get(log.faultId) : undefined;
      const archRow = matchedArch?.row ?? [];
      const workDone = isClosed && archRow[14] && archRow[14] !== '-' ? archRow[14].trim() : helperNote;
      const desc = isClosed && archRow[6] && archRow[6] !== '-' ? archRow[6].trim() : '';
      const mins = Math.max(0, Math.round(log.minutes || 0));
      const durText = mins <= 0 ? '<1 dk' : formatTrDuration(mins);
      const startDate =
        log.createdAt && mins > 0
          ? new Date(log.createdAt.getTime() - mins * 60000)
          : log.createdAt;
      const timeRange =
        log.createdAt && startDate && mins > 0
          ? `${formatTrTime(startDate)} – ${formatTrTime(log.createdAt)}`
          : log.createdAt
            ? formatTrTime(log.createdAt)
            : '-';

      const item: UnifiedDailyLogItem = {
        id: `op-${log.id}`,
        kind: isBreak ? 'break' : isClosed ? 'closed' : 'pause',
        operatorName: opName,
        machine: isBreak ? (upperAction.includes('YEMEK') ? 'YEMEK MOLASI' : 'ÇAY MOLASI') : (log.machine || 'Makine').trim(),
        costCenter: log.costCenter || '',
        shift,
        jobType,
        timeRange,
        shortTime: log.createdAt ? formatTrTime(log.createdAt) : '-',
        durationMinutes: isBreak ? 0 : mins,
        durationText: durText,
        operatorBadge: formatShortOperatorName(opName),
        detailLine: isBreak ? (log.machine || '') : (workDone || desc || (isHelper ? 'Yardımcı Destek' : upperAction)),
        summaryText: `${formatShortOperatorName(opName)} - ${
          helperNote ? `YARDIMCI OLDU: ${helperNote}` : upperAction
        } (${durText})`,
        actionMeta: classifyActionBadge(upperAction, isClosed, isHelper, isBreak),
        jobTypeColor: getJobTypeAccent(jobType),
        openedAtText: formatTrDateAndTime(log.createdAt),
        openedBy: (archRow[1] && archRow[1] !== '-' ? archRow[1] : '-').trim(),
        description: desc,
        downtimeReason: (archRow[12] && archRow[12] !== '-' ? archRow[12] : '-').trim(),
        faultReason: (archRow[13] && archRow[13] !== '-' ? archRow[13] : '-').trim(),
        workDone,
        replacedParts: (archRow[15] && archRow[15] !== '-' ? archRow[15] : '-').trim(),
        timestampMs: log.createdAt?.getTime() ?? 0,
      };

      const entry = byOp.get(opKey) ?? { name: opName, items: [], workMinutes: 0, lastTs: 0 };
      entry.items.push(item);
      if (!isBreak) entry.workMinutes += mins;
      if (item.timestampMs > entry.lastTs) entry.lastTs = item.timestampMs;
      byOp.set(opKey, entry);
    }

    return Array.from(byOp.values())
      .map((group) => ({
        ...group,
        // Sort each operator's own movements chronologically (morning -> evening) so day flow reads naturally
        items: group.items.sort((a, b) => a.timestampMs - b.timestampMs),
      }))
      // Sort operator cards with the most recently active operator on top
      .sort((a, b) => b.lastTs - a.lastTs);
  }, [
    archivedFaults,
    performanceLogs,
    targetDate,
    selectedShift,
    selectedOpDiscipline,
    operators,
    currentOperator.discipline,
    currentOperator.name,
  ]);

  const shiftCounts = useMemo(() => {
    const counts = new Map<string, number>([
      ['1. Vardiya', 0],
      ['2. Vardiya', 0],
      ['3. Vardiya', 0],
    ]);
    for (const item of timelineItems) {
      counts.set(item.shift, (counts.get(item.shift) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort(
      (a, b) => getShiftSortRank(a[0]) - getShiftSortRank(b[0]) || a[0].localeCompare(b[0], 'tr'),
    );
  }, [timelineItems]);

  const filteredTimelineItems = useMemo(() => {
    return timelineItems.filter((item) => {
      if (selectedShift !== 'ALL' && item.shift !== selectedShift) return false;
      if (
        selectedOpDiscipline !== 'ALL' &&
        getOperatorDisciplineKey(item.operatorName) !== selectedOpDiscipline
      ) {
        return false;
      }
      return true;
    });
  }, [timelineItems, selectedShift, selectedOpDiscipline, operators, currentOperator.discipline, currentOperator.name]);

  const toggleRow = (id: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const renderRow = (item: UnifiedDailyLogItem, showOperatorBadge: boolean) => {
    const isRowOpen = !!expandedRowIds[item.id];
    return (
      <div key={item.id} className="px-3.5 py-2.5 sm:px-4 transition-colors hover:bg-[#0B1E23]/60">
        <button
          type="button"
          aria-expanded={isRowOpen}
          onClick={() => toggleRow(item.id)}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full border-2"
              style={{
                borderColor: item.jobTypeColor,
                backgroundColor: item.kind === 'closed' ? `${item.jobTypeColor}33` : 'transparent',
              }}
              title={item.jobType}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-1.5">
                <span
                  className="truncate text-[14px] sm:text-[15px] font-bold leading-tight tracking-tight"
                  style={{ color: item.jobTypeColor }}
                >
                  {item.machine}
                </span>
                {item.kind !== 'break' && (
                  <span
                    className="rounded px-1 py-0.5 font-mono text-[9px] font-bold leading-none"
                    style={{
                      color: item.jobTypeColor,
                      background: `${item.jobTypeColor}1F`,
                    }}
                  >
                    {shortJobTypeTag(item.jobType)}
                  </span>
                )}
              </div>
              <div className="mt-1 flex items-center gap-1.5 min-w-0 text-xs leading-snug text-[#7EA5A2]">
                {showOperatorBadge && (
                  <span
                    className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold leading-none"
                    style={{
                      color: item.actionMeta.color,
                      background: item.actionMeta.bg,
                    }}
                  >
                    {item.operatorBadge}
                  </span>
                )}
                {item.detailLine && <span className="truncate">{item.detailLine}</span>}
              </div>
            </div>
          </div>

          <div className="flex shrink-0 flex-col items-end leading-tight font-mono">
            <span
              className="text-[11px] font-extrabold tracking-wide"
              style={{ color: item.actionMeta.color }}
            >
              {item.actionMeta.label}
            </span>
            <span className="mt-0.5 text-[11px] tabular-nums text-[#7EA5A2]">
              {isAdmin
                ? `${viewMode === 'operator' ? item.timeRange : item.shortTime} · ${item.durationText}`
                : item.shortTime}
            </span>
          </div>
        </button>

        {isRowOpen && (
          <div className="mt-2.5 space-y-1.5 border-t border-[#17363C]/80 pt-2.5 pl-5 text-xs text-[#A9C7C4]">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#7EA5A2]">
              <span className="font-semibold text-[#D7E8A5] tabular-nums">
                Saat: {isAdmin ? item.timeRange : item.shortTime}
              </span>
              <span>· {item.shift}</span>
              <span>· {item.jobType}</span>
              {item.costCenter && <span>· {item.costCenter}</span>}
              {item.openedBy !== '-' && (
                <span>· Açan: {formatShortOperatorName(item.openedBy)}</span>
              )}
            </div>
            <pre className="whitespace-pre-wrap rounded-lg border border-[#17363C] bg-[#061114] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[#D7E8A5]/90">
              {isAdmin ? item.summaryText : stripDurationsForOperator(item.summaryText)}
            </pre>
            {item.description && (
              <div className="text-[11px]">
                <span className="text-[#7EA5A2]">Talep: </span>
                <span className="text-zinc-200">{item.description}</span>
              </div>
            )}
            {item.kind === 'closed' && (
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 text-[11px]">
                <div>
                  <span className="text-[#7EA5A2]">Arıza Nedeni: </span>
                  <span className="font-medium text-white">{item.faultReason}</span>
                </div>
                <div>
                  <span className="text-[#7EA5A2]">Duruş Nedeni: </span>
                  <span className="font-medium text-white">{item.downtimeReason}</span>
                </div>
                {item.workDone && (
                  <div className="sm:col-span-2">
                    <span className="text-[#7EA5A2]">Yapılan İş: </span>
                    <span className="text-zinc-100">{item.workDone}</span>
                  </div>
                )}
                {item.replacedParts !== '-' && (
                  <div className="sm:col-span-2">
                    <span className="text-[#7EA5A2]">Değişen Parça: </span>
                    <span className="text-zinc-100">{item.replacedParts}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const totalCountBadge =
    viewMode === 'operator'
      ? `${operatorMovements.length} op`
      : `${filteredTimelineItems.length}`;

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header + View Mode (Operatör / Tüm Akış) + Day Switch (Bugün / Dün) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono">
          <span className="inline-block h-2 w-2 rounded-full bg-[#46D678]" aria-hidden="true" />
          <h2 className="text-sm sm:text-base font-bold tracking-[0.04em] uppercase text-[#D7E8A5]">
            GÜNLÜK LOGLAR
          </h2>
          <span className="rounded bg-[#0D2B31] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[#7EA5A2]">
            {totalCountBadge}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#17363C] bg-[#071417] p-1 font-mono">
            {(
              [
                { id: 'operator', label: 'Operatör' },
                { id: 'timeline', label: 'Akış' },
              ] as const
            ).map((vm) => (
              <button
                key={vm.id}
                type="button"
                onClick={() => setViewMode(vm.id)}
                className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                  viewMode === vm.id
                    ? 'border-[#46D678]/50 bg-[#0B2A1E] text-[#46D678]'
                    : 'border-transparent text-[#7EA5A2] hover:bg-[#0B2024] hover:text-[#D7E8A5]'
                }`}
              >
                {vm.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#17363C] bg-[#071417] p-1 font-mono">
            {(
              [
                { id: 'today', label: 'Bugün' },
                { id: 'yesterday', label: 'Dün' },
              ] as const
            ).map((day) => (
              <button
                key={day.id}
                type="button"
                onClick={() => setDayScope(day.id)}
                className={`min-h-[34px] rounded-lg border px-2.5 text-xs font-bold transition-colors ${
                  dayScope === day.id
                    ? 'border-[#22D3EE]/50 bg-[#0D2B31] text-[#D7E8A5]'
                    : 'border-transparent text-[#7EA5A2] hover:bg-[#0B2024] hover:text-[#D7E8A5]'
                }`}
              >
                {day.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Compact Shift + Job Type Filters */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1 overflow-x-auto no-scrollbar rounded-xl border border-[#17363C] bg-[#071417] p-1 font-mono">
          <button
            type="button"
            onClick={() => setSelectedShift('ALL')}
            className={`shrink-0 min-h-[34px] rounded-lg border px-2.5 text-[11px] font-bold transition-colors ${
              selectedShift === 'ALL'
                ? 'border-[#22D3EE]/50 bg-[#0D2B31] text-[#D7E8A5]'
                : 'border-transparent text-[#7EA5A2] hover:bg-[#0B2024] hover:text-[#D7E8A5]'
            }`}
          >
            Tümü
          </button>
          {shiftCounts.map(([shiftName, count]) => (
            <button
              key={shiftName}
              type="button"
              onClick={() => setSelectedShift(shiftName)}
              className={`shrink-0 min-h-[34px] rounded-lg border px-2.5 text-[11px] font-bold transition-colors ${
                selectedShift === shiftName
                  ? 'border-[#22D3EE]/50 bg-[#0D2B31] text-[#D7E8A5]'
                  : 'border-transparent text-[#7EA5A2] hover:bg-[#0B2024] hover:text-[#D7E8A5]'
              }`}
            >
              {shiftName.replace('. Vardiya', '. Vrd')} ({count})
            </button>
          ))}
        </div>

        <div className="flex gap-1 overflow-x-auto no-scrollbar font-mono">
          {(
            [
              { id: 'ALL', label: 'Hepsi', color: '#D7E8A5' },
              { id: 'ELK', label: 'ELK', color: '#FFFF00' },
              { id: 'MEK', label: 'MEK', color: '#4CB8C4' },
            ] as const
          ).map((jf) => {
            const on = selectedOpDiscipline === jf.id;
            return (
              <button
                key={jf.id}
                type="button"
                onClick={() => setSelectedOpDiscipline(jf.id)}
                className="shrink-0 min-h-[32px] rounded-lg border px-2.5 text-[11px] font-bold transition-colors"
                style={{
                  borderColor: on ? `${jf.color}88` : '#17363C',
                  background: on ? `${jf.color}20` : '#071417',
                  color: on ? jf.color : '#7EA5A2',
                }}
              >
                {jf.id !== 'ALL' && (
                  <span
                    className="mr-1 inline-block h-1.5 w-1.5 rounded-full align-middle"
                    style={{ background: jf.color }}
                    aria-hidden="true"
                  />
                )}
                {jf.label}
              </button>
            );
          })}
        </div>
      </div>

      {/* Mode 1: Per-Operator Chronological Day Movements */}
      {viewMode === 'operator' ? (
        operatorMovements.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#17363C] bg-[#071417] p-7 text-center">
            <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#17363C] bg-[#061114] text-[#7EA5A2]">
              <ClipboardList className="h-5 w-5" aria-hidden="true" />
            </div>
            <p className="mt-2.5 font-mono text-xs text-[#7EA5A2]">
              {dayScope === 'today'
                ? 'Bugün için bu filtrede operatör hareketi bulunmuyor.'
                : 'Dün için bu filtrede operatör hareketi bulunmuyor.'}
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {operatorMovements.map((group) => (
              <section
                key={group.name}
                className="overflow-hidden rounded-2xl border border-[#17363C] bg-[#071417]"
              >
                <div className="flex items-center justify-between gap-2 border-b border-[#17363C] bg-[#0A1B1F] px-3.5 py-2 sm:px-4 font-mono">
                  <div className="flex items-center gap-2 min-w-0">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-[#46D678]" aria-hidden="true" />
                    <span className="truncate text-sm font-bold text-[#D7E8A5]">
                      {group.name}
                    </span>
                    {(() => {
                      const dKey = getOperatorDisciplineKey(group.name);
                      if (dKey === 'OTHER') return null;
                      const dColor = dKey === 'ELK' ? '#FFFF00' : '#4CB8C4';
                      return (
                        <span
                          className="shrink-0 rounded px-1 py-0.5 text-[9px] font-bold leading-none"
                          style={{ color: dColor, background: `${dColor}1F` }}
                        >
                          {dKey}
                        </span>
                      );
                    })()}
                  </div>
                  <div className="flex shrink-0 items-center gap-2 text-[11px] tabular-nums">
                    {isAdmin && (
                      <span className="font-bold text-[#46D678]">
                        {formatTrDuration(group.workMinutes)}
                      </span>
                    )}
                    <span className="rounded bg-[#0D2B31] px-1.5 py-0.5 font-bold text-[#7EA5A2]">
                      {group.items.length}
                    </span>
                  </div>
                </div>
                <div className="px-2 py-1">
                  {group.items.map((item, idx) => {
                    const prev = idx > 0 ? group.items[idx - 1] : null;
                    const next = idx < group.items.length - 1 ? group.items[idx + 1] : null;
                    const isRowOpen = !!expandedRowIds[item.id];
                    let gapLabel = '';
                    if (prev) {
                      const prevEndMs = prev.timestampMs;
                      const curStartMs =
                        item.durationMinutes > 0
                          ? item.timestampMs - item.durationMinutes * 60000
                          : item.timestampMs;
                      const gapMins = Math.max(0, Math.round((curStartMs - prevEndMs) / 60000));
                      if (gapMins > 0) {
                        gapLabel =
                          gapMins >= 60
                            ? `${Math.floor(gapMins / 60)}s${gapMins % 60 > 0 ? `${gapMins % 60}d` : ''}`
                            : `${gapMins}dk`;
                      }
                    }

                    const arrowColor = '#0000FF';
                    const gapTextColor = '#7BA4FF';

                    return (
                      <div key={item.id} className="relative">
                        {/* Sharp 90-degree gap connector between previous job and current job */}
                        {prev && (
                          <div className="relative flex items-center h-[19px]" aria-hidden="true">
                            <span
                              className="absolute left-[18px] top-0 bottom-0 w-[2px] -translate-x-[0.25px]"
                              style={{ background: arrowColor }}
                            />
                            {gapLabel && (
                              <span
                                className="relative z-10 ml-[18px] -translate-x-1/2 bg-[#071417] px-1 font-mono text-[11.5px] font-extrabold leading-none whitespace-nowrap"
                                style={{ color: gapTextColor }}
                              >
                                {gapLabel}
                              </span>
                            )}
                          </div>
                        )}

                        <div className="flex items-stretch">
                          {/* Left sharp-corner single arrow rail entering dot from the left */}
                          {group.items.length > 1 && (
                            <div className="relative w-[40px] shrink-0" aria-hidden="true">
                              {/* Vertical spine segments */}
                              {prev && (
                                <span
                                  className="absolute left-[18px] top-0 h-[50%] w-[2px] -translate-x-[0.25px]"
                                  style={{ background: arrowColor }}
                                />
                              )}
                              {next && (
                                <span
                                  className="absolute left-[18px] top-1/2 bottom-0 w-[2px] -translate-x-[0.25px]"
                                  style={{ background: arrowColor }}
                                />
                              )}
                              {/* Single horizontal line/arrow into dot at center */}
                              {prev ? (
                                <>
                                  <span
                                    className="absolute left-[18px] right-0 top-1/2 h-[2px] -translate-y-1/2"
                                    style={{ background: arrowColor }}
                                  />
                                  <svg
                                    width="7"
                                    height="9"
                                    viewBox="0 0 7 9"
                                    className="absolute right-[-2px] top-1/2 -translate-y-1/2"
                                    fill="none"
                                  >
                                    <polyline
                                      points="1,1 5.5,4.5 1,8"
                                      stroke={arrowColor}
                                      strokeWidth="2"
                                      strokeLinecap="square"
                                      strokeLinejoin="miter"
                                    />
                                  </svg>
                                </>
                              ) : next ? (
                                <span
                                  className="absolute left-[18px] right-[-3px] top-1/2 h-[2px] -translate-y-1/2"
                                  style={{ background: arrowColor }}
                                />
                              ) : null}
                            </div>
                          )}

                          {/* Tight compact row button */}
                          <div className="min-w-0 flex-1 pl-1 pr-1.5 py-1 transition-colors hover:bg-[#0B1E23]/60 rounded-lg">
                            <button
                              type="button"
                              aria-expanded={isRowOpen}
                              onClick={() => toggleRow(item.id)}
                              className="flex w-full items-center justify-between gap-2 text-left"
                            >
                              <div className="flex min-w-0 items-center gap-2">
                                <span
                                  className="inline-block h-2.5 w-2.5 shrink-0 rounded-full border-2"
                                  style={{
                                    borderColor: item.jobTypeColor,
                                    backgroundColor:
                                      item.kind === 'closed' ? `${item.jobTypeColor}33` : 'transparent',
                                  }}
                                  title={item.jobType}
                                  aria-hidden="true"
                                />
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <span
                                      className="truncate text-[13px] sm:text-[14px] font-bold leading-tight tracking-tight"
                                      style={{ color: item.jobTypeColor }}
                                    >
                                      {item.machine}
                                    </span>
                                    {item.kind !== 'break' && (
                                      <span
                                        className="shrink-0 rounded px-1 py-[1px] font-mono text-[9px] font-bold leading-none"
                                        style={{
                                          color: item.jobTypeColor,
                                          background: `${item.jobTypeColor}1F`,
                                        }}
                                      >
                                        {shortJobTypeTag(item.jobType)}
                                      </span>
                                    )}
                                  </div>
                                  {item.detailLine && (
                                    <div className="truncate text-[11px] leading-tight text-[#7EA5A2]">
                                      {item.detailLine}
                                    </div>
                                  )}
                                </div>
                              </div>

                              <div className="flex shrink-0 flex-col items-end leading-[1.15] font-mono">
                                <span
                                  className="text-[10.5px] font-extrabold tracking-wide"
                                  style={{ color: item.actionMeta.color }}
                                >
                                  {item.actionMeta.label}
                                </span>
                                <span className="text-[10px] tabular-nums text-[#7EA5A2]">
                                  {isAdmin
                                    ? `${item.timeRange} · ${item.durationText}`
                                    : item.shortTime}
                                </span>
                              </div>
                            </button>
                          </div>
                        </div>

                        {isRowOpen && (
                          <div className="flex items-stretch">
                            {group.items.length > 1 && (
                              <div className="relative w-[40px] shrink-0" aria-hidden="true">
                                {next && (
                                  <span
                                    className="absolute left-[18px] top-0 bottom-0 w-[2px] -translate-x-[0.25px]"
                                    style={{ background: arrowColor }}
                                  />
                                )}
                              </div>
                            )}
                            <div className="min-w-0 flex-1 mb-1 mt-1 space-y-1.5 border-t border-[#17363C]/80 pt-2 pl-4 pr-1.5 text-xs text-[#A9C7C4]">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#7EA5A2]">
                                <span className="font-semibold text-[#D7E8A5] tabular-nums">
                                  Saat: {isAdmin ? item.timeRange : item.shortTime}
                                </span>
                                <span>· {item.shift}</span>
                                <span>· {item.jobType}</span>
                                {item.costCenter && <span>· {item.costCenter}</span>}
                                {item.openedBy !== '-' && (
                                  <span>· Açan: {formatShortOperatorName(item.openedBy)}</span>
                                )}
                              </div>
                              <pre className="whitespace-pre-wrap rounded-lg border border-[#17363C] bg-[#061114] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[#D7E8A5]/90">
                                {isAdmin
                                  ? item.summaryText
                                  : stripDurationsForOperator(item.summaryText)}
                              </pre>
                              {item.description && (
                                <div className="text-[11px]">
                                  <span className="text-[#7EA5A2]">Talep: </span>
                                  <span className="text-zinc-200">{item.description}</span>
                                </div>
                              )}
                              {item.kind === 'closed' && (
                                <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 text-[11px]">
                                  <div>
                                    <span className="text-[#7EA5A2]">Arıza Nedeni: </span>
                                    <span className="font-medium text-white">{item.faultReason}</span>
                                  </div>
                                  <div>
                                    <span className="text-[#7EA5A2]">Duruş Nedeni: </span>
                                    <span className="font-medium text-white">{item.downtimeReason}</span>
                                  </div>
                                  {item.workDone && (
                                    <div className="sm:col-span-2">
                                      <span className="text-[#7EA5A2]">Yapılan İş: </span>
                                      <span className="text-zinc-100">{item.workDone}</span>
                                    </div>
                                  )}
                                  {item.replacedParts !== '-' && (
                                    <div className="sm:col-span-2">
                                      <span className="text-[#7EA5A2]">Değişen Parça: </span>
                                      <span className="text-zinc-100">{item.replacedParts}</span>
                                    </div>
                                  )}
                                </div>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )
      ) : filteredTimelineItems.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#17363C] bg-[#071417] p-7 text-center">
          <div className="mx-auto flex h-10 w-10 items-center justify-center rounded-xl border border-[#17363C] bg-[#061114] text-[#7EA5A2]">
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-2.5 font-mono text-xs text-[#7EA5A2]">
            {dayScope === 'today'
              ? 'Bugün için bu filtrede log kaydı bulunmuyor.'
              : 'Dün için bu filtrede log kaydı bulunmuyor.'}
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-[#17363C] bg-[#071417]">
          <div className="divide-y divide-[#17363C]/80">
            {filteredTimelineItems.map((item) => renderRow(item, true))}
          </div>
        </div>
      )}
    </div>
  );
}
