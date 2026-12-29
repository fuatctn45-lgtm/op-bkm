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
  archivedFaults: ArchivedFaultRecord[];
  performanceLogs: PerformanceLogRecord[];
}

type DayScope = 'today' | 'yesterday';

type ActionBadgeMeta = {
  label: string;
  color: string;
  bg: string;
};

interface UnifiedDailyLogItem {
  id: string;
  kind: 'closed' | 'pause';
  machine: string;
  costCenter: string;
  shift: string;
  jobType: string;
  timeRange: string;
  shortTime: string;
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
    return '#FACC15';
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

function classifyActionBadge(action: string, isClosed: boolean, isHelper: boolean): ActionBadgeMeta {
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

export function DailyLogsView({
  currentOperator,
  archivedFaults,
  performanceLogs,
}: DailyLogsViewProps) {
  const [dayScope, setDayScope] = useState<DayScope>('today');
  const [selectedShift, setSelectedShift] = useState<string>('ALL');
  const [selectedJobFilter, setSelectedJobFilter] = useState<'ALL' | 'ELK' | 'MEK' | 'PLN' | 'ISG'>('ALL');
  const [expandedRowIds, setExpandedRowIds] = useState<Record<string, boolean>>({});

  const targetDate = useMemo(() => {
    const d = new Date();
    if (dayScope === 'yesterday') {
      d.setDate(d.getDate() - 1);
    }
    return d;
  }, [dayScope]);

  const dailyItems = useMemo(() => {
    const items: UnifiedDailyLogItem[] = [];
    const closedMachineKeys = new Set<string>();

    // 1. Closed faults archived on the target day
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

      closedMachineKeys.add(`${machine.toLocaleUpperCase('tr-TR')}::${shift}`);

      items.push({
        id: `arch-${rec.id}`,
        kind: 'closed',
        machine,
        costCenter: (rec.costCenter || row[2] || '').trim(),
        shift,
        jobType,
        timeRange: (row[10] && row[10] !== '-' ? row[10] : rec.closedAt ? formatTrTime(rec.closedAt) : '-').trim(),
        shortTime: rec.closedAt ? formatTrTime(rec.closedAt) : '-',
        durationText: (row[11] && row[11] !== '-' ? row[11] : '0 dk').trim(),
        operatorBadge,
        detailLine: workDone || description || '',
        summaryText: bakimLogu,
        actionMeta: classifyActionBadge('KAPATTI', true, false),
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

    // 2. Non-closing pause / handover / emergency-switch / helper duration logs
    for (const log of performanceLogs) {
      if (log.role === 'Mola') continue;
      if (!isSameCalendarDay(log.createdAt, targetDate)) continue;
      const upperAction = log.action.trim().toLocaleUpperCase('tr-TR');
      if (upperAction === 'ARIZAYI KAPATTI' || upperAction === 'YARDIMI TAMAMLADI') {
        continue;
      }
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

      // Avoid duplicating entries for faults already closed & summarized in the same shift
      if (closedMachineKeys.has(`${machine.toLocaleUpperCase('tr-TR')}::${shift}`)) {
        continue;
      }

      const actionMeta = classifyActionBadge(upperAction, false, isHelper);
      const labelAction = isHelper ? 'YARDIMCI OLDU' : upperAction;
      const durText = log.minutes <= 0 ? '<1 dk' : formatTrDuration(log.minutes);

      items.push({
        id: `perf-${log.id}`,
        kind: 'pause',
        machine,
        costCenter: log.costCenter || '',
        shift,
        jobType,
        timeRange: log.createdAt ? formatTrTime(log.createdAt) : '-',
        shortTime: log.createdAt ? formatTrTime(log.createdAt) : '-',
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

    // Strict newest-first order
    return items.sort((a, b) => b.timestampMs - a.timestampMs);
  }, [archivedFaults, performanceLogs, targetDate, currentOperator.discipline, currentOperator.name]);

  const shiftCounts = useMemo(() => {
    const counts = new Map<string, number>([
      ['1. Vardiya', 0],
      ['2. Vardiya', 0],
      ['3. Vardiya', 0],
    ]);
    for (const item of dailyItems) {
      counts.set(item.shift, (counts.get(item.shift) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort(
      (a, b) => getShiftSortRank(a[0]) - getShiftSortRank(b[0]) || a[0].localeCompare(b[0], 'tr'),
    );
  }, [dailyItems]);

  const filteredItems = useMemo(() => {
    return dailyItems.filter((item) => {
      if (selectedShift !== 'ALL' && item.shift !== selectedShift) return false;
      if (selectedJobFilter !== 'ALL' && getJobTypeFilterKey(item.jobType) !== selectedJobFilter) {
        return false;
      }
      return true;
    });
  }, [dailyItems, selectedShift, selectedJobFilter]);

  const toggleRow = (id: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  return (
    <div className="space-y-3 sm:space-y-4">
      {/* Header + Day Switch (Bugün / Dün) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono">
          <span className="inline-block h-2 w-2 rounded-full bg-[#46D678]" aria-hidden="true" />
          <h2 className="text-sm sm:text-base font-bold tracking-[0.04em] uppercase text-[#D7E8A5]">
            GÜNLÜK LOGLAR
          </h2>
          <span className="rounded bg-[#0D2B31] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[#7EA5A2]">
            {filteredItems.length}
          </span>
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
              className={`min-h-[34px] rounded-lg border px-3 text-xs font-bold transition-colors ${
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
            Tümü ({dailyItems.length})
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
              { id: 'ELK', label: 'ELK', color: '#FACC15' },
              { id: 'MEK', label: 'MEK', color: '#4CB8C4' },
              { id: 'PLN', label: 'PLN', color: '#F59E0B' },
              { id: 'ISG', label: 'İSG', color: '#FB7185' },
            ] as const
          ).map((jf) => {
            const on = selectedJobFilter === jf.id;
            return (
              <button
                key={jf.id}
                type="button"
                onClick={() => setSelectedJobFilter(jf.id)}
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

      {/* Newest-First Compact Row List matching LiveFaultBoard style */}
      {filteredItems.length === 0 ? (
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
            {filteredItems.map((item) => {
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
                      {/* Hollow colored ring dot matching job type */}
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
                            className="truncate text-[15px] font-bold leading-tight tracking-tight"
                            style={{ color: item.jobTypeColor }}
                          >
                            {item.machine}
                          </span>
                          <span
                            className="rounded px-1 py-0.5 font-mono text-[9px] font-bold leading-none"
                            style={{
                              color: item.jobTypeColor,
                              background: `${item.jobTypeColor}1F`,
                            }}
                          >
                            {shortJobTypeTag(item.jobType)}
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 min-w-0 text-xs leading-snug text-[#7EA5A2]">
                          <span
                            className="shrink-0 rounded px-1.5 py-0.5 text-[11px] font-bold leading-none"
                            style={{
                              color: item.actionMeta.color,
                              background: item.actionMeta.bg,
                            }}
                          >
                            {item.operatorBadge}
                          </span>
                          {item.detailLine && (
                            <span className="truncate">{item.detailLine}</span>
                          )}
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
                        {item.shortTime} · {item.durationText}
                      </span>
                    </div>
                  </button>

                  {isRowOpen && (
                    <div className="mt-2.5 space-y-1.5 border-t border-[#17363C]/80 pt-2.5 pl-5 text-xs text-[#A9C7C4]">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-[#7EA5A2]">
                        <span className="font-semibold text-[#D7E8A5] tabular-nums">
                          Saat: {item.timeRange}
                        </span>
                        <span>· {item.shift}</span>
                        <span>· {item.jobType}</span>
                        {item.costCenter && <span>· {item.costCenter}</span>}
                        {item.openedBy !== '-' && (
                          <span>· Açan: {formatShortOperatorName(item.openedBy)}</span>
                        )}
                      </div>
                      <pre className="whitespace-pre-wrap rounded-lg border border-[#17363C] bg-[#061114] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[#D7E8A5]/90">
                        {item.summaryText}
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
            })}
          </div>
        </div>
      )}
    </div>
  );
}
