import {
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
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatTrDuration } from '../../lib/googleSheets';
import { getJobTypeCardTheme } from '../../lib/jobTypeColors';
import {
  diffMinutes,
  findOperatorActiveFault,
  isFaultFromToday,
  sameOperatorName,
} from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator } from '../../types/app';

interface LiveFaultBoardProps {
  faults: FaultRecord[];
  currentOperator: MaintenanceOperator;
  canBypassQr: boolean;
  secondQrUnlockedFaultId?: string | null;
  onRequestQrStart: (fault: FaultRecord) => void;
  onOpenActiveFault: (fault: FaultRecord) => void;
  onMarkWaitingArrived: (
    fault: FaultRecord,
    trigger: 'part-arrived' | 'external-arrived',
  ) => Promise<void>;
  onOpenFaultChat: (fault: FaultRecord) => void;
}

type FilterMode = 'all' | 'assigned' | 'waiting';

export function LiveFaultBoard({
  faults,
  currentOperator,
  canBypassQr,
  secondQrUnlockedFaultId = null,
  onRequestQrStart,
  onOpenActiveFault,
  onMarkWaitingArrived,
  onOpenFaultChat,
}: LiveFaultBoardProps) {
  const [filterMode, setFilterMode] = useState<FilterMode>('all');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [expandedCardIds, setExpandedCardIds] = useState<Record<string, boolean>>({});
  const [photoPreviewUrl, setPhotoPreviewUrl] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const toggleCardExpanded = (faultId: string) => {
    setExpandedCardIds((prev) => ({ ...prev, [faultId]: !prev[faultId] }));
  };

  const isAssignedToMe = (f: FaultRecord) =>
    sameOperatorName(f.preAssignedTo, currentOperator.name) ||
    sameOperatorName(f.assignedTo, currentOperator.name) ||
    f.helpers.some((h) => sameOperatorName(h, currentOperator.name));

  const isWaitingFault = (f: FaultRecord) =>
    f.status === 'Parça Bekliyor' ||
    f.status === 'Dış Servis Bekliyor' ||
    f.status === 'Yedek Parça Geldi' ||
    f.status === 'Dış Servis Geldi';

  const assignedCount = useMemo(
    () => faults.filter(isAssignedToMe).length,
    [faults, currentOperator.name],
  );

  const waitingCount = useMemo(() => faults.filter(isWaitingFault).length, [faults]);

  const filteredFaults = useMemo(() => {
    return faults.filter((f) => {
      if (filterMode === 'assigned' && !isAssignedToMe(f)) {
        return false;
      }
      if (filterMode === 'waiting' && !isWaitingFault(f)) {
        return false;
      }
      return true;
    });
  }, [faults, filterMode, currentOperator.name]);

  const todayFaults = useMemo(() => {
    const list = filteredFaults.filter(
      (f) => f.status === 'Müdahalede' || isFaultFromToday(f.createdAt),
    );
    return [...list].sort((a, b) => {
      const aActive = a.status === 'Müdahalede' ? 0 : 1;
      const bActive = b.status === 'Müdahalede' ? 0 : 1;
      return aActive - bActive;
    });
  }, [filteredFaults]);

  const olderGroupedByJobType = useMemo(() => {
    const older = filteredFaults.filter(
      (f) => f.status !== 'Müdahalede' && !isFaultFromToday(f.createdAt),
    );
    const map = new Map<string, FaultRecord[]>();
    for (const fault of older) {
      const key = (fault.jobType || 'DİĞER ARIZA').trim().toLocaleUpperCase('tr-TR');
      const arr = map.get(key) ?? [];
      arr.push(fault);
      map.set(key, arr);
    }
    return Array.from(map.entries()).sort((a, b) => b[1].length - a[1].length);
  }, [filteredFaults]);

  const toggleGroup = (jobTypeKey: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [jobTypeKey]: !prev[jobTypeKey] }));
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

  const renderFaultCard = (fault: FaultRecord) => {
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

    const elapsedMins = diffMinutes(fault.createdAt);
    const isUnderIntervention = fault.status === 'Müdahalede';
    const isExpanded = !!expandedCardIds[fault.id];

    // COMPACT GREEN CARD when a machine is actively under intervention
    if (isUnderIntervention) {
      const activeStartRef = fault.activeStartedAt ?? fault.startedAt ?? fault.createdAt;
      const activeMins = diffMinutes(activeStartRef);

      return (
        <article
          key={fault.id}
          className="rounded-2xl border border-emerald-400/55 bg-[#09231B] px-3.5 py-3 sm:px-4 text-white transition-colors"
        >
          <button
            type="button"
            onClick={() => toggleCardExpanded(fault.id)}
            aria-expanded={isExpanded}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.08em] text-emerald-300">
                <span className="inline-block h-2 w-2 shrink-0 rounded-[2px] bg-emerald-400" aria-hidden="true" />
                <span>MÜDAHALEDE</span>
                <span className="text-emerald-500/70" aria-hidden="true">·</span>
                <span className="tabular-nums text-emerald-200">
                  {formatTrDuration(activeMins)}
                </span>
              </div>
              <h3 className="mt-1 truncate text-base font-bold leading-snug text-white">
                {fault.machine}
              </h3>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-300">
                  <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>Müdahale Eden: {fault.assignedTo || 'Operatör'}</span>
                </span>
                {fault.helpers.length > 0 && (
                  <span className="inline-flex items-center gap-1 text-emerald-200/80">
                    <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
                    <span>+{fault.helpers.join(', ')}</span>
                  </span>
                )}
              </div>
            </div>

            <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-emerald-400/25 bg-emerald-950/60 text-emerald-200">
              {isExpanded ? (
                <ChevronDown className="h-4 w-4" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
          </button>

          {isExpanded && (
            <div className="mt-3 space-y-2.5 border-t border-emerald-400/20 pt-3 text-xs text-emerald-100">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-emerald-200/85">
                <span className="font-semibold text-white">{fault.jobType}</span>
                {fault.costCenter && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono">{fault.costCenter}</span>
                  </>
                )}
                {fault.userName && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Açan: {fault.userName}</span>
                  </>
                )}
              </div>
              {fault.description && (
                <div className="rounded-lg border border-emerald-400/20 bg-black/35 px-3 py-2 text-xs text-zinc-100">
                  {fault.description}
                </div>
              )}

              <div className="flex items-center gap-2">
                {isMyActiveJob ? (
                  <button
                    type="button"
                    onClick={() => onOpenActiveFault(fault)}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-400 px-3 text-xs font-bold text-[#070A0D] transition-colors hover:bg-emerald-300"
                  >
                    {!canBypassQr && secondQrUnlockedFaultId !== fault.id ? (
                      <>
                        <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>2. QR Okut · İşlemleri Aç</span>
                      </>
                    ) : (
                      <>
                        <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Aktif Müdahaleyi Yönet</span>
                      </>
                    )}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={isLockedElsewhere}
                    onClick={() => onRequestQrStart(fault)}
                    className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg border border-emerald-400/40 bg-emerald-950/70 px-3 text-xs font-semibold text-emerald-100 transition-colors hover:bg-emerald-900/70 disabled:opacity-45"
                  >
                    {isLockedElsewhere ? (
                      <>
                        <Lock className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Başka İşte Kilitlisiniz</span>
                      </>
                    ) : (
                      <>
                        <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>{canBypassQr ? 'Yardımcı Gir (QR’sız)' : 'QR ile Yardımcı Gir'}</span>
                      </>
                    )}
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => onOpenFaultChat(fault)}
                  aria-label="Bu arıza hakkında ekip sohbetine yaz"
                  className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-emerald-400/25 bg-black/30 text-emerald-200 hover:bg-black/50"
                >
                  <MessageSquare className="h-4 w-4" aria-hidden="true" />
                </button>

                {fault.photoUrl && fault.photoUrl.startsWith('http') && (
                  <button
                    type="button"
                    onClick={() => setPhotoPreviewUrl(fault.photoUrl)}
                    aria-label="Arıza fotoğrafını gör"
                    className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg border border-emerald-400/25 bg-black/30 text-emerald-200 hover:bg-black/50"
                  >
                    <ImageIcon className="h-4 w-4" aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>
          )}
        </article>
      );
    }

    const theme = getJobTypeCardTheme(fault.jobType);

    return (
      <article
        key={fault.id}
        className={`rounded-2xl border p-3.5 sm:p-4 transition-colors ${theme.cardClass}`}
      >
        <button
          type="button"
          onClick={() => toggleCardExpanded(fault.id)}
          aria-expanded={isExpanded}
          className="block w-full text-left"
        >
          {/* Top kicker line matching reference image style */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] tracking-[0.06em]">
              <span
                className={`inline-block h-2 w-2 shrink-0 rounded-[2px] ${theme.squareClass}`}
                aria-hidden="true"
              />
              <span className={`font-semibold ${theme.accentTextClass}`}>{fault.jobType}</span>
              <span aria-hidden="true" className="text-zinc-600">·</span>
              <span className="text-zinc-300">{fault.status}</span>
            </div>
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium tabular-nums text-zinc-400">
              <Clock className="h-3.5 w-3.5 opacity-75" aria-hidden="true" />
              <span>{formatTrDuration(elapsedMins)}</span>
              {isExpanded ? (
                <ChevronDown className="h-4 w-4 text-zinc-400" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
              )}
            </div>
          </div>

          {/* Machine Name & Cost Center */}
          <h3 className={`mt-2 text-lg font-bold leading-snug tracking-tight ${theme.titleClass}`}>
            {fault.machine}
          </h3>
          <div className={`mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs ${theme.metaClass}`}>
            <span className="font-mono">{fault.costCenter || 'Maliyet merkezi yok'}</span>
            {fault.shift && (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span>{fault.shift}</span>
              </>
            )}
            {fault.userName && (
              <>
                <span aria-hidden="true" className="text-zinc-600">·</span>
                <span>Açan: {fault.userName}</span>
              </>
            )}
          </div>

          {/* Incoming Fault Form Message — visible to ALL operators */}
          {fault.description && (
            <div className={`mt-3 rounded-lg px-3.5 py-2.5 text-sm leading-relaxed ${theme.messageBoxClass}`}>
              <div className={`font-mono text-[10px] tracking-[0.08em] uppercase ${theme.messageLabelClass}`}>
                Arıza Formu Mesajı
              </div>
              <p className="mt-1 break-words text-zinc-100">{fault.description}</p>
            </div>
          )}

          {/* Handover note or Admin pre-assignment */}
          {(fault.preAssignedTo || fault.handoverNote) && (
            <div className={`mt-2.5 space-y-1 text-xs ${theme.infoTextClass}`}>
              {fault.preAssignedTo && (
                <div className={`flex items-center gap-1.5 font-semibold ${theme.adminBadgeClass}`}>
                  <UserCheck className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                  <span>
                    Admin Görevlisi: <strong className="text-white">{fault.preAssignedTo}</strong>
                  </span>
                </div>
              )}
              {fault.handoverNote && (
                <div>
                  Devir Notu: <span className="font-medium text-white">{fault.handoverNote}</span>
                </div>
              )}
            </div>
          )}

          {/* Active primary & helpers */}
          {(fault.assignedTo || fault.helpers.length > 0) && (
            <div className={`mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2.5 text-xs ${theme.dividerClass} ${theme.infoTextClass}`}>
              {fault.assignedTo && (
                <span className="inline-flex items-center gap-1 font-semibold text-white">
                  <Wrench className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
                  <span>Ana Op: {fault.assignedTo}</span>
                </span>
              )}
              {fault.helpers.length > 0 && (
                <span className="inline-flex items-center gap-1 font-medium">
                  <Users className="h-3.5 w-3.5 text-zinc-400" aria-hidden="true" />
                  <span>Yardımcı: {fault.helpers.join(', ')}</span>
                </span>
              )}
            </div>
          )}
        </button>

        {/* Actions appear when the card is tapped */}
        {isExpanded && (
          <div className={`mt-3 space-y-2.5 border-t pt-3 ${theme.dividerClass}`}>
            {fault.status === 'Parça Bekliyor' && (
              <button
                type="button"
                disabled={busyId === fault.id}
                onClick={() => void handleArrived(fault, 'part-arrived')}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-teal-400/35 bg-teal-950/60 px-4 text-xs font-semibold text-teal-200 transition-colors hover:bg-teal-900/60 disabled:opacity-50"
              >
                <PackageCheck className="h-4 w-4" aria-hidden="true" />
                <span>{busyId === fault.id ? 'İşleniyor...' : 'Yedek Parça Geldi (Beklemeyi Bitir)'}</span>
              </button>
            )}

            {fault.status === 'Dış Servis Bekliyor' && (
              <button
                type="button"
                disabled={busyId === fault.id}
                onClick={() => void handleArrived(fault, 'external-arrived')}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-lg border border-[#22D3EE]/35 bg-[#0D1E24] px-4 text-xs font-semibold text-[#22D3EE] transition-colors hover:bg-[#122931] disabled:opacity-50"
              >
                <PackageCheck className="h-4 w-4" aria-hidden="true" />
                <span>{busyId === fault.id ? 'İşleniyor...' : 'Dış Servis Geldi (Beklemeyi Bitir)'}</span>
              </button>
            )}

            <div className="flex items-center gap-2">
              {isMyActiveJob ? (
                <button
                  type="button"
                  onClick={() => onOpenActiveFault(fault)}
                  className="flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 active:scale-[0.99]"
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
                  onClick={() => onRequestQrStart(fault)}
                  className={`flex min-h-[46px] flex-1 items-center justify-center gap-2 rounded-lg px-4 text-sm font-bold transition-colors active:scale-[0.99] disabled:opacity-40 ${
                    isSomeoneElseWorking ? theme.helperButtonClass : theme.primaryButtonClass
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
                      <span>{canBypassQr ? 'Yardımcı Olarak Gir (QR’sız)' : 'QR ile Yardımcı Gir'}</span>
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
                onClick={() => onOpenFaultChat(fault)}
                aria-label="Bu arıza hakkında ekip sohbetine yaz"
                className={`flex min-h-[46px] min-w-[46px] shrink-0 items-center justify-center rounded-lg transition-colors ${theme.iconButtonClass}`}
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
              </button>

              {fault.photoUrl && fault.photoUrl.startsWith('http') && (
                <button
                  type="button"
                  onClick={() => setPhotoPreviewUrl(fault.photoUrl)}
                  aria-label="Arıza fotoğrafını gör"
                  className={`flex min-h-[46px] min-w-[46px] shrink-0 items-center justify-center rounded-lg transition-colors ${theme.iconButtonClass}`}
                >
                  <ImageIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
      </article>
    );
  };

  const renderOlderFaultRow = (fault: FaultRecord) => {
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
    const isExpanded = !!expandedCardIds[fault.id];
    const theme = getJobTypeCardTheme(fault.jobType);

    return (
      <div
        key={fault.id}
        className={`px-4 py-3 transition-colors ${
          isUnderIntervention ? 'bg-[#09231B] text-white' : theme.rowBgClass
        }`}
      >
        <button
          type="button"
          onClick={() => toggleCardExpanded(fault.id)}
          aria-expanded={isExpanded}
          className="flex w-full items-center justify-between gap-3 text-left"
        >
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span
                className={`inline-block h-2 w-2 shrink-0 rounded-[2px] ${
                  isUnderIntervention ? 'bg-emerald-400' : theme.squareClass
                }`}
                aria-hidden="true"
              />
              <span className="truncate text-sm font-bold leading-snug text-white">
                {fault.machine}
              </span>
              {isUnderIntervention ? (
                <span className="text-[11px] font-semibold text-emerald-300">
                  · Müdahale Eden: {fault.assignedTo || 'Operatör'}
                  {fault.helpers.length > 0 ? ` (+${fault.helpers.join(', ')})` : ''}
                </span>
              ) : (
                fault.status !== 'Açık' && (
                  <span className={`font-mono text-[11px] font-semibold ${theme.accentTextClass}`}>
                    · {fault.status}
                  </span>
                )
              )}
            </div>

            {!isUnderIntervention && (
              <p
                className={`mt-1 pl-4 text-xs leading-snug text-zinc-400 ${
                  isExpanded ? 'whitespace-pre-wrap break-words text-zinc-200' : 'line-clamp-1'
                }`}
              >
                {fault.description || 'Açıklama girilmemiş'}
              </p>
            )}
          </div>

          <span className="shrink-0 text-zinc-400">
            {isExpanded ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            )}
          </span>
        </button>

        {/* Actions & Details appear when the row is tapped */}
        {isExpanded && (
          <div
            className={`mt-3 space-y-2.5 border-t pt-3 text-xs ${
              isUnderIntervention
                ? 'border-emerald-400/20 text-emerald-100'
                : 'border-white/10 text-zinc-300'
            }`}
          >
            {isUnderIntervention && fault.description && (
              <p className="rounded-lg border border-emerald-400/20 bg-black/35 px-3 py-2 text-zinc-100 break-words">
                {fault.description}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400">
              {fault.costCenter && <span className="font-mono">{fault.costCenter}</span>}
              {fault.userName && <span>· Açan: {fault.userName}</span>}
              {fault.preAssignedTo && (
                <span className="text-[#22D3EE]">· Atanan: {fault.preAssignedTo}</span>
              )}
              <span className="font-mono tabular-nums">
                · {formatTrDuration(diffMinutes(fault.createdAt))}
              </span>
            </div>

            {fault.status === 'Parça Bekliyor' && (
              <button
                type="button"
                disabled={busyId === fault.id}
                onClick={() => void handleArrived(fault, 'part-arrived')}
                className="flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg border border-teal-400/35 bg-teal-950/60 px-3 text-xs font-semibold text-teal-200 hover:bg-teal-900/60 disabled:opacity-50"
              >
                <PackageCheck className="h-4 w-4" aria-hidden="true" />
                <span>Yedek Parça Geldi (Beklemeyi Bitir)</span>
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
                <span>Dış Servis Geldi (Beklemeyi Bitir)</span>
              </button>
            )}

            <div className="flex items-center gap-2">
              {isMyActiveJob ? (
                <button
                  type="button"
                  onClick={() => onOpenActiveFault(fault)}
                  className="flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-[#22D3EE] px-3 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90"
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
                  onClick={() => onRequestQrStart(fault)}
                  className={`flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-lg px-3 text-xs font-bold disabled:opacity-40 ${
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
                onClick={() => onOpenFaultChat(fault)}
                aria-label="Bu arıza hakkında ekip sohbetine yaz"
                className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg ${theme.iconButtonClass}`}
              >
                <MessageSquare className="h-4 w-4" aria-hidden="true" />
              </button>

              {fault.photoUrl && fault.photoUrl.startsWith('http') && (
                <button
                  type="button"
                  onClick={() => setPhotoPreviewUrl(fault.photoUrl)}
                  aria-label="Arıza fotoğrafını gör"
                  className={`flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-lg ${theme.iconButtonClass}`}
                >
                  <ImageIcon className="h-4 w-4" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Functional Filter Controls — sized cleanly for 360px+ phones */}
      <div className="flex items-center justify-between">
        <div className="grid w-full grid-cols-3 gap-1 rounded-xl border border-white/10 bg-[#14171A] p-1 sm:w-auto">
          {(
            [
              { id: 'all', label: `Tümü (${faults.length})` },
              { id: 'assigned', label: `Görevlerim (${assignedCount})` },
              { id: 'waiting', label: `Bekleyen (${waitingCount})` },
            ] as const
          ).map((item) => {
            const isActive = filterMode === item.id;
            const hasAssignedAlert = item.id === 'assigned' && assignedCount > 0;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilterMode(item.id)}
                className={`relative flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg px-1.5 sm:px-3 text-[11px] sm:text-xs font-semibold transition-colors ${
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

      {/* SECTION 1: TODAY'S FAULTS (PROMINENT) */}
      <section aria-labelledby="today-faults-heading">
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2
            id="today-faults-heading"
            className="flex items-center gap-2 text-base font-bold tracking-tight text-white"
          >
            <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
            <span>
              Bugünün <span className="text-[#22D3EE]">Arızaları</span>
            </span>
          </h2>
          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400">
            {todayFaults.length} kayıt
          </span>
        </div>

        {todayFaults.length === 0 ? (
          <div className="rounded-xl border border-dashed border-white/15 bg-[#14171A] p-6 text-center text-sm text-zinc-400">
            Bugün açılmış kapatılmamış arıza bulunmuyor.
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {todayFaults.map((fault) => renderFaultCard(fault))}
          </div>
        )}
      </section>

      {/* SECTION 2: OLDER UNCLOSED FAULTS GROUPED BY JOB TYPE */}
      <section aria-labelledby="older-faults-heading" className="pt-2">
        <div className="mb-3 flex items-center justify-between gap-3 border-t border-white/10 pt-5">
          <h2
            id="older-faults-heading"
            className="flex items-center gap-2 text-base font-bold tracking-tight text-white"
          >
            <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
            <span>
              Eski Kapatılmamış <span className="text-[#22D3EE]">Arızalar</span>
            </span>
          </h2>
          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400">
            {olderGroupedByJobType.reduce((acc, [, list]) => acc + list.length, 0)} kayıt
          </span>
        </div>

        {olderGroupedByJobType.length === 0 ? (
          <div className="rounded-xl border border-white/10 bg-[#14171A] p-5 text-center text-sm text-zinc-400">
            Önceki günlerden devreden kapatılmamış arıza yok.
          </div>
        ) : (
          <div className="space-y-3">
            {olderGroupedByJobType.map(([jobTypeKey, groupFaults]) => {
              const isCollapsed = !!collapsedGroups[jobTypeKey];
              const groupTheme = getJobTypeCardTheme(jobTypeKey);
              return (
                <div
                  key={jobTypeKey}
                  className="overflow-hidden rounded-xl border border-white/10 bg-[#14171A]"
                >
                  <button
                    type="button"
                    onClick={() => toggleGroup(jobTypeKey)}
                    className={`flex min-h-[48px] w-full items-center justify-between gap-3 px-4 py-2.5 text-left transition-colors ${groupTheme.headerBgClass}`}
                  >
                    <div className="flex items-center gap-2.5">
                      {isCollapsed ? (
                        <ChevronRight className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-4 w-4 text-zinc-400" aria-hidden="true" />
                      )}
                      <span
                        className={`inline-block h-2.5 w-2.5 shrink-0 rounded-[2px] ${groupTheme.squareClass}`}
                        aria-hidden="true"
                      />
                      <span className={`font-mono text-xs font-bold tracking-[0.06em] ${groupTheme.accentTextClass}`}>
                        {jobTypeKey}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400">
                      {groupFaults.length} arıza
                    </span>
                  </button>

                  {!isCollapsed && (
                    <div className="divide-y divide-white/10 border-t border-white/10">
                      {groupFaults.map((fault) => renderOlderFaultRow(fault))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Photo Preview Modal */}
      {photoPreviewUrl && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/85 backdrop-blur-sm sm:items-center sm:p-4"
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
