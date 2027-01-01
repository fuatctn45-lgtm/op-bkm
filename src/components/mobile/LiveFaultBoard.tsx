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
  PauseCircle,
  Play,
  QrCode,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTrDateAndTime } from '../../lib/googleSheets';
import { getJobTypeCardTheme } from '../../lib/jobTypeColors';
import {
  findOperatorActiveFault,
  formatShortOperatorName,
  getJobTypeSortRank,
  getOperatorBreakInfo,
  isFaultBreakPaused,
  isFaultInTodayList,
  isJobTypeVisibleForDiscipline,
  isOperatorBreakPausedOnFault,
  isOwnDisciplineJobType,
  sameOperatorName,
} from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator, ShiftScheduleConfig } from '../../types/app';
import { LiveTeamClocksView } from './LiveTeamClocksView';
import { OperatorUserIcon } from './OperatorUserIcon';

interface LiveFaultBoardProps {
  faults: FaultRecord[];
  operators?: MaintenanceOperator[];
  shiftScheduleConfig?: ShiftScheduleConfig | null;
  onRequestShiftSchedule?: () => void;
  currentOperator: MaintenanceOperator;
  isAdmin: boolean;
  canBypassQr: boolean;
  secondQrUnlockedFaultId?: string | null;
  onRequestQrStart: (fault: FaultRecord) => void;
  onRequestBreakResume: (fault: FaultRecord) => void;
  onOpenActiveFault: (fault: FaultRecord) => void;
  onMarkWaitingArrived: (
    fault: FaultRecord,
    trigger: 'part-arrived' | 'external-arrived',
  ) => Promise<void>;
  onOpenFaultChat: (fault: FaultRecord) => void;
  onOpenMachineChange: (fault: FaultRecord) => void;
}

type FaultListMode = 'today' | 'overdue' | 'assigned';
type FilterMode = FaultListMode | 'liveTeam';

function getGroupAccentHex(jobType: string | null | undefined): string {
  const norm = (jobType ?? '').trim().toLocaleUpperCase('tr-TR');
  if (norm.includes('ELEKTRİK') || norm.includes('ELEKTRIK')) return '#FFFF00';
  if (norm.includes('MEKANİK') || norm.includes('MEKANIK')) return '#4CB8C4';
  if (
    norm.includes('GÜVENL') ||
    norm.includes('GUVENL') ||
    norm.includes('İSG') ||
    norm.includes('ISG')
  ) {
    return '#FB7185';
  }
  if (norm.includes('PLANLI')) return '#F59E0B';
  if (norm.includes('TEKRAR') || norm.includes('EKRAR')) return '#C084FC';
  if (norm.includes('HAKKINDA') || norm.includes('BAKIM HAK')) return '#CBD2D9';
  return '#94A3B8';
}

function formatHm(date: Date | null | undefined): string {
  if (!date || Number.isNaN(date.getTime())) return '--:--';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function FaultRowGlyph({
  isActive,
  isBreakPaused,
  isWaitingPartOrExternal,
  accent,
}: {
  isActive: boolean;
  isBreakPaused: boolean;
  isWaitingPartOrExternal: boolean;
  accent: string;
}) {
  if (isBreakPaused) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="8" fill="#2E1A47" />
        <path d="M14.5 5.4a6.6 6.6 0 0 1 0 13.2 6.6 6.6 0 1 0 0-13.2z" fill="#FDE047" />
      </svg>
    );
  }
  if (isActive) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="5.5" fill="#46D678" />
        <g stroke="#46D678" strokeWidth="2" strokeLinecap="round">
          <line x1="12" y1="2.2" x2="12" y2="4.2" />
          <line x1="12" y1="19.8" x2="12" y2="21.8" />
          <line x1="2.2" y1="12" x2="4.2" y2="12" />
          <line x1="19.8" y1="12" x2="21.8" y2="12" />
        </g>
      </svg>
    );
  }
  if (isWaitingPartOrExternal) {
    return (
      <svg width="18" height="18" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
        <rect x="6" y="6" width="12" height="12" rx="3" fill="none" stroke="#FB923C" strokeWidth="2" />
        <circle cx="12" cy="12" r="2.2" fill="#FB923C" />
      </svg>
    );
  }
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r="5.5" fill="none" stroke={accent} strokeWidth="2.4" />
    </svg>
  );
}

