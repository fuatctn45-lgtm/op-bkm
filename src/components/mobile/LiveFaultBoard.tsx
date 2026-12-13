import {
  ArrowLeft,
  ArrowLeftRight,
  ChevronDown,
  ChevronRight,
  Clock,
  Image as ImageIcon,
  Lock,
  MessageSquare,
  PackageCheck,
  QrCode,
  UserCheck,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatTrDateAndTime, formatTrDuration } from '../../lib/googleSheets';
import { getJobTypeCardTheme } from '../../lib/jobTypeColors';
import {
  diffMinutes,
  findOperatorActiveFault,
  getJobTypeSortRank,
  isFaultFromToday,
  isJobTypeVisibleForDiscipline,
  isOwnDisciplineJobType,
  sameOperatorName,
} from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator } from '../../types/app';

interface LiveFaultBoardProps {
  faults: FaultRecord[];
  currentOperator: MaintenanceOperator;
  isAdmin: boolean;
  canBypassQr: boolean;
  secondQrUnlockedFaultId?: string | null;
  onRequestQrStart: (fault: FaultRecord) => void;
  onOpenActiveFault: (fault: FaultRecord) => void;
  onMarkWaitingArrived: (
    fault: FaultRecord,
    trigger: 'part-arrived' | 'external-arrived',
  ) => Promise<void>;
  onOpenFaultChat: (fault: FaultRecord) => void;
  onOpenMachineChange: (fault: FaultRecord) => void;
}

type FilterMode = 'today' | 'overdue' | 'assigned';

