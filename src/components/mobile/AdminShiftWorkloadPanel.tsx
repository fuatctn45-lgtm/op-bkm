import {
  AlertTriangle,
  ArrowRightLeft,
  BarChart2,
  BellRing,
  Calendar,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  PauseCircle,
  RotateCcw,
  Save,
  Send,
  Timer,
  Upload,
  Wrench,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { OperatorBreakdownModal } from './OperatorBreakdownModal';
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
    <div className="rounded-lg border border-[#22D3EE]/35 bg-[#0D1014] px-3 py-1.5 text-right">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
        Aktif Vardiya Bitimine
      </div>
      <div
        className={`font-mono text-base font-bold tabular-nums ${
          shiftInfo.minutesRemaining <= 5 ? 'text-amber-300' : 'text-[#22D3EE]'
        }`}
      >
        {formatCountdown(shiftInfo.secondsRemaining)}
      </div>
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
      className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-amber-400 px-4 text-xs font-bold text-[#070A0D] transition-colors hover:bg-amber-300 active:scale-[0.99] disabled:opacity-60"
    >
      <Send className="h-4 w-4" aria-hidden="true" />
      <span>
        {sendingWarning
          ? 'Gönderiliyor...'
          : warningRemainingSec > 0
            ? `Uyarı Aktif (${formatCountdown(warningRemainingSec)}) • Tekrar Gönder`
            : 'Toplu 2 Dk Uyarısı Gönder'}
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
        includeLiveMinutes: report.isCurrentShift,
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
    <div className="space-y-4">
      {/* 1. 3-SHIFT LIVE HEADER, BUGÜN/DÜN VERIFICATION SELECTOR & COUNTDOWN */}
      <section className="rounded-xl border border-[#22D3EE]/30 bg-[#14171A] p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-white">
                3 Vardiyalı Operatör İş Yükü &amp; Doğrulama
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Son <strong className="text-zinc-200">7 günün</strong> kayıtları korunur; veri silmeden <strong className="text-zinc-200">Bugün / Dün</strong> ve vardiya seçerek filtreleme yapabilirsiniz.
              {config.lastResetAt && (
                <span className="ml-1.5 text-zinc-500">
                  (Son vardiya kapanış kaydı: {new Date(config.lastResetAt).toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit' })})
                </span>
              )}
            </p>
          </div>
          <ShiftCountdownBadge />
        </div>

        {/* Day Selector (Bugün / Dün) */}
        <div className="flex flex-wrap items-center gap-2">
          <Calendar className="h-4 w-4 text-[#22D3EE] shrink-0" aria-hidden="true" />
          <div className="grid flex-1 grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => {
                setSelectedDayOffset(0);
                setSelectedShiftOverride(null);
                setConfirmShiftEndReset(false);
              }}
              className={`min-h-[38px] rounded-lg border px-3 text-xs font-bold transition-colors ${
                selectedDayOffset === 0
                  ? 'border-[#22D3EE]/60 bg-[#22D3EE]/15 text-white'
                  : 'border-white/10 bg-[#0D1014] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Bugün ({todayDateStr})
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectedDayOffset(-1);
                setSelectedShiftOverride('v3');
                setConfirmShiftEndReset(false);
              }}
              className={`min-h-[38px] rounded-lg border px-3 text-xs font-bold transition-colors ${
                selectedDayOffset === -1
                  ? 'border-amber-400/60 bg-amber-500/15 text-amber-200'
                  : 'border-white/10 bg-[#0D1014] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              Dün ({yesterdayDateStr}) • Kontrol
            </button>
          </div>
        </div>

        {/* Clickable 3-Shift Schedule Strip */}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'v1', title: '1. Vardiya', hours: '00:00 – 08:00' },
              { id: 'v2', title: '2. Vardiya', hours: '08:00 – 16:00' },
              { id: 'v3', title: '3. Vardiya', hours: '16:00 – 24:00' },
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
                }}
                className={`rounded-lg border px-2.5 py-2 text-center transition-colors ${
                  isSelected
                    ? isLive
                      ? 'border-[#22D3EE]/70 bg-[#22D3EE]/15 text-white'
                      : 'border-amber-400/60 bg-amber-500/15 text-white'
                    : 'border-white/8 bg-[#0D1014] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                }`}
              >
                <div className="flex items-center justify-center gap-1 text-xs font-bold">
                  <span>{s.title}</span>
                  {isLive && (
                    <span className="rounded bg-[#22D3EE]/25 px-1 py-0.2 text-[9px] font-bold text-[#22D3EE]">
                      CANLI
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums">{s.hours}</div>
              </button>
            );
          })}
        </div>

        {/* KPI Summary Strip */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <div className="rounded-lg border border-white/8 bg-[#0D1014] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">
              Vardiya Toplam Süre
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-[#22D3EE] tabular-nums">
              {formatDurationShort(report.totalShiftMinutes)}
            </div>
          </div>
          <div className="rounded-lg border border-white/8 bg-[#0D1014] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">
              Kapatılan İş
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-emerald-400 tabular-nums">
              {report.totalClosedJobs} iş
            </div>
          </div>
          <div className="rounded-lg border border-white/8 bg-[#0D1014] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">
              Açıkta Kalan Op
            </div>
            <div
              className={`mt-0.5 font-mono text-base font-bold tabular-nums ${
                report.activeUnhandledJobs.length > 0 ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {report.activeUnhandledJobs.length} kişi
            </div>
          </div>
          <div className="rounded-lg border border-white/8 bg-[#0D1014] p-2.5">
            <div className="text-[10px] uppercase tracking-wider text-zinc-400">
              Mesai İşaretli
            </div>
            <div className="mt-0.5 font-mono text-base font-bold text-amber-300 tabular-nums">
              {report.overtimeRows.length} kişi
            </div>
          </div>
        </div>

        {/* Sheet Name Configuration */}
        <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/8 bg-[#0D1014] p-2.5">
          <FileSpreadsheet className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
          <label htmlFor="workload-sheet-name" className="text-xs font-semibold text-zinc-300 shrink-0">
            E-Tablo Sayfa Adı:
          </label>
          <input
            id="workload-sheet-name"
            type="text"
            value={sheetNameInput}
            onChange={(e) => setSheetNameInput(e.target.value)}
            placeholder="bakım op iş yükü"
            className="min-h-[38px] flex-1 min-w-[160px] rounded-md border border-white/10 bg-[#14171A] px-2.5 text-xs font-medium text-white outline-none focus:border-[#22D3EE]"
          />
          <button
            type="button"
            onClick={() => void handleSaveSheetSettings()}
            disabled={savingSheet || sheetNameInput.trim() === config.sheetName}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-md bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/15 disabled:opacity-45"
          >
            <Save className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Kaydet</span>
          </button>
        </div>
      </section>

      {/* 2. BULK 2-MINUTE SHIFT-END WARNING & 24/7 AUTOMATION STATUS */}
      <section className="rounded-xl border border-amber-400/40 bg-amber-950/20 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 text-sm font-bold text-amber-200">
              <BellRing className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Operatörlere Toplu 2 Dakika Vardiya Sonu Uyarısı</span>
            </div>
            <p className="text-xs text-amber-100/80">
              Tüm operatörlere toplu mesaj ve bildirim gider:{' '}
              <strong className="text-white">
                “Vardiya sonu raporu çıkartılacak — 2 dk içinde vardiyanızı devredin.”
              </strong>
            </p>
          </div>
          <ShiftWarningCountdownButton
            lastWarningAt={config.lastWarningAt}
            sendingWarning={sendingWarning}
            onClick={() => void handleSendWarning()}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-400/20 pt-2.5 text-xs">
          <div className="flex items-center gap-2 text-emerald-300">
            <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              <strong>7/24 Otomatik Aktif:</strong> <strong>07:58 · 15:58 · 23:58</strong>’de toplu uyarı, <strong>08:00 · 16:00 · 00:00</strong>’da E-Tablo kaydı otomatik yapılır. Açık iş unutan olsa bile diğer ekip beklemez, unutan satır <strong>Kontrol Gerekli</strong> notuyla düşer.
            </span>
          </div>
          {config.lastWarningAt && (
            <span className="font-mono text-[11px] text-amber-300/90">
              Son uyarı: {formatTrDateTime(new Date(config.lastWarningAt))}
            </span>
          )}
        </div>
      </section>

      {/* 3. UNHANDED / FORGOTTEN OPERATORS DECISION PANEL */}
      {report.activeUnhandledJobs.length > 0 && (
        <section className="rounded-xl border-2 border-red-500/60 bg-red-950/25 p-4 space-y-3 shadow-[0_0_24px_rgba(239,68,68,0.14)]">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-bold text-white">
                Devredilmeyen / Açık Kalan Aktif İşler ({report.activeUnhandledJobs.length})
              </h3>
              <p className="mt-0.5 text-xs text-red-100/85">
                Aşağıdaki operatörler şu an açık işte görünüyor. Mesaiye mi kaldı, vardiya devri mi yapılsın, arıza mı durdurulsun yoksa kapatılsın mı seçin.
              </p>
            </div>
          </div>

          <div className="space-y-2.5">
            {report.activeUnhandledJobs.map((job) => {
              const isBusy = busyOpId === job.operator.id;
              return (
                <div
                  key={`${job.operator.id}-${job.fault.id}`}
                  className="rounded-xl border border-red-400/35 bg-[#14171A] p-3.5 space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-bold text-white">
                          {formatShortOperatorName(job.operator.name)}
                        </span>
                        <span className="rounded border border-white/10 bg-white/5 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                          {job.role}
                        </span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            job.isOnBreak
                              ? 'bg-amber-500/20 text-amber-300'
                              : 'bg-emerald-500/20 text-emerald-300'
                          }`}
                        >
                          {job.isOnBreak ? `Molada (${job.breakReason || 'Mola'})` : 'Müdahalede'}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-zinc-300">
                        <strong className="text-[#2BD591]">{job.fault.machine}</strong>{' '}
                        <span className="text-zinc-400">
                          — {job.fault.jobType || 'Arıza'} · Aktif süre:{' '}
                          <strong className="font-mono text-white">{job.liveMinutes} dk</strong>
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleMarkOvertime(job)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-amber-400/50 bg-amber-500/20 px-2.5 text-xs font-bold text-amber-200 hover:bg-amber-500/30 disabled:opacity-50"
                    >
                      <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Mesaiye Kaldı</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleResolveJob(job, 'shift')}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-indigo-400/50 bg-indigo-500/20 px-2.5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/30 disabled:opacity-50"
                    >
                      <ArrowRightLeft className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Vardiya Devri</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleResolveJob(job, 'urgent')}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-orange-400/50 bg-orange-500/20 px-2.5 text-xs font-bold text-orange-200 hover:bg-orange-500/30 disabled:opacity-50"
                    >
                      <PauseCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Arızayı Durdur</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onOpenCloseFault(job.fault)}
                      className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg border border-emerald-400/50 bg-emerald-500/20 px-2.5 text-xs font-bold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                    >
                      <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span>Kapatmaya Al</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 4. ACTIVE OVERTIME OPERATORS PANEL */}
      {activeOvertimeRows.length > 0 && (
        <section className="rounded-xl border border-amber-400/45 bg-[#14171A] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <h3 className="text-sm font-bold text-amber-200">
                Aktif Mesaiye Kalan Operatörler ({activeOvertimeRows.length})
              </h3>
            </div>
            <span className="text-[11px] text-zinc-400">
              İşi bitince Mesai satırı olarak E-Tablo’ya güncellenir
            </span>
          </div>

          <div className="space-y-2">
            {activeOvertimeRows.map((row) => {
              const isBusy = busyOpId === row.operator.id;
              return (
                <div
                  key={row.operator.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-400/25 bg-[#0D1014] p-3"
                >
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-white">
                        {formatShortOperatorName(row.operator.name)}
                      </span>
                      <span className="rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200">
                        MESAİ
                      </span>
                      {row.activeJob ? (
                        <span className="text-[11px] text-[#2BD591]">
                          Devam ediyor: {row.activeJob.fault.machine} ({row.liveMinutes} dk)
                        </span>
                      ) : (
                        <span className="text-[11px] text-emerald-300">
                          İş tamamlandı / devredildi — gönderime hazır
                        </span>
                      )}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                      Toplam süre: <strong className="text-white">{row.totalMinutes} dk</strong>
                      {row.closedJobsCount > 0 ? ` · Kapatılan İş (${row.closedJobsCount})` : ''}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy || !sheetsWebhookUrl}
                      onClick={() => void handleExportSingleOvertime(row)}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-bold text-[#070A0D] hover:bg-amber-300 disabled:opacity-50"
                    >
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Mesaiyi E-Tablo’ya At &amp; Sıfırla</span>
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleRemoveOvertimeMark(row.operator.id)}
                      className="inline-flex min-h-[36px] items-center rounded-lg border border-white/10 px-2.5 text-xs font-semibold text-zinc-300 hover:bg-white/10"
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

      {/* 5. OPERATOR SHIFT SUMMARY TABLE (WITH MESAİ BADGE & 1-CLICK TOGGLE) & EXPORT CONTROLS */}
      <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-white">
                {report.shift.dateStr} · {report.shift.label}
              </h3>
              {report.isCurrentShift ? (
                <span className="rounded bg-[#22D3EE]/20 px-2 py-0.5 text-[10px] font-bold text-[#22D3EE]">
                  CANLI VARDİYA
                </span>
              ) : (
                <span className="rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                  ADMIN DOĞRULAMA
                </span>
              )}
            </div>
            <p className="mt-0.5 text-[11px] text-zinc-400">
              Aynı gün başka vardiyadan (evden çağrı / ek vardiya) gelenler otomatik{' '}
              <strong className="text-amber-300">MESAİ</strong> işaretlenir; tek tıkla değiştirebilirsiniz.
            </p>
          </div>
          <label className="flex cursor-pointer items-center gap-1.5 text-xs text-zinc-400">
            <input
              type="checkbox"
              checked={showZeroOps}
              onChange={(e) => setShowZeroOps(e.target.checked)}
              className="h-3.5 w-3.5 accent-[#22D3EE]"
            />
            <span>0 dk operatörleri göster</span>
          </label>
        </div>

        {visibleRows.length === 0 ? (
          <div className="rounded-lg border border-white/8 bg-[#0D1014] p-5 text-center text-xs text-zinc-400">
            {report.isFutureShift
              ? 'Bu vardiya henüz başlamadı.'
              : 'Seçili vardiya için hareket gören operatör kaydı yok.'}
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-white/8">
            <table className="w-full min-w-[600px] text-left text-xs">
              <thead className="bg-[#0D1014] text-[10px] uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-3 py-2.5">Operatör</th>
                  <th className="px-3 py-2.5 text-right">Süre (dk)</th>
                  <th className="px-3 py-2.5">Kapatılan İş</th>
                  <th className="px-3 py-2.5">Diğer Hareketler</th>
                  <th className="px-3 py-2.5">Durum / Mesai</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8 bg-[#14171A]">
                {visibleRows.map((r) => {
                  const isBusy = busyOpId === r.operator.id;
                  return (
                    <tr
                      key={r.operator.id}
                      role="button"
                      tabIndex={0}
                      onClick={() =>
                        setSelectedGanttOperator({
                          name: r.operator.name,
                          discipline: r.operator.discipline,
                        })
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          setSelectedGanttOperator({
                            name: r.operator.name,
                            discipline: r.operator.discipline,
                          });
                        }
                      }}
                      title="8 saatlik vardiya Gantt zaman çizelgesini aç"
                      className={`cursor-pointer transition-colors ${
                        r.hasHighGenelAlert
                          ? 'bg-orange-500/[0.06] hover:bg-orange-500/[0.12]'
                          : r.isOvertimeForShift
                            ? 'bg-amber-500/[0.05] hover:bg-amber-500/[0.11]'
                            : 'hover:bg-[#22D3EE]/[0.05]'
                      }`}
                    >
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                            <span>{formatShortOperatorName(r.operator.name)}</span>
                            <BarChart2
                              className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]/80"
                              aria-hidden="true"
                            />
                          </span>
                          {r.isOvertimeForShift && (
                            <span className="inline-flex items-center gap-1 rounded bg-amber-500/25 px-1.5 py-0.5 text-[10px] font-bold text-amber-200 border border-amber-400/40">
                              <Clock className="h-2.5 w-2.5" aria-hidden="true" />
                              {r.overtimeExtensionMinutes > 0
                                ? `MESAİ (+${r.overtimeExtensionMinutes} dk)`
                                : 'MESAİ'}
                            </span>
                          )}
                          {r.hasHighGenelAlert && (
                            <span
                              title={`GENEL işlerde toplam ${r.genelMinutes} dk (${r.genelJobCount} kez · %${r.genelSharePct})`}
                              className="inline-flex items-center gap-1 rounded border border-orange-400/55 bg-gradient-to-r from-rose-500/25 to-orange-500/25 px-1.5 py-0.5 text-[10px] font-extrabold text-orange-200"
                            >
                              ⚠️ SÜREKLİ GENEL ({r.genelJobCount} kez · %{r.genelSharePct})
                            </span>
                          )}
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          {r.operator.discipline}
                          {r.scheduledStatus === 'planned_shift' && (
                            <span className="ml-1.5 text-[#22D3EE]/90">• Planlı Vardiya</span>
                          )}
                          {r.overtimeSource === 'planned_overtime' && (
                            <span className="ml-1.5 text-amber-300/90">• Planlı Mesai</span>
                          )}
                          {r.overtimeSource === 'outside_planned_shift' && (
                            <span className="ml-1.5 text-amber-300/90">
                              • Plan Dışı ({r.scheduledLabel})
                            </span>
                          )}
                          {r.overtimeSource === 'auto_multi_shift' && (
                            <span className="ml-1.5 text-amber-300/90">• Otomatik (2. Vardiya)</span>
                          )}
                          {r.overtimeSource === 'shift_extension' && (
                            <span className="ml-1.5 text-amber-300/90">
                              • Vardiya Uzatması (+{r.overtimeExtensionMinutes} dk)
                            </span>
                          )}
                          {r.overtimeSource === 'manual_tag' && (
                            <span className="ml-1.5 text-amber-300/90">• Admin Mesai</span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-[#22D3EE]">
                        {r.totalMinutes} dk
                        {r.liveMinutes > 0 && (
                          <div className="text-[10px] font-normal text-amber-300">
                            (+{r.liveMinutes} dk canlı)
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {r.closedJobsCount > 0 ? (
                          <div>
                            <span className="inline-flex rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300">
                              Kapatılan İş ({r.closedJobsCount})
                            </span>
                            {r.closedMachines.length > 0 && (
                              <div className="mt-0.5 text-[10px] text-zinc-400 truncate max-w-[180px]">
                                {r.closedMachines.join(', ')}
                              </div>
                            )}
                          </div>
                        ) : (
                          <span className="text-zinc-500">—</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-zinc-300">
                        {r.movementLabels.length > 0 ? r.movementLabels.join(', ') : '—'}
                        {r.forgottenOpenMachine && (
                          <div className="mt-0.5 text-[10px] font-semibold text-red-300">
                            Açık Unutuldu: {r.forgottenOpenMachine}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {r.forgottenOpenMachine ? (
                            <span className="inline-flex rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-300">
                              Kontrol Gerekli
                            </span>
                          ) : r.activeJob ? (
                            <span className="inline-flex rounded bg-red-500/20 px-2 py-0.5 text-[10px] font-bold text-red-300">
                              Açıkta ({r.activeJob.fault.machine})
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                              <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                              <span>Hazır</span>
                            </span>
                          )}

                          {r.hasAnyActivity && (
                            <button
                              type="button"
                              disabled={isBusy}
                              onClick={(e) => {
                                e.stopPropagation();
                                void handleToggleRowOvertime(r);
                              }}
                              title={
                                r.isOvertimeForShift
                                  ? 'Normal vardiyaya çevir'
                                  : 'Bu vardiyadaki çalışmasını Mesai olarak işaretle'
                              }
                              className={`inline-flex min-h-[26px] items-center rounded border px-2 text-[10px] font-bold transition-colors disabled:opacity-50 ${
                                r.isOvertimeForShift
                                  ? 'border-white/15 bg-white/5 text-zinc-300 hover:bg-white/10'
                                  : 'border-amber-400/45 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                              }`}
                            >
                              {r.isOvertimeForShift ? 'Normal Yap' : '+ Mesai'}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* EXPORT / VERIFICATION SYNC CONTROLS */}
        {report.isCurrentShift ? (
          <div className="grid grid-cols-1 gap-2.5 pt-1 sm:grid-cols-2">
            <button
              type="button"
              disabled={
                exportingManual ||
                !sheetsWebhookUrl ||
                report.rows.every((r) => !r.hasAnyActivity)
              }
              onClick={() => void handleManualExport()}
              className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#22D3EE]/45 bg-[#22D3EE]/12 px-4 py-2.5 text-xs font-bold text-[#22D3EE] transition-colors hover:bg-[#22D3EE]/20 disabled:opacity-45"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-left leading-tight">
                {exportingManual
                  ? 'E-Tablo’ya Yazılıyor...'
                  : 'Kayıtları Manuel E-Tablo’ya At'}
                <span className="block text-[10px] font-normal text-[#22D3EE]/80">
                  Mevcut satırın üzerine günceller · Süreler sıfırlanmaz
                </span>
              </span>
            </button>

            {!confirmShiftEndReset ? (
              <button
                type="button"
                disabled={!canCloseShift || exportingShiftEnd || !sheetsWebhookUrl}
                onClick={() => setConfirmShiftEndReset(true)}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-2.5 text-xs font-bold text-[#070A0D] transition-colors hover:bg-emerald-400 disabled:opacity-45"
              >
                <RotateCcw className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="text-left leading-tight">
                  {canCloseShift
                    ? 'Vardiya Sonunu Kapat & Sıfırla'
                    : `Önce ${report.activeUnhandledJobs.length} Açık İşi Kararlaştırın`}
                  <span className="block text-[10px] font-medium text-[#070A0D]/80">
                    {activeOvertimeRows.length > 0
                      ? `Diğer ${report.readyToExportRows.filter((r) => !r.isMarkedOvertime).length} operatörü atar & sıfırlar (Aktif Mesai hariç)`
                      : `${report.readyToExportRows.length} operatörü E-Tablo’ya atar & sıfırlar`}
                  </span>
                </span>
              </button>
            ) : (
              <div className="flex flex-col justify-center gap-2 rounded-xl border border-emerald-400/60 bg-emerald-950/40 p-2.5">
                <div className="text-[11px] font-semibold text-emerald-100">
                  <strong>{report.readyToExportRows.filter((r) => !r.isMarkedOvertime).length} operatör</strong> raporu{' '}
                  <code className="text-emerald-300">{config.sheetName}</code> sayfasına yazılıp
                  vardiya süreleri sıfırlansın mı?
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={exportingShiftEnd}
                    onClick={() => void handleShiftEndExportAndReset()}
                    className="flex-1 min-h-[36px] rounded-lg bg-emerald-400 px-3 text-xs font-bold text-[#070A0D] hover:bg-emerald-300 disabled:opacity-60"
                  >
                    {exportingShiftEnd ? 'Gönderiliyor...' : 'Evet, Gönder & Sıfırla'}
                  </button>
                  <button
                    type="button"
                    disabled={exportingShiftEnd}
                    onClick={() => setConfirmShiftEndReset(false)}
                    className="min-h-[36px] rounded-lg border border-white/15 px-3 text-xs font-semibold text-zinc-300 hover:bg-white/10"
                  >
                    Vazgeç
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="pt-1">
            <button
              type="button"
              disabled={
                exportingManual ||
                !sheetsWebhookUrl ||
                report.rows.every((r) => !r.hasAnyActivity)
              }
              onClick={() => void handleManualExport()}
              className="flex w-full min-h-[48px] items-center justify-center gap-2 rounded-xl border border-amber-400/50 bg-amber-500/15 px-4 py-2.5 text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/25 disabled:opacity-45"
            >
              <Upload className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span className="text-left leading-tight">
                {exportingManual
                  ? 'E-Tablo Güncelleniyor...'
                  : `${report.shift.dateStr} ${report.shift.shortLabel} Raporunu E-Tablo’ya Gönder / Güncelle`}
                <span className="block text-[10px] font-normal text-amber-200/80">
                  Mevcut satırların üzerine yazar (mükerrer oluşturmaz · canlı vardiya sıfırlanmaz)
                </span>
              </span>
            </button>
          </div>
        )}

        {!sheetsWebhookUrl && (
          <p className="text-[11px] text-amber-300">
            E-Tablo’ya göndermek için önce <strong>Mesaj &amp; Sheets</strong> sekmesinden Apps Script bağlantısını tanımlayın.
          </p>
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
