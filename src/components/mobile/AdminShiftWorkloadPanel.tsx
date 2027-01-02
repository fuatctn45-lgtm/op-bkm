import {
  ArrowRightLeft,
  BarChart2,
  BellRing,
  CheckCircle2,
  ChevronDown,
  Clock,
  FileSpreadsheet,
  PauseCircle,
  RotateCcw,
  Save,
  Upload,
  Wrench,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { OperatorBreakdownModal } from './OperatorBreakdownModal';
import { OperatorUserIcon } from './OperatorUserIcon';
import { formatTrDate, formatTrDateTime } from '../../lib/googleSheets';
import { formatShortOperatorName } from '../../lib/maintenanceService';
import {
  buildShiftWorkloadReport,
  formatShiftWorkloadSheetRows,
  getPlantShiftInfo,
  getPlantShiftWindow,
  makeShiftOperatorTagKey,
  SHIFT_WORKLOAD_HEADERS,
  type ActiveOperatorJobInfo,
  type OperatorShiftSummaryRow,
  type PlantShiftId,
} from '../../lib/shiftWorkload';
import type {
  ArchivedFaultRecord,
  FaultRecord,
  LogDurationSettings,
  MaintenanceOperator,
  PerformanceLogRecord,
  ShiftScheduleConfig,
  ShiftWorkloadConfig,
} from '../../types/app';

interface AdminShiftWorkloadPanelProps {
  currentAdmin: MaintenanceOperator;
  operators: MaintenanceOperator[];
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  archivedFaults?: ArchivedFaultRecord[];
  logSettings?: LogDurationSettings;
  sheetsWebhookUrl: string;
  config: ShiftWorkloadConfig;
  scheduleConfig?: ShiftScheduleConfig;
  onSaveConfig: (next: ShiftWorkloadConfig) => Promise<void>;
  onSendBulkTwoMinWarning: (shiftKey: string, shiftLabel: string) => Promise<void>;
  onResolveOperatorJob: (
    job: ActiveOperatorJobInfo,
    action: 'shift' | 'urgent' | 'part',
  ) => Promise<void>;
  onOpenCloseFault: (fault: FaultRecord) => void;
  onExportWorkloadRows: (input: {
    sheetName: string;
    rows: string[][];
    headers: readonly string[];
    recordType: 'Vardiya Sonu' | 'Manuel Ara Kayıt' | 'Admin Doğrulama' | 'Mesai';
    resetAfterExport: boolean;
    shiftKey: string;
    overtimeOperatorIdToClear?: string;
  }) => Promise<boolean>;
}

function formatDurationShort(mins: number): string {
  const safe = Math.max(0, Math.round(mins));
  if (safe < 60) return `${safe} dk`;
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return m === 0 ? `${h} sa` : `${h} sa ${m} dk`;
}

function formatCountdown(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const p = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${p(h)}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}

function ShiftCountdownBadge() {
  const [tickNow, setTickNow] = useState(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setTickNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const shiftInfo = getPlantShiftInfo(tickNow);

  return (
    <div className="flex shrink-0 items-center gap-1.5 rounded-lg border border-[#22D3EE]/35 bg-[#061114] px-2.5 py-1.5 font-mono">
      <span
        className={`h-1.5 w-1.5 animate-pulse rounded-full ${
          shiftInfo.minutesRemaining <= 5 ? 'bg-amber-400' : 'bg-[#46D678]'
        }`}
        aria-hidden="true"
      />
      <span className="text-[10px] font-bold text-[#7EA5A2]">Bitiş</span>
      <span
        className={`text-xs font-black tabular-nums ${
          shiftInfo.minutesRemaining <= 5 ? 'text-amber-300' : 'text-[#22D3EE]'
        }`}
      >
        {formatCountdown(shiftInfo.secondsRemaining)}
      </span>
    </div>
  );
}

function ShiftWarningCountdownButton({
  lastWarningAt,
  sendingWarning,
  onClick,
}: {
  lastWarningAt: string | null;
  sendingWarning: boolean;
  onClick: () => void;
}) {
  const [tickMs, setTickMs] = useState(() => Date.now());

  const computeRemaining = (nowMs: number): number => {
    if (!lastWarningAt) return 0;
    const warnMs = new Date(lastWarningAt).getTime();
    if (!Number.isFinite(warnMs)) return 0;
    const diffSec = Math.floor((nowMs - warnMs) / 1000);
    if (diffSec < 0 || diffSec >= 120) return 0;
    return 120 - diffSec;
  };

  const warningRemainingSec = computeRemaining(tickMs);

  useEffect(() => {
    if (!lastWarningAt) return;
    const initialRemaining = computeRemaining(Date.now());
    setTickMs(Date.now());
    if (initialRemaining <= 0) return;
    const id = window.setInterval(() => {
      const cur = Date.now();
      setTickMs(cur);
      if (computeRemaining(cur) <= 0) {
        window.clearInterval(id);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [lastWarningAt]);

  return (
    <button
      type="button"
      onClick={onClick}
      disabled={sendingWarning}
      className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-2.5 text-[11px] font-bold text-amber-200 transition-colors hover:bg-amber-500/25 active:scale-[0.99] disabled:opacity-60"
    >
      <BellRing className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span className="truncate">
        {sendingWarning
          ? 'Gönderiliyor...'
          : warningRemainingSec > 0
            ? `Uyarı (${formatCountdown(warningRemainingSec)})`
            : '2 Dk Uyarı Gönder'}
      </span>
    </button>
  );
}

export function AdminShiftWorkloadPanel({
  operators,
  faults,
  performanceLogs,
  archivedFaults = [],
  logSettings,
  sheetsWebhookUrl,
  config,
  scheduleConfig,
  onSaveConfig,
  onSendBulkTwoMinWarning,
  onResolveOperatorJob,
  onOpenCloseFault,
  onExportWorkloadRows,
}: AdminShiftWorkloadPanelProps) {
  const [now, setNow] = useState(() => new Date());
  const [selectedDayOffset, setSelectedDayOffset] = useState<0 | -1>(0);
  const [selectedShiftOverride, setSelectedShiftOverride] = useState<PlantShiftId | null>(null);
  const [sheetNameInput, setSheetNameInput] = useState(config.sheetName);
  const [savingSheet, setSavingSheet] = useState(false);
  const [sendingWarning, setSendingWarning] = useState(false);
  const [busyOpId, setBusyOpId] = useState<string | null>(null);
  const [exportingManual, setExportingManual] = useState(false);
  const [exportingShiftEnd, setExportingShiftEnd] = useState(false);
  const [confirmShiftEndReset, setConfirmShiftEndReset] = useState(false);
  const [showZeroOps, setShowZeroOps] = useState(false);
  const [viewMode, setViewMode] = useState<'card' | 'table'>('card');
  const [expandedOpId, setExpandedOpId] = useState<string | null>(null);
  const [sheetsDrawerOpen, setSheetsDrawerOpen] = useState(false);
  const [unhandledOpen, setUnhandledOpen] = useState(false);
  const [selectedGanttOperator, setSelectedGanttOperator] = useState<{
    name: string;
    discipline?: string;
  } | null>(null);

  useEffect(() => {
    setSheetNameInput(config.sheetName);
  }, [config.sheetName]);

  // Update report calculation clock every 30s instead of 1s to avoid recomputing buildShiftWorkloadReport every second
  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 30_000);
    return () => window.clearInterval(id);
  }, []);

  const liveShift = useMemo(() => getPlantShiftInfo(now), [now]);

  const activeShiftId: PlantShiftId =
    selectedShiftOverride ?? (selectedDayOffset === 0 ? liveShift.id : 'v3');

  const targetShift = useMemo(
    () => getPlantShiftWindow(selectedDayOffset, activeShiftId, now),
    [selectedDayOffset, activeShiftId, now],
  );

  const report = useMemo(
    () =>
      buildShiftWorkloadReport({
        operators,
        faults,
        performanceLogs,
        config,
        scheduleConfig,
        now,
        targetShift,
      }),
    [operators, faults, performanceLogs, config, scheduleConfig, now, targetShift],
  );

  const todayDateStr = useMemo(() => formatTrDate(now), [now]);
  const yesterdayDateStr = useMemo(() => {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
    return formatTrDate(d);
  }, [now]);

  const visibleRows = useMemo(() => {
    if (showZeroOps) return report.rows;
    return report.rows.filter(
      (r) =>
        r.hasAnyActivity ||
        r.scheduledStatus === 'planned_shift' ||
        r.scheduledStatus === 'planned_overtime',
    );
  }, [report.rows, showZeroOps]);

  const handleSaveSheetSettings = async () => {
    setSavingSheet(true);
    try {
      await onSaveConfig({
        ...config,
        sheetName: sheetNameInput.trim() || 'bakım op iş yükü',
      });
    } finally {
      setSavingSheet(false);
    }
  };

  const handleSendWarning = async () => {
    if (sendingWarning) return;
    setSendingWarning(true);
    try {
      await onSendBulkTwoMinWarning(liveShift.key, liveShift.label);
    } finally {
      setSendingWarning(false);
    }
  };

  const handleMarkOvertime = async (job: ActiveOperatorJobInfo) => {
    setBusyOpId(job.operator.id);
    try {
      const filtered = config.overtimeEntries.filter((e) => e.operatorId !== job.operator.id);
      const nextEntries = [
        ...filtered,
        {
          operatorId: job.operator.id,
          operatorName: job.operator.name,
          faultId: job.fault.id,
          machine: job.fault.machine,
          markedAt: new Date().toISOString(),
          shiftKey: liveShift.key,
          shiftLabel: liveShift.label,
          baseResetAt: config.lastResetAt ?? liveShift.start.toISOString(),
        },
      ];
      const tagKey = makeShiftOperatorTagKey(liveShift.key, job.operator.id);
      const nextManualOvertime = Array.from(
        new Set([...(config.manualOvertimeShiftKeys ?? []), tagKey]),
      );
      const nextManualNormal = (config.manualNormalShiftKeys ?? []).filter((k) => k !== tagKey);
      await onSaveConfig({
        ...config,
        overtimeEntries: nextEntries,
        manualOvertimeShiftKeys: nextManualOvertime,
        manualNormalShiftKeys: nextManualNormal,
      });
    } finally {
      setBusyOpId(null);
    }
  };

  const handleRemoveOvertimeMark = async (operatorId: string) => {
    setBusyOpId(operatorId);
    try {
      const tagKey = makeShiftOperatorTagKey(liveShift.key, operatorId);
      await onSaveConfig({
        ...config,
        overtimeEntries: config.overtimeEntries.filter((e) => e.operatorId !== operatorId),
        manualOvertimeShiftKeys: (config.manualOvertimeShiftKeys ?? []).filter((k) => k !== tagKey),
      });
    } finally {
      setBusyOpId(null);
    }
  };

  const handleToggleRowOvertime = async (row: OperatorShiftSummaryRow) => {
    setBusyOpId(row.operator.id);
    try {
      const tagKey = makeShiftOperatorTagKey(report.shift.key, row.operator.id);
      const prevOvertime = config.manualOvertimeShiftKeys ?? [];
      const prevNormal = config.manualNormalShiftKeys ?? [];

      if (row.isOvertimeForShift) {
        // Switch from Mesai -> Normal for this shift
        await onSaveConfig({
          ...config,
          manualOvertimeShiftKeys: prevOvertime.filter((k) => k !== tagKey),
          manualNormalShiftKeys: Array.from(new Set([...prevNormal, tagKey])),
          overtimeEntries: report.isCurrentShift
            ? config.overtimeEntries.filter((e) => e.operatorId !== row.operator.id)
            : config.overtimeEntries,
        });
      } else {
        // Switch from Normal -> Mesai for this shift
        await onSaveConfig({
          ...config,
          manualOvertimeShiftKeys: Array.from(new Set([...prevOvertime, tagKey])),
          manualNormalShiftKeys: prevNormal.filter((k) => k !== tagKey),
        });
      }
    } finally {
      setBusyOpId(null);
    }
  };

  const handleResolveJob = async (
    job: ActiveOperatorJobInfo,
    action: 'shift' | 'urgent' | 'part',
  ) => {
    setBusyOpId(job.operator.id);
    try {
      await onResolveOperatorJob(job, action);
    } finally {
      setBusyOpId(null);
    }
  };

  const buildFlowExportContext = (refNow: Date) => ({
    faults,
    performanceLogs,
    archivedFaults,
    dayOffset: selectedDayOffset,
    helperMinLogMinutes: logSettings?.helperMinLogMinutes ?? 0,
    primaryMinLogMinutes: logSettings?.primaryMinLogMinutes ?? 0,
    now: refNow,
  });

  const handleManualExport = async () => {
    if (exportingManual) return;
    const rowsToSend = report.rows.filter((r) => r.hasAnyActivity);
    if (rowsToSend.length === 0) return;
    setExportingManual(true);
    try {
      const exportedAt = new Date();
      const recordType = report.isCurrentShift ? 'Manuel Ara Kayıt' : 'Admin Doğrulama';
      const sheetRows = formatShiftWorkloadSheetRows({
        rows: rowsToSend,
        shift: report.shift,
        recordType,
        includeLiveMinutes: !report.isFutureShift,
        exportedAt,
        ...buildFlowExportContext(exportedAt),
      });
      await onExportWorkloadRows({
        sheetName: config.sheetName,
        rows: sheetRows,
        headers: SHIFT_WORKLOAD_HEADERS,
        recordType,
        resetAfterExport: false,
        shiftKey: report.shift.key,
      });
    } finally {
      setExportingManual(false);
    }
  };

  const handleShiftEndExportAndReset = async () => {
    if (exportingShiftEnd || !report.isCurrentShift || report.activeUnhandledJobs.length > 0) return;
    setExportingShiftEnd(true);
    try {
      const exportedAt = new Date();
      const rowsToSend = report.readyToExportRows.filter((r) => !r.isMarkedOvertime);
      const sheetRows = formatShiftWorkloadSheetRows({
        rows: rowsToSend,
        shift: report.shift,
        recordType: 'Vardiya Sonu',
        includeLiveMinutes: false,
        exportedAt,
        ...buildFlowExportContext(exportedAt),
      });
      const ok = await onExportWorkloadRows({
        sheetName: config.sheetName,
        rows: sheetRows,
        headers: SHIFT_WORKLOAD_HEADERS,
        recordType: 'Vardiya Sonu',
        resetAfterExport: true,
        shiftKey: report.shift.key,
      });
      if (ok) {
        setConfirmShiftEndReset(false);
      }
    } finally {
      setExportingShiftEnd(false);
    }
  };

  const handleExportSingleOvertime = async (row: OperatorShiftSummaryRow) => {
    setBusyOpId(row.operator.id);
    try {
      const exportedAt = new Date();
      const sheetRows = formatShiftWorkloadSheetRows({
        rows: [row],
        shift: report.shift,
        recordType: 'Mesai',
        includeLiveMinutes: Boolean(row.activeJob),
        exportedAt,
        ...buildFlowExportContext(exportedAt),
      });
      await onExportWorkloadRows({
        sheetName: config.sheetName,
        rows: sheetRows,
        headers: SHIFT_WORKLOAD_HEADERS,
        recordType: 'Mesai',
        resetAfterExport: false,
        shiftKey: row.overtimeEntry?.shiftKey ?? report.shift.key,
        overtimeOperatorIdToClear: row.overtimeEntry ? row.operator.id : undefined,
      });
    } finally {
      setBusyOpId(null);
    }
  };

  const canCloseShift = report.isCurrentShift && report.activeUnhandledJobs.length === 0;
  const activeOvertimeRows = report.rows.filter((r) => r.isMarkedOvertime);

  return (
    <div className="space-y-3 font-mono">
      {/* 1. COMPACT TOP CONTROLS: Day + Countdown + Shifts + 4 KPI + Quick Actions */}
      <section className="space-y-2.5 rounded-2xl border border-[#17363C] bg-[#071417] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-white/10 bg-[#061114] p-0.5 text-[11px] font-bold">
            <button
              type="button"
              onClick={() => {
                setSelectedDayOffset(0);
                setSelectedShiftOverride(null);
                setConfirmShiftEndReset(false);
                setExpandedOpId(null);
              }}
              title={`Bugün (${todayDateStr})`}
              className={`min-h-[32px] rounded-md px-2.5 transition-colors ${
                selectedDayOffset === 0
                  ? 'bg-[#0D2B31] text-[#D7E8A5]'
                  : 'text-[#7EA5A2] hover:text-white'
              }`}
            >
              Bugün
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedDayOffset(-1);
                setSelectedShiftOverride('v3');
                setConfirmShiftEndReset(false);
                setExpandedOpId(null);
              }}
              title={`Dün (${yesterdayDateStr})`}
              className={`min-h-[32px] rounded-md px-2.5 transition-colors ${
                selectedDayOffset === -1
                  ? 'bg-amber-500/20 text-amber-200'
                  : 'text-[#7EA5A2] hover:text-white'
              }`}
            >
              Dün
            </button>
          </div>
          <ShiftCountdownBadge />
        </div>

        {/* Single-row 3 shifts (matching app V format) */}
        <div className="grid grid-cols-3 gap-1.5 text-[11px] font-bold">
          {(
            [
              { id: 'v1', label: '1. V 00/08' },
              { id: 'v2', label: '2. V 08/16' },
              { id: 'v3', label: '3. V 16/24' },
            ] as const
          ).map((s) => {
            const isSelected = report.shift.id === s.id;
            const isLive = selectedDayOffset === 0 && liveShift.id === s.id;
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => {
                  setSelectedShiftOverride(s.id);
                  setConfirmShiftEndReset(false);
                  setExpandedOpId(null);
                }}
                className={`min-h-[36px] whitespace-nowrap rounded-lg border px-2 transition-colors ${
                  isSelected
                    ? isLive
                      ? 'border-[#22D3EE]/60 bg-[#0D2B31] text-[#D7E8A5]'
                      : 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                    : 'border-white/10 bg-[#061114] text-[#7EA5A2] hover:text-zinc-200'
                }`}
              >
                {isLive ? '● ' : ''}
                {s.label}
              </button>
            );
          })}
        </div>

        {/* Compact 4 KPI Strip */}
        <div className="grid grid-cols-4 gap-1.5 text-center">
          <div className="rounded-lg border border-white/5 bg-[#061114] px-1.5 py-2">
            <div className="text-[9px] font-bold uppercase text-[#7EA5A2]">Toplam</div>
            <div className="mt-0.5 text-xs font-black tabular-nums text-[#22D3EE]">
              {formatDurationShort(report.totalShiftMinutes)
                .replace(' sa ', 's ')
                .replace(' dk', 'd')
                .replace(' sa', 's')}
            </div>
          </div>
          <div className="rounded-lg border border-white/5 bg-[#061114] px-1.5 py-2">
            <div className="text-[9px] font-bold uppercase text-[#7EA5A2]">Kapatılan</div>
            <div className="mt-0.5 text-xs font-black tabular-nums text-[#46D678]">
              {report.totalClosedJobs} iş
            </div>
          </div>
          <div
            className={`rounded-lg border px-1.5 py-2 ${
              report.activeUnhandledJobs.length > 0
                ? 'border-red-500/35 bg-red-950/25'
                : 'border-white/5 bg-[#061114]'
            }`}
          >
            <div
              className={`text-[9px] font-bold uppercase ${
                report.activeUnhandledJobs.length > 0 ? 'text-red-300' : 'text-[#7EA5A2]'
              }`}
            >
              Açıkta
            </div>
            <div
              className={`mt-0.5 text-xs font-black tabular-nums ${
                report.activeUnhandledJobs.length > 0 ? 'text-red-400' : 'text-[#46D678]'
              }`}
            >
              {report.activeUnhandledJobs.length} kişi
            </div>
          </div>
          <div className="rounded-lg border border-amber-400/30 bg-amber-950/20 px-1.5 py-2">
            <div className="text-[9px] font-bold uppercase text-amber-300">Mesai</div>
            <div className="mt-0.5 text-xs font-black tabular-nums text-amber-300">
              {report.overtimeRows.length} kişi
            </div>
          </div>
        </div>

        {/* Quick Action Row */}
        <div className="grid grid-cols-2 gap-1.5 text-[11px] font-bold">
          <ShiftWarningCountdownButton
            lastWarningAt={config.lastWarningAt}
            sendingWarning={sendingWarning}
            onClick={() => void handleSendWarning()}
          />
          <button
            type="button"
            aria-expanded={sheetsDrawerOpen}
            onClick={() => setSheetsDrawerOpen((prev) => !prev)}
            className={`flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border px-2.5 transition-colors ${
              sheetsDrawerOpen
                ? 'border-[#22D3EE]/55 bg-[#0D2B31] text-[#D7E8A5]'
                : 'border-[#17363C] bg-[#061114] text-[#BFEAE3] hover:bg-[#0D2B31]'
            }`}
          >
            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0 text-emerald-400" aria-hidden="true" />
            <span className="truncate">E-Tablo / Ayar</span>
            <ChevronDown
              className={`h-3.5 w-3.5 shrink-0 transition-transform ${
                sheetsDrawerOpen ? 'rotate-180' : ''
              }`}
              aria-hidden="true"
            />
          </button>
        </div>

        {/* Collapsible E-Tablo / Otomasyon / Export Drawer */}
        {sheetsDrawerOpen && (
          <div className="space-y-2.5 rounded-xl border border-white/10 bg-[#061114] p-3 text-xs">
            <div className="flex items-center gap-2">
              <input
                id="workload-sheet-name"
                type="text"
                value={sheetNameInput}
                onChange={(e) => setSheetNameInput(e.target.value)}
                placeholder="bakım op iş yükü"
                aria-label="E-Tablo Sayfa Adı"
                className="min-h-[36px] min-w-0 flex-1 rounded-lg border border-white/10 bg-[#071417] px-2.5 text-[11px] text-white outline-none focus:border-[#22D3EE]"
              />
              <button
                type="button"
                onClick={() => void handleSaveSheetSettings()}
                disabled={savingSheet || sheetNameInput.trim() === config.sheetName}
                className="inline-flex min-h-[36px] shrink-0 items-center gap-1 rounded-lg border border-[#22D3EE]/50 bg-[#0D2B31] px-2.5 text-[11px] font-bold text-[#22D3EE] disabled:opacity-45"
              >
                <Save className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Kaydet</span>
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-1 text-[10px] text-[#46D678]">
              <span>
                ✓ 7/24 Otomatik: 07:58 · 15:58 · 23:58 uyarı / 08:00 · 16:00 · 00:00 E-Tablo
              </span>
              {config.lastWarningAt && (
                <span className="text-amber-300/90">
                  Son uyarı: {formatTrDateTime(new Date(config.lastWarningAt))}
                </span>
              )}
            </div>

            {report.isCurrentShift ? (
              <div className="space-y-2">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={
                      exportingManual ||
                      !sheetsWebhookUrl ||
                      report.rows.every((r) => !r.hasAnyActivity)
                    }
                    onClick={() => void handleManualExport()}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-[#22D3EE]/45 bg-[#0D2B31] px-2 text-[10.5px] font-bold text-[#22D3EE] hover:bg-[#123A42] disabled:opacity-45"
                  >
                    <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {exportingManual ? 'Yazılıyor...' : 'Manuel Ara Kayıt'}
                    </span>
                  </button>
                  <button
                    type="button"
                    disabled={!canCloseShift || exportingShiftEnd || !sheetsWebhookUrl}
                    onClick={() => setConfirmShiftEndReset(true)}
                    className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-lg border border-emerald-400/45 bg-emerald-500/15 px-2 text-[10.5px] font-bold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-45"
                  >
                    <RotateCcw className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span className="truncate">
                      {canCloseShift
                        ? 'Vardiya Kapat & At'
                        : `${report.activeUnhandledJobs.length} Açık İş Var`}
                    </span>
                  </button>
                </div>

                {confirmShiftEndReset && (
                  <div className="space-y-2 rounded-lg border border-emerald-400/60 bg-emerald-950/35 p-2.5 text-[11px] text-emerald-100">
                    <div>
                      <strong>
                        {report.readyToExportRows.filter((r) => !r.isMarkedOvertime).length} operatör
                      </strong>{' '}
                      raporu <code className="text-emerald-300">{config.sheetName}</code> sayfasına
                      yazılıp vardiya süreleri sıfırlansın mı?
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={exportingShiftEnd}
                        onClick={() => void handleShiftEndExportAndReset()}
                        className="min-h-[34px] flex-1 rounded-lg bg-emerald-400 px-3 font-bold text-[#070A0D] hover:bg-emerald-300 disabled:opacity-60"
                      >
                        {exportingShiftEnd ? 'Gönderiliyor...' : 'Evet, Gönder & Sıfırla'}
                      </button>
                      <button
                        type="button"
                        disabled={exportingShiftEnd}
                        onClick={() => setConfirmShiftEndReset(false)}
                        className="min-h-[34px] rounded-lg border border-white/15 px-3 font-semibold text-zinc-300 hover:bg-white/10"
                      >
                        Vazgeç
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                disabled={
                  exportingManual ||
                  !sheetsWebhookUrl ||
                  report.rows.every((r) => !r.hasAnyActivity)
                }
                onClick={() => void handleManualExport()}
                className="flex min-h-[38px] w-full items-center justify-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/15 px-3 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-45"
              >
                <Upload className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  {exportingManual
                    ? 'E-Tablo Güncelleniyor...'
                    : `${report.shift.dateStr} ${report.shift.shortLabel} Raporunu E-Tablo’ya At`}
                </span>
              </button>
            )}

            {!sheetsWebhookUrl && (
              <p className="text-[10px] text-amber-300">
                Önce <strong>Sheets</strong> bölümünden Apps Script bağlantısını tanımlayın.
              </p>
            )}
          </div>
        )}
      </section>

      {/* 2. COLLAPSIBLE UNHANDLED / FORGOTTEN JOBS ALERT */}
      {report.activeUnhandledJobs.length > 0 && (
        <section className="overflow-hidden rounded-2xl border border-red-500/50 bg-red-950/20">
          <button
            type="button"
            aria-expanded={unhandledOpen}
            onClick={() => setUnhandledOpen((prev) => !prev)}
            className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-red-400" aria-hidden="true" />
              <span className="truncate text-xs font-extrabold text-red-200">
                Açıkta Kalan İşler ({report.activeUnhandledJobs.length})
              </span>
            </div>
            <span className="shrink-0 text-[11px] font-bold text-red-300">
              {unhandledOpen ? 'Kapat ▴' : 'Aç ▾'}
            </span>
          </button>

          {unhandledOpen && (
            <div className="space-y-2 border-t border-red-500/25 p-2.5">
              {report.activeUnhandledJobs.map((job) => {
                const isBusy = busyOpId === job.operator.id;
                return (
                  <div
                    key={`${job.operator.id}-${job.fault.id}`}
                    className="space-y-2 rounded-xl border border-red-400/30 bg-[#071417] p-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="truncate text-xs font-extrabold text-white">
                        {formatShortOperatorName(job.operator.name)}{' '}
                        <span className="text-[10px] font-semibold text-[#7EA5A2]">
                          · {job.role}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                          job.isOnBreak
                            ? 'bg-amber-500/20 text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {job.isOnBreak
                          ? `Molada · ${job.liveMinutes} dk`
                          : `${job.liveMinutes} dk canlı`}
                      </span>
                    </div>
                    <div className="truncate text-[11px] font-semibold text-[#4CB8C4]">
                      {job.fault.machine} · {job.fault.jobType || 'Arıza'}
                    </div>
                    <div className="grid grid-cols-4 gap-1 text-[10px] font-bold">
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleMarkOvertime(job)}
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                      >
                        <Clock className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Mesai</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleResolveJob(job, 'shift')}
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-indigo-400/45 bg-indigo-500/15 text-indigo-200 hover:bg-indigo-500/25 disabled:opacity-50"
                      >
                        <ArrowRightLeft className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Devir</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleResolveJob(job, 'urgent')}
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-orange-400/45 bg-orange-500/15 text-orange-200 hover:bg-orange-500/25 disabled:opacity-50"
                      >
                        <PauseCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Durdur</span>
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => onOpenCloseFault(job.fault)}
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-emerald-400/45 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-50"
                      >
                        <Wrench className="h-3 w-3 shrink-0" aria-hidden="true" />
                        <span>Kapat</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* 3. ACTIVE OVERTIME OPERATORS */}
      {activeOvertimeRows.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-amber-400/40 bg-[#071417] p-3">
          <div className="flex items-center justify-between gap-2 text-xs font-extrabold text-amber-200">
            <span className="flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              <span>Aktif Mesai ({activeOvertimeRows.length})</span>
            </span>
          </div>
          <div className="space-y-1.5">
            {activeOvertimeRows.map((row) => {
              const isBusy = busyOpId === row.operator.id;
              return (
                <div
                  key={row.operator.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-400/25 bg-[#061114] px-2.5 py-2"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-white">
                      <span>{formatShortOperatorName(row.operator.name)}</span>
                      <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[9px] text-amber-200">
                        MESAİ
                      </span>
                      <span className="tabular-nums text-[11px] text-[#22D3EE]">
                        {formatDurationShort(row.totalMinutes)}
                      </span>
                    </div>
                    <div className="truncate text-[10px] text-[#7EA5A2]">
                      {row.activeJob
                        ? `Devam: ${row.activeJob.fault.machine} (${row.liveMinutes} dk)`
                        : 'Gönderime hazır'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy || !sheetsWebhookUrl}
                      onClick={() => void handleExportSingleOvertime(row)}
                      className="inline-flex min-h-[32px] items-center gap-1 rounded-lg border border-amber-400/55 bg-amber-500/20 px-2.5 text-[10.5px] font-bold text-amber-200 disabled:opacity-50"
                    >
                      <Upload className="h-3 w-3" aria-hidden="true" />
                      <span>At &amp; Sıfırla</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRemoveOvertimeMark(row.operator.id)}
                      className="min-h-[32px] rounded-lg border border-white/10 px-2 text-[10.5px] font-semibold text-zinc-300 hover:bg-white/10"
                    >
                      İptal
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. OPERATOR SUMMARY (Kart Spotlight vs Compact Table) */}
      <section className="space-y-2.5 rounded-2xl border border-[#17363C] bg-[#071417] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2 text-xs font-extrabold text-white">
            <span className="truncate">Operatör Özeti ({visibleRows.length})</span>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                report.isCurrentShift
                  ? 'bg-[#22D3EE]/15 text-[#22D3EE]'
                  : 'bg-amber-500/20 text-amber-300'
              }`}
            >
              {report.isCurrentShift ? 'CANLI' : 'KONTROL'}
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <label className="flex cursor-pointer items-center gap-1 text-[10px] text-[#7EA5A2]">
              <input
                type="checkbox"
                checked={showZeroOps}
                onChange={(e) => setShowZeroOps(e.target.checked)}
                className="h-3.5 w-3.5 accent-[#22D3EE]"
              />
              <span>0 dk</span>
            </label>
            <div className="inline-flex rounded-lg border border-white/10 bg-[#061114] p-0.5 text-[10px] font-bold">
              <button
                type="button"
                onClick={() => setViewMode('card')}
                className={`rounded-md px-2 py-1 ${
                  viewMode === 'card'
                    ? 'bg-[#0D2B31] text-[#D7E8A5]'
                    : 'text-[#7EA5A2] hover:text-white'
                }`}
              >
                Kart
              </button>
              <button
                type="button"
                onClick={() => setViewMode('table')}
                className={`rounded-md px-2 py-1 ${
                  viewMode === 'table'
                    ? 'bg-[#0D2B31] text-[#D7E8A5]'
                    : 'text-[#7EA5A2] hover:text-white'
                }`}
              >
                Tablo
              </button>
            </div>
          </div>
        </div>

        {visibleRows.length === 0 ? (
          <div className="rounded-xl border border-white/8 bg-[#061114] p-5 text-center text-xs text-[#7EA5A2]">
            {report.isFutureShift
              ? 'Bu vardiya henüz başlamadı.'
              : 'Seçili vardiya için hareket gören operatör kaydı yok.'}
          </div>
        ) : viewMode === 'table' ? (
          <div className="overflow-x-auto rounded-lg border border-white/10">
            <table className="w-full text-left text-[11px]">
              <thead className="bg-[#061114] text-[9.5px] uppercase text-[#7EA5A2]">
                <tr>
                  <th className="px-2.5 py-2">Op</th>
                  <th className="px-2 py-2 text-right">Süre</th>
                  <th className="px-2 py-2 text-center">İş</th>
                  <th className="px-2 py-2 text-right">Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 bg-[#061114]/50">
                {visibleRows.map((r) => (
                  <tr
                    key={r.operator.id}
                    onClick={() =>
                      setSelectedGanttOperator({
                        name: r.operator.name,
                        discipline: r.operator.discipline,
                      })
                    }
                    className={`cursor-pointer transition-colors hover:bg-[#0D2B31]/60 ${
                      r.isOvertimeForShift ? 'bg-amber-500/5' : ''
                    }`}
                  >
                    <td className="px-2.5 py-2 font-bold text-white">
                      {formatShortOperatorName(r.operator.name)}
                      {r.isOvertimeForShift && (
                        <span className="ml-1 text-[9px] text-amber-300">M</span>
                      )}
                      {r.hasHighGenelAlert && (
                        <span className="ml-1 text-[9px] text-orange-300">⚠</span>
                      )}
                    </td>
                    <td className="px-2 py-2 text-right font-bold tabular-nums text-[#22D3EE]">
                      {formatDurationShort(r.totalMinutes)}
                    </td>
                    <td className="px-2 py-2 text-center font-bold text-[#46D678]">
                      {r.closedJobsCount}
                    </td>
                    <td
                      className={`px-2 py-2 text-right text-[10px] font-bold ${
                        r.forgottenOpenMachine || r.activeJob
                          ? 'text-red-300'
                          : 'text-[#46D678]'
                      }`}
                    >
                      {r.forgottenOpenMachine
                        ? 'Kontrol'
                        : r.activeJob
                          ? 'Açıkta'
                          : 'Hazır'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="space-y-1.5">
            {visibleRows.map((r) => {
              const isOpen = expandedOpId === r.operator.id;
              const isDimmed = Boolean(expandedOpId && !isOpen);
              const isBusy = busyOpId === r.operator.id;
              const uColor = r.forgottenOpenMachine || r.activeJob
                ? '#FB7185'
                : r.isOvertimeForShift
                  ? '#FBBF24'
                  : '#22D3EE';

              return (
                <div
                  key={r.operator.id}
                  className={`rounded-xl border transition-all ${
                    isOpen
                      ? 'border-[#22D3EE]/60 bg-[#0D2B31]/65 ring-1 ring-[#22D3EE]/30'
                      : r.hasHighGenelAlert
                        ? 'border-orange-400/35 bg-orange-950/15'
                        : r.isOvertimeForShift
                          ? 'border-amber-400/30 bg-amber-950/10'
                          : 'border-white/8 bg-[#061114]'
                  } ${isDimmed ? 'opacity-40' : ''}`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedOpId((prev) =>
                        prev === r.operator.id ? null : r.operator.id,
                      )
                    }
                    className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <OperatorUserIcon
                        color={uColor}
                        className={isOpen ? 'h-4.5 w-4.5 shrink-0' : 'h-4 w-4 shrink-0'}
                      />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={`${
                              isOpen ? 'text-sm font-extrabold' : 'text-xs font-bold'
                            } text-white`}
                          >
                            {formatShortOperatorName(r.operator.name)}
                          </span>
                          <span className="text-[9.5px] font-bold text-[#7EA5A2]">
                            {r.operator.discipline}
                          </span>
                          {r.isOvertimeForShift && (
                            <span className="rounded border border-amber-400/40 bg-amber-500/20 px-1 text-[9px] font-bold text-amber-200">
                              {r.overtimeExtensionMinutes > 0
                                ? `MESAİ ${r.overtimeExtensionMinutes}d`
                                : 'MESAİ'}
                            </span>
                          )}
                          {r.hasHighGenelAlert && (
                            <span className="rounded border border-orange-400/40 bg-orange-500/20 px-1 text-[9px] font-bold text-orange-200">
                              ⚠ GENEL %{r.genelSharePct}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[10px] text-[#7EA5A2]">
                          {r.closedJobsCount} kapalı
                          {r.movementLabels.length > 0
                            ? ` · ${r.movementLabels.join(', ')}`
                            : ''}
                          {r.forgottenOpenMachine
                            ? ` · Açık: ${r.forgottenOpenMachine}`
                            : ''}
                        </div>
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <div className="text-xs font-black tabular-nums text-[#22D3EE]">
                        {formatDurationShort(r.totalMinutes)}
                      </div>
                      <div
                        className={`text-[9.5px] font-bold ${
                          r.forgottenOpenMachine || r.activeJob
                            ? 'text-red-300'
                            : r.liveMinutes > 0
                              ? 'text-amber-300'
                              : 'text-[#46D678]'
                        }`}
                      >
                        {r.forgottenOpenMachine
                          ? 'Kontrol'
                          : r.liveMinutes > 0
                            ? `+${r.liveMinutes} dk canlı`
                            : r.activeJob
                              ? 'Açıkta'
                              : 'Hazır'}
                      </div>
                    </div>
                  </button>

                  {isOpen && (
                    <div className="space-y-2 border-t border-white/10 px-3 py-2.5 text-[11px]">
                      {r.closedMachines.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {r.closedMachines.map((m, idx) => (
                            <span
                              key={`${m}-${idx}`}
                              className="rounded border border-white/10 bg-[#071417] px-2 py-0.5 text-[10px] text-[#D7E8A5]"
                            >
                              {m}
                            </span>
                          ))}
                        </div>
                      )}
                      {r.activeJob && (
                        <div className="rounded-lg border border-red-400/30 bg-red-950/20 px-2.5 py-1.5 text-[10.5px] text-red-200">
                          Açıkta: <strong>{r.activeJob.fault.machine}</strong>
                        </div>
                      )}
                      <div className="grid grid-cols-2 gap-1.5 text-[10.5px] font-bold">
                        <button
                          type="button"
                          onClick={() =>
                            setSelectedGanttOperator({
                              name: r.operator.name,
                              discipline: r.operator.discipline,
                            })
                          }
                          className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#22D3EE]/45 bg-[#071417] text-[#22D3EE] hover:bg-[#0D2B31]"
                        >
                          <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>8 Sa Çizelge</span>
                        </button>
                        {r.hasAnyActivity ? (
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleToggleRowOvertime(r)}
                            className={`inline-flex min-h-[34px] items-center justify-center rounded-lg border px-2 disabled:opacity-50 ${
                              r.isOvertimeForShift
                                ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                                : 'border-white/15 bg-[#071417] text-zinc-200 hover:bg-white/10'
                            }`}
                          >
                            {r.isOvertimeForShift ? 'Mesai Kaldır' : 'Mesai İşaretle'}
                          </button>
                        ) : (
                          <div className="flex min-h-[34px] items-center justify-center rounded-lg border border-white/5 bg-[#071417]/50 text-[#7EA5A2]">
                            Hareket yok
                          </div>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {selectedGanttOperator && (
        <OperatorBreakdownModal
          operatorName={selectedGanttOperator.name}
          discipline={selectedGanttOperator.discipline}
          faults={faults}
          performanceLogs={performanceLogs}
          archivedFaults={archivedFaults}
          initialDayOffset={selectedDayOffset}
          initialShiftId={report.shift.id}
          helperMinLogMinutes={logSettings?.helperMinLogMinutes ?? 0}
          primaryMinLogMinutes={logSettings?.primaryMinLogMinutes ?? 0}
          now={now}
          onClose={() => setSelectedGanttOperator(null)}
        />
      )}
    </div>
  );
}