export function LiveFaultBoard({
  faults,
  currentOperator,
  isAdmin,
  canBypassQr,
  secondQrUnlockedFaultId = null,
  onRequestQrStart,
  onOpenActiveFault,
  onMarkWaitingArrived,
  onOpenFaultChat,
  onOpenMachineChange,
}: LiveFaultBoardProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('today');
  const [openGroupByTab, setOpenGroupByTab] = useState<Record<FilterMode, string | null>>({
    today: null,
    overdue: null,
    assigned: null,
  });
  const [selectedFaultId, setSelectedFaultId] = useState<string | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const selectedFault = useMemo(
    () => (selectedFaultId ? faults.find((f) => f.id === selectedFaultId) ?? null : null),
    [faults, selectedFaultId],
  );

  const isAssignedToMe = (f: FaultRecord) =>
    sameOperatorName(f.preAssignedTo, currentOperator.name) ||
    sameOperatorName(f.assignedTo, currentOperator.name) ||
    f.helpers.some((h) => sameOperatorName(h, currentOperator.name));

  const visibleFaults = useMemo(
    () =>
      faults.filter(
        (f) =>
          isJobTypeVisibleForDiscipline(f.jobType, currentOperator.discipline) ||
          isAssignedToMe(f),
      ),
    [faults, currentOperator.discipline, currentOperator.name],
  );

  const todayFaults = useMemo(
    () => visibleFaults.filter((f) => isFaultFromToday(f.createdAt)),
    [visibleFaults],
  );

  const overdueFaults = useMemo(
    () => visibleFaults.filter((f) => !isFaultFromToday(f.createdAt)),
    [visibleFaults],
  );

  const assignedFaults = useMemo(
    () => faults.filter(isAssignedToMe),
    [faults, currentOperator.name],
  );

  const activeList = useMemo(() => {
    if (filterMode === 'today') return todayFaults;
    if (filterMode === 'overdue') return overdueFaults;
    return assignedFaults;
  }, [filterMode, todayFaults, overdueFaults, assignedFaults]);

  const groupedByJobType = useMemo(() => {
    const map = new Map<string, FaultRecord[]>();
    for (const fault of activeList) {
      const key = (fault.jobType || 'DİĞER ARIZA').trim().toLocaleUpperCase('tr-TR');
      const arr = map.get(key) ?? [];
      arr.push(fault);
      map.set(key, arr);
    }

    return Array.from(map.entries())
      .map(([jobTypeKey, list]) => {
        const sortedList = [...list].sort((a, b) => {
          const aActive = a.status === 'Müdahalede' ? 0 : 1;
          const bActive = b.status === 'Müdahalede' ? 0 : 1;
          if (aActive !== bActive) return aActive - bActive;
          return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
        });
        return [jobTypeKey, sortedList] as [string, FaultRecord[]];
      })
      .sort((a, b) => {
        const rankA = getJobTypeSortRank(a[0], currentOperator.discipline);
        const rankB = getJobTypeSortRank(b[0], currentOperator.discipline);
        if (rankA !== rankB) return rankA - rankB;
        if (b[1].length !== a[1].length) return b[1].length - a[1].length;
        return a[0].localeCompare(b[0], 'tr');
      });
  }, [activeList, currentOperator.discipline]);

  const toggleGroup = (jobTypeKey: string) => {
    setOpenGroupByTab((prev) => ({
      ...prev,
      [filterMode]: prev[filterMode] === jobTypeKey ? null : jobTypeKey,
    }));
  };

  const handleArrived = async (
    fault: FaultRecord,
    trigger: 'part-arrived' | 'external-arrived',
  ) => {
    setBusyId(fault.id);
    try {
      await onMarkWaitingArrived(fault, trigger);
    } finally {
      setBusyId(null);
    }
  };

  const renderFaultRow = (fault: FaultRecord) => {
    const isUnderIntervention = fault.status === 'Müdahalede';
    const theme = getJobTypeCardTheme(fault.jobType);
    const durationMins = isUnderIntervention
      ? diffMinutes(fault.activeStartedAt ?? fault.startedAt ?? fault.createdAt)
      : diffMinutes(fault.createdAt);

    return (
      <div
        key={fault.id}
        className={`px-3.5 py-2.5 sm:px-4 transition-colors ${
          isUnderIntervention ? 'bg-[#09231B] text-white' : theme.rowBgClass
        }`}
      >
        <button
          type="button"
          onClick={() => setSelectedFaultId(fault.id)}
          className="flex w-full items-center justify-between gap-2.5 text-left"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span
                className={`inline-block h-2 w-2 shrink-0 rounded-[2px] ${
                  isUnderIntervention ? 'bg-emerald-400' : theme.squareClass
                }`}
                aria-hidden="true"
              />
              <span className="truncate text-sm sm:text-[15px] font-bold leading-snug text-white">
                {fault.machine}
              </span>
              {isUnderIntervention ? (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-300">
                  <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>
                    {fault.assignedTo || 'Operatör'}
                    {fault.helpers.length > 0 ? ` (+${fault.helpers.join(', ')})` : ''}
                  </span>
                </span>
              ) : (
                fault.status !== 'Açık' && (
                  <span className={`font-mono text-[11px] font-semibold ${theme.accentTextClass}`}>
                    · {fault.status}
                  </span>
                )
              )}
              {!isUnderIntervention && fault.preAssignedTo && (
                <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-amber-300">
                  <UserCheck className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{fault.preAssignedTo}</span>
                </span>
              )}
              {fault.machineChangeRequest && (
                <span className="inline-flex items-center gap-1 rounded-sm border border-amber-400/50 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                  <ArrowLeftRight className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>Makine Talebi → {fault.machineChangeRequest.requestedMachine}</span>
                </span>
              )}
            </div>

            {!isUnderIntervention && (
              <p className="mt-1 pl-4 text-xs leading-snug text-zinc-400 line-clamp-1">
                {fault.description || 'Açıklama girilmemiş'}
              </p>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1 font-mono text-[11px] font-medium tabular-nums ${
                isUnderIntervention ? 'text-emerald-200' : 'text-zinc-400'
              }`}
            >
              <Clock className="h-3 w-3 opacity-75" aria-hidden="true" />
              <span>{formatTrDuration(durationMins)}</span>
            </span>
            <ChevronRight
              className={`h-4 w-4 ${isUnderIntervention ? 'text-emerald-300' : 'text-zinc-400'}`}
              aria-hidden="true"
            />
          </div>
        </button>
      </div>
    );
  };

  const sectionMeta: Record<
    FilterMode,
    { titlePrefix: string; titleAccent: string; emptyText: string }
  > = {
    today: {
      titlePrefix: 'Bugün',
      titleAccent: 'Gelenler',
      emptyText: 'Bugün açılmış kapatılmamış arıza bulunmuyor.',
    },
    overdue: {
      titlePrefix: 'Sarkan',
      titleAccent: 'Arızalar',
      emptyText: 'Önceki günlerden sarkan kapatılmamış arıza yok.',
    },
    assigned: {
      titlePrefix: 'Atanan',
      titleAccent: 'Görevlerim',
      emptyText: 'Üzerinize atanmış aktif bir arıza bulunmuyor.',
    },
  };

  const currentMeta = sectionMeta[filterMode];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* 3-Tab Filter Controls: Bugün Gelenler · Sarkanlar · Görevlerim */}
      <div className="flex items-center justify-between">
        <div className="grid w-full grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#14171A] p-1 sm:w-auto">
          {(
            [
              { id: 'today', label: `Bugün Gelenler (${todayFaults.length})` },
              { id: 'overdue', label: `Sarkanlar (${overdueFaults.length})` },
              { id: 'assigned', label: `Görevlerim (${assignedFaults.length})` },
            ] as const
          ).map((item) => {
            const isActive = filterMode === item.id;
            const hasAssignedAlert = item.id === 'assigned' && assignedFaults.length > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterMode(item.id)}
                className={`relative flex min-h-[42px] items-center justify-center gap-1 rounded-lg px-1 sm:px-3 text-[10px] min-[390px]:text-[11px] sm:text-xs font-semibold leading-tight transition-colors ${
                  isActive
                    ? 'bg-[#22D3EE] text-[#070A0D]'
                    : hasAssignedAlert
                      ? 'animate-pulse border border-amber-400/80 bg-amber-500/25 font-bold text-amber-200 shadow-[0_0_16px_rgba(251,191,36,0.45)] hover:bg-amber-500/35'
                      : 'text-zinc-400 hover:text-white'
                }`}
              >
                {hasAssignedAlert && (
                  <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                    <span
                      className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                        isActive ? 'bg-[#070A0D]' : 'bg-amber-300'
                      }`}
                    />
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        isActive ? 'bg-[#070A0D]' : 'bg-amber-400'
                      }`}
                    />
                  </span>
                )}
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* ACTIVE VIEW: Grouped by Job Type in Compact Row Layout */}
      <section aria-labelledby="active-faults-heading">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2
            id="active-faults-heading"
            className="flex items-center gap-2 text-base font-bold tracking-tight text-white"
          >
            <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
            <span>
              {currentMeta.titlePrefix}{' '}
              <span className="text-[#22D3EE]">{currentMeta.titleAccent}</span>
            </span>
          </h2>
          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400">
            {activeList.length} kayıt
          </span>
        </div>

        {groupedByJobType.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-[#14171A] p-6 text-center text-sm text-zinc-400">
            {currentMeta.emptyText}
          </div>
        ) : (() => {
          const activeOpenKey = openGroupByTab[filterMode];
          const focusedEntry = activeOpenKey
            ? groupedByJobType.find(([key]) => key === activeOpenKey) ?? null
            : null;
          const remainingEntries = focusedEntry
            ? groupedByJobType.filter(([key]) => key !== focusedEntry[0])
            : groupedByJobType;

          return (
            <div className="space-y-4">
              {/* FOCAL OPENED JOB-TYPE GROUP (Always promoted to top) */}
              {focusedEntry && (() => {
                const [jobTypeKey, groupFaults] = focusedEntry;
                const groupTheme = getJobTypeCardTheme(jobTypeKey);
                const activeInGroupCount = groupFaults.filter(
                  (f) => f.status === 'Müdahalede',
                ).length;
                return (
                  <div
                    key={`${filterMode}::focus::${jobTypeKey}`}
                    className={`overflow-hidden rounded-2xl border-2 shadow-lg ${groupTheme.cardClass}`}
                  >
                    <button
                      type="button"
                      aria-expanded="true"
                      onClick={() => toggleGroup(jobTypeKey)}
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
                      <div className="flex shrink-0 items-center gap-2">
                        {activeInGroupCount > 0 && (
                          <span className="inline-flex items-center gap-1 rounded-xl border border-emerald-400/60 bg-[#070A0D] px-2 py-1 font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                            <span>{activeInGroupCount} aktif</span>
                          </span>
                        )}
                        <div className="flex min-w-[76px] sm:min-w-[86px] flex-col items-center justify-center rounded-xl bg-[#070A0D] px-3 py-1.5 shadow-sm">
                          <span
                            className={`font-mono text-[26px] sm:text-[28px] font-black leading-none tabular-nums ${groupTheme.accentTextClass}`}
                          >
                            {groupFaults.length}
                          </span>
                          <span className="mt-0.5 text-[10px] font-extrabold uppercase tracking-wider text-zinc-300">
                            arıza
                          </span>
                        </div>
                      </div>
                    </button>

                    <div className="divide-y divide-white/10 border-t border-black/25">
                      {groupFaults.map((fault) => renderFaultRow(fault))}
                    </div>
                  </div>
                );
              })()}

              {/* OTHER JOB-TYPE ROWS: Rounded cards with wider gaps and separate rounded fault count box */}
              {remainingEntries.length > 0 && (
                <div className={focusedEntry ? 'border-t border-white/10 pt-3.5 space-y-2.5' : 'space-y-3.5 sm:space-y-4'}>
                  {focusedEntry && (
                    <div className="px-1 pb-0.5 font-mono text-[11px] font-semibold tracking-[0.08em] text-zinc-400">
                      DİĞER İŞ TÜRLERİ
                    </div>
                  )}
                  {remainingEntries.map(([jobTypeKey, groupFaults]) => {
                    const groupTheme = getJobTypeCardTheme(jobTypeKey);
                    const isOwnType = isOwnDisciplineJobType(
                      jobTypeKey,
                      currentOperator.discipline,
                    );
                    const activeInGroupCount = groupFaults.filter(
                      (f) => f.status === 'Müdahalede',
                    ).length;

                    if (focusedEntry) {
                      return (
                        <button
                          key={`${filterMode}::compact::${jobTypeKey}`}
                          type="button"
                          aria-expanded="false"
                          onClick={() => {
                            toggleGroup(jobTypeKey);
                            window.scrollTo({ top: 0, behavior: 'smooth' });
                          }}
                          className="group flex w-full items-stretch gap-2 text-left"
                        >
                          <div
                            className={`flex min-w-0 flex-1 items-center justify-between gap-2 rounded-xl transition-transform active:scale-[0.99] ${groupTheme.headerBgClass} ${
                              isOwnType
                                ? 'min-h-[56px] px-4 py-2.5 ring-2 ring-white/25'
                                : 'min-h-[44px] px-3.5 py-2'
                            }`}
                          >
                            <div className="flex items-center gap-2 min-w-0">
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
                            {activeInGroupCount > 0 && (
                              <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-[#070A0D] px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300 tabular-nums">
                                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                                <span>{activeInGroupCount}</span>
                              </span>
                            )}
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
                              {groupFaults.length}
                            </span>
                            <span className="mt-0.5 text-[9px] font-extrabold uppercase tracking-wider text-zinc-300">
                              arıza
                            </span>
                          </div>
                        </button>
                      );
                    }

                    return (
                      <button
                        key={`${filterMode}::${jobTypeKey}`}
                        type="button"
                        aria-expanded="false"
                        onClick={() => toggleGroup(jobTypeKey)}
                        className="group flex w-full items-stretch gap-2.5 sm:gap-3 text-left"
                      >
                        <div
                          className={`flex min-w-0 flex-1 items-center justify-between gap-2.5 rounded-2xl shadow-md transition-transform active:scale-[0.99] ${groupTheme.headerBgClass} ${
                            isOwnType
                              ? 'min-h-[80px] sm:min-h-[88px] px-5 sm:px-6 py-4 ring-2 ring-white/30 shadow-lg'
                              : 'min-h-[60px] sm:min-h-[66px] px-4 sm:px-5 py-3'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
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
                          {activeInGroupCount > 0 && (
                            <span className="inline-flex shrink-0 items-center gap-1 rounded-xl border border-emerald-400/60 bg-[#070A0D] px-2 py-1 font-mono text-[11px] font-bold text-emerald-300 tabular-nums">
                              <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" aria-hidden="true" />
                              <span>{activeInGroupCount} aktif</span>
                            </span>
                          )}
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
                            {groupFaults.length}
                          </span>
                          <span
                            className={`mt-1 font-extrabold uppercase tracking-wider text-zinc-300 ${
                              isOwnType ? 'text-[11px]' : 'text-[10px]'
                            }`}
                          >
                            arıza
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </section>

      {/* Focused Machine Fault Detail Modal (Hides other faults; tap machine or backdrop to return to list) */}
      {selectedFault && (() => {
        const fault = selectedFault;
        const isMyActiveJob =
          fault.status === 'Müdahalede' &&
          (sameOperatorName(fault.assignedTo, currentOperator.name) ||
            fault.helpers.some((h) => sameOperatorName(h, currentOperator.name)));
        const isLockedElsewhere =
          !isMyActiveJob && Boolean(findOperatorActiveFault(faults, currentOperator, fault.id));
        const isSomeoneElseWorking =
          fault.status === 'Müdahalede' &&
          fault.assignedTo !== null &&
          !sameOperatorName(fault.assignedTo, currentOperator.name);
        const isUnderIntervention = fault.status === 'Müdahalede';
        const theme = getJobTypeCardTheme(fault.jobType);
        const durationMins = isUnderIntervention
          ? diffMinutes(fault.activeStartedAt ?? fault.startedAt ?? fault.createdAt)
          : diffMinutes(fault.createdAt);

        return (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="fault-detail-modal-title"
            className="fixed left-0 right-0 bottom-0 top-[calc(3.25rem+env(safe-area-inset-top,0px))] sm:top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-[25] flex items-start justify-center bg-black/55 px-3 pt-2.5 pb-[calc(4.75rem+env(safe-area-inset-bottom,0px))] backdrop-blur-[2px] sm:px-4 sm:pt-4 md:pb-6"
            onClick={() => setSelectedFaultId(null)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className={`flex min-h-[60dvh] max-h-full w-full max-w-lg flex-col overflow-hidden overflow-y-auto rounded-2xl border shadow-2xl backdrop-blur-md ${
                isUnderIntervention
                  ? 'border-emerald-400/50 bg-[#09231B]/92 text-white'
                  : `${theme.cardClass} bg-[#111518]/92 text-zinc-100`
              }`}
            >
              {/* Top Solid Job-Type Strip */}
              <div
                className={`flex items-center justify-between gap-2 px-3.5 py-2 ${
                  isUnderIntervention ? 'bg-emerald-400 text-[#070A0D]' : theme.headerBgClass
                }`}
              >
                <span
                  className={`truncate font-sans text-xs font-black tracking-tight uppercase ${
                    isUnderIntervention ? 'text-[#070A0D]' : theme.headerTextClass
                  }`}
                >
                  {isUnderIntervention ? 'MÜDAHALEDE · ' : ''}
                  {fault.jobType || 'ARIZA DETAYI'}
                </span>
                <div className="flex shrink-0 items-center gap-2">
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-xs font-extrabold tabular-nums ${
                      isUnderIntervention ? 'text-[#070A0D]' : theme.headerTextClass
                    }`}
                  >
                    <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{formatTrDuration(durationMins)}</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedFaultId(null)}
                    aria-label="Listeye dön"
                    className={`flex h-7 w-7 items-center justify-center rounded-sm transition-colors ${
                      isUnderIntervention
                        ? 'bg-black/15 text-[#070A0D] hover:bg-black/25'
                        : `bg-black/15 ${theme.headerTextClass} hover:bg-black/25`
                    }`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Clickable Machine Header — Tapping again returns straight to list */}
              <button
                type="button"
                onClick={() => setSelectedFaultId(null)}
                className={`flex w-full items-start justify-between gap-2 border-b px-4 py-3 text-left transition-colors ${
                  isUnderIntervention
                    ? 'border-emerald-400/20 hover:bg-black/15'
                    : 'border-white/10 hover:bg-white/5'
                }`}
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5 text-[10px] font-mono uppercase tracking-[0.06em] text-zinc-400">
                    <ArrowLeft className="h-3 w-3 text-[#22D3EE]" aria-hidden="true" />
                    <span>Listeye dönmek için dokunun</span>
                  </div>
                  <h2
                    id="fault-detail-modal-title"
                    className="mt-1 text-base sm:text-lg font-extrabold leading-snug text-white break-words"
                  >
                    {fault.machine}
                  </h2>
                  {isUnderIntervention ? (
                    <div className="mt-1 inline-flex items-center gap-1 text-xs font-semibold text-emerald-300">
                      <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>
                        {fault.assignedTo || 'Operatör'}
                        {fault.helpers.length > 0 ? ` (+${fault.helpers.join(', ')})` : ''}
                      </span>
                    </div>
                  ) : (
                    fault.status !== 'Açık' && (
                      <div className={`mt-1 font-mono text-xs font-bold ${theme.accentTextClass}`}>
                        {fault.status}
                      </div>
                    )
                  )}
                </div>
              </button>

              {/* Fault Details Body */}
              <div className="flex flex-1 flex-col gap-3 p-4 text-xs">
                <div
                  className={`rounded-lg border px-3 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap ${
                    isUnderIntervention
                      ? 'border-emerald-400/25 bg-black/35 text-zinc-100'
                      : 'border-white/10 bg-[#0A0D10] text-zinc-100'
                  }`}
                >
                  {fault.description || 'Açıklama girilmemiş'}
                </div>

                <div className="space-y-1 rounded-lg border border-white/10 bg-black/25 px-3 py-2 text-[11px] text-zinc-300">
                  {fault.createdAt && (
                    <div className="flex items-center gap-1.5 font-mono font-semibold text-zinc-100 tabular-nums">
                      <Clock className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                      <span>Açılış: {formatTrDateAndTime(fault.createdAt)}</span>
                    </div>
                  )}
                  {fault.costCenter && (
                    <div className="font-mono text-zinc-400">{fault.costCenter}</div>
                  )}
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-zinc-400">
                    {fault.shift && <span>{fault.shift}</span>}
                    {fault.userName && <span>· Açan: {fault.userName}</span>}
                    {fault.preAssignedTo && (
                      <span className="font-semibold text-amber-300">
                        · Atanan: {fault.preAssignedTo}
                      </span>
                    )}
                  </div>
                </div>

                {fault.handoverNote && (
                  <div className="rounded-lg border border-white/10 bg-black/30 px-3 py-2 text-xs text-zinc-200">
                    <span className="text-zinc-400">Devir Notu: </span>
                    <span className="font-medium text-white">{fault.handoverNote}</span>
                  </div>
                )}

                {fault.machineChangeRequest && (
                  <div className="rounded-lg border border-amber-400/45 bg-amber-950/45 px-3 py-2 text-xs text-amber-100">
                    <div className="font-bold text-amber-300">
                      Yanlış Makine Talebi Admin Onayı Bekliyor
                    </div>
                    <div className="mt-0.5 text-[11px] text-amber-100/90">
                      <span className="line-through opacity-75">
                        {fault.machineChangeRequest.currentMachine}
                      </span>{' '}
                      → <strong className="text-white">{fault.machineChangeRequest.requestedMachine}</strong>{' '}
                      ({fault.machineChangeRequest.requestedBy})
                    </div>
                  </div>
                )}

                {fault.status === 'Parça Bekliyor' && (
                  <button
                    type="button"
                    disabled={busyId === fault.id}
                    onClick={() => void handleArrived(fault, 'part-arrived')}
                    className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-teal-400/35 bg-teal-950/60 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-900/60 disabled:opacity-50"
                  >
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {busyId === fault.id ? 'İşleniyor...' : 'Yedek Parça Geldi (Beklemeyi Bitir)'}
                    </span>
                  </button>
                )}

                {fault.status === 'Dış Servis Bekliyor' && (
                  <button
                    type="button"
                    disabled={busyId === fault.id}
                    onClick={() => void handleArrived(fault, 'external-arrived')}
                    className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#22D3EE]/35 bg-[#0D1E24] px-3 text-xs font-semibold text-[#22D3EE] hover:bg-[#122931] disabled:opacity-50"
                  >
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {busyId === fault.id ? 'İşleniyor...' : 'Dış Servis Geldi (Beklemeyi Bitir)'}
                    </span>
                  </button>
                )}

                {/* Primary Action Buttons */}
                <div className="flex items-center gap-2 pt-1">
                  {isMyActiveJob ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFaultId(null);
                        onOpenActiveFault(fault);
                      }}
                      className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-400 px-3 text-sm font-bold text-[#070A0D] hover:bg-emerald-300"
                    >
                      {!canBypassQr && secondQrUnlockedFaultId !== fault.id ? (
                        <>
                          <QrCode className="h-4 w-4" aria-hidden="true" />
                          <span>2. QR Okut · İşlemleri Aç</span>
                        </>
                      ) : (
                        <>
                          <Wrench className="h-4 w-4" aria-hidden="true" />
                          <span>Aktif Müdahaleyi Yönet</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isLockedElsewhere}
                      onClick={() => {
                        setSelectedFaultId(null);
                        onRequestQrStart(fault);
                      }}
                      className={`flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-sm font-bold disabled:opacity-40 ${
                        isUnderIntervention
                          ? 'border border-emerald-400/40 bg-emerald-950/70 text-emerald-100 hover:bg-emerald-900/70'
                          : isSomeoneElseWorking
                            ? theme.helperButtonClass
                            : theme.primaryButtonClass
                      }`}
                    >
                      {isLockedElsewhere ? (
                        <>
                          <Lock className="h-4 w-4" aria-hidden="true" />
                          <span>Başka İşte Kilitlisiniz</span>
                        </>
                      ) : isSomeoneElseWorking ? (
                        <>
                          <Users className="h-4 w-4" aria-hidden="true" />
                          <span>{canBypassQr ? 'Yardımcı Gir (QR’sız)' : 'QR ile Yardımcı Gir'}</span>
                        </>
                      ) : canBypassQr ? (
                        <>
                          <Wrench className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {fault.interventions.length > 0
                              ? 'Müdahaleye Devam Et (QR’sız)'
                              : 'Bakımı Başlat (QR’sız)'}
                          </span>
                        </>
                      ) : (
                        <>
                          <QrCode className="h-4 w-4" aria-hidden="true" />
                          <span>
                            {fault.interventions.length > 0 ? 'QR Okut & Devam Et' : 'QR Okut & Başlat'}
                          </span>
                        </>
                      )}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFaultId(null);
                      onOpenFaultChat(fault);
                    }}
                    aria-label="Bu arıza hakkında ekip sohbetine yaz"
                    className={`flex min-h-[46px] min-w-[46px] shrink-0 items-center justify-center rounded-lg ${
                      isUnderIntervention
                        ? 'border border-emerald-400/25 bg-black/30 text-emerald-200 hover:bg-black/50'
                        : theme.iconButtonClass
                    }`}
                  >
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                  </button>

                  {fault.photoUrl && fault.photoUrl.startsWith('http') && (
                    <button
                      type="button"
                      onClick={() => setPhotoPreviewUrl(fault.photoUrl)}
                      aria-label="Arıza fotoğrafını gör"
                      className={`flex min-h-[46px] min-w-[46px] shrink-0 items-center justify-center rounded-lg ${
                        isUnderIntervention
                          ? 'border border-emerald-400/25 bg-black/30 text-emerald-200 hover:bg-black/50'
                          : theme.iconButtonClass
                      }`}
                    >
                      <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </div>

                {/* Compact Secondary Footer: Small Wrong Machine button + Return to List */}
                <div className="mt-auto flex items-center justify-between gap-2 border-t border-white/10 pt-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFaultId(null);
                      onOpenMachineChange(fault);
                    }}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-md border border-amber-400/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition-colors hover:bg-amber-500/20"
                  >
                    <ArrowLeftRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>{isAdmin ? 'Makine Değiştir' : 'Yanlış Makine'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSelectedFaultId(null)}
                    className="inline-flex min-h-[30px] items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-white"
                  >
                    <ArrowLeft className="h-3 w-3" aria-hidden="true" />
                    <span>Listeye Dön</span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        );
      })()}

      {/* Photo Preview Modal */}
      {photoPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[60] flex items-end justify-center bg-black/85 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => setPhotoPreviewUrl(null)}
        >
          <div
            className="w-full max-w-lg overflow-hidden rounded-t-3xl border border-white/10 bg-[#14171A] p-4 pb-safe-sheet sm:rounded-2xl sm:p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-700 sm:hidden" />
            <img
              src={photoPreviewUrl}
              alt="Arıza fotoğrafı"
              referrerPolicy="no-referrer"
              className="max-h-[68dvh] w-full rounded-xl bg-black object-contain"
            />
            <button
              type="button"
              onClick={() => setPhotoPreviewUrl(null)}
              className="mt-3.5 min-h-[48px] w-full rounded-xl bg-[#22D3EE] text-sm font-bold text-[#070A0D]"
            >
              Kapat
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
