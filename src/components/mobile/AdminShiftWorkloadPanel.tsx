import {
  AlertTriangle,
  ArrowRightLeft,
  BellRing,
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
import { formatTrDateTime } from '../../lib/googleSheets';
import { formatShortOperatorName } from '../../lib/maintenanceService';
import {
  buildShiftWorkloadReport,
  formatShiftWorkloadSheetRows,
  SHIFT_WORKLOAD_HEADERS,
  type ActiveOperatorJobInfo,
  type OperatorShiftSummaryRow,
} from '../../lib/shiftWorkload';
import type {
  FaultRecord,
  MaintenanceOperator,
  PerformanceLogRecord,
  ShiftWorkloadConfig,
} from '../../types/app';

interface AdminShiftWorkloadPanelProps {
  currentAdmin: MaintenanceOperator;
  operators: MaintenanceOperator[];
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  sheetsWebhookUrl: string;
  config: ShiftWorkloadConfig;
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
    recordType: 'Vardiya Sonu' | 'Manuel Ara Kayıt' | 'Mesai';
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

export function AdminShiftWorkloadPanel({
  operators,
  faults,
  performanceLogs,
  sheetsWebhookUrl,
  config,
  onSaveConfig,
  onSendBulkTwoMinWarning,
  onResolveOperatorJob,
  onOpenCloseFault,
  onExportWorkloadRows,
}: AdminShiftWorkloadPanelProps) {
  const [now, setNow] = useState(() => new Date());
  const [sheetNameInput, setSheetNameInput] = useState(config.sheetName);
  const [savingSheet, setSavingSheet] = useState(false);
  const [sendingWarning, setSendingWarning] = useState(false);
  const [busyOpId, setBusyOpId] = useState<string | null>(null);
  const [exportingManual, setExportingManual] = useState(false);
  const [exportingShiftEnd, setExportingShiftEnd] = useState(false);
  const [confirmShiftEndReset, setConfirmShiftEndReset] = useState(false);
  const [showZeroOps, setShowZeroOps] = useState(false);

  useEffect(() => {
    setSheetNameInput(config.sheetName);
  }, [config.sheetName]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const report = useMemo(
    () =>
      buildShiftWorkloadReport({
        operators,
        faults,
        performanceLogs,
        config,
        now,
      }),
    [operators, faults, performanceLogs, config, now],
  );

  const visibleRows = useMemo(() => {
    if (showZeroOps) return report.rows;
    return report.rows.filter((r) => r.hasAnyActivity);
  }, [report.rows, showZeroOps]);

  const warningRemainingSec = useMemo(() => {
    if (!config.lastWarningAt) return 0;
    const diffSec = Math.floor((now.getTime() - new Date(config.lastWarningAt).getTime()) / 1000);
    if (diffSec < 0 || diffSec >= 120) return 0;
    return 120 - diffSec;
  }, [config.lastWarningAt, now]);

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

  const handleToggleAutoWarning = async () => {
    await onSaveConfig({
      ...config,
      autoTwoMinWarning: !config.autoTwoMinWarning,
    });
  };

  const handleSendWarning = async () => {
    if (sendingWarning) return;
    setSendingWarning(true);
    try {
      await onSendBulkTwoMinWarning(report.shift.key, report.shift.label);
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
          shiftKey: report.shift.key,
          shiftLabel: report.shift.label,
          baseResetAt: config.lastResetAt ?? report.shift.start.toISOString(),
        },
      ];
      await onSaveConfig({
        ...config,
        overtimeEntries: nextEntries,
      });
    } finally {
      setBusyOpId(null);
    }
  };

  const handleRemoveOvertimeMark = async (operatorId: string) => {
    setBusyOpId(operatorId);
    try {
      await onSaveConfig({
        ...config,
        overtimeEntries: config.overtimeEntries.filter((e) => e.operatorId !== operatorId),
      });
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

  const handleManualExport = async () => {
    if (exportingManual) return;
    const rowsToSend = report.rows.filter((r) => r.hasAnyActivity);
    if (rowsToSend.length === 0) return;
    setExportingManual(true);
    try {
      const sheetRows = formatShiftWorkloadSheetRows({
        rows: rowsToSend,
        shift: report.shift,
        recordType: 'Manuel Ara Kayıt',
        includeLiveMinutes: true,
        exportedAt: new Date(),
      });
      await onExportWorkloadRows({
        sheetName: config.sheetName,
        rows: sheetRows,
        headers: SHIFT_WORKLOAD_HEADERS,
        recordType: 'Manuel Ara Kayıt',
        resetAfterExport: false,
        shiftKey: report.shift.key,
      });
    } finally {
      setExportingManual(false);
    }
  };

  const handleShiftEndExportAndReset = async () => {
    if (exportingShiftEnd || report.activeUnhandledJobs.length > 0) return;
    setExportingShiftEnd(true);
    try {
      const rowsToSend = report.readyToExportRows;
      const sheetRows = formatShiftWorkloadSheetRows({
        rows: rowsToSend,
        shift: report.shift,
        recordType: 'Vardiya Sonu',
        includeLiveMinutes: false,
        exportedAt: new Date(),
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
      const sheetRows = formatShiftWorkloadSheetRows({
        rows: [row],
        shift: report.shift,
        recordType: 'Mesai',
        includeLiveMinutes: Boolean(row.activeJob),
        exportedAt: new Date(),
      });
      await onExportWorkloadRows({
        sheetName: config.sheetName,
        rows: sheetRows,
        headers: SHIFT_WORKLOAD_HEADERS,
        recordType: 'Mesai',
        resetAfterExport: false,
        shiftKey: row.overtimeEntry?.shiftKey ?? report.shift.key,
        overtimeOperatorIdToClear: row.operator.id,
      });
    } finally {
      setBusyOpId(null);
    }
  };

  const canCloseShift = report.activeUnhandledJobs.length === 0;

  return (
    <div className="space-y-4">
      {/* 1. 3-SHIFT LIVE HEADER & COUNTDOWN */}
      <section className="rounded-xl border border-[#22D3EE]/30 bg-[#14171A] p-4 space-y-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Timer className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
              <h3 className="text-sm font-bold text-white">
                3 Vardiyalı Operatör İş Yükü &amp; Vardiya Sonu Raporu
              </h3>
            </div>
            <p className="mt-0.5 text-xs text-zinc-400">
              Aktif vardiya hareketleri toplanır; manuel kayıt süreleri sıfırlamaz, yalnızca vardiya sonu kapanışı sıfırlar.
            </p>
          </div>
          <div className="rounded-lg border border-[#22D3EE]/35 bg-[#0D1014] px-3 py-1.5 text-right">
            <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
              Vardiya Bitimine Kalan
            </div>
            <div
              className={`font-mono text-base font-bold tabular-nums ${
                report.shift.minutesRemaining <= 5 ? 'text-amber-300' : 'text-[#22D3EE]'
              }`}
            >
              {formatCountdown(report.shift.secondsRemaining)}
            </div>
          </div>
        </div>

        {/* 3-Shift Schedule Strip */}
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'v1', title: '1. Vardiya', hours: '00:00 – 08:00' },
              { id: 'v2', title: '2. Vardiya', hours: '08:00 – 16:00' },
              { id: 'v3', title: '3. Vardiya', hours: '16:00 – 24:00' },
            ] as const
          ).map((s) => {
            const active = report.shift.id === s.id;
            return (
              <div
                key={s.id}
                className={`rounded-lg border px-2.5 py-2 text-center transition-colors ${
                  active
                    ? 'border-[#22D3EE]/60 bg-[#22D3EE]/12 text-white'
                    : 'border-white/8 bg-[#0D1014] text-zinc-500'
                }`}
              >
                <div className="text-xs font-bold">{s.title}</div>
                <div className="mt-0.5 font-mono text-[10px] tabular-nums">{s.hours}</div>
              </div>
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
              Mesaiye Kalan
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

      {/* 2. BULK 2-MINUTE SHIFT-END WARNING TO ALL OPERATORS */}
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
          <button
            type="button"
            onClick={() => void handleSendWarning()}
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
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-amber-400/20 pt-2.5 text-xs">
          <label className="flex cursor-pointer items-center gap-2 text-zinc-200">
            <input
              type="checkbox"
              checked={config.autoTwoMinWarning}
              onChange={() => void handleToggleAutoWarning()}
              className="h-4 w-4 rounded accent-[#22D3EE]"
            />
            <span>
              Vardiya bitimine 2 dk kala (07:58 · 15:58 · 23:58) Admin açıkken otomatik uyar
            </span>
          </label>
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
                Vardiya Sonunda Devredilmeyen Aktif İşler ({report.activeUnhandledJobs.length})
              </h3>
              <p className="mt-0.5 text-xs text-red-100/85">
                Aşağıdaki operatörler işini devretmedi veya açıkta kaldı. Mesaiye mi kaldı, vardiya devri mi yapılsın, arıza mı durdurulsun yoksa kapatılsın mı seçin.{' '}
                <strong className="text-white">Mesaiye Kaldı</strong> seçerseniz diğer tüm operatörlerin vardiya raporu hemen E-Tablo’ya atılabilir.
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

      {/* 4. OVERTIME OPERATORS PANEL */}
      {report.overtimeRows.length > 0 && (
        <section className="rounded-xl border border-amber-400/45 bg-[#14171A] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="h-4 w-4 text-amber-300" aria-hidden="true" />
              <h3 className="text-sm font-bold text-amber-200">
                Mesaiye Kalan Operatörler ({report.overtimeRows.length})
              </h3>
            </div>
            <span className="text-[11px] text-zinc-400">
              Vardiya sonunda sıfırlanmaz; işi bitince ayrı gönderilir
            </span>
          </div>

          <div className="space-y-2">
            {report.overtimeRows.map((row) => {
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
                      <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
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

      {/* 5. OPERATOR SHIFT SUMMARY TABLE & DUAL EXPORT CONTROLS */}
      <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-white">
              Bu Vardiya Hareket Gören Operatör Süreleri
            </h3>
            <p className="text-[11px] text-zinc-400">
              {config.lastResetAt
                ? `Son sıfırlama: ${formatTrDateTime(new Date(config.lastResetAt))}`
                : `Vardiya başlangıcından itibaren (${report.shift.label})`}
              {config.lastManualExportAt
                ? ` · Son manuel aktarım: ${formatTrDateTime(new Date(config.lastManualExportAt))}`
                : ''}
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
            Bu vardiya için henüz hareket gören operatör kaydı yok.
          </div>
        ) : (
          <div className="overflow-x-auto rounded-lg border border-white/8">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead className="bg-[#0D1014] text-[10px] uppercase tracking-wider text-zinc-400">
                <tr>
                  <th className="px-3 py-2.5">Operatör</th>
                  <th className="px-3 py-2.5 text-right">Süre (dk)</th>
                  <th className="px-3 py-2.5">Kapatılan İş</th>
                  <th className="px-3 py-2.5">Diğer Hareketler</th>
                  <th className="px-3 py-2.5">Durum</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/8 bg-[#14171A]">
                {visibleRows.map((r) => (
                  <tr key={r.operator.id} className="hover:bg-white/[0.02]">
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-white">
                        {formatShortOperatorName(r.operator.name)}
                      </div>
                      <div className="text-[10px] text-zinc-500">{r.operator.discipline}</div>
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
                    </td>
                    <td className="px-3 py-2.5">
                      {r.isMarkedOvertime ? (
                        <span className="inline-flex rounded bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                          Mesai (Bekler)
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* TWO DISTINCT EXPORT ACTIONS: MANUAL (NO RESET) vs SHIFT-END (EXPORT + RESET) */}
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
                Operatör çalışma süreleri sıfırlanmaz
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
                  {report.overtimeRows.length > 0
                    ? `Diğer ${report.readyToExportRows.length} operatörü atar & sıfırlar (Mesai hariç)`
                    : `${report.readyToExportRows.length} operatörü E-Tablo’ya atar & sıfırlar`}
                </span>
              </span>
            </button>
          ) : (
            <div className="flex flex-col justify-center gap-2 rounded-xl border border-emerald-400/60 bg-emerald-950/40 p-2.5">
              <div className="text-[11px] font-semibold text-emerald-100">
                <strong>{report.readyToExportRows.length} operatör</strong> raporu{' '}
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

        {!sheetsWebhookUrl && (
          <p className="text-[11px] text-amber-300">
            E-Tablo’ya göndermek için önce <strong>Mesaj &amp; Sheets</strong> sekmesinden Apps Script bağlantısını tanımlayın.
          </p>
        )}
      </section>
    </div>
  );
}