export function LiveFaultBoard({
  faults,
  operators = [],
  shiftScheduleConfig = null,
  onRequestShiftSchedule,
  currentOperator,
  isAdmin,
  canBypassQr,
  secondQrUnlockedFaultId = null,
  onRequestQrStart,
  onRequestBreakResume,
  onOpenActiveFault,
  onMarkWaitingArrived,
  onOpenFaultChat,
  onOpenMachineChange,
}: LiveFaultBoardProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('today');
  const [openGroupsByTab, setOpenGroupsByTab] = useState<Record<FaultListMode, string[]>>({
    today: [],
    overdue: [],
    assigned: [],
  });
  const autoOpenedTabsRef = useRef<Set<string>>(new Set());
  const requestedShiftScheduleRef = useRef(false);
  const [selectedFaultId, setSelectedFaultId] = useState<string | null>(null);
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const selectedFault = useMemo(
    () => (selectedFaultId ? faults.find((f) => f.id === selectedFaultId) ?? null : null),
    [faults, selectedFaultId],
  );

  const isAssignedToMe = (f: FaultRecord) =>
    sameOperatorName(f.preAssignedTo, currentOperator.name) ||
    Boolean(f.preAssignedTeam?.some((n) => sameOperatorName(n, currentOperator.name))) ||
    Boolean(
      f.closeApproval?.requiredOperators?.some((n) => sameOperatorName(n, currentOperator.name)),
    ) ||
    sameOperatorName(f.assignedTo, currentOperator.name) ||
    f.helpers.some((h) => sameOperatorName(h, currentOperator.name));

  // Operator's own currently active / break-paused fault (pinned at top when present)
  const myActiveFault = useMemo(
    () => findOperatorActiveFault(faults, currentOperator) ?? null,
    [faults, currentOperator],
  );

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
    () => visibleFaults.filter((f) => isFaultInTodayList(f)),
    [visibleFaults],
  );

  const overdueFaults = useMemo(
    () => visibleFaults.filter((f) => !isFaultInTodayList(f)),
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
          const aActive = a.status === 'Müdahalede' || a.status === 'Duraklatıldı' ? 0 : 1;
          const bActive = b.status === 'Müdahalede' || b.status === 'Duraklatıldı' ? 0 : 1;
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

  // Lazily request TTL-cached shift schedule config only when user opens Canlı Ekip
  useEffect(() => {
    if (filterMode === 'liveTeam' && !requestedShiftScheduleRef.current) {
      requestedShiftScheduleRef.current = true;
      onRequestShiftSchedule?.();
    }
  }, [filterMode, onRequestShiftSchedule]);

  // Reset auto-opened groups whenever a different operator or discipline signs in
  useEffect(() => {
    autoOpenedTabsRef.current.clear();
    setOpenGroupsByTab({ today: [], overdue: [], assigned: [] });
  }, [currentOperator.id, currentOperator.discipline]);

  // Automatically expand operator's own discipline group on top (or all groups on Görevlerim)
  useEffect(() => {
    if (filterMode === 'liveTeam') return;
    const mode: FaultListMode = filterMode;
    const tabKey = `${currentOperator.id}:${currentOperator.discipline}:${mode}`;
    if (autoOpenedTabsRef.current.has(tabKey)) return;
    if (groupedByJobType.length === 0) return;

    autoOpenedTabsRef.current.add(tabKey);
    if (mode === 'assigned') {
      setOpenGroupsByTab((prev) => ({
        ...prev,
        [mode]: groupedByJobType.map(([key]) => key),
      }));
      return;
    }

    const ownGroup = groupedByJobType.find(([jobTypeKey]) =>
      isOwnDisciplineJobType(jobTypeKey, currentOperator.discipline),
    );
    const defaultKey = ownGroup ? ownGroup[0] : groupedByJobType[0][0];
    setOpenGroupsByTab((prev) => ({
      ...prev,
      [mode]: prev[mode].length > 0 ? prev[mode] : [defaultKey],
    }));
  }, [currentOperator.id, currentOperator.discipline, filterMode, groupedByJobType]);

  const toggleGroup = (jobTypeKey: string) => {
    if (filterMode === 'liveTeam') return;
    const mode: FaultListMode = filterMode;
    const tabKey = `${currentOperator.id}:${currentOperator.discipline}:${mode}`;
    autoOpenedTabsRef.current.add(tabKey);
    setOpenGroupsByTab((prev) => {
      const current = prev[mode];
      const next = current.includes(jobTypeKey)
        ? current.filter((k) => k !== jobTypeKey)
        : [...current, jobTypeKey];
      return { ...prev, [mode]: next };
    });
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

  const getShortBreakTag = (f: FaultRecord, name: string | null): string => {
    if (!name) return '';
    const info = getOperatorBreakInfo(f, name);
    if (!info) return '';
    return info.reason.toLocaleUpperCase('tr-TR').includes('YEMEK') ? ' (Yemekte)' : ' (Çayda)';
  };

  const renderFaultRow = (fault: FaultRecord, accent: string) => {
    const isUnderIntervention = fault.status === 'Müdahalede';
    const isBreakPaused = isFaultBreakPaused(fault);
    const isWaitingPart = fault.status === 'Parça Bekliyor';
    const isWaitingExternal = fault.status === 'Dış Servis Bekliyor';
    const isWaitingPartOrExternal = isWaitingPart || isWaitingExternal;
    const isArrivedReady =
      fault.status === 'Yedek Parça Geldi' || fault.status === 'Dış Servis Geldi';
    const isUrgentSwitch = fault.status === 'Acil Geçiş / Duraklatıldı';
    const isHandoverOrUrgent =
      fault.status === 'Vardiya Devri' ||
      fault.status === 'Arıza Devri' ||
      isUrgentSwitch;

    const isMyPrimary = sameOperatorName(fault.assignedTo, currentOperator.name);
    const isMyHelper = fault.helpers.some((h) => sameOperatorName(h, currentOperator.name));
    const isMyActiveJob = (isUnderIntervention || isBreakPaused) && (isMyPrimary || isMyHelper);
    const myBreakInfo = isMyActiveJob
      ? getOperatorBreakInfo(fault, currentOperator.name)
      : null;
    const isMeBreakPaused = Boolean(myBreakInfo);
    const otherLockedFault = !isMyActiveJob
      ? findOperatorActiveFault(faults, currentOperator, fault.id)
      : null;
    const isLockedElsewhere = Boolean(otherLockedFault);

    const isWaitingApproval =
      fault.status === 'Kapatma Onayı Bekliyor' && Boolean(fault.closeApproval);
    const approvalTotal = fault.closeApproval?.requiredOperators.length ?? 0;
    const approvalApprovedCount = fault.closeApproval
      ? fault.closeApproval.requiredOperators.filter(
          (n) => fault.closeApproval!.approvals[n.trim().toLocaleUpperCase('tr-TR')]?.status === 'approved',
        ).length
      : 0;
    const teamList =
      Array.isArray(fault.preAssignedTeam) && fault.preAssignedTeam.length > 0
        ? fault.preAssignedTeam
        : fault.preAssignedTo
          ? [fault.preAssignedTo]
          : [];

    const hasActiveHelpers =
      (isUnderIntervention || isBreakPaused) && fault.helpers.length > 0;
    const activeHelperNames = hasActiveHelpers
      ? fault.helpers
          .map((h) => `${formatShortOperatorName(h)}${getShortBreakTag(fault, h)}`)
          .join(', ')
      : '';

    const activeLeadText =
      isWaitingApproval
        ? `Onay Bekliyor (${approvalApprovedCount}/${approvalTotal}) · İsteyen: ${formatShortOperatorName(fault.closeApproval?.requestedBy)}`
        : isUnderIntervention || isBreakPaused
          ? `${formatShortOperatorName(fault.assignedTo) || 'Operatör'}${getShortBreakTag(fault, fault.assignedTo)}`
          : teamList.length >= 2
            ? `Ortak (${teamList.length}): ${teamList.map(formatShortOperatorName).join(', ')}`
            : fault.preAssignedTo
              ? `Atanan: ${formatShortOperatorName(fault.preAssignedTo)}`
              : null;

    const leadColor = isWaitingApproval
      ? '#F59E0B'
      : isMeBreakPaused || isBreakPaused
        ? '#FBBF24'
        : isUnderIntervention
          ? '#46D678'
          : '#A5B4FC';

    const leadBg = isWaitingApproval
      ? 'rgba(245,158,11,0.16)'
      : isMeBreakPaused || isBreakPaused
        ? 'rgba(251,191,36,0.16)'
        : isUnderIntervention
          ? 'rgba(70,214,120,0.16)'
          : 'rgba(165,180,252,0.14)';

    const rightLabel = isWaitingApproval
      ? `ONAY ${approvalApprovedCount}/${approvalTotal}`
      : isMeBreakPaused || isBreakPaused
        ? 'MOLA'
        : isUnderIntervention
          ? isMyHelper
            ? 'YRD'
            : 'ANA'
          : isWaitingPart
            ? 'PARÇA'
            : isWaitingExternal
              ? 'SERVİS'
              : isArrivedReady
                ? 'GELDİ'
                : isUrgentSwitch
                  ? 'ACİL'
                  : isHandoverOrUrgent
                    ? 'DEVİR'
                    : isLockedElsewhere
                      ? 'DETAY'
                      : canBypassQr
                        ? 'BAŞLA'
                        : 'QR';

    const rightColor = isWaitingApproval
      ? '#F59E0B'
      : isMeBreakPaused || isBreakPaused
      ? '#FBBF24'
      : isUnderIntervention
        ? '#46D678'
        : isWaitingPartOrExternal
          ? '#FB923C'
          : isArrivedReady
            ? '#2DD4BF'
            : isUrgentSwitch
              ? '#FB7185'
              : isHandoverOrUrgent
                ? '#A5B4FC'
                : isLockedElsewhere
                  ? '#7EA5A2'
                  : accent;

    return (
      <button
        key={fault.id}
        type="button"
        onClick={() => setSelectedFaultId(fault.id)}
        className="flex w-full items-center justify-between gap-3 pt-1.5 text-left transition-opacity active:opacity-75"
      >
        <div className="flex min-w-0 items-start gap-2.5">
          {isWaitingApproval || teamList.length >= 2 ? (
            <span
              className="job-approval-beacon mt-1 shrink-0"
              style={{ ['--beacon-color' as string]: accent }}
              title="Çoklu kapatma onayı gerektirir (2+ görevli)"
              aria-hidden="true"
            />
          ) : (
            <FaultRowGlyph
              isActive={isUnderIntervention}
              isBreakPaused={isBreakPaused || isMeBreakPaused}
              isWaitingPartOrExternal={isWaitingPartOrExternal}
              accent={accent}
            />
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="truncate text-[15px] sm:text-base font-bold leading-tight"
                style={{ color: accent }}
              >
                {fault.machine}
              </span>
              {fault.machineChangeRequest && (
                <span
                  className="inline-flex items-center gap-0.5 rounded border px-1 py-0.5 text-[10px] font-bold"
                  style={{
                    borderColor: 'rgba(251,191,36,0.45)',
                    background: 'rgba(251,191,36,0.12)',
                    color: '#FBBF24',
                  }}
                >
                  <ArrowLeftRight className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                  <span>{fault.machineChangeRequest.requestedMachine}</span>
                </span>
              )}
            </div>
            <div
              className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 min-w-0 pb-1 text-xs leading-snug"
              style={{ color: '#7EA5A2' }}
            >
              {activeLeadText && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                    isUnderIntervention && !isBreakPaused && !isMeBreakPaused && !isWaitingApproval
                      ? 'active-op-blink-line'
                      : ''
                  }`}
                  style={{ color: leadColor, background: leadBg }}
                >
                  {!isWaitingApproval && (
                    <OperatorUserIcon
                      className="h-3 w-3 shrink-0"
                      color={
                        isMeBreakPaused || isBreakPaused
                          ? '#38BDF8'
                          : isUnderIntervention
                            ? '#22D3EE'
                            : '#FBBF24'
                      }
                      strokeWidth={2.2}
                    />
                  )}
                  <span>{activeLeadText}</span>
                </span>
              )}
              {activeHelperNames && (
                <span
                  className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-bold leading-none ${
                    isUnderIntervention && !isBreakPaused && !isMeBreakPaused && !isWaitingApproval
                      ? 'active-helper-blink-line'
                      : ''
                  }`}
                  style={{ color: '#FFFF00', background: 'rgba(255,255,0,0.14)' }}
                >
                  <OperatorUserIcon
                    className="h-3 w-3 shrink-0"
                    color="#FB7185"
                    strokeWidth={2.2}
                  />
                  <span>{activeHelperNames}</span>
                </span>
              )}
              <span className="min-w-0 truncate">
                {activeLeadText
                  ? fault.description || ''
                  : fault.description || 'Açıklama girilmemiş'}
              </span>
            </div>
          </div>
        </div>

        <div className="shrink-0 text-right">
          <div
            className="font-mono text-xs font-bold leading-tight tabular-nums"
            style={{ color: rightColor }}
          >
            {rightLabel}
          </div>
          <div
            className="mt-0.5 font-mono text-[11px] tabular-nums"
            style={{ color: '#7EA5A2' }}
          >
            {formatHm(fault.createdAt)}
          </div>
        </div>
      </button>
    );
  };

  const renderPinnedActiveJob = () => {
    if (!myActiveFault) return null;
    const isBreakPaused = isFaultBreakPaused(myActiveFault);
    const myBreakInfo = getOperatorBreakInfo(myActiveFault, currentOperator.name);
    const isMeBreakPaused = Boolean(myBreakInfo);
    const isMyPrimary = sameOperatorName(myActiveFault.assignedTo, currentOperator.name);

    const statusLine = isMeBreakPaused
      ? `MOLADASINIZ · ${(myBreakInfo?.reason || 'MOLA').toLocaleUpperCase('tr-TR')}`
      : isBreakPaused
        ? `DURAKLATILDI · ${(myActiveFault.breakReason || 'MOLA').toLocaleUpperCase('tr-TR')}`
        : isMyPrimary
          ? 'AKTİF İŞİM · MÜDAHALEDE'
          : 'AKTİF İŞİM · YARDIMCI';

    const accent = isMeBreakPaused || isBreakPaused ? '#FBBF24' : '#46D678';
    const bgTint =
      isMeBreakPaused || isBreakPaused ? 'rgba(251,191,36,0.08)' : 'rgba(70,214,120,0.08)';
    const borderTint =
      isMeBreakPaused || isBreakPaused ? 'rgba(251,191,36,0.45)' : 'rgba(70,214,120,0.45)';
    const startRef = myActiveFault.activeStartedAt ?? myActiveFault.startedAt ?? myActiveFault.createdAt;

    const primaryLabel = isMeBreakPaused ? 'Devam Et' : 'İşi Yönet';

    const handlePrimaryClick = () => {
      if (isMeBreakPaused) {
        onRequestBreakResume(myActiveFault);
        return;
      }
      onOpenActiveFault(myActiveFault);
    };

    return (
      <section
        className="rounded-xl p-3.5 space-y-3"
        style={{ background: bgTint, border: `1px solid ${borderTint}` }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <span
              className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full animate-pulse"
              style={{ background: accent }}
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="font-mono text-[11px] font-bold tracking-wide" style={{ color: accent }}>
                {statusLine}
              </div>
              <div
                className="truncate text-base sm:text-lg font-bold leading-snug"
                style={{ color: getGroupAccentHex(myActiveFault.jobType) }}
              >
                {myActiveFault.machine}
              </div>
              {myActiveFault.description && (
                <div className="mt-0.5 truncate text-xs" style={{ color: '#7EA5A2' }}>
                  {myActiveFault.description}
                </div>
              )}
            </div>
          </div>

          <div className="shrink-0 text-right font-mono text-xs font-bold tabular-nums" style={{ color: accent }}>
            {formatHm(startRef)} · {isMyPrimary ? 'ANA' : 'YRD'}
          </div>
        </div>

        {/* Balanced compact 3-button row: Kapat · Makine Değiş · Mesaj */}
        <div className="grid grid-cols-3 gap-2 pt-0.5 text-xs font-bold">
          <button
            type="button"
            onClick={handlePrimaryClick}
            className="min-h-[36px] rounded-lg px-2 py-1.5 transition-opacity active:opacity-75"
            style={{ background: accent, color: '#061A14' }}
          >
            {primaryLabel}
          </button>
          <button
            type="button"
            onClick={() => onOpenMachineChange(myActiveFault)}
            className="min-h-[36px] rounded-lg border px-2 py-1.5 transition-opacity active:opacity-75"
            style={{
              borderColor: 'rgba(251,191,36,0.45)',
              color: '#FBBF24',
              background: 'rgba(251,191,36,0.08)',
            }}
          >
            Makine Değiş
          </button>
          <button
            type="button"
            onClick={() => onOpenFaultChat(myActiveFault)}
            className="min-h-[36px] rounded-lg border px-2 py-1.5 transition-opacity active:opacity-75"
            style={{
              borderColor: 'rgba(191,234,227,0.35)',
              color: '#BFEAE3',
              background: 'rgba(191,234,227,0.06)',
            }}
          >
            Mesaj
          </button>
        </div>
      </section>
    );
  };

  const activeTeamCount = useMemo(
    () =>
      operators.filter(
        (op) =>
          faults.some(
            (f) =>
              (f.status === 'Müdahalede' || f.status === 'Duraklatıldı') &&
              (sameOperatorName(f.assignedTo, op.name) ||
                f.helpers.some((h) => sameOperatorName(h, op.name))),
          ) || Boolean(op.activeFaultMachine),
      ).length,
    [operators, faults],
  );

  const sectionMeta: Record<
    FilterMode,
    { headerTitle: string; emptyText: string }
  > = {
    today: {
      headerTitle: 'BUGÜN GELEN ARIZALAR',
      emptyText: 'Bugün açılmış kapatılmamış arıza bulunmuyor.',
    },
    overdue: {
      headerTitle: 'SARKAN ARIZALAR',
      emptyText: 'Önceki günlerden sarkan kapatılmamış arıza yok.',
    },
    assigned: {
      headerTitle: 'ATANAN GÖREVLERİM',
      emptyText: 'Üzerinize atanmış aktif bir arıza bulunmuyor.',
    },
    liveTeam: {
      headerTitle: 'CANLI EKİP',
      emptyText: 'Kayıtlı operatör bulunmuyor.',
    },
  };

  const currentMeta = sectionMeta[filterMode];
  const activeNowFaults = useMemo(
    () =>
      visibleFaults
        .filter((f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı')
        .sort((a, b) => {
          const aPaused = isFaultBreakPaused(a) ? 1 : 0;
          const bPaused = isFaultBreakPaused(b) ? 1 : 0;
          if (aPaused !== bPaused) return aPaused - bPaused;
          const aStart = (a.activeStartedAt ?? a.startedAt ?? a.createdAt)?.getTime() ?? 0;
          const bStart = (b.activeStartedAt ?? b.startedAt ?? b.createdAt)?.getTime() ?? 0;
          return bStart - aStart;
        }),
    [visibleFaults],
  );
  const activeCountTotal = activeList.filter(
    (f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı',
  ).length;
  const waitingCountTotal = activeList.length - activeCountTotal;

  return (
    <div className="flex flex-1 flex-col space-y-3 sm:space-y-4">
      {/* 4-Tab Filter Controls: Bugün Gelenler · Sarkanlar · Görevlerim · Canlı Ekip */}
      <div className="flex items-center justify-between">
        <div className="flex w-full items-center gap-1 rounded-xl border border-[#17363C] bg-[#071417] p-1 font-mono sm:w-auto sm:gap-1.5">
          {(
            [
              {
                id: 'today',
                label: `Bugün Gelenler (${todayFaults.length})`,
                shortLabel: `Bugün (${todayFaults.length})`,
              },
              {
                id: 'overdue',
                label: `Sarkanlar (${overdueFaults.length})`,
                shortLabel: `Sarkan (${overdueFaults.length})`,
              },
              {
                id: 'assigned',
                label: `Görevlerim (${assignedFaults.length})`,
                shortLabel: `Görev (${assignedFaults.length})`,
              },
              {
                id: 'liveTeam',
                label: `Canlı Ekip (${activeTeamCount})`,
                shortLabel: `Canlı (${activeTeamCount})`,
              },
            ] as const
          ).map((item) => {
            const isActive = filterMode === item.id;
            const hasAssignedAlert = item.id === 'assigned' && assignedFaults.length > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterMode(item.id)}
                className={`relative flex items-center justify-center gap-1 rounded-lg border leading-tight tracking-tight transition-all duration-150 ${
                  isActive
                    ? 'flex-[1.55] sm:flex-none min-h-[44px] px-2.5 sm:px-4 text-[13px] min-[390px]:text-[14px] sm:text-[15px] font-extrabold'
                    : 'flex-[0.82] sm:flex-none min-h-[34px] px-1 sm:px-2.5 text-[9.5px] min-[390px]:text-[10px] sm:text-[11px] font-semibold'
                } ${
                  isActive
                    ? item.id === 'liveTeam'
                      ? 'border-[#46D678]/60 bg-[#0B2A1E] text-[#46D678]'
                      : 'border-[#22D3EE]/60 bg-[#0D2B31] text-[#D7E8A5]'
                    : hasAssignedAlert
                      ? 'animate-pulse border-amber-400/70 bg-amber-500/15 font-bold text-amber-200 hover:bg-amber-500/25'
                      : 'border-transparent text-[#7EA5A2]/90 hover:bg-[#0B2024] hover:text-[#D7E8A5]'
                }`}
              >
                {hasAssignedAlert && (
                  <span className="relative flex h-2 w-2 shrink-0" aria-hidden="true">
                    <span
                      className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${
                        isActive ? 'bg-[#D7E8A5]' : 'bg-amber-300'
                      }`}
                    />
                    <span
                      className={`relative inline-flex h-2 w-2 rounded-full ${
                        isActive ? 'bg-[#D7E8A5]' : 'bg-amber-400'
                      }`}
                    />
                  </span>
                )}
                <span className="truncate sm:hidden">{item.shortLabel}</span>
                <span className="hidden truncate sm:inline">{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {filterMode === 'liveTeam' ? (
        <LiveTeamClocksView
          operators={operators}
          faults={faults}
          shiftScheduleConfig={shiftScheduleConfig}
          onOpenFault={(fault) => setSelectedFaultId(fault.id)}
        />
      ) : (
        <div
          className="flex flex-1 flex-col gap-4 rounded-2xl px-3.5 py-4 font-mono sm:px-6 sm:py-5"
          style={{
            background: '#081A1E',
            color: '#D7E8A5',
            border: '1px solid rgba(126,165,162,0.16)',
          }}
        >
          {/* Pinned Active Job (balanced Kapat · Makine Değiş · Mesaj) */}
          {renderPinnedActiveJob()}

          {/* Compact active-operations strip right above Bugün Gelen Arızalar */}
          {filterMode === 'today' && activeNowFaults.length > 0 && (
            <section
              className="overflow-hidden rounded-xl border"
              style={{
                background: 'rgba(7,20,23,0.9)',
                borderColor: 'rgba(70,214,120,0.32)',
              }}
            >
              <div
                className="flex items-center justify-between gap-2 border-b px-2.5 py-1 text-[10px] font-bold tracking-wider"
                style={{
                  borderColor: 'rgba(70,214,120,0.2)',
                  background: 'rgba(70,214,120,0.08)',
                  color: '#46D678',
                }}
              >
                <div className="flex items-center gap-1.5">
                  <span className="h-1.5 w-1.5 rounded-full bg-[#46D678] animate-pulse" aria-hidden="true" />
                  <span>MÜDAHALEDE OLANLAR</span>
                </div>
                <span className="tabular-nums">{activeNowFaults.length}</span>
              </div>
              <div className="divide-y divide-[#17363C]/70">
                {activeNowFaults.map((f) => {
                  const paused = isFaultBreakPaused(f);
                  const accent = getGroupAccentHex(f.jobType);
                  const primaryShort = formatShortOperatorName(f.assignedTo) || 'Op';
                  const helpersShort = f.helpers.map(formatShortOperatorName).join(', ');
                  const refTime = f.activeStartedAt ?? f.startedAt ?? f.createdAt;
                  return (
                    <button
                      key={`live-strip-${f.id}`}
                      type="button"
                      onClick={() => setSelectedFaultId(f.id)}
                      className="flex w-full items-center justify-between gap-2 px-2.5 py-1.5 text-left text-[11px] transition-colors hover:bg-[#0B1E23]"
                    >
                      <div className="flex min-w-0 items-start gap-1.5">
                        <span
                          className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
                            paused ? 'bg-amber-400' : 'bg-[#46D678] animate-pulse'
                          }`}
                          aria-hidden="true"
                        />
                        <div className="min-w-0 leading-tight">
                          <div
                            className="truncate font-bold"
                            style={{ color: accent }}
                          >
                            {f.machine}
                          </div>
                          <div className="mt-0.5 pb-1 flex flex-wrap items-center gap-2.5 text-[13.5px] sm:text-[14px]">
                            <span
                              className="inline-flex items-center gap-1 font-extrabold live-strip-red-blink-line"
                              style={{ color: paused ? '#FBBF24' : '#46D678' }}
                            >
                              <OperatorUserIcon
                                className="h-3.5 w-3.5 shrink-0"
                                color={paused ? '#38BDF8' : '#22D3EE'}
                                strokeWidth={2.2}
                              />
                              <span>{primaryShort}</span>
                            </span>
                            {helpersShort && (
                              <span className="inline-flex items-center gap-1 font-extrabold text-[#FFFF00] live-strip-red-blink-line">
                                <OperatorUserIcon
                                  className="h-3.5 w-3.5 shrink-0"
                                  color="#FB7185"
                                  strokeWidth={2.2}
                                />
                                <span>{helpersShort}</span>
                              </span>
                            )}
                          </div>
                        </div>
                      </div>
                      <span
                        className="shrink-0 text-[10px] font-bold tabular-nums"
                        style={{ color: paused ? '#FBBF24' : '#7EA5A2' }}
                      >
                        {paused ? 'MOLA' : formatHm(refTime)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Minimal Header — NO discipline filter buttons, NO right-side ticking durations */}
          <div className="flex items-center justify-between gap-2 text-xs font-bold">
            <div className="flex items-center gap-2 min-w-0">
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: '#22D3EE' }} />
              <span id="active-faults-heading" className="truncate" style={{ color: '#BFEAE3' }}>
                {currentMeta.headerTitle}
              </span>
            </div>
            <span className="shrink-0 tabular-nums" style={{ color: '#7EA5A2' }}>
              {activeList.length} kayıt
            </span>
          </div>

          {/* Collapsible Job-Type Accordion Groups (own discipline on top & open) */}
          {groupedByJobType.length === 0 ? (
            <div
              className="flex flex-1 items-center justify-center rounded-xl border border-dashed py-12 px-4 text-center text-sm"
              style={{
                borderColor: 'rgba(126,165,162,0.28)',
                color: '#7EA5A2',
              }}
            >
              {currentMeta.emptyText}
            </div>
          ) : (
            <div className="flex flex-1 flex-col gap-2.5">
              {groupedByJobType.map(([jobTypeKey, groupFaults]) => {
                const isOpen = openGroupsByTab[filterMode].includes(jobTypeKey);
                const accent = getGroupAccentHex(jobTypeKey);
                const isOwn = isOwnDisciplineJobType(jobTypeKey, currentOperator.discipline);
                const activeInGroupCount = groupFaults.filter(
                  (f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı',
                ).length;

                return (
                  <section
                    key={`${filterMode}::${jobTypeKey}`}
                    className="rounded-xl transition-colors"
                    style={{
                      background: isOpen
                        ? 'rgba(14,35,40,0.55)'
                        : 'rgba(14,35,40,0.28)',
                      border: `1px solid ${isOpen ? `${accent}45` : 'rgba(126,165,162,0.16)'}`,
                    }}
                  >
                    <button
                      type="button"
                      aria-expanded={isOpen}
                      onClick={() => toggleGroup(jobTypeKey)}
                      className="flex min-h-[48px] w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                    >
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span
                          className="h-2.5 w-2.5 shrink-0 rounded-full"
                          style={{ background: accent }}
                          aria-hidden="true"
                        />
                        <span
                          className="truncate text-xs sm:text-sm font-bold tracking-wide"
                          style={{ color: accent }}
                        >
                          {jobTypeKey}
                          {isOwn && (
                            <span className="font-normal opacity-75"> · Sizin</span>
                          )}
                        </span>
                      </div>

                      <div className="flex shrink-0 items-center gap-2 text-xs font-bold tabular-nums">
                        {activeInGroupCount > 0 && (
                          <span style={{ color: '#46D678' }}>{activeInGroupCount} aktif</span>
                        )}
                        <span
                          className="rounded px-1.5 py-0.5"
                          style={{ background: `${accent}1F`, color: accent }}
                        >
                          {groupFaults.length}
                        </span>
                        {isOpen ? (
                          <ChevronDown className="h-4 w-4" style={{ color: '#7EA5A2' }} aria-hidden="true" />
                        ) : (
                          <ChevronRight className="h-4 w-4" style={{ color: '#7EA5A2' }} aria-hidden="true" />
                        )}
                      </div>
                    </button>

                    {isOpen && (
                      <div
                        className="space-y-3.5 border-t px-3.5 pb-3.5 pt-1"
                        style={{ borderColor: 'rgba(126,165,162,0.14)' }}
                      >
                        {groupFaults.map((fault) => renderFaultRow(fault, accent))}
                      </div>
                    )}
                  </section>
                );
              })}
            </div>
          )}

          {/* Minimal footer */}
          <div
            className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px] sm:text-xs"
            style={{ borderColor: 'rgba(126,165,162,0.16)', color: '#7EA5A2' }}
          >
            <span>Başlığa dokunarak grubu aç / kapat · satırdan detay</span>
            <span style={{ color: '#46D678' }}>
              {waitingCountTotal} bekleyen · {activeCountTotal} aktif
            </span>
          </div>
        </div>
      )}

      {/* Focused Machine Fault Detail Modal */}
      {selectedFault && (() => {
        const fault = selectedFault;
        const isBreakPaused = isFaultBreakPaused(fault);
        const isUnderIntervention = fault.status === 'Müdahalede';
        const isMyPrimary = sameOperatorName(fault.assignedTo, currentOperator.name);
        const isMyHelper = fault.helpers.some((h) => sameOperatorName(h, currentOperator.name));
        const isMyActiveJob =
          (isUnderIntervention || isBreakPaused) && (isMyPrimary || isMyHelper);
        const myBreakInfo = isMyActiveJob
          ? getOperatorBreakInfo(fault, currentOperator.name)
          : null;
        const isMeBreakPaused = Boolean(myBreakInfo);
        const otherLockedFault = !isMyActiveJob
          ? findOperatorActiveFault(faults, currentOperator, fault.id)
          : null;
        const isLockedElsewhere = Boolean(otherLockedFault);
        const isSomeoneElseWorking =
          isUnderIntervention &&
          fault.assignedTo !== null &&
          !isMyPrimary;
        const isPausedBySomeoneElse = isBreakPaused && !isMyActiveJob;
        const theme = getJobTypeCardTheme(fault.jobType);
        const accent = getGroupAccentHex(fault.jobType);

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
              className="flex min-h-[55dvh] max-h-full w-full max-w-lg flex-col overflow-hidden overflow-y-auto rounded-2xl border shadow-2xl"
              style={{
                background: '#0B2126',
                borderColor: isBreakPaused
                  ? 'rgba(251,191,36,0.55)'
                  : isUnderIntervention
                    ? 'rgba(70,214,120,0.5)'
                    : `${accent}55`,
                color: '#E2EFEA',
              }}
            >
              {/* Top Job-Type Header (Centered) */}
              <div
                className="relative flex items-center justify-center border-b px-12 py-3.5"
                style={{ borderColor: 'rgba(126,165,162,0.2)' }}
              >
                <span
                  className="truncate text-center font-mono text-xs sm:text-sm font-bold tracking-wider uppercase"
                  style={{
                    color: isBreakPaused
                      ? '#FBBF24'
                      : isUnderIntervention
                        ? '#46D678'
                        : accent,
                  }}
                >
                  {isBreakPaused
                    ? `DURAKLATILDI (${fault.breakReason || 'MOLA'}) · `
                    : isUnderIntervention
                      ? 'MÜDAHALEDE · '
                      : ''}
                  {fault.jobType || 'ARIZA DETAYI'}
                </span>
                <button
                  type="button"
                  onClick={() => setSelectedFaultId(null)}
                  aria-label="Listeye dön"
                  className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg border transition-colors"
                  style={{
                    borderColor: 'rgba(126,165,162,0.32)',
                    color: '#7EA5A2',
                  }}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Centered Body — Enlarged typography, Ana Bakımcı / Yardımcı Bakımcı, big buttons */}
              <div className="flex flex-1 flex-col gap-4 p-5 text-center sm:p-6">
                {/* Machine Title & Operator Roles */}
                <div className="space-y-2.5">
                  <h2
                    id="fault-detail-modal-title"
                    className="text-2xl sm:text-[28px] font-bold leading-tight tracking-tight break-words"
                    style={{ color: accent }}
                  >
                    {fault.machine}
                  </h2>

                  {isBreakPaused ? (
                    <div className="flex flex-col items-center gap-1.5">
                      <div className="inline-flex flex-wrap items-center justify-center gap-1.5 text-sm sm:text-base font-bold text-amber-300">
                        <PauseCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>
                          Ana Bakımcı:{' '}
                          <span className="text-amber-100">
                            {formatShortOperatorName(fault.assignedTo) || 'Operatör'}
                          </span>
                          {getShortBreakTag(fault, fault.assignedTo)}
                        </span>
                      </div>
                      {fault.helpers.length > 0 && (
                        <div className="text-sm sm:text-base font-bold" style={{ color: '#38BDF8' }}>
                          <span className="opacity-85">Yardımcı Bakımcı:</span>{' '}
                          <span className="text-sky-100">
                            {fault.helpers
                              .map((h) => `${formatShortOperatorName(h)}${getShortBreakTag(fault, h)}`)
                              .join(', ')}
                          </span>
                        </div>
                      )}
                      <div className="font-mono text-xs font-bold text-amber-300/90">
                        {myBreakInfo?.reason || fault.breakReason || 'Mola'}
                      </div>
                    </div>
                  ) : isUnderIntervention ? (
                    <div className="flex flex-col items-center gap-2">
                      <div
                        className="inline-flex flex-wrap items-center justify-center gap-1.5 text-base sm:text-lg font-bold"
                        style={{ color: '#46D678' }}
                      >
                        <OperatorUserIcon
                          className="h-4 w-4 shrink-0"
                          color="#22D3EE"
                          strokeWidth={2.2}
                        />
                        <span className="opacity-85">Ana Bakımcı:</span>{' '}
                        <span
                          className={`inline-block ${!isMeBreakPaused ? 'active-op-blink-line' : ''}`}
                          style={{ color: '#D7E8A5' }}
                        >
                          {formatShortOperatorName(fault.assignedTo) || 'Operatör'}
                          {getShortBreakTag(fault, fault.assignedTo)}
                        </span>
                      </div>
                      {fault.helpers.length > 0 && (
                        <div
                          className="inline-flex flex-wrap items-center justify-center gap-1.5 text-sm sm:text-base font-bold"
                          style={{ color: '#FFFF00' }}
                        >
                          <OperatorUserIcon
                            className="h-4 w-4 shrink-0"
                            color="#FB7185"
                            strokeWidth={2.2}
                          />
                          <span className="opacity-85">Yardımcı Bakımcı:</span>{' '}
                          <span
                            className={`inline-block ${!isMeBreakPaused ? 'active-helper-blink-line' : ''}`}
                            style={{ color: '#FFFF99' }}
                          >
                            {fault.helpers
                              .map((h) => `${formatShortOperatorName(h)}${getShortBreakTag(fault, h)}`)
                              .join(', ')}
                          </span>
                        </div>
                      )}
                      {isMeBreakPaused && myBreakInfo && (
                        <span className="rounded bg-amber-400 px-2 py-0.5 font-mono text-[11px] font-black text-[#070A0D]">
                          MOLADASINIZ · {myBreakInfo.reason}
                        </span>
                      )}
                    </div>
                  ) : (
                    fault.status !== 'Açık' && (
                      <div className="font-mono text-sm font-bold" style={{ color: accent }}>
                        {fault.status}
                      </div>
                    )
                  )}
                </div>

                {/* Enlarged Centered Description Box */}
                <div
                  className="rounded-xl border px-4 py-4"
                  style={{
                    borderColor: 'rgba(126,165,162,0.24)',
                    background: '#081A1E',
                  }}
                >
                  <p
                    className="text-lg sm:text-xl font-bold leading-snug break-words whitespace-pre-wrap"
                    style={{ color: '#F1F8F5' }}
                  >
                    {fault.description || 'Açıklama girilmemiş'}
                  </p>
                </div>

                {/* Centered Opening Time / Shift / Reporter (NO department line) */}
                <div
                  className="space-y-1.5 rounded-xl border px-4 py-3.5"
                  style={{
                    borderColor: 'rgba(126,165,162,0.2)',
                    background: 'rgba(8,26,30,0.65)',
                    color: '#7EA5A2',
                  }}
                >
                  {fault.createdAt && (
                    <div
                      className="flex items-center justify-center gap-1.5 font-mono text-sm sm:text-base font-bold tabular-nums"
                      style={{ color: '#BFEAE3' }}
                    >
                      <Clock className="h-4 w-4 shrink-0" style={{ color: '#22D3EE' }} aria-hidden="true" />
                      <span>Açılış: {formatTrDateAndTime(fault.createdAt)}</span>
                    </div>
                  )}
                  <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 text-xs sm:text-sm font-semibold">
                    {fault.shift && <span>{fault.shift}</span>}
                    {fault.userName && (
                      <span>
                        · Açan:{' '}
                        <strong style={{ color: '#D7E8A5' }}>
                          {formatShortOperatorName(fault.userName)}
                        </strong>
                      </span>
                    )}
                    {fault.preAssignedTo && (
                      <span className="inline-flex items-center gap-1 font-semibold text-amber-300">
                        <span>·</span>
                        <OperatorUserIcon
                          className="h-3.5 w-3.5 shrink-0"
                          color="#22D3EE"
                          strokeWidth={2.2}
                        />
                        <span>Atanan: {formatShortOperatorName(fault.preAssignedTo)}</span>
                      </span>
                    )}
                  </div>
                </div>

                {fault.handoverNote && (
                  <div className="rounded-xl border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-zinc-200">
                    <span className="text-zinc-400">Devir Notu: </span>
                    <span className="font-semibold text-white">{fault.handoverNote}</span>
                  </div>
                )}

                {fault.machineChangeRequest && (
                  <div className="rounded-xl border border-amber-400/45 bg-amber-950/45 px-4 py-2.5 text-xs sm:text-sm text-amber-100">
                    <div className="font-bold text-amber-300">
                      Yanlış Makine Talebi Admin Onayı Bekliyor
                    </div>
                    <div className="mt-0.5 text-xs text-amber-100/90">
                      <span className="line-through opacity-75">
                        {fault.machineChangeRequest.currentMachine}
                      </span>{' '}
                      → <strong className="text-white">{fault.machineChangeRequest.requestedMachine}</strong>{' '}
                      ({formatShortOperatorName(fault.machineChangeRequest.requestedBy)})
                    </div>
                  </div>
                )}

                {fault.status === 'Parça Bekliyor' && (
                  <button
                    type="button"
                    disabled={busyId === fault.id}
                    onClick={() => void handleArrived(fault, 'part-arrived')}
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-teal-400/35 bg-teal-950/60 px-4 text-sm font-semibold text-teal-200 hover:bg-teal-900/60 disabled:opacity-50"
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
                    className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl border border-[#22D3EE]/35 bg-[#0D1E24] px-4 text-sm font-semibold text-[#22D3EE] hover:bg-[#122931] disabled:opacity-50"
                  >
                    <PackageCheck className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {busyId === fault.id ? 'İşleniyor...' : 'Dış Servis Geldi (Beklemeyi Bitir)'}
                    </span>
                  </button>
                )}

                {/* Full-Width Oversized Primary CTA Button */}
                <div className="pt-0.5">
                  {isMyActiveJob && isMeBreakPaused ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFaultId(null);
                        onRequestBreakResume(fault);
                      }}
                      className="flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-xl bg-amber-400 px-4 text-lg sm:text-xl font-bold text-[#070A0D] shadow-md transition-opacity active:opacity-80"
                    >
                      {canBypassQr ? (
                        <>
                          <Play className="h-5 w-5" aria-hidden="true" />
                          <span>Devam Et</span>
                        </>
                      ) : (
                        <>
                          <QrCode className="h-5 w-5" aria-hidden="true" />
                          <span>QR Okut &amp; Devam Et</span>
                        </>
                      )}
                    </button>
                  ) : isMyActiveJob ? (
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedFaultId(null);
                        onOpenActiveFault(fault);
                      }}
                      className="flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-xl bg-[#46D678] px-4 text-lg sm:text-xl font-bold text-[#061A14] shadow-md transition-opacity active:opacity-80"
                    >
                      {!canBypassQr && secondQrUnlockedFaultId !== fault.id ? (
                        <>
                          <QrCode className="h-5 w-5" aria-hidden="true" />
                          <span>{isMyHelper ? '2. QR · Çık' : '2. QR · İşi Yönet'}</span>
                        </>
                      ) : (
                        <>
                          <Wrench className="h-5 w-5" aria-hidden="true" />
                          <span>{isMyHelper ? 'Yönet / Çık' : 'İşi Yönet'}</span>
                        </>
                      )}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isLockedElsewhere || isPausedBySomeoneElse}
                      onClick={() => {
                        setSelectedFaultId(null);
                        onRequestQrStart(fault);
                      }}
                      className={`flex min-h-[60px] w-full items-center justify-center gap-2.5 rounded-xl px-4 text-lg sm:text-xl font-bold shadow-md transition-opacity active:opacity-80 disabled:opacity-45 ${
                        isPausedBySomeoneElse
                          ? 'border border-amber-400/40 bg-amber-950/60 text-amber-200'
                          : isUnderIntervention || isSomeoneElseWorking
                            ? ''
                            : theme.primaryButtonClass
                      }`}
                      style={
                        !isPausedBySomeoneElse && (isUnderIntervention || isSomeoneElseWorking)
                          ? { background: '#38BDF8', color: '#061A24' }
                          : undefined
                      }
                    >
                      {isLockedElsewhere ? (
                        <>
                          <Lock className="h-5 w-5" aria-hidden="true" />
                          <span>
                            {otherLockedFault &&
                            isOperatorBreakPausedOnFault(otherLockedFault, currentOperator.name)
                              ? 'Duraklatılmış İş Var'
                              : 'Başka İşte'}
                          </span>
                        </>
                      ) : isPausedBySomeoneElse ? (
                        <>
                          <PauseCircle className="h-5 w-5" aria-hidden="true" />
                          <span>Molada</span>
                        </>
                      ) : isSomeoneElseWorking ? (
                        <>
                          <Users className="h-5 w-5" aria-hidden="true" />
                          <span>{canBypassQr ? 'Yardımcı Gir' : 'QR Yardımcı'}</span>
                        </>
                      ) : canBypassQr ? (
                        <>
                          <Wrench className="h-5 w-5" aria-hidden="true" />
                          <span>{fault.interventions.length > 0 ? 'Devam Et' : 'Başlat'}</span>
                        </>
                      ) : (
                        <>
                          <QrCode className="h-5 w-5" aria-hidden="true" />
                          <span>QR / Başla</span>
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* Bottom Row: Mesaj + Makine Değiş side-by-side & BIGGER */}
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFaultId(null);
                      onOpenFaultChat(fault);
                    }}
                    className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl border px-3 text-base font-bold transition-opacity active:opacity-80"
                    style={{
                      borderColor: 'rgba(191,234,227,0.45)',
                      color: '#BFEAE3',
                      background: 'rgba(191,234,227,0.08)',
                    }}
                  >
                    <MessageSquare className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>Mesaj</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setSelectedFaultId(null);
                      onOpenMachineChange(fault);
                    }}
                    className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl border px-3 text-base font-bold transition-opacity active:opacity-80"
                    style={{
                      borderColor: 'rgba(251,191,36,0.5)',
                      background: 'rgba(251,191,36,0.1)',
                      color: '#FBBF24',
                    }}
                  >
                    <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{isAdmin ? 'Makine Değiştir' : 'Makine Değiş'}</span>
                  </button>
                </div>

                {fault.photoUrl && fault.photoUrl.startsWith('http') && (
                  <button
                    type="button"
                    onClick={() => setPhotoPreviewUrl(fault.photoUrl)}
                    className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl border px-3 text-sm font-bold transition-opacity active:opacity-80"
                    style={{
                      borderColor: 'rgba(126,165,162,0.35)',
                      color: '#BFEAE3',
                      background: 'rgba(126,165,162,0.08)',
                    }}
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                    <span>Arıza Fotoğrafını Gör</span>
                  </button>
                )}

                {/* Centered Return Link */}
                <button
                  type="button"
                  onClick={() => setSelectedFaultId(null)}
                  className="mt-auto inline-flex min-h-[38px] items-center justify-center gap-1.5 pt-1 text-sm font-bold transition-opacity active:opacity-75"
                  style={{ color: '#7EA5A2' }}
                >
                  <ArrowLeft className="h-4 w-4" aria-hidden="true" />
                  <span>Listeye Dön</span>
                </button>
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
