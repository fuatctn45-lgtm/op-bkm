import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Clock,
  PauseCircle,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatTrDateAndTime, formatTrDuration, formatTrTime } from '../../lib/googleSheets';
import { getJobTypeCardTheme } from '../../lib/jobTypeColors';
import {
  getJobTypeSortRank,
  isJobTypeVisibleForDiscipline,
  isOwnDisciplineJobType,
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

interface UnifiedDailyLogItem {
  id: string;
  kind: 'closed' | 'pause';
  machine: string;
  costCenter: string;
  shift: string;
  jobType: string;
  timeRange: string;
  durationText: string;
  summaryText: string;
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
    if (upper.includes('1') || upper.includes('GÜNDÜZ') || upper.includes('GUNDUZ') || upper.includes('SABAH')) {
      return '1. Vardiya';
    }
    if (upper.includes('2') || upper.includes('AKŞAM') || upper.includes('AKSAM') || upper.includes('ÖĞLE') || upper.includes('OGLE')) {
      return '2. Vardiya';
    }
    if (upper.includes('3') || upper.includes('GECE')) {
      return '3. Vardiya';
    }
    return cleaned;
  }

  if (refDate && !Number.isNaN(refDate.getTime())) {
    const h = refDate.getHours();
    if (h >= 8 && h < 16) return '1. Vardiya';
    if (h >= 16 && h < 24) return '2. Vardiya';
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

export function DailyLogsView({
  currentOperator,
  archivedFaults,
  performanceLogs,
}: DailyLogsViewProps) {
  const [dayScope, setDayScope] = useState<DayScope>('today');
  const [selectedShift, setSelectedShift] = useState<string>('ALL');
  const [openGroupKey, setOpenGroupKey] = useState<string | null>(null);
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

    // 1. Closed faults archived on the target day (primary source of complete daily logs)
    for (const rec of archivedFaults) {
      if (!isSameCalendarDay(rec.closedAt, targetDate)) continue;
      const row = rec.row ?? [];
      const jobType = (row[5] && row[5] !== '-' ? row[5] : 'GENEL ARIZA').trim();

      if (!isJobTypeVisibleForDiscipline(jobType, currentOperator.discipline)) {
        continue;
      }

      const shift = normalizeShiftLabel(row[4], rec.closedAt);
      const machine = (rec.machine || row[3] || 'Bilinmeyen Makine').trim();
      const bakimLogu = (row[8] && row[8] !== '-' ? row[8] : `${rec.closedBy.toLocaleUpperCase('tr-TR')} - ARIZAYI KAPATTI`).trim();

      closedMachineKeys.add(`${machine.toLocaleUpperCase('tr-TR')}::${shift}`);

      items.push({
        id: `arch-${rec.id}`,
        kind: 'closed',
        machine,
        costCenter: (rec.costCenter || row[2] || '').trim(),
        shift,
        jobType,
        timeRange: (row[10] && row[10] !== '-' ? row[10] : rec.closedAt ? formatTrTime(rec.closedAt) : '-').trim(),
        durationText: (row[11] && row[11] !== '-' ? row[11] : '0 dk').trim(),
        summaryText: bakimLogu,
        openedAtText: (row[0] && row[0] !== '-' ? row[0] : '-').trim(),
        openedBy: (row[1] && row[1] !== '-' ? row[1] : '-').trim(),
        description: (row[6] && row[6] !== '-' ? row[6] : '').trim(),
        downtimeReason: (row[12] && row[12] !== '-' ? row[12] : '-').trim(),
        faultReason: (row[13] && row[13] !== '-' ? row[13] : '-').trim(),
        workDone: (row[14] && row[14] !== '-' ? row[14] : '').trim(),
        replacedParts: (row[15] && row[15] !== '-' ? row[15] : '-').trim(),
        timestampMs: rec.closedAt?.getTime() ?? 0,
      });
    }

    // 2. Non-closing pause / handover duration logs from the target day (so in-progress shift handovers are also visible)
    for (const log of performanceLogs) {
      if (!isSameCalendarDay(log.createdAt, targetDate)) continue;
      const upperAction = log.action.trim().toLocaleUpperCase('tr-TR');
      if (
        upperAction === 'ARIZAYI KAPATTI' ||
        upperAction === 'YARDIMI TAMAMLADI' ||
        log.minutes <= 0
      ) {
        continue;
      }

      const jobType = (log.jobType || 'GENEL ARIZA').trim();
      if (!isJobTypeVisibleForDiscipline(jobType, currentOperator.discipline)) {
        continue;
      }

      const shift = normalizeShiftLabel(log.shift, log.createdAt);
      const machine = (log.machine || 'Bilinmeyen Makine').trim();

      // Avoid duplicating entries for faults already closed & summarized in the same shift
      if (closedMachineKeys.has(`${machine.toLocaleUpperCase('tr-TR')}::${shift}`)) {
        continue;
      }

      const labelAction = log.role === 'Yardımcı' ? 'YARDIMCI OLDU' : upperAction;
      items.push({
        id: `perf-${log.id}`,
        kind: 'pause',
        machine,
        costCenter: log.costCenter || '',
        shift,
        jobType,
        timeRange: log.createdAt ? formatTrTime(log.createdAt) : '-',
        durationText: formatTrDuration(log.minutes),
        summaryText: `${log.operator.toLocaleUpperCase('tr-TR')} - ${labelAction} (${Math.round(log.minutes)} dk)`,
        openedAtText: formatTrDateAndTime(log.createdAt),
        openedBy: '-',
        description: '',
        downtimeReason: '-',
        faultReason: '-',
        workDone: '',
        replacedParts: '-',
        timestampMs: log.createdAt?.getTime() ?? 0,
      });
    }

    return items.sort((a, b) => b.timestampMs - a.timestampMs);
  }, [archivedFaults, performanceLogs, targetDate, currentOperator.discipline]);

  // Available shifts (always show 1., 2., 3. Vardiya + any custom shift present)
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

  // Group filtered logs by Shift -> Job Type (in operator's specialty priority order)
  const groupedByShiftAndJobType = useMemo(() => {
    const filtered =
      selectedShift === 'ALL'
        ? dailyItems
        : dailyItems.filter((item) => item.shift === selectedShift);

    const shiftMap = new Map<string, Map<string, UnifiedDailyLogItem[]>>();
    for (const item of filtered) {
      const jtKey = (item.jobType || 'DİĞER ARIZA').trim().toLocaleUpperCase('tr-TR');
      let jtMap = shiftMap.get(item.shift);
      if (!jtMap) {
        jtMap = new Map<string, UnifiedDailyLogItem[]>();
        shiftMap.set(item.shift, jtMap);
      }
      const list = jtMap.get(jtKey) ?? [];
      list.push(item);
      jtMap.set(jtKey, list);
    }

    return Array.from(shiftMap.entries())
      .sort(
        (a, b) => getShiftSortRank(a[0]) - getShiftSortRank(b[0]) || a[0].localeCompare(b[0], 'tr'),
      )
      .map(([shiftName, jtMap]) => {
        const jobTypeGroups = Array.from(jtMap.entries()).sort((a, b) => {
          const rankA = getJobTypeSortRank(a[0], currentOperator.discipline);
          const rankB = getJobTypeSortRank(b[0], currentOperator.discipline);
          if (rankA !== rankB) return rankA - rankB;
          if (b[1].length !== a[1].length) return b[1].length - a[1].length;
          return a[0].localeCompare(b[0], 'tr');
        });
        const totalInShift = jobTypeGroups.reduce((acc, [, list]) => acc + list.length, 0);
        return { shiftName, totalInShift, jobTypeGroups };
      });
  }, [dailyItems, selectedShift, currentOperator.discipline]);

  const toggleRow = (id: string) => {
    setExpandedRowIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const scopeLabel =
    currentOperator.discipline === 'Elektrik'
      ? 'Tüm İş Türleri · Öncelik: Elektrik'
      : currentOperator.discipline === 'Mekanik'
        ? 'Tüm İş Türleri · Öncelik: Mekanik'
        : 'Tüm İş Türleri';

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Header + Day Switch (Bugün / Dün) */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold tracking-tight text-white">
            <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
            <span>
              Günlük <span className="text-[#22D3EE]">Loglar</span>
            </span>
          </h2>
          <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
            {scopeLabel} · {dailyItems.length} kayıt
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#14171A] p-1">
          {(
            [
              { id: 'today', label: 'Bugün' },
              { id: 'yesterday', label: 'Dün' },
            ] as const
          ).map((day) => (
            <button
              key={day.id}
              type="button"
              onClick={() => {
                setDayScope(day.id);
                setOpenGroupKey(null);
              }}
              className={`min-h-[38px] rounded-lg px-3 text-xs font-semibold transition-colors ${
                dayScope === day.id
                  ? 'bg-[#22D3EE] text-[#070A0D]'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              {day.label}
            </button>
          ))}
        </div>
      </div>

      {/* Shift Filter Bar (Vardiya Vardiya Ayır) */}
      <div className="flex gap-1.5 overflow-x-auto pb-1 no-scrollbar">
        <button
          type="button"
          onClick={() => {
            setSelectedShift('ALL');
            setOpenGroupKey(null);
          }}
          className={`shrink-0 min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
            selectedShift === 'ALL'
              ? 'border-[#22D3EE] bg-[#22D3EE] text-[#070A0D]'
              : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25 hover:text-white'
          }`}
        >
          Tüm Vardiyalar ({dailyItems.length})
        </button>
        {shiftCounts.map(([shiftName, count]) => (
          <button
            key={shiftName}
            type="button"
            onClick={() => {
              setSelectedShift(shiftName);
              setOpenGroupKey(null);
            }}
            className={`shrink-0 min-h-[40px] rounded-xl border px-3 text-xs font-semibold transition-colors ${
              selectedShift === shiftName
                ? 'border-[#22D3EE] bg-[#22D3EE] text-[#070A0D]'
                : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25 hover:text-white'
            }`}
          >
            {shiftName} ({count})
          </button>
        ))}
      </div>

      {/* Shift-by-Shift & Job-Type Grouped Daily Logs */}
      {groupedByShiftAndJobType.length === 0 ? (
        <div className="rounded-xl border border-dashed border-white/15 bg-[#14171A] p-7 text-center">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-[#0D1013] text-zinc-400">
            <ClipboardList className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3 text-sm font-medium text-zinc-300">
            {dayScope === 'today'
              ? 'Bugün için bu branşta kaydedilmiş bakım logu bulunmuyor.'
              : 'Dün için bu branşta kaydedilmiş bakım logu bulunmuyor.'}
          </p>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedByShiftAndJobType.map(({ shiftName, totalInShift, jobTypeGroups }) => {
            const focusedEntry = openGroupKey
              ? jobTypeGroups.find(([jt]) => `${shiftName}::${jt}` === openGroupKey) ?? null
              : null;
            const remainingEntries = focusedEntry
              ? jobTypeGroups.filter(([jt]) => `${shiftName}::${jt}` !== openGroupKey)
              : jobTypeGroups;

            return (
              <section key={shiftName} className="space-y-2.5">
                <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
                  <div className="flex items-center gap-2">
                    <span className="inline-block h-2 w-2 rounded-full bg-[#22D3EE]" aria-hidden="true" />
                    <h3 className="font-mono text-xs sm:text-sm font-bold tracking-[0.06em] uppercase text-white">
                      {shiftName}
                    </h3>
                  </div>
                  <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400">
                    {totalInShift} kayıt
                  </span>
                </div>

                {/* Focused opened job-type inside this shift */}
                {focusedEntry && (() => {
                  const [jobTypeKey, list] = focusedEntry;
                  const groupTheme = getJobTypeCardTheme(jobTypeKey);
                  const fullKey = `${shiftName}::${jobTypeKey}`;
                  return (
                    <div
                      key={fullKey}
                      className={`overflow-hidden rounded-2xl border-2 shadow-lg ${groupTheme.cardClass}`}
                    >
                      <button
                        type="button"
                        aria-expanded="true"
                        onClick={() => setOpenGroupKey(null)}
                        className={`flex min-h-[64px] sm:min-h-[70px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${groupTheme.headerBgClass}`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <ChevronDown
                            className={`h-6 w-6 shrink-0 ${groupTheme.headerTextClass}`}
                            aria-hidden="true"
                          />
                          <span
                            className={`truncate font-sans text-[21px] sm:text-2xl font-black leading-tight tracking-tight ${groupTheme.headerTextClass}`}
                          >
                            {jobTypeKey}
                          </span>
                        </div>
                        <div className="flex min-w-[76px] sm:min-w-[86px] shrink-0 flex-col items-center justify-center rounded-xl bg-[#070A0D] px-3 py-1.5 shadow-sm">
                          <span
                            className={`font-mono text-[26px] sm:text-[28px] font-black leading-none tabular-nums ${groupTheme.accentTextClass}`}
                          >
                            {list.length}
                          </span>
                          <span className="mt-0.5 text-[10px] font-extrabold uppercase tracking-wider text-zinc-300">
                            kayıt
                          </span>
                        </div>
                      </button>

                      <div className="divide-y divide-white/10 border-t border-white/15">
                        {list.map((item) => {
                          const isRowOpen = !!expandedRowIds[item.id];
                          return (
                            <div key={item.id} className={`px-3.5 py-3 sm:px-4 ${groupTheme.rowBgClass}`}>
                              <button
                                type="button"
                                aria-expanded={isRowOpen}
                                onClick={() => toggleRow(item.id)}
                                className="flex w-full items-start justify-between gap-2.5 text-left"
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                    {item.kind === 'closed' ? (
                                      <CheckCircle2
                                        className="h-3.5 w-3.5 shrink-0 text-emerald-400"
                                        aria-hidden="true"
                                      />
                                    ) : (
                                      <PauseCircle
                                        className="h-3.5 w-3.5 shrink-0 text-amber-400"
                                        aria-hidden="true"
                                      />
                                    )}
                                    <span className="truncate text-sm font-bold text-white">
                                      {item.machine}
                                    </span>
                                  </div>
                                  <pre className="mt-1 whitespace-pre-wrap pl-5 font-mono text-[11px] leading-relaxed text-zinc-200">
                                    {item.summaryText}
                                  </pre>
                                </div>

                                <div className="flex shrink-0 flex-col items-end gap-1">
                                  <span className="inline-flex items-center gap-1 font-mono text-[11px] font-semibold tabular-nums text-[#22D3EE]">
                                    <Clock className="h-3 w-3" aria-hidden="true" />
                                    <span>{item.durationText}</span>
                                  </span>
                                  <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                                    {item.timeRange}
                                  </span>
                                </div>
                              </button>

                              {isRowOpen && (
                                <div className="mt-2.5 space-y-1.5 border-t border-white/10 pt-2.5 text-xs text-zinc-300">
                                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
                                    <span className="font-mono font-semibold text-zinc-200 tabular-nums">
                                      Açılış: {item.openedAtText}
                                    </span>
                                    {item.costCenter && (
                                      <span className="font-mono">· {item.costCenter}</span>
                                    )}
                                    {item.openedBy !== '-' && <span>· Açan: {item.openedBy}</span>}
                                  </div>
                                  {item.description && (
                                    <div className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-zinc-200">
                                      <span className="text-zinc-400">Talep: </span>
                                      {item.description}
                                    </div>
                                  )}
                                  {item.kind === 'closed' && (
                                    <div className="grid grid-cols-1 gap-1 sm:grid-cols-2 text-[11px]">
                                      <div>
                                        <span className="text-zinc-400">Arıza Nedeni: </span>
                                        <span className="font-medium text-white">{item.faultReason}</span>
                                      </div>
                                      <div>
                                        <span className="text-zinc-400">Duruş Nedeni: </span>
                                        <span className="font-medium text-white">{item.downtimeReason}</span>
                                      </div>
                                      {item.workDone && (
                                        <div className="sm:col-span-2">
                                          <span className="text-zinc-400">Yapılan İş: </span>
                                          <span className="text-zinc-100">{item.workDone}</span>
                                        </div>
                                      )}
                                      {item.replacedParts !== '-' && (
                                        <div className="sm:col-span-2">
                                          <span className="text-zinc-400">Değişen Parça: </span>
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
                  );
                })()}

                {/* Remaining job-type rows (rounded cards with wider gaps and separate count box) */}
                {remainingEntries.length > 0 && (
                  <div className={focusedEntry ? 'space-y-2.5 pt-2' : 'space-y-3.5 sm:space-y-4'}>
                    {remainingEntries.map(([jobTypeKey, list]) => {
                      const groupTheme = getJobTypeCardTheme(jobTypeKey);
                      const isOwnType = isOwnDisciplineJobType(
                        jobTypeKey,
                        currentOperator.discipline,
                      );
                      const fullKey = `${shiftName}::${jobTypeKey}`;

                      if (focusedEntry) {
                        return (
                          <button
                            key={fullKey}
                            type="button"
                            aria-expanded="false"
                            onClick={() => setOpenGroupKey(fullKey)}
                            className="group flex w-full items-stretch gap-2 text-left"
                          >
                            <div
                              className={`flex min-w-0 flex-1 items-center gap-2 rounded-xl transition-transform active:scale-[0.99] ${groupTheme.headerBgClass} ${
                                isOwnType
                                  ? 'min-h-[56px] px-4 py-2.5 ring-2 ring-white/25'
                                  : 'min-h-[44px] px-3.5 py-2'
                              }`}
                            >
                              <ChevronRight
                                className={`shrink-0 ${groupTheme.headerMutedClass} ${
                                  isOwnType ? 'h-5 w-5' : 'h-4 w-4'
                                }`}
                                aria-hidden="true"
                              />
                              <span
                                className={`truncate font-sans leading-tight tracking-tight ${groupTheme.headerTextClass} ${
                                  isOwnType
                                    ? 'text-lg sm:text-[19px] font-black'
                                    : 'text-[15px] sm:text-base font-extrabold'
                                }`}
                              >
                                {jobTypeKey}
                              </span>
                            </div>
                            <div
                              className={`flex shrink-0 flex-col items-center justify-center rounded-xl border-2 transition-transform active:scale-[0.98] ${groupTheme.cardClass} ${
                                isOwnType
                                  ? 'min-h-[56px] min-w-[76px] px-3 py-1.5'
                                  : 'min-h-[44px] min-w-[66px] px-2.5 py-1'
                              }`}
                            >
                              <span
                                className={`font-mono font-black leading-none tabular-nums ${groupTheme.accentTextClass} ${
                                  isOwnType ? 'text-2xl' : 'text-xl'
                                }`}
                              >
                                {list.length}
                              </span>
                              <span className="mt-0.5 text-[9px] font-extrabold uppercase tracking-wider text-zinc-300">
                                kayıt
                              </span>
                            </div>
                          </button>
                        );
                      }

                      return (
                        <button
                          key={fullKey}
                          type="button"
                          aria-expanded="false"
                          onClick={() => setOpenGroupKey(fullKey)}
                          className="group flex w-full items-stretch gap-2.5 sm:gap-3 text-left"
                        >
                          <div
                            className={`flex min-w-0 flex-1 items-center gap-2.5 rounded-2xl shadow-md transition-transform active:scale-[0.99] ${groupTheme.headerBgClass} ${
                              isOwnType
                                ? 'min-h-[80px] sm:min-h-[88px] px-5 sm:px-6 py-4 ring-2 ring-white/30 shadow-lg'
                                : 'min-h-[60px] sm:min-h-[66px] px-4 sm:px-5 py-3'
                            }`}
                          >
                            <ChevronRight
                              className={`shrink-0 ${groupTheme.headerMutedClass} ${
                                isOwnType ? 'h-7 w-7' : 'h-6 w-6'
                              }`}
                              aria-hidden="true"
                            />
                            <span
                              className={`truncate font-sans font-black leading-tight tracking-tight ${groupTheme.headerTextClass} ${
                                isOwnType
                                  ? 'text-[23px] sm:text-[27px]'
                                  : 'text-[19px] sm:text-[22px]'
                              }`}
                            >
                              {jobTypeKey}
                            </span>
                          </div>
                          <div
                            className={`flex shrink-0 flex-col items-center justify-center rounded-2xl border-2 shadow-md transition-transform active:scale-[0.98] ${groupTheme.cardClass} ${
                              isOwnType
                                ? 'min-h-[80px] sm:min-h-[88px] min-w-[96px] sm:min-w-[112px] px-3.5 py-2.5 shadow-lg'
                                : 'min-h-[60px] sm:min-h-[66px] min-w-[80px] sm:min-w-[92px] px-3 py-2'
                            }`}
                          >
                            <span
                              className={`font-mono font-black leading-none tabular-nums ${groupTheme.accentTextClass} ${
                                isOwnType
                                  ? 'text-[34px] sm:text-[40px]'
                                  : 'text-[26px] sm:text-[30px]'
                              }`}
                            >
                              {list.length}
                            </span>
                            <span
                              className={`mt-1 font-extrabold uppercase tracking-wider text-zinc-300 ${
                                isOwnType ? 'text-[11px]' : 'text-[10px]'
                              }`}
                            >
                              kayıt
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
