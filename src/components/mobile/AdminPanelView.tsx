import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BellRing,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Coffee,
  Copy,
  Download,
  FileSpreadsheet,
  Gauge,
  KeyRound,
  LockOpen,
  MessageSquare,
  QrCode,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from 'react';
import { AdminQuotaPanel } from './AdminQuotaPanel';
import { AdminShiftWorkloadPanel } from './AdminShiftWorkloadPanel';
import { OperatorBreakdownModal } from './OperatorBreakdownModal';
import type { ActiveOperatorJobInfo } from '../../lib/shiftWorkload';
import { subscribeClientQuotaStats } from '../../lib/quotaTracker';
import {
  buildOperatorBreakSummaryMap,
  buildOperatorDailyBreakdown,
} from '../../lib/operatorBreakdown';
import {
  APPS_SCRIPT_BRIDGE_CODE,
  ARCHIVE_SHEET_NAME,
  exportArchivedRowsToCsv,
  formatTrDateAndTime,
  formatTrDuration,
  formatTrTime,
  getClientBridgeSecret,
  REFERENCE_SHEET_NAME,
  setClientBridgeSecret,
  testSheetsWebhook,
} from '../../lib/googleSheets';
import { getJobTypeCardTheme } from '../../lib/jobTypeColors';
import {
  extractPendingPerformanceLogsFromFaults,
  formatQrBypassRemaining,
  formatShortOperatorName,
  getJobTypeSortRank,
  isOperatorQrBypassActive,
  mergeMachineQrMappings,
  normalizeOperatorName,
  resolveHelperJoinedAt,
  sameOperatorName,
  type DailyCleanupResult,
  type DailyCleanupStatus,
} from '../../lib/maintenanceService';
import type {
  ArchivedFaultRecord,
  Discipline,
  FaultRecord,
  LogDurationSettings,
  MachineQrMapping,
  MaintenanceOperator,
  OperatorRole,
  PerformanceLogRecord,
  PushNotificationSettings,
  QrBypassPreset,
  ReferenceLists,
  ShiftWorkloadConfig,
  TeamMessage,
} from '../../types/app';
import { JobTypeIcon } from './JobTypeIcon';
import { QrScannerModal } from './QrScannerModal';

interface AdminPanelViewProps {
  currentAdmin: MaintenanceOperator;
  faults: FaultRecord[];
  operators: MaintenanceOperator[];
  messages: TeamMessage[];
  performanceLogs: PerformanceLogRecord[];
  archivedFaults: ArchivedFaultRecord[];
  referenceLists: ReferenceLists;
  spreadsheetId: string;
  sheetsWebhookUrl: string;
  logSettings: LogDurationSettings;
  machineQrMappings: MachineQrMapping[];
  onAssignFault: (faultId: string, operatorName: string | null) => Promise<void>;
  onDeleteFault: (fault: FaultRecord) => Promise<void>;
  onCreateOperator: (input: {
    name: string;
    pin: string;
    discipline: Discipline;
    role: OperatorRole;
    photoUrl?: string;
  }) => Promise<void>;
  onDeleteOperator: (opId: string) => Promise<void>;
  onForceUnlockOperator: (opId: string) => Promise<void>;
  onSetOperatorDiscipline: (op: MaintenanceOperator, discipline: Discipline) => Promise<void>;
  onSetOperatorQrBypass: (op: MaintenanceOperator, preset: QrBypassPreset) => Promise<void>;
  onSetAllOperatorsQrBypass: (preset: QrBypassPreset) => Promise<void>;
  onSaveLogDurationSettings: (settings: LogDurationSettings) => Promise<void>;
  onSaveMachineQrMapping: (input: {
    machine: string;
    costCenter?: string;
    qrCode: string;
  }) => Promise<void>;
  onDeleteMachineQrMapping: (id: string) => Promise<void>;
  onBulkImportMachineQr: (rawText: string) => Promise<number>;
  onRefreshEtiketQrs?: () => Promise<void>;
  onDeleteMessage: (msgId: string) => Promise<void>;
  onDeleteAllMessages: () => Promise<void>;
  onSyncVeriSheet: () => Promise<void>;
  onSaveSheetsWebhookUrl: (url: string) => Promise<void>;
  onPushPendingArchives: () => Promise<void>;
  onApproveMachineChange: (
    fault: FaultRecord,
    newMachine: string,
    newCostCenter: string,
  ) => Promise<void>;
  onRejectMachineChange: (faultId: string) => Promise<void>;
  onOpenMachineChangeModal: (fault: FaultRecord) => void;
  dailyCleanupStatus: DailyCleanupStatus;
  onRunDailyCleanupNow: () => Promise<DailyCleanupResult>;
  pushSettings: PushNotificationSettings;
  pushPermission: 'granted' | 'denied' | 'default' | 'unsupported';
  pushMode: 'fcm' | 'local-only' | 'none';
  onSavePushSettings: (settings: PushNotificationSettings) => Promise<void>;
  onEnablePushOnThisDevice: () => Promise<void>;
  onSendTestPush: () => Promise<{
    ok: boolean;
    sent?: number;
    failed?: number;
    tokensCount?: number;
    error?: string;
  }>;
  shiftWorkloadConfig: ShiftWorkloadConfig;
  onSaveShiftWorkloadConfig: (next: ShiftWorkloadConfig) => Promise<void>;
  onSendShiftEndBulkWarning: (shiftKey: string, shiftLabel: string) => Promise<void>;
  onResolveShiftOperatorJob: (
    job: ActiveOperatorJobInfo,
    action: 'shift' | 'urgent' | 'part',
  ) => Promise<void>;
  onOpenCloseFaultFromAdmin: (fault: FaultRecord) => void;
  onExportShiftWorkloadRows: (input: {
    sheetName: string;
    rows: string[][];
    headers: readonly string[];
    recordType: 'Vardiya Sonu' | 'Manuel Ara Kayıt' | 'Admin Doğrulama' | 'Mesai';
    resetAfterExport: boolean;
    shiftKey: string;
    overtimeOperatorIdToClear?: string;
  }) => Promise<boolean>;
}

const QR_BYPASS_PRESETS: { id: QrBypassPreset; label: string }[] = [
  { id: 'required', label: 'QR Zorunlu' },
  { id: '1h', label: '1 Saat' },
  { id: '4h', label: '4 Saat' },
  { id: '8h', label: '8 Saat' },
  { id: '24h', label: '1 Gün' },
  { id: 'always', label: 'Süresiz' },
];

type AdminSubTab = 'assign' | 'workload' | 'operators' | 'qr' | 'performance' | 'messages' | 'quota';

interface OperatorWorkload {
  operator: MaintenanceOperator;
  key: string;
  activeFaults: { fault: FaultRecord; role: 'Ana' | 'Yrd' }[];
  queuedFaults: FaultRecord[];
  totalOpenCount: number;
  todayMinutes: number;
  status: 'busy' | 'assigned' | 'idle';
}

function isSameLocalDay(date: Date | null | undefined, ref: Date): boolean {
  if (!date) return false;
  return (
    date.getFullYear() === ref.getFullYear() &&
    date.getMonth() === ref.getMonth() &&
    date.getDate() === ref.getDate()
  );
}

type ShiftBucketKey = 'v1' | 'v2' | 'v3';
type PerfDayFilter = 'today' | 'yesterday' | 'all';

const SHIFT_BUCKETS: {
  key: ShiftBucketKey;
  shortLabel: string;
  label: string;
  hours: string;
  accentText: string;
  activeBorder: string;
}[] = [
  {
    key: 'v1',
    shortLabel: '1. Vardiya',
    label: '1. Vardiya (Gece)',
    hours: '00:00 – 08:00',
    accentText: 'text-indigo-300',
    activeBorder: 'border-indigo-400/60 bg-indigo-500/15',
  },
  {
    key: 'v2',
    shortLabel: '2. Vardiya',
    label: '2. Vardiya (Gündüz)',
    hours: '08:00 – 16:00',
    accentText: 'text-[#22D3EE]',
    activeBorder: 'border-[#22D3EE]/60 bg-[#22D3EE]/12',
  },
  {
    key: 'v3',
    shortLabel: '3. Vardiya',
    label: '3. Vardiya (Akşam)',
    hours: '16:00 – 00:00',
    accentText: 'text-amber-300',
    activeBorder: 'border-amber-400/60 bg-amber-500/15',
  },
];

function resolveShiftFromDate(date: Date): ShiftBucketKey {
  const h = date.getHours();
  if (h < 8) return 'v1';
  if (h < 16) return 'v2';
  return 'v3';
}

function resolvePerformanceLogShift(log: PerformanceLogRecord): ShiftBucketKey {
  if (log.createdAt && !Number.isNaN(log.createdAt.getTime())) {
    const midMs = log.createdAt.getTime() - (Math.max(0, log.minutes) * 60_000) / 2;
    return resolveShiftFromDate(new Date(midMs));
  }
  const raw = (log.shift || '').toUpperCase();
  if (raw.includes('2.VARD') || raw.includes('08:00')) return 'v2';
  if (raw.includes('3.VARD') || raw.includes('16:00')) return 'v3';
  return 'v1';
}

function getShiftShortLabel(key: ShiftBucketKey): string {
  if (key === 'v1') return '1. Vrd (00-08)';
  if (key === 'v2') return '2. Vrd (08-16)';
  return '3. Vrd (16-00)';
}

function shortDisciplineLabel(discipline: Discipline): string {
  if (discipline === 'Mekanik') return 'Mek';
  if (discipline === 'Elektrik') return 'Elk';
  if (discipline === 'Admin') return 'Adm';
  return 'Tek';
}

function formatOperatorSelectOption(op: MaintenanceOperator, load?: OperatorWorkload): string {
  const base = `${formatShortOperatorName(op.name)} (${shortDisciplineLabel(op.discipline)})`;
  if (!load) return base;
  const minsSuffix = load.todayMinutes > 0 ? ` · ${formatTrDuration(load.todayMinutes)}` : '';
  if (load.totalOpenCount === 0) {
    return `${base} — Boşta${minsSuffix}`;
  }
  const activeCount = load.activeFaults.length;
  const queuedCount = load.queuedFaults.length;
  if (activeCount > 0 && queuedCount > 0) {
    return `${base} — ${load.totalOpenCount} iş (${activeCount} aktif, ${queuedCount} atanan)`;
  }
  if (activeCount > 0) {
    return `${base} — ${activeCount} aktif${minsSuffix}`;
  }
  return `${base} — ${queuedCount} atanan${minsSuffix}`;
}

function normalizeTrSearchChar(ch: string): string {
  switch (ch) {
    case 'İ':
    case 'I':
    case 'ı':
    case 'i':
      return 'i';
    case 'Ş':
    case 'ş':
      return 's';
    case 'Ğ':
    case 'ğ':
      return 'g';
    case 'Ü':
    case 'ü':
      return 'u';
    case 'Ö':
    case 'ö':
      return 'o';
    case 'Ç':
    case 'ç':
      return 'c';
    default:
      return ch.toLowerCase();
  }
}

function normalizeTrSearchText(value: string): string {
  let out = '';
  for (let i = 0; i < value.length; i += 1) {
    if (value.charCodeAt(i) === 0x0307) continue; // skip combining dot above
    out += normalizeTrSearchChar(value[i]);
  }
  return out;
}

function renderHighlightedMatch(text: string, rawQuery: string): ReactNode {
  const tokens = rawQuery
    .trim()
    .split(/\s+/)
    .map((t) => normalizeTrSearchText(t))
    .filter(Boolean);
  if (tokens.length === 0 || !text) return text;

  // Build normalized string while tracking original character indices
  const normChars: string[] = [];
  const origIndices: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 0x0307) continue;
    normChars.push(normalizeTrSearchChar(text[i]));
    origIndices.push(i);
  }
  const normStr = normChars.join('');
  const marked = new Array<boolean>(text.length).fill(false);

  for (const token of tokens) {
    let from = 0;
    while (from <= normStr.length - token.length) {
      const idx = normStr.indexOf(token, from);
      if (idx === -1) break;
      for (let k = idx; k < idx + token.length; k += 1) {
        const origIdx = origIndices[k];
        marked[origIdx] = true;
        if (origIdx + 1 < text.length && text.charCodeAt(origIdx + 1) === 0x0307) {
          marked[origIdx + 1] = true;
        }
      }
      from = idx + 1;
    }
  }

  const parts: ReactNode[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const isHit = marked[cursor];
    let end = cursor + 1;
    while (end < text.length && marked[end] === isHit) {
      end += 1;
    }
    const segment = text.slice(cursor, end);
    if (isHit) {
      parts.push(
        <mark
          key={cursor}
          className="rounded-[2px] bg-yellow-400/25 px-[1px] font-bold text-yellow-300"
        >
          {segment}
        </mark>,
      );
    } else {
      parts.push(<span key={cursor}>{segment}</span>);
    }
    cursor = end;
  }
  return parts;
}

export function AdminPanelView({
  currentAdmin,
  faults,
  operators,
  messages,
  performanceLogs,
  archivedFaults,
  referenceLists,
  spreadsheetId,
  sheetsWebhookUrl,
  logSettings,
  machineQrMappings,
  onAssignFault,
  onDeleteFault,
  onCreateOperator,
  onDeleteOperator,
  onForceUnlockOperator,
  onSetOperatorDiscipline,
  onSetOperatorQrBypass,
  onSetAllOperatorsQrBypass,
  onSaveLogDurationSettings,
  onSaveMachineQrMapping,
  onDeleteMachineQrMapping,
  onBulkImportMachineQr,
  onRefreshEtiketQrs,
  onDeleteMessage,
  onDeleteAllMessages,
  onSyncVeriSheet,
  onSaveSheetsWebhookUrl,
  onPushPendingArchives,
  onApproveMachineChange,
  onRejectMachineChange,
  onOpenMachineChangeModal,
  dailyCleanupStatus,
  onRunDailyCleanupNow,
  pushSettings,
  pushPermission,
  pushMode,
  onSavePushSettings,
  onEnablePushOnThisDevice,
  onSendTestPush,
  shiftWorkloadConfig,
  onSaveShiftWorkloadConfig,
  onSendShiftEndBulkWarning,
  onResolveShiftOperatorJob,
  onOpenCloseFaultFromAdmin,
  onExportShiftWorkloadRows,
}: AdminPanelViewProps) {
  const [subTab, setSubTab] = useState<AdminSubTab>('assign');
  const [openAssignGroup, setOpenAssignGroup] = useState<string | null>(null);
  const [workloadPanelOpen, setWorkloadPanelOpen] = useState(true);
  const [workloadDisciplineFilter, setWorkloadDisciplineFilter] = useState<'ALL' | Discipline>('ALL');
  const [selectedWorkloadOpKey, setSelectedWorkloadOpKey] = useState<string | null>(null);
  const [machineReqBusyId, setMachineReqBusyId] = useState<string | null>(null);
  const [pendingDeleteFault, setPendingDeleteFault] = useState<FaultRecord | null>(null);
  const [deletingFault, setDeletingFault] = useState(false);
  const [runningCleanup, setRunningCleanup] = useState(false);
  const [lastCleanupResult, setLastCleanupResult] = useState<DailyCleanupResult | null>(null);
  const [confirmClearAllMessages, setConfirmClearAllMessages] = useState(false);
  const [clearingAllMessages, setClearingAllMessages] = useState(false);
  const [hasQuotaAlert, setHasQuotaAlert] = useState(false);
  const [perfDayFilter, setPerfDayFilter] = useState<PerfDayFilter>('today');
  const [perfShiftFilter, setPerfShiftFilter] = useState<'all' | ShiftBucketKey>('all');
  const [selectedBreakdownOp, setSelectedBreakdownOp] = useState<{
    key: string;
    name: string;
  } | null>(null);

  useEffect(() => {
    return subscribeClientQuotaStats((stats) => {
      setHasQuotaAlert(Boolean(stats.lastQuotaErrorAt));
    });
  }, []);

  const pendingMachineRequests = useMemo(
    () => faults.filter((f) => Boolean(f.machineChangeRequest)),
    [faults],
  );

  // Machine QR Management
  const [qrMachineInput, setQrMachineInput] = useState('');
  const [qrCostCenterInput, setQrCostCenterInput] = useState('');
  const [qrCodeInput, setQrCodeInput] = useState('');
  const [qrSaving, setQrSaving] = useState(false);
  const [bulkQrText, setBulkQrText] = useState('');
  const [bulkImporting, setBulkImporting] = useState(false);
  const [pairScanTarget, setPairScanTarget] = useState<{
    machine: string;
    costCenter: string;
  } | null>(null);

  const [qrSearchQuery, setQrSearchQuery] = useState('');
  const [refreshingEtiket, setRefreshingEtiket] = useState(false);

  const mergedQrMappings = useMemo(
    () => mergeMachineQrMappings(machineQrMappings),
    [machineQrMappings],
  );

  const filteredQrMappings = useMemo(() => {
    const tokens = qrSearchQuery
      .trim()
      .split(/\s+/)
      .map((t) => normalizeTrSearchText(t))
      .filter(Boolean);
    if (tokens.length === 0) return mergedQrMappings;
    return mergedQrMappings.filter((item) => {
      const haystack = normalizeTrSearchText(
        `${item.machine} ${item.costCenter || ''} ${item.qrToken || ''}`,
      );
      return tokens.every((tok) => haystack.includes(tok));
    });
  }, [mergedQrMappings, qrSearchQuery]);

  const knownMachines = useMemo(() => {
    const map = new Map<string, { machine: string; costCenter: string }>();
    const add = (machine?: string, costCenter?: string) => {
      const cleanM = (machine || '').trim();
      const cleanC = (costCenter || '').trim();
      if (!cleanM) return;
      const key = cleanM.toLocaleUpperCase('tr-TR');
      const existing = map.get(key);
      if (!existing || (!existing.costCenter && cleanC)) {
        map.set(key, { machine: cleanM, costCenter: cleanC });
      }
    };
    for (const q of mergedQrMappings) add(q.machine, q.costCenter);
    for (const m of referenceLists.machines) add(m.machine, m.costCenter);
    for (const f of faults) add(f.machine, f.costCenter);
    for (const a of archivedFaults) add(a.machine, a.costCenter);
    return Array.from(map.values()).sort((a, b) => a.machine.localeCompare(b.machine, 'tr'));
  }, [mergedQrMappings, referenceLists.machines, faults, archivedFaults]);

  // New Operator Form
  const [opName, setOpName] = useState('');
  const [opPin, setOpPin] = useState('');
  const [opDiscipline, setOpDiscipline] = useState<Discipline>('Teknisyen');
  const [opRole, setOpRole] = useState<OperatorRole>('operator');
  const [opPhotoUrl, setOpPhotoUrl] = useState('');
  const [opBusy, setOpBusy] = useState(false);
  const [qrBusyId, setQrBusyId] = useState<string | null>(null);
  const [disciplineBusyId, setDisciplineBusyId] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [helperMinInput, setHelperMinInput] = useState(String(logSettings.helperMinLogMinutes));
  const [primaryMinInput, setPrimaryMinInput] = useState(String(logSettings.primaryMinLogMinutes));
  const [savingLogSettings, setSavingLogSettings] = useState(false);

  useEffect(() => {
    setHelperMinInput(String(logSettings.helperMinLogMinutes));
    setPrimaryMinInput(String(logSettings.primaryMinLogMinutes));
  }, [logSettings.helperMinLogMinutes, logSettings.primaryMinLogMinutes]);

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const [syncingSheets, setSyncingSheets] = useState(false);
  const [webhookInput, setWebhookInput] = useState(sheetsWebhookUrl);
  const [savingWebhook, setSavingWebhook] = useState(false);
  const [testingWebhook, setTestingWebhook] = useState(false);
  const [webhookFeedback, setWebhookFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [bridgeSecurityStatus, setBridgeSecurityStatus] = useState<{
    configured: boolean;
    warning: string | null;
  } | null>(null);
  const [bridgeSecretInput, setBridgeSecretInput] = useState(() => getClientBridgeSecret());
  const [bridgeSecretFeedback, setBridgeSecretFeedback] = useState<string | null>(null);
  const [pushingArchives, setPushingArchives] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [vapidInput, setVapidInput] = useState(pushSettings.vapidKey);
  const [pushEnabledInput, setPushEnabledInput] = useState(pushSettings.enabled);
  const [savingPush, setSavingPush] = useState(false);
  const [testingPush, setTestingPush] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  useEffect(() => {
    setWebhookInput(sheetsWebhookUrl);
  }, [sheetsWebhookUrl]);

  useEffect(() => {
    if (subTab !== 'messages' || !sheetsWebhookUrl.trim()) return;
    let cancelled = false;
    void testSheetsWebhook(sheetsWebhookUrl).then((res) => {
      if (cancelled || !res.ok) return;
      setBridgeSecurityStatus({
        configured: Boolean(res.bridgeSecretConfigured),
        warning: res.securityWarning ?? null,
      });
    });
    return () => {
      cancelled = true;
    };
  }, [subTab, sheetsWebhookUrl]);

  useEffect(() => {
    setVapidInput(pushSettings.vapidKey);
    setPushEnabledInput(pushSettings.enabled);
  }, [pushSettings.vapidKey, pushSettings.enabled]);

  const pendingArchiveCount = archivedFaults.filter((a) => !a.sheetSynced).length;

  const combinedPerformanceLogs = useMemo(() => {
    const workOnlySaved = performanceLogs.filter((log) => log.role !== 'Mola');
    const pendingFromOpenFaults = extractPendingPerformanceLogsFromFaults(faults);
    if (pendingFromOpenFaults.length === 0) return workOnlySaved;
    return [...workOnlySaved, ...pendingFromOpenFaults].sort(
      (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
    );
  }, [performanceLogs, faults]);

  const operatorBreakSummaryMap = useMemo(
    () =>
      buildOperatorBreakSummaryMap({
        faults,
        performanceLogs,
        dayFilter: perfDayFilter,
        shiftFilter: perfShiftFilter,
      }),
    [faults, performanceLogs, perfDayFilter, perfShiftFilter],
  );

  const selectedOperatorBreakdown = useMemo(() => {
    if (!selectedBreakdownOp) return null;
    return buildOperatorDailyBreakdown({
      operatorName: selectedBreakdownOp.name,
      faults,
      performanceLogs,
      archivedFaults,
      dayFilter: perfDayFilter,
      shiftFilter: perfShiftFilter,
      helperMinLogMinutes: logSettings.helperMinLogMinutes,
      primaryMinLogMinutes: logSettings.primaryMinLogMinutes,
    });
  }, [
    selectedBreakdownOp,
    faults,
    performanceLogs,
    archivedFaults,
    perfDayFilter,
    perfShiftFilter,
    logSettings.helperMinLogMinutes,
    logSettings.primaryMinLogMinutes,
  ]);

  const selectedBreakdownDiscipline = useMemo(() => {
    if (!selectedBreakdownOp) return undefined;
    return operators.find((o) => sameOperatorName(o.name, selectedBreakdownOp.name))?.discipline;
  }, [selectedBreakdownOp, operators]);

  const filteredPerformanceLogs = useMemo(() => {
    return combinedPerformanceLogs.filter((log) => {
      if (log.role === 'Yardımcı') {
        return log.minutes >= logSettings.helperMinLogMinutes;
      }
      return log.minutes >= logSettings.primaryMinLogMinutes;
    });
  }, [combinedPerformanceLogs, logSettings.helperMinLogMinutes, logSettings.primaryMinLogMinutes]);

  const excludedLogCount = combinedPerformanceLogs.length - filteredPerformanceLogs.length;

  const dayFilteredPerformanceLogs = useMemo(() => {
    if (perfDayFilter === 'all') return filteredPerformanceLogs;
    const now = new Date();
    const targetDay = new Date(now);
    if (perfDayFilter === 'yesterday') {
      targetDay.setDate(targetDay.getDate() - 1);
    }
    return filteredPerformanceLogs.filter((log) => isSameLocalDay(log.createdAt, targetDay));
  }, [filteredPerformanceLogs, perfDayFilter]);

  const liveActiveShiftMinutes = useMemo(() => {
    const map = new Map<string, { name: string; minutes: number; shift: ShiftBucketKey }>();
    if (perfDayFilter !== 'today') return map;
    const now = new Date();
    const nowMs = now.getTime();
    const currentShift = resolveShiftFromDate(now);

    const addLive = (opName: string | null | undefined, since: Date | null | undefined) => {
      if (!opName || !since || Number.isNaN(since.getTime())) return;
      const mins = Math.max(0, Math.round((nowMs - since.getTime()) / 60_000));
      if (mins <= 0) return;
      const key = normalizeOperatorName(opName);
      const prev = map.get(key);
      if (prev) {
        prev.minutes += mins;
      } else {
        map.set(key, { name: opName, minutes: mins, shift: currentShift });
      }
    };

    for (const f of faults) {
      if (f.status !== 'Müdahalede' || f.breakPausedAt) continue;
      const primarySince = f.activeStartedAt ?? f.startedAt;
      addLive(f.assignedTo, primarySince);
      for (const helper of f.helpers) {
        const joinedAt = resolveHelperJoinedAt(f.helperJoinedAt, helper) ?? primarySince;
        addLive(helper, joinedAt);
      }
    }
    return map;
  }, [faults, perfDayFilter]);

  const operatorSummary = useMemo(() => {
    type SummaryRow = {
      key: string;
      name: string;
      totalMinutes: number;
      primaryMinutes: number;
      helperMinutes: number;
      count: number;
      shifts: Record<ShiftBucketKey, number>;
      shiftPrimary: Record<ShiftBucketKey, number>;
      shiftHelper: Record<ShiftBucketKey, number>;
      shiftCount: Record<ShiftBucketKey, number>;
      liveMinutes: number;
      liveShift: ShiftBucketKey | null;
    };

    const map = new Map<string, SummaryRow>();
    const ensureRow = (opName: string): SummaryRow => {
      const key = normalizeOperatorName(opName) || opName;
      let existing = map.get(key);
      if (!existing) {
        existing = {
          key,
          name: opName,
          totalMinutes: 0,
          primaryMinutes: 0,
          helperMinutes: 0,
          count: 0,
          shifts: { v1: 0, v2: 0, v3: 0 },
          shiftPrimary: { v1: 0, v2: 0, v3: 0 },
          shiftHelper: { v1: 0, v2: 0, v3: 0 },
          shiftCount: { v1: 0, v2: 0, v3: 0 },
          liveMinutes: 0,
          liveShift: null,
        };
        map.set(key, existing);
      }
      return existing;
    };

    for (const log of dayFilteredPerformanceLogs) {
      const shiftKey = resolvePerformanceLogShift(log);
      const existing = ensureRow(log.operator);
      existing.totalMinutes += log.minutes;
      existing.shifts[shiftKey] += log.minutes;
      existing.shiftCount[shiftKey] += 1;
      if (log.role === 'Yardımcı') {
        existing.helperMinutes += log.minutes;
        existing.shiftHelper[shiftKey] += log.minutes;
      } else {
        existing.primaryMinutes += log.minutes;
        existing.shiftPrimary[shiftKey] += log.minutes;
      }
      existing.count += 1;
    }

    liveActiveShiftMinutes.forEach((live) => {
      const existing = ensureRow(live.name);
      existing.liveMinutes += live.minutes;
      existing.liveShift = live.shift;
    });

    const rows = Array.from(map.values());
    if (perfShiftFilter === 'all') {
      return rows.sort(
        (a, b) => b.totalMinutes + b.liveMinutes - (a.totalMinutes + a.liveMinutes),
      );
    }

    return rows
      .filter(
        (r) =>
          r.shifts[perfShiftFilter] > 0 ||
          (r.liveShift === perfShiftFilter && r.liveMinutes > 0),
      )
      .sort((a, b) => {
        const aTotal =
          a.shifts[perfShiftFilter] + (a.liveShift === perfShiftFilter ? a.liveMinutes : 0);
        const bTotal =
          b.shifts[perfShiftFilter] + (b.liveShift === perfShiftFilter ? b.liveMinutes : 0);
        return bTotal - aTotal;
      });
  }, [dayFilteredPerformanceLogs, liveActiveShiftMinutes, perfShiftFilter]);

  const shiftTotalsSummary = useMemo(() => {
    const totals: Record<ShiftBucketKey, { minutes: number; operators: Set<string>; sessions: number }> = {
      v1: { minutes: 0, operators: new Set(), sessions: 0 },
      v2: { minutes: 0, operators: new Set(), sessions: 0 },
      v3: { minutes: 0, operators: new Set(), sessions: 0 },
    };
    for (const log of dayFilteredPerformanceLogs) {
      const shiftKey = resolvePerformanceLogShift(log);
      totals[shiftKey].minutes += log.minutes;
      totals[shiftKey].operators.add(normalizeOperatorName(log.operator) || log.operator);
      totals[shiftKey].sessions += 1;
    }
    return {
      v1: {
        minutes: totals.v1.minutes,
        opCount: totals.v1.operators.size,
        sessions: totals.v1.sessions,
      },
      v2: {
        minutes: totals.v2.minutes,
        opCount: totals.v2.operators.size,
        sessions: totals.v2.sessions,
      },
      v3: {
        minutes: totals.v3.minutes,
        opCount: totals.v3.operators.size,
        sessions: totals.v3.sessions,
      },
      grandTotal: totals.v1.minutes + totals.v2.minutes + totals.v3.minutes,
    };
  }, [dayFilteredPerformanceLogs]);

  const displayedRecentLogs = useMemo(() => {
    if (perfShiftFilter === 'all') return dayFilteredPerformanceLogs;
    return dayFilteredPerformanceLogs.filter(
      (log) => resolvePerformanceLogShift(log) === perfShiftFilter,
    );
  }, [dayFilteredPerformanceLogs, perfShiftFilter]);

  const handleSaveLogConfig = async (next: LogDurationSettings) => {
    setSavingLogSettings(true);
    try {
      await onSaveLogDurationSettings(next);
    } finally {
      setSavingLogSettings(false);
    }
  };

  const handleCreateOp = async (e: FormEvent) => {
    e.preventDefault();
    if (opName.trim().length < 2 || opPin.trim().length < 4) return;
    setOpBusy(true);
    try {
      await onCreateOperator({
        name: opName.trim(),
        pin: opPin.trim(),
        discipline: opDiscipline,
        role: opRole,
        photoUrl: opPhotoUrl.trim() || undefined,
      });
      setOpName('');
      setOpPin('');
      setOpPhotoUrl('');
    } finally {
      setOpBusy(false);
    }
  };

  const handleSync = async () => {
    setSyncingSheets(true);
    try {
      await onSyncVeriSheet();
    } finally {
      setSyncingSheets(false);
    }
  };

  const assignableOperators = useMemo(() => {
    const map = new Map<string, MaintenanceOperator>();
    for (const op of operators) {
      const key = normalizeOperatorName(op.name);
      if (!key) continue;
      const existing = map.get(key);
      // Prefer canonical veri-synced operator docs (id starts with "op-")
      if (!existing || (op.id.startsWith('op-') && !existing.id.startsWith('op-'))) {
        map.set(key, op);
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  }, [operators]);

  const operatorWorkloads = useMemo(() => {
    const today = new Date(nowMs);
    const todayMinutesByOp = new Map<string, number>();

    for (const log of filteredPerformanceLogs) {
      if (!isSameLocalDay(log.createdAt, today)) continue;
      const key = normalizeOperatorName(log.operator);
      if (!key) continue;
      todayMinutesByOp.set(key, (todayMinutesByOp.get(key) ?? 0) + (log.minutes || 0));
    }

    const list: OperatorWorkload[] = assignableOperators.map((op) => {
      const key = normalizeOperatorName(op.name);
      const activeFaults: { fault: FaultRecord; role: 'Ana' | 'Yrd' }[] = [];
      const activeIds = new Set<string>();
      const queuedFaults: FaultRecord[] = [];

      for (const f of faults) {
        if (f.status === 'Müdahalede' || f.status === 'Duraklatıldı') {
          if (sameOperatorName(f.assignedTo, op.name)) {
            activeFaults.push({ fault: f, role: 'Ana' });
            activeIds.add(f.id);
            continue;
          }
          if (f.helpers.some((h) => sameOperatorName(h, op.name))) {
            activeFaults.push({ fault: f, role: 'Yrd' });
            activeIds.add(f.id);
            continue;
          }
        }
        if (sameOperatorName(f.preAssignedTo, op.name) && !activeIds.has(f.id)) {
          queuedFaults.push(f);
        }
      }

      const totalOpenCount = activeFaults.length + queuedFaults.length;
      const status: OperatorWorkload['status'] =
        activeFaults.length > 0 ? 'busy' : queuedFaults.length > 0 ? 'assigned' : 'idle';

      return {
        operator: op,
        key,
        activeFaults,
        queuedFaults,
        totalOpenCount,
        todayMinutes: todayMinutesByOp.get(key) ?? 0,
        status,
      };
    });

    return list;
  }, [assignableOperators, faults, filteredPerformanceLogs, nowMs]);

  const workloadByName = useMemo(() => {
    const map = new Map<string, OperatorWorkload>();
    for (const item of operatorWorkloads) {
      map.set(item.key, item);
    }
    return map;
  }, [operatorWorkloads]);

  // Options for assignment dropdowns: least busy (Boşta) operators first
  const operatorsSortedForAssign = useMemo(() => {
    return [...assignableOperators].sort((a, b) => {
      const loadA = workloadByName.get(normalizeOperatorName(a.name));
      const loadB = workloadByName.get(normalizeOperatorName(b.name));
      const openDiff = (loadA?.totalOpenCount ?? 0) - (loadB?.totalOpenCount ?? 0);
      if (openDiff !== 0) return openDiff;
      const activeDiff = (loadA?.activeFaults.length ?? 0) - (loadB?.activeFaults.length ?? 0);
      if (activeDiff !== 0) return activeDiff;
      const minDiff = (loadA?.todayMinutes ?? 0) - (loadB?.todayMinutes ?? 0);
      if (minDiff !== 0) return minDiff;
      return a.name.localeCompare(b.name, 'tr');
    });
  }, [assignableOperators, workloadByName]);

  // Panel list: show all field operators + any admin who currently has assigned/active load or logged work today
  const teamWorkloadList = useMemo(() => {
    return operatorWorkloads
      .filter(
        (w) =>
          w.operator.role !== 'admin' ||
          w.totalOpenCount > 0 ||
          w.todayMinutes > 0,
      )
      .sort((a, b) => {
        if (b.totalOpenCount !== a.totalOpenCount) return b.totalOpenCount - a.totalOpenCount;
        if (b.activeFaults.length !== a.activeFaults.length) {
          return b.activeFaults.length - a.activeFaults.length;
        }
        if (b.todayMinutes !== a.todayMinutes) return b.todayMinutes - a.todayMinutes;
        return a.operator.name.localeCompare(b.operator.name, 'tr');
      });
  }, [operatorWorkloads]);

  const availableWorkloadDisciplines = useMemo(() => {
    const set = new Set<Discipline>();
    for (const w of teamWorkloadList) {
      set.add(w.operator.discipline);
    }
    return Array.from(set);
  }, [teamWorkloadList]);

  const filteredTeamWorkloads = useMemo(() => {
    if (workloadDisciplineFilter === 'ALL') return teamWorkloadList;
    return teamWorkloadList.filter((w) => w.operator.discipline === workloadDisciplineFilter);
  }, [teamWorkloadList, workloadDisciplineFilter]);

  const workloadStats = useMemo(() => {
    let idleCount = 0;
    let busyCount = 0;
    let assignedOnlyCount = 0;
    let maxOpenLoad = 3;
    for (const w of teamWorkloadList) {
      if (w.status === 'busy') busyCount += 1;
      else if (w.status === 'assigned') assignedOnlyCount += 1;
      else idleCount += 1;
      if (w.totalOpenCount > maxOpenLoad) maxOpenLoad = w.totalOpenCount;
    }
    const unassignedFaultCount = faults.filter(
      (f) => f.status !== 'Müdahalede' && f.status !== 'Duraklatıldı' && !f.preAssignedTo,
    ).length;
    return { idleCount, busyCount, assignedOnlyCount, maxOpenLoad, unassignedFaultCount };
  }, [teamWorkloadList, faults]);

  const selectedWorkloadOperator = useMemo(() => {
    if (!selectedWorkloadOpKey) return null;
    return teamWorkloadList.find((w) => w.key === selectedWorkloadOpKey) ?? null;
  }, [selectedWorkloadOpKey, teamWorkloadList]);

  const groupedAssignFaults = useMemo(() => {
    const map = new Map<string, FaultRecord[]>();
    for (const fault of faults) {
      const key = (fault.jobType || 'DİĞER ARIZA').trim().toLocaleUpperCase('tr-TR');
      const arr = map.get(key) ?? [];
      arr.push(fault);
      map.set(key, arr);
    }

    return Array.from(map.entries())
      .map(([jobTypeKey, list]) => {
        // Unassigned open faults first, already-assigned & in-intervention faults below
        const sortedList = [...list].sort((a, b) => {
          const aAssigned =
            a.status === 'Müdahalede' || a.status === 'Duraklatıldı' || Boolean(a.preAssignedTo)
              ? 1
              : 0;
          const bAssigned =
            b.status === 'Müdahalede' || b.status === 'Duraklatıldı' || Boolean(b.preAssignedTo)
              ? 1
              : 0;
          if (aAssigned !== bAssigned) return aAssigned - bAssigned;
          return (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0);
        });
        return [jobTypeKey, sortedList] as [string, FaultRecord[]];
      })
      .sort((a, b) => {
        const rankA = getJobTypeSortRank(a[0], currentAdmin.discipline);
        const rankB = getJobTypeSortRank(b[0], currentAdmin.discipline);
        if (rankA !== rankB) return rankA - rankB;
        if (b[1].length !== a[1].length) return b[1].length - a[1].length;
        return a[0].localeCompare(b[0], 'tr');
      });
  }, [faults, currentAdmin.discipline]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-white">
            <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
            <span>
              Admin <span className="text-[#22D3EE]">Yönetim Paneli</span>
            </span>
          </h2>
          <p className="mt-0.5 text-xs text-zinc-400">
            Yönetici: <span className="text-zinc-200">{formatShortOperatorName(currentAdmin.name)}</span> · Görevli atama, operatörler, performans ve Sheets bağlantısı
          </p>
        </div>
      </div>

      {!sheetsWebhookUrl && subTab !== 'messages' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-950/40 px-4 py-3 text-xs text-amber-100">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div>
              <strong className="text-white">Google Sheets (ariza-giris) yazma adresi henüz bağlanmadı.</strong>{' '}
              {pendingArchiveCount > 0
                ? `Kapatılan ${pendingArchiveCount} arıza arşivde bekliyor; adresi bağlayınca hepsi otomatik tabloya düşer.`
                : 'Operatörler şifreyle arıza kapattığında tabloya otomatik düşmesi için 1 kez kurulum yapın.'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setSubTab('messages')}
            className="min-h-[38px] shrink-0 rounded-lg bg-amber-400 px-3.5 text-xs font-bold text-[#070A0D] hover:bg-amber-300"
          >
            Sheets Bağlantısını Kur
          </button>
        </div>
      )}

      {/* Segmented Admin Sub-Navigation — single swipeable row on phones, 7-column grid on desktop */}
      <div className="flex gap-1.5 overflow-x-auto no-scrollbar rounded-xl border border-white/10 bg-[#14171A] p-1 sm:grid sm:grid-cols-7 sm:gap-1">
        {(
          [
            {
              id: 'assign',
              label:
                pendingMachineRequests.length > 0
                  ? `Görev & Talep (${pendingMachineRequests.length})`
                  : 'Görev Ata',
              icon: UserCheck,
              alert: pendingMachineRequests.length > 0,
            },
            {
              id: 'workload',
              label:
                shiftWorkloadConfig.overtimeEntries.length > 0
                  ? `İş Yükü (${shiftWorkloadConfig.overtimeEntries.length}M)`
                  : 'İş Yükü',
              icon: Clock,
              alert: faults.some(
                (f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı',
              ) && shiftWorkloadConfig.overtimeEntries.length > 0,
            },
            { id: 'operators', label: `Operatör (${operators.length})`, icon: Users, alert: false },
            { id: 'qr', label: `Makine QR (${mergedQrMappings.length})`, icon: QrCode, alert: false },
            { id: 'performance', label: 'Performans', icon: BarChart3, alert: false },
            { id: 'messages', label: `Mesaj & Sheets`, icon: MessageSquare, alert: false },
            { id: 'quota', label: 'Kota', icon: Gauge, alert: hasQuotaAlert },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setSubTab(tab.id)}
              className={`flex min-h-[44px] shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 sm:px-2.5 text-xs font-semibold transition-colors whitespace-nowrap ${
                subTab === tab.id
                  ? 'bg-[#22D3EE] text-[#070A0D]'
                  : tab.alert
                    ? 'animate-pulse border border-amber-400/70 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                    : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: ASSIGN OPERATORS & MACHINE CHANGE REQUESTS */}
      {subTab === 'assign' && (
        <div className="space-y-4">
          {/* PENDING WRONG-MACHINE CHANGE REQUESTS FROM OPERATORS */}
          {pendingMachineRequests.length > 0 && (
            <section className="rounded-xl border border-amber-400/60 bg-amber-950/35 p-4 space-y-3 shadow-[0_0_24px_rgba(251,191,36,0.12)]">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ArrowLeftRight className="h-4 w-4 text-amber-300 shrink-0" aria-hidden="true" />
                  <div>
                    <h3 className="text-sm font-extrabold text-amber-200">
                      Yanlış Makine Talepleri ({pendingMachineRequests.length})
                    </h3>
                    <p className="text-[11px] text-amber-100/80">
                      Operatörlerin bildirdiği yanlış makine kayıtlarını tek tıkla OK’leyip değiştirebilirsiniz.
                    </p>
                  </div>
                </div>
              </div>

              <div className="space-y-2.5">
                {pendingMachineRequests.map((fault) => {
                  const req = fault.machineChangeRequest!;
                  const isBusy = machineReqBusyId === fault.id;
                  return (
                    <div
                      key={`mreq-${fault.id}`}
                      className="rounded-xl border border-amber-400/40 bg-[#111417] p-3.5 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                        <span className="font-bold text-amber-300">
                          Bildiren: {formatShortOperatorName(req.requestedBy)}
                        </span>
                        <span className="font-mono text-zinc-400 tabular-nums">
                          {formatTrDateAndTime(new Date(req.requestedAt))}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-white/10 bg-[#0A0D10] p-2.5 text-xs sm:grid-cols-2">
                        <div>
                          <div className="font-mono text-[10px] font-bold text-rose-400">
                            YANLIŞ MAKİNE
                          </div>
                          <div className="mt-0.5 font-bold text-zinc-200 line-through decoration-rose-400/80">
                            {req.currentMachine || fault.machine}
                          </div>
                        </div>
                        <div>
                          <div className="font-mono text-[10px] font-bold text-emerald-400">
                            OLMASI GEREKEN MAKİNE
                          </div>
                          <div className="mt-0.5 font-extrabold text-emerald-200">
                            {req.requestedMachine}
                          </div>
                          {req.requestedCostCenter && (
                            <div className="font-mono text-[10px] text-zinc-400">
                              {req.requestedCostCenter}
                            </div>
                          )}
                        </div>
                      </div>

                      {req.note && (
                        <div className="rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-xs text-zinc-200">
                          <span className="text-zinc-400">Not: </span>
                          {req.note}
                        </div>
                      )}

                      {fault.description && (
                        <p className="text-[11px] text-zinc-400 line-clamp-2">
                          Arıza: {fault.description}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setMachineReqBusyId(fault.id);
                            try {
                              await onApproveMachineChange(
                                fault,
                                req.requestedMachine,
                                req.requestedCostCenter,
                              );
                            } finally {
                              setMachineReqBusyId(null);
                            }
                          }}
                          className="flex min-h-[42px] flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-400 px-3 text-xs font-extrabold text-[#070A0D] transition-colors hover:bg-emerald-300 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>{isBusy ? 'Değiştiriliyor...' : 'OK · Makineyi Değiştir'}</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => onOpenMachineChangeModal(fault)}
                          className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-[#22D3EE]/45 bg-[#22D3EE]/10 px-3 text-xs font-bold text-[#22D3EE] hover:bg-[#22D3EE]/20 disabled:opacity-50"
                        >
                          <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                          <span>Listeden Seç</span>
                        </button>

                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={async () => {
                            setMachineReqBusyId(fault.id);
                            try {
                              await onRejectMachineChange(fault.id);
                            } finally {
                              setMachineReqBusyId(null);
                            }
                          }}
                          aria-label="Talebi reddet"
                          className="flex min-h-[42px] items-center justify-center gap-1 rounded-lg border border-white/15 bg-[#14171A] px-2.5 text-xs font-semibold text-zinc-300 hover:bg-red-500/20 hover:text-red-300 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Reddet</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* LIVE TEAM WORKLOAD SUMMARY PANEL */}
          {teamWorkloadList.length > 0 && (
            <section className="overflow-hidden rounded-xl border border-white/10 bg-[#14171A]">
              <button
                type="button"
                aria-expanded={workloadPanelOpen}
                onClick={() => setWorkloadPanelOpen((prev) => !prev)}
                className="flex min-h-[44px] w-full items-center justify-between gap-2 px-3 py-2 text-left transition-colors hover:bg-white/[0.03]"
              >
                <div className="flex min-w-0 items-center gap-2">
                  <Activity className="h-4 w-4 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                  <span className="text-xs font-extrabold tracking-tight text-white sm:text-sm">
                    Ekip İş Yükü
                  </span>
                  <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] font-bold tabular-nums">
                    <span className="rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">
                      {workloadStats.idleCount} boşta
                    </span>
                    <span className="rounded-md bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
                      {workloadStats.busyCount} müdahalede
                    </span>
                    {workloadStats.unassignedFaultCount > 0 && (
                      <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                        {workloadStats.unassignedFaultCount} atanmamış
                      </span>
                    )}
                  </div>
                </div>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-zinc-400 transition-transform ${
                    workloadPanelOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {workloadPanelOpen && (
                <div className="border-t border-white/10 p-2.5 space-y-2.5">
                  {availableWorkloadDisciplines.length > 1 && (
                    <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
                      <button
                        type="button"
                        onClick={() => setWorkloadDisciplineFilter('ALL')}
                        className={`min-h-[28px] shrink-0 rounded-lg px-2.5 text-[11px] font-bold transition-colors ${
                          workloadDisciplineFilter === 'ALL'
                            ? 'bg-[#22D3EE] text-[#070A0D]'
                            : 'bg-[#0D1013] text-zinc-400 hover:text-white'
                        }`}
                      >
                        Tümü ({teamWorkloadList.length})
                      </button>
                      {availableWorkloadDisciplines.map((disc) => {
                        const count = teamWorkloadList.filter(
                          (w) => w.operator.discipline === disc,
                        ).length;
                        return (
                          <button
                            key={disc}
                            type="button"
                            onClick={() => setWorkloadDisciplineFilter(disc)}
                            className={`min-h-[28px] shrink-0 rounded-lg px-2.5 text-[11px] font-bold transition-colors ${
                              workloadDisciplineFilter === disc
                                ? 'bg-[#22D3EE] text-[#070A0D]'
                                : 'bg-[#0D1013] text-zinc-400 hover:text-white'
                            }`}
                          >
                            {disc} ({count})
                          </button>
                        );
                      })}
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-4">
                    {filteredTeamWorkloads.map((w) => {
                      const isSelected = selectedWorkloadOpKey === w.key;
                      const loadRatio =
                        w.totalOpenCount === 0 ? 0 : w.totalOpenCount / workloadStats.maxOpenLoad;
                      const barWidthClass =
                        loadRatio <= 0
                          ? 'w-0'
                          : loadRatio <= 0.25
                            ? 'w-1/4'
                            : loadRatio <= 0.45
                              ? 'w-2/5'
                              : loadRatio <= 0.65
                                ? 'w-3/5'
                                : loadRatio <= 0.85
                                  ? 'w-4/5'
                                  : 'w-full';
                      const barColor =
                        w.totalOpenCount >= 3
                          ? 'bg-rose-400'
                          : w.totalOpenCount === 2
                            ? 'bg-amber-400'
                            : 'bg-[#22D3EE]';
                      const dotColor =
                        w.status === 'busy'
                          ? 'bg-[#22D3EE]'
                          : w.status === 'assigned'
                            ? 'bg-amber-400'
                            : 'bg-emerald-400';
                      const badgeClass =
                        w.totalOpenCount >= 3
                          ? 'bg-rose-500/20 text-rose-200'
                          : w.status === 'busy'
                            ? 'bg-cyan-500/20 text-cyan-200'
                            : w.status === 'assigned'
                              ? 'bg-amber-500/20 text-amber-200'
                              : 'bg-emerald-500/15 text-emerald-300';

                      return (
                        <button
                          key={w.operator.id}
                          type="button"
                          onClick={() =>
                            setSelectedWorkloadOpKey((prev) => (prev === w.key ? null : w.key))
                          }
                          className={`flex flex-col justify-between rounded-lg border px-2.5 py-2 text-left transition-colors ${
                            isSelected
                              ? 'border-[#22D3EE] bg-[#0F1B20]'
                              : w.totalOpenCount >= 3
                                ? 'border-rose-500/35 bg-[#191114] hover:border-rose-400/60'
                                : 'border-white/10 bg-[#0D1013] hover:border-white/25'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className={`h-2 w-2 shrink-0 rounded-full ${dotColor}`}
                                aria-hidden="true"
                              />
                              <span className="truncate text-xs font-bold text-white">
                                {formatShortOperatorName(w.operator.name)}
                              </span>
                            </div>
                            <span className="shrink-0 font-mono text-[9px] font-bold uppercase text-zinc-400">
                              {shortDisciplineLabel(w.operator.discipline)}
                            </span>
                          </div>

                          <div className="mt-1.5 flex items-center justify-between gap-1">
                            <span
                              className={`inline-flex items-center rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${badgeClass}`}
                            >
                              {w.totalOpenCount === 0
                                ? 'Boşta'
                                : w.activeFaults.length > 0 && w.queuedFaults.length > 0
                                  ? `${w.activeFaults.length} akt + ${w.queuedFaults.length} atn`
                                  : w.activeFaults.length > 0
                                    ? `${w.activeFaults.length} aktif`
                                    : `${w.queuedFaults.length} atanan`}
                            </span>
                            {w.todayMinutes > 0 && (
                              <span className="font-mono text-[10px] font-semibold text-zinc-400 tabular-nums">
                                {formatTrDuration(w.todayMinutes)}
                              </span>
                            )}
                          </div>

                          <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
                            <div
                              className={`h-full rounded-full transition-all ${barWidthClass} ${barColor}`}
                            />
                          </div>

                          {w.activeFaults.length > 0 ? (
                            <div className="mt-1 truncate text-[10px] font-medium text-cyan-200/90">
                              {w.activeFaults[0].fault.machine}
                            </div>
                          ) : w.queuedFaults.length > 0 ? (
                            <div className="mt-1 truncate text-[10px] font-medium text-amber-200/80">
                              {w.queuedFaults[0].machine}
                              {w.queuedFaults.length > 1 ? ` +${w.queuedFaults.length - 1}` : ''}
                            </div>
                          ) : (
                            <div className="mt-1 text-[10px] text-zinc-500">
                              Görev almaya hazır
                            </div>
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {selectedWorkloadOperator && (
                    <div className="rounded-lg border border-[#22D3EE]/35 bg-[#0A1115] p-2.5 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span className="font-bold text-white">
                            {formatShortOperatorName(selectedWorkloadOperator.operator.name)}
                          </span>
                          <span className="text-zinc-400">
                            ({selectedWorkloadOperator.operator.discipline})
                          </span>
                          <span className="font-mono text-[10px] text-cyan-300 tabular-nums">
                            · {selectedWorkloadOperator.totalOpenCount} açık iş
                          </span>
                          {selectedWorkloadOperator.todayMinutes > 0 && (
                            <span className="font-mono text-[10px] text-zinc-400 tabular-nums">
                              · Bugün {formatTrDuration(selectedWorkloadOperator.todayMinutes)}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedWorkloadOpKey(null)}
                          aria-label="Detayı kapat"
                          className="flex h-6 w-6 items-center justify-center rounded-md text-zinc-400 hover:bg-white/10 hover:text-white"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                        </button>
                      </div>

                      {selectedWorkloadOperator.totalOpenCount === 0 ? (
                        <p className="text-[11px] text-emerald-300/90">
                          Şu an üzerinde aktif müdahale veya bekleyen görev bulunmuyor.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {selectedWorkloadOperator.activeFaults.map(({ fault, role }) => {
                            const isPaused = fault.status === 'Duraklatıldı';
                            return (
                              <div
                                key={`wl-act-${fault.id}`}
                                className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 text-[11px] ${
                                  isPaused
                                    ? 'border-amber-400/35 bg-amber-950/35'
                                    : 'border-cyan-500/25 bg-cyan-950/30'
                                }`}
                              >
                                <div className="min-w-0">
                                  <span className="font-bold text-white">{fault.machine}</span>
                                  <span
                                    className={`ml-1.5 font-mono text-[10px] ${
                                      isPaused ? 'text-amber-300' : 'text-cyan-300'
                                    }`}
                                  >
                                    · {isPaused ? `DURAKLATILDI (${role})` : `Müdahalede (${role})`}
                                  </span>
                                  {fault.jobType && (
                                    <span className="ml-1.5 text-[10px] text-zinc-400">
                                      · {fault.jobType}
                                    </span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                          {selectedWorkloadOperator.queuedFaults.map((fault) => (
                            <div
                              key={`wl-q-${fault.id}`}
                              className="flex items-center justify-between gap-2 rounded-md border border-amber-400/25 bg-amber-950/25 px-2.5 py-1.5 text-[11px]"
                            >
                              <div className="min-w-0">
                                <span className="font-bold text-white">{fault.machine}</span>
                                <span className="ml-1.5 font-mono text-[10px] text-amber-300">
                                  · Atanan
                                </span>
                                {fault.jobType && (
                                  <span className="ml-1.5 text-[10px] text-zinc-400">
                                    · {fault.jobType}
                                  </span>
                                )}
                              </div>
                              <button
                                type="button"
                                onClick={() => void onAssignFault(fault.id, null)}
                                className="shrink-0 rounded-md border border-white/15 bg-[#14171A] px-2 py-0.5 text-[10px] font-semibold text-zinc-300 hover:border-rose-400/40 hover:text-rose-200"
                              >
                                Kaldır
                              </button>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}

          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Açık Arızalara Görevli Ata
                </h3>
                <p className="text-[11px] text-zinc-400">
                  İş türüne dokunarak açın; listede boşta olan operatörler üstte ve iş yüküyle görünür.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400 shrink-0">
                {faults.length} arıza
              </span>
            </div>

            {groupedAssignFaults.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-white/15 bg-[#14171A] py-8 text-center text-xs text-zinc-400">
                Şu an kapatılmamış arıza bulunmuyor.
              </div>
            ) : (() => {
              const focusedAssignEntry = openAssignGroup
                ? groupedAssignFaults.find(([key]) => key === openAssignGroup) ?? null
                : null;
              const remainingAssignEntries = focusedAssignEntry
                ? groupedAssignFaults.filter(([key]) => key !== focusedAssignEntry[0])
                : groupedAssignFaults;

              return (
                <div className="space-y-3.5">
                  {focusedAssignEntry && (() => {
                    const [jobTypeKey, groupFaults] = focusedAssignEntry;
                    const groupTheme = getJobTypeCardTheme(jobTypeKey);
                    const unassignedCount = groupFaults.filter(
                      (f) => f.status !== 'Müdahalede' && !f.preAssignedTo,
                    ).length;
                    const assignedCount = groupFaults.length - unassignedCount;

                    return (
                      <div
                        key={`assign-grp-open-${jobTypeKey}`}
                        className={`overflow-hidden rounded-2xl border-2 shadow-lg ${groupTheme.cardClass}`}
                      >
                        <button
                          type="button"
                          aria-expanded="true"
                          onClick={() => setOpenAssignGroup(null)}
                          className={`flex min-h-[46px] sm:min-h-[50px] w-full items-center justify-between gap-2.5 px-3.5 py-2 text-left transition-colors ${groupTheme.headerBgClass}`}
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <ChevronDown
                              className={`h-4 w-4 shrink-0 ${groupTheme.headerTextClass}`}
                              aria-hidden="true"
                            />
                            <span
                              className={`truncate font-sans text-[15px] sm:text-base font-extrabold leading-tight tracking-tight ${groupTheme.headerTextClass}`}
                            >
                              {jobTypeKey}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            {assignedCount > 0 && (
                              <span className="inline-flex items-center rounded-xl bg-[#070A0D]/85 px-2 py-0.5 font-mono text-[10px] font-bold text-zinc-200 tabular-nums">
                                {assignedCount} atandı
                              </span>
                            )}
                            <div className="flex min-w-[60px] flex-col items-center justify-center rounded-xl bg-[#070A0D] px-2 py-1">
                              <span
                                className={`font-mono text-lg font-black leading-none tabular-nums ${groupTheme.accentTextClass}`}
                              >
                                {groupFaults.length}
                              </span>
                              <span className="mt-0.5 text-[8px] font-extrabold uppercase tracking-wider text-zinc-300">
                                arıza
                              </span>
                            </div>
                          </div>
                        </button>

                      <div className="divide-y divide-white/10 border-t border-black/25">
                        {groupFaults.map((fault) => {
                          const isUnderIntervention = fault.status === 'Müdahalede';
                          const isBreakPaused = fault.status === 'Duraklatıldı';
                          const isLockedByOperator = isUnderIntervention || isBreakPaused;
                          const isAssigned = isLockedByOperator || Boolean(fault.preAssignedTo);
                          const selectedOpValue =
                            assignableOperators.find((op) =>
                              sameOperatorName(op.name, fault.preAssignedTo),
                            )?.name ?? '';

                          // Faded & smaller row for already-assigned or in-intervention work orders
                          if (isAssigned) {
                            return (
                              <div
                                key={fault.id}
                                className={`flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 sm:px-3.5 opacity-60 hover:opacity-95 transition-opacity ${
                                  isBreakPaused
                                    ? 'bg-[#221608]/80 text-zinc-200'
                                    : isUnderIntervention
                                      ? 'bg-[#09231B]/70 text-zinc-200'
                                      : groupTheme.rowBgClass
                                }`}
                              >
                                <div className="min-w-0 flex-1">
                                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                    <span
                                      className={`inline-block h-1.5 w-1.5 shrink-0 rounded-full ${
                                        isBreakPaused
                                          ? 'bg-amber-400'
                                          : isUnderIntervention
                                            ? 'bg-emerald-400'
                                            : 'bg-amber-300'
                                      }`}
                                      aria-hidden="true"
                                    />
                                    <span className="truncate text-xs font-semibold text-zinc-200">
                                      {fault.machine}
                                    </span>
                                    <span
                                      className={`font-mono text-[10px] font-semibold ${
                                        isBreakPaused
                                          ? 'text-amber-300'
                                          : isUnderIntervention
                                            ? 'text-emerald-300'
                                            : 'text-amber-300'
                                      }`}
                                    >
                                      · {isBreakPaused
                                        ? `DURAKLATILDI (${fault.breakReason || 'Mola'}): ${formatShortOperatorName(fault.assignedTo) || 'Operatör'}${fault.helpers.length > 0 ? ` (+${fault.helpers.map(formatShortOperatorName).join(', ')})` : ''}`
                                        : isUnderIntervention
                                          ? `Müdahalede: ${formatShortOperatorName(fault.assignedTo) || 'Operatör'}${fault.helpers.length > 0 ? ` (+${fault.helpers.map(formatShortOperatorName).join(', ')})` : ''}`
                                          : `Atanan: ${formatShortOperatorName(fault.preAssignedTo)}`}
                                    </span>
                                    {fault.createdAt && (
                                      <span className="font-mono text-[10px] text-zinc-500 tabular-nums">
                                        · {formatTrTime(fault.createdAt)}
                                      </span>
                                    )}
                                  </div>
                                </div>

                                <div className="flex shrink-0 items-center gap-1.5">
                                  {!isLockedByOperator && (
                                    <select
                                      aria-label={`${fault.machine} için görevli değiştir`}
                                      value={selectedOpValue}
                                      onChange={(e) =>
                                        void onAssignFault(fault.id, e.target.value || null)
                                      }
                                      className="h-[30px] max-w-[190px] rounded-lg border border-white/15 bg-[#0D1013] px-2 text-[11px] font-medium text-zinc-300 focus:border-[#22D3EE] focus:outline-none"
                                    >
                                      <option value="">Atamayı Kaldır</option>
                                      {operatorsSortedForAssign.map((op) => {
                                        const load = workloadByName.get(normalizeOperatorName(op.name));
                                        return (
                                          <option key={op.id} value={op.name}>
                                            {formatOperatorSelectOption(op, load)}
                                          </option>
                                        );
                                      })}
                                    </select>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => onOpenMachineChangeModal(fault)}
                                    title="Makine Değiştir"
                                    aria-label={`${fault.machine} makine değiştir`}
                                    className="inline-flex h-[30px] shrink-0 items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-500/10 px-2 text-[10px] font-semibold text-amber-200 hover:bg-amber-500/20"
                                  >
                                    <ArrowLeftRight className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span className="hidden sm:inline">Değiştir</span>
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPendingDeleteFault(fault)}
                                    title="Arıza Sil"
                                    aria-label={`${fault.machine} arıza kaydını sil`}
                                    className="inline-flex h-[30px] shrink-0 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-2 text-[10px] font-semibold text-red-200 hover:bg-red-500/25"
                                  >
                                    <Trash2 className="h-3 w-3 shrink-0" aria-hidden="true" />
                                    <span className="hidden sm:inline">Arıza Sil</span>
                                  </button>
                                </div>
                              </div>
                            );
                          }

                          // Unassigned open work order — prominent full-size row
                          return (
                            <div
                              key={fault.id}
                              className={`flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between sm:gap-3 sm:px-4 ${groupTheme.rowBgClass}`}
                            >
                              <div className="min-w-0 flex-1">
                                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                                  <span
                                    className={`inline-block h-2 w-2 shrink-0 rounded-[2px] ${groupTheme.squareClass}`}
                                    aria-hidden="true"
                                  />
                                  <span className="truncate text-sm sm:text-[15px] font-bold text-white">
                                    {fault.machine}
                                  </span>
                                  {fault.status !== 'Açık' && (
                                    <span className={`font-mono text-[11px] font-semibold ${groupTheme.accentTextClass}`}>
                                      · {fault.status}
                                    </span>
                                  )}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-2 pl-4 text-[11px] text-zinc-400">
                                  {fault.createdAt && (
                                    <span className="font-mono font-semibold text-zinc-200 tabular-nums">
                                      {formatTrDateAndTime(fault.createdAt)}
                                    </span>
                                  )}
                                  {fault.userName && (
                                    <span>· Açan: {formatShortOperatorName(fault.userName)}</span>
                                  )}
                                </div>
                                {fault.description && (
                                  <p className="mt-1 pl-4 text-xs text-zinc-300 line-clamp-1">
                                    {fault.description}
                                  </p>
                                )}
                              </div>

                              <div className="flex shrink-0 items-center gap-1.5 sm:w-auto">
                                <select
                                  aria-label={`${fault.machine} için görevli seç`}
                                  value={selectedOpValue}
                                  onChange={(e) =>
                                    void onAssignFault(fault.id, e.target.value || null)
                                  }
                                  className="min-h-[40px] flex-1 sm:w-[235px] sm:flex-none rounded-xl border border-white/15 bg-[#0D1013] px-3 text-xs font-semibold text-white focus:border-[#22D3EE] focus:outline-none"
                                >
                                  <option value="">Görevli Seç...</option>
                                  {operatorsSortedForAssign.map((op) => {
                                    const load = workloadByName.get(normalizeOperatorName(op.name));
                                    return (
                                      <option key={op.id} value={op.name}>
                                        {formatOperatorSelectOption(op, load)}
                                      </option>
                                    );
                                  })}
                                </select>
                                <button
                                  type="button"
                                  onClick={() => onOpenMachineChangeModal(fault)}
                                  title="Makine Değiştir"
                                  aria-label={`${fault.machine} makine değiştir`}
                                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-amber-400/45 bg-amber-500/15 px-2.5 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25"
                                >
                                  <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span className="hidden sm:inline">Makine</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setPendingDeleteFault(fault)}
                                  title="Arıza Sil"
                                  aria-label={`${fault.machine} arıza kaydını sil`}
                                  className="inline-flex min-h-[40px] shrink-0 items-center gap-1 rounded-xl border border-red-500/45 bg-red-500/15 px-2.5 text-[11px] font-bold text-red-200 hover:bg-red-500/25"
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>Arıza Sil</span>
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                      </div>
                    );
                  })()}

                  {remainingAssignEntries.length > 0 && (
                    <div className={focusedAssignEntry ? 'border-t border-white/10 pt-3 space-y-2' : ''}>
                      {focusedAssignEntry && (
                        <div className="px-0.5 font-mono text-[11px] font-semibold tracking-[0.08em] text-zinc-400">
                          DİĞER İŞ TÜRLERİ
                        </div>
                      )}
                      <div
                        className={
                          focusedAssignEntry
                            ? 'grid grid-cols-2 gap-1.5 sm:grid-cols-3'
                            : 'grid grid-cols-2 gap-2 sm:grid-cols-3 sm:gap-2.5'
                        }
                      >
                        {remainingAssignEntries.map(([jobTypeKey, groupFaults]) => {
                          const groupTheme = getJobTypeCardTheme(jobTypeKey);
                          const unassignedCount = groupFaults.filter(
                            (f) => f.status !== 'Müdahalede' && !f.preAssignedTo,
                          ).length;
                          const assignedCount = groupFaults.length - unassignedCount;

                          return (
                            <button
                              key={`assign-grp-${jobTypeKey}`}
                              type="button"
                              aria-expanded="false"
                              onClick={() => setOpenAssignGroup(jobTypeKey)}
                              className={`flex flex-col justify-between text-left shadow-md transition-transform active:scale-[0.98] ${groupTheme.headerBgClass} ${
                                focusedAssignEntry
                                  ? 'min-h-[72px] rounded-lg p-2.5'
                                  : 'min-h-[112px] sm:min-h-[128px] rounded-xl p-3.5 sm:p-4'
                              }`}
                            >
                              <div className="flex w-full items-start justify-between gap-1.5">
                                <JobTypeIcon
                                  jobType={jobTypeKey}
                                  className={`shrink-0 ${groupTheme.headerTextClass} ${
                                    focusedAssignEntry ? 'h-5 w-5' : 'h-7 w-7 sm:h-8 sm:w-8'
                                  }`}
                                />
                                <div className="flex flex-col items-end gap-1">
                                  <div className="flex items-baseline gap-1 rounded-lg bg-[#070A0D]/90 px-2 py-0.5 shadow-sm">
                                    <span
                                      className={`font-mono font-black leading-none tabular-nums ${groupTheme.accentTextClass} ${
                                        focusedAssignEntry ? 'text-sm' : 'text-xl sm:text-2xl'
                                      }`}
                                    >
                                      {groupFaults.length}
                                    </span>
                                    {!focusedAssignEntry && (
                                      <span className="text-[9px] font-extrabold uppercase tracking-wider text-zinc-300">
                                        arıza
                                      </span>
                                    )}
                                  </div>
                                  {assignedCount > 0 && !focusedAssignEntry && (
                                    <span className="rounded-md bg-[#070A0D]/85 px-1.5 py-0.5 font-mono text-[9px] font-bold text-zinc-200 tabular-nums">
                                      {assignedCount} atandı
                                    </span>
                                  )}
                                </div>
                              </div>

                              <span
                                className={`mt-2.5 block line-clamp-2 font-sans uppercase leading-tight tracking-tight ${groupTheme.headerTextClass} ${
                                  focusedAssignEntry
                                    ? 'text-xs font-extrabold'
                                    : 'text-[13px] sm:text-[15px] font-extrabold'
                                }`}
                              >
                                {jobTypeKey}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </section>
        </div>
      )}

      {/* TAB 2: OPERATORS & PIN MANAGEMENT */}
      {subTab === 'operators' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <form
            onSubmit={handleCreateOp}
            className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3"
          >
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <UserPlus className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
              <span>Yeni Bakım Operatörü / Admin Ekle</span>
            </div>

            <input
              type="text"
              required
              minLength={2}
              value={opName}
              onChange={(e) => setOpName(e.target.value)}
              placeholder="Ad Soyad (Örn: Engin Vardar)"
              className="min-h-[46px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
            />

            <input
              type="password"
              inputMode="numeric"
              required
              minLength={4}
              maxLength={8}
              value={opPin}
              onChange={(e) => setOpPin(e.target.value.replace(/\D/g, ''))}
              placeholder="Kişisel Giriş Şifresi / PIN (4–8 rakam)"
              className="min-h-[46px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 font-mono text-sm tracking-widest text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
            />

            <div className="grid grid-cols-2 gap-2.5">
              <select
                value={opDiscipline}
                onChange={(e) => {
                  const val = e.target.value as Discipline;
                  setOpDiscipline(val);
                  if (val === 'Admin') setOpRole('admin');
                }}
                className="min-h-[46px] rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs font-medium text-white"
              >
                <option value="Teknisyen">Teknisyen</option>
                <option value="Mekanik">Mekanik</option>
                <option value="Elektrik">Elektrik</option>
                <option value="Admin">Admin</option>
              </select>

              <select
                value={opRole}
                onChange={(e) => setOpRole(e.target.value as OperatorRole)}
                className="min-h-[46px] rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs font-medium text-white"
              >
                <option value="operator">Teknisyen / Operatör</option>
                <option value="admin">Admin Yetkisi</option>
              </select>
            </div>

            <input
              type="url"
              value={opPhotoUrl}
              onChange={(e) => setOpPhotoUrl(e.target.value)}
              placeholder="Fotoğraf URL (opsiyonel — veri sayfası FOTO sütunu)"
              className="min-h-[46px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
            />

            <button
              type="submit"
              disabled={opBusy}
              className="flex min-h-[48px] w-full items-center justify-center rounded-xl bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-50"
            >
              {opBusy ? 'Ekleniyor...' : 'Operatörü Şifresiyle Kaydet'}
            </button>
          </form>

          <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-4">
            <div>
              <h3 className="text-sm font-bold text-white">
                Kayıtlı Operatörler, Kilit & QR Yetkileri
              </h3>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Operatör bazında veya topluca QR zorunluluğunu süreli/süresiz kaldırabilirsiniz.
              </p>
            </div>

            {/* Bulk QR Permission Bar */}
            <div className="rounded-xl border border-white/10 bg-[#0D1013] p-3 space-y-2">
              <div className="flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-[0.04em] text-[#22D3EE]">
                <QrCode className="h-3.5 w-3.5" aria-hidden="true" />
                <span>TÜM TEKNİSYENLERE TOPLU QR YETKİSİ</span>
              </div>
              <div className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap">
                {QR_BYPASS_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={qrBusyId === 'ALL'}
                    onClick={async () => {
                      setQrBusyId('ALL');
                      try {
                        await onSetAllOperatorsQrBypass(preset.id);
                        setNowMs(Date.now());
                      } finally {
                        setQrBusyId(null);
                      }
                    }}
                    className={`min-h-[40px] rounded-lg border px-2.5 text-xs font-semibold transition-colors disabled:opacity-45 ${
                      preset.id === 'required'
                        ? 'border-white/15 bg-white/5 text-zinc-200 hover:bg-white/10'
                        : 'border-[#22D3EE]/35 bg-[#22D3EE]/10 text-[#22D3EE] hover:bg-[#22D3EE]/20'
                    }`}
                  >
                    {preset.id === 'required' ? 'Hepsi QR Zorunlu' : `Hepsi ${preset.label}`}
                  </button>
                ))}
              </div>
            </div>

            <div className="divide-y divide-white/10">
              {operators.map((op) => {
                const isOpAdmin = op.role === 'admin' || op.discipline === 'Admin';
                const bypassActive = isOperatorQrBypassActive(op, nowMs);
                const remainingLabel = formatQrBypassRemaining(op.qrBypassUntil, nowMs);

                return (
                  <div
                    key={op.id}
                    className="space-y-2.5 py-3.5 first:pt-1 last:pb-0"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate" title={op.name}>
                          {formatShortOperatorName(op.name)}
                        </div>
                        <div className="text-xs text-zinc-400">
                          {op.discipline} · {isOpAdmin ? 'Admin' : 'Operatör'}
                          {op.activeFaultMachine ? (
                            <span className="text-amber-300"> · Kilitli: {op.activeFaultMachine}</span>
                          ) : (
                            ' · Boşta'
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {op.activeFaultId && (
                          <button
                            type="button"
                            onClick={() => void onForceUnlockOperator(op.id)}
                            title="Kilidi zorla aç"
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-amber-400/35 bg-amber-950/50 px-2.5 text-xs font-semibold text-amber-200 hover:bg-amber-900/50"
                          >
                            <LockOpen className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Kilidi Aç</span>
                          </button>
                        )}
                        {op.id !== currentAdmin.id && (
                          <button
                            type="button"
                            onClick={() => void onDeleteOperator(op.id)}
                            aria-label={`${op.name} kaydını sil`}
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-zinc-500 hover:bg-red-500/20 hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Per-Operator Specialty / Discipline Control (Mekanik / Elektrik) */}
                    <div className="rounded-lg border border-white/10 bg-[#0D1013] px-3 py-2 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="font-mono text-zinc-400">Branş (İş Türü Önceliği):</span>
                        <span
                          className={`font-mono font-semibold ${
                            op.discipline === 'Elektrik'
                              ? 'text-[#FFFF00]'
                              : op.discipline === 'Mekanik'
                                ? 'text-[#00FFFF]'
                                : 'text-zinc-300'
                          }`}
                        >
                          {op.discipline}
                        </span>
                      </div>
                      <div className="grid grid-cols-3 gap-1.5">
                        {(
                          [
                            { id: 'Mekanik' as const, label: 'Mekanik' },
                            { id: 'Elektrik' as const, label: 'Elektrik' },
                            {
                              id: (isOpAdmin ? 'Admin' : 'Teknisyen') as Discipline,
                              label: isOpAdmin ? 'Genel (Admin)' : 'Genel',
                            },
                          ] as const
                        ).map((branch) => {
                          const isSelected = op.discipline === branch.id;
                          const activeClass =
                            branch.id === 'Mekanik'
                              ? 'border-[#00FFFF] bg-[#00FFFF] text-[#070A0D] font-bold'
                              : branch.id === 'Elektrik'
                                ? 'border-[#FFFF00] bg-[#FFFF00] text-[#070A0D] font-bold'
                                : 'border-white/40 bg-white/15 text-white font-bold';
                          return (
                            <button
                              key={branch.id}
                              type="button"
                              disabled={disciplineBusyId === op.id}
                              onClick={async () => {
                                if (isSelected) return;
                                setDisciplineBusyId(op.id);
                                try {
                                  await onSetOperatorDiscipline(op, branch.id);
                                } finally {
                                  setDisciplineBusyId(null);
                                }
                              }}
                              className={`min-h-[38px] rounded-lg border px-2 text-xs font-semibold transition-colors disabled:opacity-45 ${
                                isSelected
                                  ? activeClass
                                  : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25 hover:text-white'
                              }`}
                            >
                              {branch.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Per-Operator QR Permission Control */}
                    <div className="rounded-lg border border-white/10 bg-[#0D1013] px-3 py-2 space-y-2">
                      <div className="flex items-center justify-between gap-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 font-mono text-zinc-400">
                          <QrCode className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                          <span>QR Giriş Yetkisi:</span>
                        </span>
                        {isOpAdmin ? (
                          <span className="font-mono font-semibold text-emerald-400">
                            Admin · Her Zaman QR’sız
                          </span>
                        ) : bypassActive && remainingLabel ? (
                          <span className="font-mono font-semibold text-[#22D3EE]">
                            {remainingLabel}
                          </span>
                        ) : (
                          <span className="font-mono font-semibold text-zinc-300">
                            QR Okutma Zorunlu
                          </span>
                        )}
                      </div>

                      {!isOpAdmin && (
                        <div className="grid grid-cols-3 gap-1.5 sm:flex sm:flex-wrap">
                          {QR_BYPASS_PRESETS.map((preset) => {
                            const isSelected =
                              (preset.id === 'required' && !bypassActive) ||
                              (preset.id === 'always' && op.qrBypassUntil === 'ALWAYS');
                            return (
                              <button
                                key={preset.id}
                                type="button"
                                disabled={qrBusyId === op.id}
                                onClick={async () => {
                                  setQrBusyId(op.id);
                                  try {
                                    await onSetOperatorQrBypass(op, preset.id);
                                    setNowMs(Date.now());
                                  } finally {
                                    setQrBusyId(null);
                                  }
                                }}
                                className={`min-h-[38px] rounded-lg border px-2 text-[11px] font-semibold transition-colors disabled:opacity-45 ${
                                  isSelected
                                    ? 'border-[#22D3EE] bg-[#22D3EE] text-[#070A0D]'
                                    : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25 hover:text-white'
                                }`}
                              >
                                {preset.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}

      {/* TAB 3: PERFORMANCE (AD & SÜRE) */}
      {subTab === 'performance' && (
        <div className="space-y-4">
          {/* Admin Configurable Minimum Log Duration Card */}
          <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Minimum Log Süresi Ayarları
                  </h3>
                  <p className="text-[11px] text-zinc-400">
                    Belirlenen dakikanın altındaki kısa müdahaleler loglanmaz.
                  </p>
                </div>
              </div>
              <span className="font-mono text-[11px] font-semibold text-[#22D3EE]">
                Yardımcı: {logSettings.helperMinLogMinutes > 0 ? `≥ ${logSettings.helperMinLogMinutes} dk` : 'Tümü'} · Ana Op.:{' '}
                {logSettings.primaryMinLogMinutes > 0 ? `≥ ${logSettings.primaryMinLogMinutes} dk` : 'Tümü'}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
              {/* Helper Minimum Duration */}
              <div className="rounded-xl border border-white/10 bg-[#0D1013] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">Yardımcı Bakımcı Alt Sınırı</span>
                  <span className="font-mono text-[11px] font-semibold text-[#22D3EE]">
                    {logSettings.helperMinLogMinutes > 0
                      ? `${logSettings.helperMinLogMinutes} dk altı log alınmaz`
                      : 'Tüm süreler loglanır'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[0, 1, 2, 3, 5, 10].map((mins) => {
                    const active = logSettings.helperMinLogMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        disabled={savingLogSettings}
                        onClick={() =>
                          void handleSaveLogConfig({
                            ...logSettings,
                            helperMinLogMinutes: mins,
                          })
                        }
                        className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-semibold transition-colors disabled:opacity-45 ${
                          active
                            ? 'border-[#22D3EE] bg-[#22D3EE] text-[#070A0D]'
                            : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {mins === 0 ? '0 dk (Tümü)' : `${mins} dk`}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    step={1}
                    value={helperMinInput}
                    onChange={(e) => setHelperMinInput(e.target.value)}
                    aria-label="Yardımcı minimum log süresi (dakika)"
                    className="min-h-[40px] w-24 rounded-lg border border-white/10 bg-[#14171A] px-3 font-mono text-xs text-white focus:border-[#22D3EE] focus:outline-none"
                  />
                  <span className="text-xs text-zinc-400">dakika</span>
                  <button
                    type="button"
                    disabled={savingLogSettings}
                    onClick={() =>
                      void handleSaveLogConfig({
                        ...logSettings,
                        helperMinLogMinutes: Math.max(
                          0,
                          Math.min(1440, Math.round(Number(helperMinInput) || 0)),
                        ),
                      })
                    }
                    className="ml-auto min-h-[40px] rounded-lg bg-[#22D3EE] px-3.5 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-45"
                  >
                    Kaydet
                  </button>
                </div>
              </div>

              {/* Primary Operator Minimum Duration */}
              <div className="rounded-xl border border-white/10 bg-[#0D1013] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-white">Ana Operatör Alt Sınırı</span>
                  <span className="font-mono text-[11px] font-semibold text-zinc-300">
                    {logSettings.primaryMinLogMinutes > 0
                      ? `${logSettings.primaryMinLogMinutes} dk altı log alınmaz`
                      : 'Tüm süreler loglanır'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {[0, 1, 2, 3, 5].map((mins) => {
                    const active = logSettings.primaryMinLogMinutes === mins;
                    return (
                      <button
                        key={mins}
                        type="button"
                        disabled={savingLogSettings}
                        onClick={() =>
                          void handleSaveLogConfig({
                            ...logSettings,
                            primaryMinLogMinutes: mins,
                          })
                        }
                        className={`min-h-[34px] rounded-lg border px-2.5 text-[11px] font-semibold transition-colors disabled:opacity-45 ${
                          active
                            ? 'border-[#22D3EE] bg-[#22D3EE] text-[#070A0D]'
                            : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25 hover:text-white'
                        }`}
                      >
                        {mins === 0 ? '0 dk (Tümü)' : `${mins} dk`}
                      </button>
                    );
                  })}
                </div>
                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="number"
                    min={0}
                    max={1440}
                    step={1}
                    value={primaryMinInput}
                    onChange={(e) => setPrimaryMinInput(e.target.value)}
                    aria-label="Ana operatör minimum log süresi (dakika)"
                    className="min-h-[40px] w-24 rounded-lg border border-white/10 bg-[#14171A] px-3 font-mono text-xs text-white focus:border-[#22D3EE] focus:outline-none"
                  />
                  <span className="text-xs text-zinc-400">dakika</span>
                  <button
                    type="button"
                    disabled={savingLogSettings}
                    onClick={() =>
                      void handleSaveLogConfig({
                        ...logSettings,
                        primaryMinLogMinutes: Math.max(
                          0,
                          Math.min(1440, Math.round(Number(primaryMinInput) || 0)),
                        ),
                      })
                    }
                    className="ml-auto min-h-[40px] rounded-lg bg-[#22D3EE] px-3.5 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-45"
                  >
                    Kaydet
                  </button>
                </div>
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3.5">
            <div className="flex flex-wrap items-start justify-between gap-2.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Operatör Bazlı Günlük Çalışma Süreleri (Vardiya Bazlı)
                </h3>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Hangi operatörün hangi vardiyada toplam kaç saat çalıştığını gösterir (kapanan, devredilen ve yardımcı müdahaleler dahil).
                </p>
              </div>

              {/* Day scope segmented control */}
              <div className="inline-flex rounded-lg border border-white/10 bg-[#0D1013] p-0.5">
                {(
                  [
                    { id: 'today', label: 'Bugün' },
                    { id: 'yesterday', label: 'Dün' },
                    { id: 'all', label: 'Tümü' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setPerfDayFilter(item.id)}
                    className={`min-h-[32px] rounded-md px-3 text-[11px] font-bold transition-colors ${
                      perfDayFilter === item.id
                        ? 'bg-[#22D3EE] text-[#070A0D]'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
            </div>

            {/* 3 Shift Summary Filter Cards */}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
              {SHIFT_BUCKETS.map((shift) => {
                const stat = shiftTotalsSummary[shift.key];
                const isSelected = perfShiftFilter === shift.key;
                return (
                  <button
                    key={shift.key}
                    type="button"
                    onClick={() =>
                      setPerfShiftFilter((prev) => (prev === shift.key ? 'all' : shift.key))
                    }
                    className={`rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? shift.activeBorder
                        : 'border-white/10 bg-[#0D1013] hover:border-white/25'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className={`text-xs font-bold ${shift.accentText}`}>
                        {shift.label}
                      </span>
                      <span className="font-mono text-[10px] text-zinc-500">
                        {shift.hours}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-baseline justify-between gap-2">
                      <span className="font-mono text-base font-bold tabular-nums text-white">
                        {formatTrDuration(stat.minutes)}
                      </span>
                      <span className="font-mono text-[11px] text-zinc-400">
                        {stat.opCount} op · {stat.sessions} oturum
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setPerfShiftFilter('all')}
                  className={`min-h-[30px] rounded-lg border px-2.5 font-semibold transition-colors ${
                    perfShiftFilter === 'all'
                      ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
                      : 'border-white/10 bg-[#0D1013] text-zinc-400 hover:text-white'
                  }`}
                >
                  Tüm Vardiyalar
                </button>
                {SHIFT_BUCKETS.map((shift) => (
                  <button
                    key={shift.key}
                    type="button"
                    onClick={() => setPerfShiftFilter(shift.key)}
                    className={`min-h-[30px] rounded-lg border px-2.5 font-semibold transition-colors ${
                      perfShiftFilter === shift.key
                        ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-[#22D3EE]'
                        : 'border-white/10 bg-[#0D1013] text-zinc-400 hover:text-white'
                    }`}
                  >
                    {shift.shortLabel}
                  </button>
                ))}
              </div>
              {excludedLogCount > 0 && (
                <span className="font-mono text-zinc-500">
                  Alt sınır altı {excludedLogCount} kısa kayıt hariç
                </span>
              )}
            </div>

            {operatorSummary.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-[#0D1013] px-4 py-8 text-center space-y-2">
                <p className="text-xs text-zinc-400">
                  {perfDayFilter === 'today'
                    ? 'Bugün için bu vardiyada tamamlanan veya devredilen çalışma kaydı henüz yok.'
                    : perfDayFilter === 'yesterday'
                      ? 'Dün için bu vardiyada kayıt bulunamadı.'
                      : 'Henüz belirlenen süreyi karşılayan müdahale performans logu yok.'}
                </p>
                {perfDayFilter !== 'all' && filteredPerformanceLogs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPerfDayFilter('all');
                      setPerfShiftFilter('all');
                    }}
                    className="inline-flex min-h-[34px] items-center rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/10 px-3 text-xs font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/20"
                  >
                    Tüm Kayıtları Göster ({filteredPerformanceLogs.length})
                  </button>
                )}
              </div>
            ) : (
              <>
                <p className="text-[11px] text-zinc-400">
                  Saat saat çalışma, çay ve yemek molası ayrıntılı dökümünü görmek için operatör satırına tıklayın.
                </p>

                {/* Phone-optimized stacked shift-separated performance cards */}
                <div className="space-y-2 sm:hidden">
                  {operatorSummary.map((row) => {
                    const shownMinutes =
                      perfShiftFilter === 'all' ? row.totalMinutes : row.shifts[perfShiftFilter];
                    const shownPrimary =
                      perfShiftFilter === 'all'
                        ? row.primaryMinutes
                        : row.shiftPrimary[perfShiftFilter];
                    const shownHelper =
                      perfShiftFilter === 'all'
                        ? row.helperMinutes
                        : row.shiftHelper[perfShiftFilter];
                    const shownCount =
                      perfShiftFilter === 'all' ? row.count : row.shiftCount[perfShiftFilter];
                    const showLive =
                      row.liveMinutes > 0 &&
                      (perfShiftFilter === 'all' || row.liveShift === perfShiftFilter);
                    const breakSummary = operatorBreakSummaryMap.get(row.key);

                    return (
                      <button
                        key={row.key}
                        type="button"
                        onClick={() => setSelectedBreakdownOp({ key: row.key, name: row.name })}
                        className="w-full rounded-xl border border-white/10 bg-[#0D1013] p-3 space-y-2 text-left transition-colors hover:border-[#22D3EE]/40 active:scale-[0.99]"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <span className="text-sm font-bold text-white truncate block" title={row.name}>
                              {formatShortOperatorName(row.name)}
                            </span>
                            {showLive && (
                              <span className="inline-block font-mono text-[10px] font-semibold text-emerald-400">
                                +{formatTrDuration(row.liveMinutes)} canlı devam ediyor
                              </span>
                            )}
                            {breakSummary && breakSummary.totalBreakCount > 0 && (
                              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-amber-300">
                                <Coffee className="h-3 w-3 shrink-0" aria-hidden="true" />
                                <span>
                                  {breakSummary.totalBreakCount} mola ·{' '}
                                  {formatTrDuration(breakSummary.totalBreakMinutes)}
                                </span>
                              </span>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-1.5">
                            <span className="font-mono text-sm font-bold tabular-nums text-[#22D3EE]">
                              {formatTrDuration(shownMinutes)}
                            </span>
                            <ChevronRight className="h-4 w-4 text-zinc-500" aria-hidden="true" />
                          </div>
                        </div>

                        {perfShiftFilter === 'all' && (
                          <div className="grid grid-cols-3 gap-1.5 font-mono text-[10px]">
                            <div className="rounded-lg border border-white/10 bg-[#14171A] px-2 py-1.5">
                              <div className="text-indigo-300">1. Vrd 00-08</div>
                              <div className={`mt-0.5 font-bold ${row.shifts.v1 > 0 ? 'text-white' : 'text-zinc-600'}`}>
                                {row.shifts.v1 > 0 ? formatTrDuration(row.shifts.v1) : '—'}
                              </div>
                            </div>
                            <div className="rounded-lg border border-white/10 bg-[#14171A] px-2 py-1.5">
                              <div className="text-[#22D3EE]">2. Vrd 08-16</div>
                              <div className={`mt-0.5 font-bold ${row.shifts.v2 > 0 ? 'text-white' : 'text-zinc-600'}`}>
                                {row.shifts.v2 > 0 ? formatTrDuration(row.shifts.v2) : '—'}
                              </div>
                            </div>
                            <div className="rounded-lg border border-white/10 bg-[#14171A] px-2 py-1.5">
                              <div className="text-amber-300">3. Vrd 16-00</div>
                              <div className={`mt-0.5 font-bold ${row.shifts.v3 > 0 ? 'text-white' : 'text-zinc-600'}`}>
                                {row.shifts.v3 > 0 ? formatTrDuration(row.shifts.v3) : '—'}
                              </div>
                            </div>
                          </div>
                        )}

                        <div className="flex items-center justify-between gap-2 font-mono text-[11px] text-zinc-400">
                          <span>Ana: {formatTrDuration(shownPrimary)}</span>
                          <span>Yrd: {formatTrDuration(shownHelper)}</span>
                          <span>{shownCount} oturum · Döküm →</span>
                        </div>
                      </button>
                    );
                  })}
                </div>

                {/* Tablet / Desktop shift-separated table */}
                <div className="hidden overflow-x-auto sm:block">
                  <table className="w-full text-left text-xs">
                    <thead className="border-b border-white/10 text-zinc-400">
                      <tr>
                        <th className="py-2 pr-3 font-semibold">Operatör Adı</th>
                        {perfShiftFilter === 'all' ? (
                          <>
                            <th className="py-2 px-2.5 font-semibold text-right text-indigo-300">
                              1. Vardiya
                              <div className="font-mono text-[10px] font-normal text-zinc-500">00:00–08:00</div>
                            </th>
                            <th className="py-2 px-2.5 font-semibold text-right text-[#22D3EE]">
                              2. Vardiya
                              <div className="font-mono text-[10px] font-normal text-zinc-500">08:00–16:00</div>
                            </th>
                            <th className="py-2 px-2.5 font-semibold text-right text-amber-300">
                              3. Vardiya
                              <div className="font-mono text-[10px] font-normal text-zinc-500">16:00–00:00</div>
                            </th>
                            <th className="py-2 px-3 font-semibold text-right">Günlük Toplam</th>
                          </>
                        ) : (
                          <th className="py-2 px-3 font-semibold text-right">
                            {SHIFT_BUCKETS.find((s) => s.key === perfShiftFilter)?.label}
                          </th>
                        )}
                        <th className="py-2 px-2.5 font-semibold text-right">Ana / Yrd</th>
                        <th className="py-2 pl-2.5 font-semibold text-right">Oturum</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/10">
                      {operatorSummary.map((row) => {
                        const shownMinutes =
                          perfShiftFilter === 'all' ? row.totalMinutes : row.shifts[perfShiftFilter];
                        const shownPrimary =
                          perfShiftFilter === 'all'
                            ? row.primaryMinutes
                            : row.shiftPrimary[perfShiftFilter];
                        const shownHelper =
                          perfShiftFilter === 'all'
                            ? row.helperMinutes
                            : row.shiftHelper[perfShiftFilter];
                        const shownCount =
                          perfShiftFilter === 'all' ? row.count : row.shiftCount[perfShiftFilter];
                        const showLive =
                          row.liveMinutes > 0 &&
                          (perfShiftFilter === 'all' || row.liveShift === perfShiftFilter);
                        const breakSummary = operatorBreakSummaryMap.get(row.key);

                        return (
                          <tr
                            key={row.key}
                            tabIndex={0}
                            role="button"
                            title="Ayrıntılı çalışma ve mola dökümünü aç"
                            onClick={() =>
                              setSelectedBreakdownOp({ key: row.key, name: row.name })
                            }
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                setSelectedBreakdownOp({ key: row.key, name: row.name });
                              }
                            }}
                            className="cursor-pointer transition-colors hover:bg-white/[0.04]"
                          >
                            <td className="py-2.5 pr-3 font-semibold text-white" title={row.name}>
                              <div className="flex items-center gap-1.5">
                                <span className="underline-offset-2 hover:underline">
                                  {formatShortOperatorName(row.name)}
                                </span>
                                <ChevronRight className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
                              </div>
                              {showLive && (
                                <div className="font-mono text-[10px] font-semibold text-emerald-400">
                                  +{formatTrDuration(row.liveMinutes)} canlı ({getShiftShortLabel(row.liveShift!)})
                                </div>
                              )}
                              {breakSummary && breakSummary.totalBreakCount > 0 && (
                                <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10px] font-semibold text-amber-300/90">
                                  <Coffee className="h-3 w-3 shrink-0" aria-hidden="true" />
                                  <span>
                                    {breakSummary.totalBreakCount} mola ·{' '}
                                    {formatTrDuration(breakSummary.totalBreakMinutes)}
                                  </span>
                                </div>
                              )}
                            </td>
                            {perfShiftFilter === 'all' ? (
                              <>
                                <td
                                  className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${
                                    row.shifts.v1 > 0 ? 'font-semibold text-indigo-200' : 'text-zinc-600'
                                  }`}
                                >
                                  {row.shifts.v1 > 0 ? formatTrDuration(row.shifts.v1) : '—'}
                                </td>
                                <td
                                  className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${
                                    row.shifts.v2 > 0 ? 'font-semibold text-cyan-200' : 'text-zinc-600'
                                  }`}
                                >
                                  {row.shifts.v2 > 0 ? formatTrDuration(row.shifts.v2) : '—'}
                                </td>
                                <td
                                  className={`py-2.5 px-2.5 text-right font-mono tabular-nums ${
                                    row.shifts.v3 > 0 ? 'font-semibold text-amber-200' : 'text-zinc-600'
                                  }`}
                                >
                                  {row.shifts.v3 > 0 ? formatTrDuration(row.shifts.v3) : '—'}
                                </td>
                                <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#22D3EE]">
                                  {formatTrDuration(shownMinutes)}
                                </td>
                              </>
                            ) : (
                              <td className="py-2.5 px-3 text-right font-mono font-bold tabular-nums text-[#22D3EE]">
                                {formatTrDuration(shownMinutes)}
                              </td>
                            )}
                            <td className="py-2.5 px-2.5 text-right font-mono text-[11px] tabular-nums text-zinc-300">
                              <span>{formatTrDuration(shownPrimary)}</span>
                              {shownHelper > 0 && (
                                <span className="text-zinc-500"> / {formatTrDuration(shownHelper)}</span>
                              )}
                            </td>
                            <td className="py-2.5 pl-2.5 text-right font-mono tabular-nums text-zinc-400">
                              {shownCount}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot className="border-t border-white/15 bg-white/[0.03] font-mono text-xs">
                      <tr>
                        <td className="py-2.5 pr-3 font-sans font-bold text-zinc-200">
                          Vardiya Toplamı
                        </td>
                        {perfShiftFilter === 'all' ? (
                          <>
                            <td className="py-2.5 px-2.5 text-right font-bold tabular-nums text-indigo-300">
                              {formatTrDuration(shiftTotalsSummary.v1.minutes)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-bold tabular-nums text-[#22D3EE]">
                              {formatTrDuration(shiftTotalsSummary.v2.minutes)}
                            </td>
                            <td className="py-2.5 px-2.5 text-right font-bold tabular-nums text-amber-300">
                              {formatTrDuration(shiftTotalsSummary.v3.minutes)}
                            </td>
                            <td className="py-2.5 px-3 text-right font-bold tabular-nums text-white">
                              {formatTrDuration(shiftTotalsSummary.grandTotal)}
                            </td>
                          </>
                        ) : (
                          <td className="py-2.5 px-3 text-right font-bold tabular-nums text-white">
                            {formatTrDuration(shiftTotalsSummary[perfShiftFilter].minutes)}
                          </td>
                        )}
                        <td className="py-2.5 px-2.5 text-right text-zinc-500">—</td>
                        <td className="py-2.5 pl-2.5 text-right font-bold tabular-nums text-zinc-300">
                          {perfShiftFilter === 'all'
                            ? dayFilteredPerformanceLogs.length
                            : shiftTotalsSummary[perfShiftFilter].sessions}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
              </>
            )}
          </section>

          {displayedRecentLogs.length > 0 && (
            <section className="rounded-xl border border-white/10 bg-[#14171A] p-4">
              <h3 className="text-sm font-bold text-white">
                Son Müdahale Logları ({displayedRecentLogs.length})
              </h3>
              <div className="mt-2 divide-y divide-white/10 text-xs">
                {displayedRecentLogs.slice(0, 25).map((log) => {
                  const shiftKey = resolvePerformanceLogShift(log);
                  return (
                    <div key={log.id} className="flex items-center justify-between gap-2 py-2.5">
                      <div className="min-w-0">
                        <span className="font-semibold text-white" title={log.operator}>
                          {formatShortOperatorName(log.operator)}
                        </span>
                        <span className="mx-1.5 text-zinc-600">·</span>
                        <span className="text-zinc-300">{log.action}</span>
                        <div className="text-[11px] text-zinc-500 truncate">
                          {log.machine} · {log.role} · {getShiftShortLabel(shiftKey)}
                          {log.createdAt ? ` · ${formatTrTime(log.createdAt)}` : ''}
                        </div>
                      </div>
                      <span className="shrink-0 font-mono font-bold tabular-nums text-[#22D3EE]">
                        {formatTrDuration(log.minutes)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {selectedOperatorBreakdown && (
            <OperatorBreakdownModal
              breakdown={selectedOperatorBreakdown}
              discipline={selectedBreakdownDiscipline}
              dayFilter={perfDayFilter}
              shiftFilter={perfShiftFilter}
              onClose={() => setSelectedBreakdownOp(null)}
            />
          )}
        </div>
      )}

      {/* TAB 4: ADMIN MESSAGE MODERATION & GOOGLE SHEETS SYNC */}
      {subTab === 'messages' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Ekip Mesajları Denetimi (Gör & Sil)
                </h3>
                <p className="mt-0.5 text-[11px] text-zinc-400">
                  Sohbet mesajları otomatik silinmez; yalnızca Admin tek tek veya toplu silebilir.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-xs tabular-nums text-zinc-400">
                  {messages.length} mesaj
                </span>
                {messages.length > 0 && !confirmClearAllMessages && (
                  <button
                    type="button"
                    onClick={() => setConfirmClearAllMessages(true)}
                    className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-950/40 px-2.5 text-xs font-semibold text-red-300 hover:bg-red-900/50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tüm Sohbeti Sil</span>
                  </button>
                )}
              </div>
            </div>

            {confirmClearAllMessages && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-3 py-2.5 text-xs text-red-100">
                <span>Tüm ekip sohbet mesajları kalıcı olarak silinsin mi?</span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={clearingAllMessages}
                    onClick={() => setConfirmClearAllMessages(false)}
                    className="min-h-[32px] rounded-lg border border-white/15 bg-white/5 px-2.5 font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                  >
                    Vazgeç
                  </button>
                  <button
                    type="button"
                    disabled={clearingAllMessages}
                    onClick={async () => {
                      setClearingAllMessages(true);
                      try {
                        await onDeleteAllMessages();
                        setConfirmClearAllMessages(false);
                      } finally {
                        setClearingAllMessages(false);
                      }
                    }}
                    className="min-h-[32px] rounded-lg bg-red-600 px-3 font-bold text-white hover:bg-red-500 disabled:opacity-50"
                  >
                    {clearingAllMessages ? 'Siliniyor...' : 'Evet, Tümünü Sil'}
                  </button>
                </div>
              </div>
            )}

            {messages.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-400">
                Kayıtlı ekip mesajı bulunmuyor.
              </p>
            ) : (
              <div className="max-h-[420px] divide-y divide-white/10 overflow-y-auto">
                {[...messages].reverse().map((msg) => {
                  const datePrefix =
                    msg.createdAt && !isSameLocalDay(msg.createdAt, new Date())
                      ? `${String(msg.createdAt.getDate()).padStart(2, '0')}.${String(msg.createdAt.getMonth() + 1).padStart(2, '0')} `
                      : '';
                  const normDisc = msg.senderDiscipline
                    .trim()
                    .replace(/[İı]/g, 'i')
                    .toLowerCase();
                  const isAdminRow =
                    normDisc === 'admin' || normDisc === 'yönetici' || normDisc === 'yonetici';
                  return (
                    <div
                      key={msg.id}
                      className={`flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-0 ${
                        isAdminRow
                          ? 'my-1 rounded-lg border border-amber-400/30 border-l-4 border-l-amber-400 bg-[#241B0A]/80 px-3'
                          : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-white">
                          <span className={isAdminRow ? 'text-amber-200 font-bold' : ''}>
                            {formatShortOperatorName(msg.senderName)}
                          </span>
                          {isAdminRow && (
                            <span className="inline-flex items-center rounded border border-amber-400/45 bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              ADMIN
                            </span>
                          )}
                          <span className="font-normal text-zinc-400">
                            {isAdminRow ? '· ' : `· ${msg.senderDiscipline} · `}
                            {msg.createdAt ? `${datePrefix}${formatTrTime(msg.createdAt)}` : ''}
                          </span>
                        </div>
                        {msg.machine && (
                          <div className="font-mono text-[11px] text-[#22D3EE]">
                            {msg.machine}
                          </div>
                        )}
                        <p className={`mt-1 text-xs break-words ${isAdminRow ? 'text-white' : 'text-zinc-300'}`}>
                          {msg.text}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void onDeleteMessage(msg.id)}
                        aria-label="Mesajı sil"
                        className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-lg border border-red-500/35 bg-red-950/40 text-red-400 hover:bg-red-900/50"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-4">
            <div className="flex items-center gap-2 text-sm font-bold text-white">
              <FileSpreadsheet className="h-4 w-4 text-emerald-400" aria-hidden="true" />
              <span>Google Sheets (Şifresiz Canlı Bağlantı)</span>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-3 text-xs text-zinc-300 space-y-1">
              <div>
                Hedef Dosya ID: <span className="font-mono break-all text-zinc-100">{spreadsheetId}</span>
              </div>
              <div>
                Kapanış Sekmesi: <strong className="text-white">{ARCHIVE_SHEET_NAME}</strong> (A–P sütunları)
              </div>
              <div>
                Referans Sekmesi: <strong className="text-white">{REFERENCE_SHEET_NAME}</strong> (
                {referenceLists.source === 'sheets'
                  ? 'Otomatik canlı bağlı'
                  : 'Varsayılan listeler aktif'}
                )
              </div>
              <div>
                Yüklü Seçenekler: {referenceLists.sheetOperators.length} Operatör ·{' '}
                {referenceLists.faultReasons.length} Arıza Nedeni ·{' '}
                {referenceLists.downtimeReasons.length} Duruş Nedeni
              </div>
              <div>
                Kapanan Arıza Arşivi: <strong className="text-white">{archivedFaults.length}</strong> kayıt
                {pendingArchiveCount > 0 ? (
                  <span className="text-amber-300"> ({pendingArchiveCount} kayıt Sheets gönderimi bekliyor)</span>
                ) : (
                  ''
                )}
              </div>
            </div>

            <button
              type="button"
              disabled={syncingSheets}
              onClick={() => void handleSync()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-xs font-bold text-[#070A0D] hover:bg-emerald-300 disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${syncingSheets ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>
                {syncingSheets
                  ? 'Senkronize ediliyor...'
                  : '"veri" Sekmesinden Operatörleri & Listeleri Çek'}
              </span>
            </button>

            {/* Passwordless Apps Script Web App URL Setup */}
            <div className="border-t border-white/10 pt-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-white">
                  Otomatik Sheets Yazma (ariza-giris · Google Girişi İstemez)
                </div>
                <span
                  className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                    sheetsWebhookUrl ? 'text-emerald-400' : 'text-amber-400'
                  }`}
                >
                  {sheetsWebhookUrl ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Bağlı</span>
                    </>
                  ) : (
                    <>
                      <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Kurulum Bekliyor</span>
                    </>
                  )}
                </span>
              </div>

              <ol className="list-decimal pl-4 space-y-1 text-[11px] leading-relaxed text-zinc-400">
                <li>
                  <strong className="text-zinc-200">ariza-takip-sistemi</strong> tablosunda <em>Uzantılar → Apps Script</em> açın, içindeki eski kodu silip aşağıdaki kodu yapıştırın ve kaydedin.
                </li>
                <li>
                  Sağ üstten <strong className="text-zinc-200">Dağıt → Yeni dağıtım</strong> seçin, tür olarak <strong className="text-zinc-200">Web uygulaması</strong> seçin.
                </li>
                <li>
                  <strong className="text-zinc-200">Yürütme kullanıcısı: Ben</strong>, <strong className="text-zinc-200">Erişim sahibi: Herkes</strong> yapıp <strong className="text-zinc-200">Dağıt</strong> butonuna basın ve izin verin.
                </li>
                <li>
                  Oluşan <code className="text-[#22D3EE]">https://script.google.com/macros/s/.../exec</code> adresini aşağıya yapıştırıp <strong className="text-zinc-200">Kaydet & Bağla</strong> butonuna basın.
                </li>
              </ol>

              <div className="flex flex-col gap-2 sm:flex-row">
                <input
                  type="url"
                  value={webhookInput}
                  onChange={(e) => {
                    setWebhookInput(e.target.value);
                    setWebhookFeedback(null);
                  }}
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
                />
                <div className="flex gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={testingWebhook || !webhookInput.trim()}
                    onClick={async () => {
                      setTestingWebhook(true);
                      setWebhookFeedback(null);
                      try {
                        const res = await testSheetsWebhook(webhookInput);
                        if (res.ok) {
                          setBridgeSecurityStatus({
                            configured: Boolean(res.bridgeSecretConfigured),
                            warning: res.securityWarning ?? null,
                          });
                          setWebhookFeedback({
                            type: 'success',
                            text: `Bağlantı başarılı! Hedef sekme: ${res.sheet || ARCHIVE_SHEET_NAME}${
                              res.nextRow ? ` · Sonraki yazılacak satır: ${res.nextRow}` : ''
                            }`,
                          });
                        } else {
                          setWebhookFeedback({
                            type: 'error',
                            text: res.error || 'Bağlantı doğrulanamadı.',
                          });
                        }
                      } finally {
                        setTestingWebhook(false);
                      }
                    }}
                    className="min-h-[44px] rounded-xl border border-white/15 bg-[#0D1013] px-3.5 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
                  >
                    {testingWebhook ? 'Test...' : 'Test Et'}
                  </button>
                  <button
                    type="button"
                    disabled={savingWebhook}
                    onClick={async () => {
                      setSavingWebhook(true);
                      setWebhookFeedback(null);
                      try {
                        const cleaned = webhookInput.trim();
                        if (cleaned) {
                          const testRes = await testSheetsWebhook(cleaned);
                          if (!testRes.ok) {
                            setWebhookFeedback({
                              type: 'error',
                              text: testRes.error || 'Adres doğrulanamadı.',
                            });
                            return;
                          }
                          setBridgeSecurityStatus({
                            configured: Boolean(testRes.bridgeSecretConfigured),
                            warning: testRes.securityWarning ?? null,
                          });
                        }
                        await onSaveSheetsWebhookUrl(cleaned);
                        if (cleaned) {
                          setWebhookFeedback({
                            type: 'success',
                            text: 'Adres doğrulandı ve tüm cihazlar için kaydedildi.',
                          });
                        }
                      } finally {
                        setSavingWebhook(false);
                      }
                    }}
                    className="min-h-[44px] rounded-xl bg-[#22D3EE] px-4 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-50"
                  >
                    {savingWebhook ? 'Kaydediliyor...' : 'Kaydet & Bağla'}
                  </button>
                </div>
              </div>

              {webhookFeedback && (
                <div
                  role="alert"
                  className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                    webhookFeedback.type === 'success'
                      ? 'border-emerald-400/35 bg-emerald-950/50 text-emerald-200'
                      : 'border-red-500/40 bg-red-950/50 text-red-200'
                  }`}
                >
                  {webhookFeedback.text}
                </div>
              )}

              {/* Optional BRIDGE_SECRET status & client secret configuration */}
              <div
                className={`rounded-xl border p-3 space-y-2.5 ${
                  bridgeSecurityStatus?.configured
                    ? 'border-emerald-400/30 bg-emerald-950/20'
                    : 'border-amber-400/35 bg-amber-950/25'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold">
                    {bridgeSecurityStatus?.configured ? (
                      <>
                        <ShieldCheck className="h-4 w-4 text-emerald-400 shrink-0" aria-hidden="true" />
                        <span className="text-emerald-200">Köprü Paylaşımlı Anahtarı (BRIDGE_SECRET) Aktif</span>
                      </>
                    ) : (
                      <>
                        <ShieldAlert className="h-4 w-4 text-amber-400 shrink-0" aria-hidden="true" />
                        <span className="text-amber-200">Güvenlik Uyarısı: BRIDGE_SECRET Tanımlı Değil</span>
                      </>
                    )}
                  </div>
                  <span
                    className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase ${
                      bridgeSecurityStatus?.configured
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-amber-500/20 text-amber-300'
                    }`}
                  >
                    {bridgeSecurityStatus === null
                      ? 'Kontrol Edilmedi'
                      : bridgeSecurityStatus.configured
                        ? 'Korumalı'
                        : 'Opsiyonel Koruma'}
                  </span>
                </div>

                {!bridgeSecurityStatus?.configured && (
                  <p className="text-[11px] leading-relaxed text-amber-100/85">
                    {bridgeSecurityStatus?.warning ||
                      'Apps Script köprüsünde BRIDGE_SECRET tanımlı değil. Mevcut sistem çalışmaya devam eder; ancak /exec adresini bilen herkes yazma/bildirim isteği gönderebilir. Korumayı açmak için Apps Script → Proje Ayarları → Komut Dosyası Özellikleri bölümüne BRIDGE_SECRET ekleyip aynı anahtarı aşağıya kaydedin.'}
                  </p>
                )}

                <div className="flex flex-col gap-2 sm:flex-row">
                  <div className="relative flex-1">
                    <KeyRound
                      className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
                      aria-hidden="true"
                    />
                    <input
                      type="password"
                      autoComplete="off"
                      value={bridgeSecretInput}
                      onChange={(e) => {
                        setBridgeSecretInput(e.target.value);
                        setBridgeSecretFeedback(null);
                      }}
                      placeholder="Bu cihaz için BRIDGE_SECRET (isteğe bağlı)"
                      className="min-h-[40px] w-full rounded-lg border border-white/10 bg-[#0D1013] pl-8 pr-3 text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
                    />
                  </div>
                  <div className="flex gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setClientBridgeSecret(bridgeSecretInput);
                        setBridgeSecretFeedback(
                          bridgeSecretInput.trim()
                            ? 'Köprü anahtarı bu cihaza kaydedildi (tüm POST isteklerine eklenir).'
                            : 'Bu cihazdaki köprü anahtarı temizlendi.',
                        );
                      }}
                      className="min-h-[40px] rounded-lg border border-white/15 bg-white/10 px-3 text-xs font-semibold text-white hover:bg-white/15"
                    >
                      Anahtarı Kaydet
                    </button>
                    {bridgeSecretInput.trim() && (
                      <button
                        type="button"
                        onClick={() => {
                          setBridgeSecretInput('');
                          setClientBridgeSecret('');
                          setBridgeSecretFeedback('Bu cihazdaki köprü anahtarı temizlendi.');
                        }}
                        className="min-h-[40px] rounded-lg border border-white/10 bg-[#0D1013] px-2.5 text-xs font-semibold text-zinc-400 hover:text-white"
                      >
                        Temizle
                      </button>
                    )}
                  </div>
                </div>

                {bridgeSecretFeedback && (
                  <p className="text-[11px] font-medium text-[#22D3EE]">{bridgeSecretFeedback}</p>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(APPS_SCRIPT_BRIDGE_CODE);
                      setCopiedScript(true);
                      window.setTimeout(() => setCopiedScript(false), 2500);
                    } catch {
                      setShowScriptCode(true);
                    }
                  }}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-white/10 px-3.5 text-xs font-semibold text-white hover:bg-white/15"
                >
                  <Copy className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
                  <span>{copiedScript ? 'Kod Kopyalandı!' : 'Apps Script Kodunu Kopyala'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowScriptCode((prev) => !prev)}
                  className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-[#0D1013] px-3.5 text-xs font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
                >
                  <span>{showScriptCode ? 'Kodu Gizle' : 'Kodu Göster'}</span>
                </button>

                {pendingArchiveCount > 0 && sheetsWebhookUrl && (
                  <button
                    type="button"
                    disabled={pushingArchives}
                    onClick={async () => {
                      setPushingArchives(true);
                      try {
                        await onPushPendingArchives();
                      } finally {
                        setPushingArchives(false);
                      }
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#22D3EE] px-3.5 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {pushingArchives
                        ? 'Gönderiliyor...'
                        : `Bekleyen ${pendingArchiveCount} Kaydı Sheets’e Gönder`}
                    </span>
                  </button>
                )}

                {archivedFaults.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      exportArchivedRowsToCsv(archivedFaults.map((a) => a.row))
                    }
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-white/15 bg-[#0D1013] px-3.5 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Excel/CSV İndir ({archivedFaults.length})</span>
                  </button>
                )}
              </div>

              {showScriptCode && (
                <pre className="max-h-60 overflow-auto rounded-xl border border-white/10 bg-black p-3 font-mono text-[11px] leading-relaxed text-zinc-200 select-all">
                  {APPS_SCRIPT_BRIDGE_CODE}
                </pre>
              )}

              {/* Option B: Free Lock-Screen Firebase Push Notifications (Google Apps Script + FCM) */}
              <div className="border-t border-white/10 pt-3 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-white">
                    <BellRing className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                    <span>Kilit Ekranı Arıza Bildirimleri (Ücretsiz Firebase Push)</span>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
                      pushSettings.vapidKey && sheetsWebhookUrl
                        ? 'text-emerald-400'
                        : 'text-amber-400'
                    }`}
                  >
                    {pushSettings.vapidKey && sheetsWebhookUrl ? (
                      <>
                        <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          {pushMode === 'fcm'
                            ? 'Bu Cihazda Aktif (FCM)'
                            : 'VAPID & Köprü Kayıtlı'}
                        </span>
                      </>
                    ) : (
                      <>
                        <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Kurulum Bekliyor</span>
                      </>
                    )}
                  </span>
                </div>

                <p className="text-[11px] leading-relaxed text-zinc-400">
                  Kartsız ve tamamen ücretsiz çalışır. Yeni arıza geldiğinde (kapalıyken her dakika kontrol edilir) <strong className="text-zinc-200">Arıza Bildirimi</strong>, sohbete mesaj yazıldığında (içerik göstermeden yalnızca “yeni mesaj var” uyarısı) <strong className="text-zinc-200">Sistem Mesajı</strong> başlığıyla bildirim gider. Görev atama bildirimleri kapalıdır.
                </p>

                <ol className="list-decimal pl-4 space-y-1.5 text-[11px] leading-relaxed text-zinc-400">
                  <li>
                    <strong className="text-zinc-200">Firebase Console</strong> → <code className="text-[#22D3EE]">arizabildirim-89dfa</code> → <em>Project Settings → Cloud Messaging → Web Push certificates</em> → <strong className="text-zinc-200">Generate key pair</strong> yapıp çıkan <strong className="text-zinc-200">VAPID anahtarını</strong> aşağıya yapıştırıp kaydedin.
                  </li>
                  <li>
                    Aynı ekranda <em>Service accounts</em> sekmesinden <strong className="text-zinc-200">Generate new private key</strong> ile JSON dosyasını indirin.
                  </li>
                  <li>
                    Google Sheets → <em>Uzantılar → Apps Script</em> içinde yukarıdaki <strong className="text-zinc-200">güncel kodu</strong> yapıştırıp kaydedin. Sol menüden <strong className="text-zinc-200">Proje Ayarları → Komut Dosyası Özellikleri</strong> bölümüne Özellik adı <code className="text-[#22D3EE]">FIREBASE_SERVICE_ACCOUNT_JSON</code>, değer olarak indirdiğiniz JSON dosyasının tamamını yapıştırıp kaydedin.
                  </li>
                  <li>
                    Apps Script’te <strong className="text-zinc-200">Dağıt → Dağıtımları yönet → Yeni sürüm</strong> ile Web Uygulamasını güncelleyin. Son olarak üstteki fonksiyon listesinden <code className="text-[#22D3EE]">kurulumBildirimTetikleyici</code> seçip 1 kez <strong className="text-zinc-200">Çalıştır</strong> deyin (program kapalıyken her dakika yeni arızaları otomatik kontrol eder).
                  </li>
                </ol>

                <div className="space-y-2">
                  <label className="block text-[11px] font-semibold text-zinc-300">
                    Firebase Web Push VAPID Anahtarı (Public Key)
                  </label>
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <input
                      type="text"
                      value={vapidInput}
                      onChange={(e) => {
                        setVapidInput(e.target.value);
                        setPushFeedback(null);
                      }}
                      placeholder="BEl62iUYgUivxIkv69yViEuiBIa-Ib9..."
                      className="min-h-[44px] flex-1 rounded-xl border border-white/10 bg-[#0D1013] px-3 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
                    />
                    <button
                      type="button"
                      disabled={savingPush}
                      onClick={async () => {
                        setSavingPush(true);
                        setPushFeedback(null);
                        try {
                          await onSavePushSettings({
                            vapidKey: vapidInput.trim(),
                            enabled: pushEnabledInput,
                          });
                          setPushFeedback({
                            type: 'success',
                            text: 'VAPID anahtarı kaydedildi. Operatörler üstteki zil simgesine dokunarak kilit ekranı bildirimini açabilir.',
                          });
                        } catch (err) {
                          setPushFeedback({
                            type: 'error',
                            text: err instanceof Error ? err.message : 'VAPID kaydedilemedi.',
                          });
                        } finally {
                          setSavingPush(false);
                        }
                      }}
                      className="min-h-[44px] shrink-0 rounded-xl bg-[#22D3EE] px-4 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-50"
                    >
                      {savingPush ? 'Kaydediliyor...' : 'VAPID Kaydet'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void onEnablePushOnThisDevice()}
                    className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-xl px-3.5 text-xs font-semibold ${
                      pushPermission === 'granted' && pushMode === 'fcm'
                        ? 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
                        : 'bg-white/10 text-white hover:bg-white/15'
                    }`}
                  >
                    <BellRing className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
                    <span>
                      {pushPermission === 'granted' && pushMode === 'fcm'
                        ? 'Bu Cihazda Kayıtlı (Yenile)'
                        : 'Bu Cihazda Bildirimi Aç'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={testingPush || !sheetsWebhookUrl}
                    onClick={async () => {
                      setTestingPush(true);
                      setPushFeedback(null);
                      try {
                        const res = await onSendTestPush();
                        if (res.ok) {
                          if ((res.tokensCount ?? 0) === 0 && (res.sent ?? 0) === 0) {
                            setPushFeedback({
                              type: 'error',
                              text: 'Kayıtlı cihaz bulunamadı. Önce VAPID anahtarını kaydedip "Bu Cihazda Bildirimi Aç" butonuna basın.',
                            });
                          } else {
                            setPushFeedback({
                              type: 'success',
                              text: `Test bildirimi gönderildi! (${res.sent ?? 1} başarılı${
                                res.failed ? `, ${res.failed} başarısız` : ''
                              })`,
                            });
                          }
                        } else {
                          setPushFeedback({
                            type: 'error',
                            text: res.error || 'Test bildirimi gönderilemedi. Apps Script ayarlarını kontrol edin.',
                          });
                        }
                      } finally {
                        setTestingPush(false);
                      }
                    }}
                    className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-[#22D3EE]/35 bg-[#22D3EE]/12 px-3.5 text-xs font-bold text-[#22D3EE] hover:bg-[#22D3EE]/20 disabled:opacity-50"
                  >
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{testingPush ? 'Gönderiliyor...' : 'Test Bildirimi Gönder'}</span>
                  </button>

                  <label className="ml-auto inline-flex items-center gap-2 text-[11px] font-medium text-zinc-300 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={pushEnabledInput}
                      onChange={async (e) => {
                        const next = e.target.checked;
                        setPushEnabledInput(next);
                        await onSavePushSettings({
                          vapidKey: vapidInput.trim(),
                          enabled: next,
                        });
                      }}
                      className="h-4 w-4 rounded border-white/20 bg-[#0D1013] accent-[#22D3EE]"
                    />
                    <span>Arıza Bildirimleri Açık</span>
                  </label>
                </div>

                {pushFeedback && (
                  <div
                    role="alert"
                    className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                      pushFeedback.type === 'success'
                        ? 'border-emerald-400/35 bg-emerald-950/50 text-emerald-200'
                        : 'border-red-500/40 bg-red-950/50 text-red-200'
                    }`}
                  >
                    {pushFeedback.text}
                  </div>
                )}
              </div>

              {archivedFaults.length > 0 && (
                <div className="border-t border-white/10 pt-3 space-y-2">
                  <div className="text-xs font-bold text-white">
                    Son Kapatılan Arızalar ({archivedFaults.length})
                  </div>
                  <div className="max-h-48 divide-y divide-white/10 overflow-y-auto rounded-xl border border-white/10 bg-[#0D1013] px-3">
                    {archivedFaults.slice(0, 12).map((item) => (
                      <div key={item.id} className="flex items-center justify-between gap-2 py-2 text-xs">
                        <div className="min-w-0">
                          <div className="font-semibold text-white truncate">
                            {item.machine}
                          </div>
                          <div className="text-[11px] text-zinc-400 truncate">
                            {formatShortOperatorName(item.closedBy)} · {item.row[11] || ''} · {item.row[9] || ''}
                          </div>
                        </div>
                        <span
                          className={`shrink-0 font-mono text-[10px] font-semibold ${
                            item.sheetSynced ? 'text-emerald-400' : 'text-amber-400'
                          }`}
                        >
                          {item.sheetSynced ? 'Sheets’te' : 'Bekliyor'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Automatic Daily Firestore Cleanup Card */}
              <div className="border-t border-white/10 pt-3.5 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-bold text-white">
                      Otomatik Günlük Firestore Temizliği
                    </div>
                    <p className="mt-0.5 text-[11px] text-zinc-400">
                      Kapanan arıza logları (Sheets’e aktarıldıktan sonra) ve 2 günden eski performans logları (Bugün + Dün korunur) otomatik silinir. Ekip sohbeti otomatik silinmez, yalnızca Admin tarafından silinir.
                    </p>
                  </div>
                  <span className="shrink-0 rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                    AKTİF
                  </span>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D1013] px-3 py-2.5 text-[11px]">
                  <span className="text-zinc-300">
                    Son otomatik temizlik:{' '}
                    <strong className="font-mono text-white">
                      {dailyCleanupStatus.lastRunDate || 'Henüz çalışmadı'}
                    </strong>
                    {dailyCleanupStatus.lastRunDate && (
                      <span className="text-zinc-400">
                        {' '}
                        ({dailyCleanupStatus.lastDeletedCount} eski kayıt temizlendi)
                      </span>
                    )}
                  </span>

                  <button
                    type="button"
                    disabled={runningCleanup}
                    onClick={async () => {
                      setRunningCleanup(true);
                      try {
                        const res = await onRunDailyCleanupNow();
                        setLastCleanupResult(res);
                      } finally {
                        setRunningCleanup(false);
                      }
                    }}
                    className="inline-flex min-h-[34px] shrink-0 items-center gap-1.5 rounded-lg border border-amber-400/45 bg-amber-500/15 px-3 text-[11px] font-bold text-amber-200 hover:bg-amber-500/25 disabled:opacity-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      {runningCleanup ? 'Temizleniyor...' : 'Eski Kayıtları Şimdi Temizle'}
                    </span>
                  </button>
                </div>

                {lastCleanupResult && lastCleanupResult.errors.length > 0 && (
                  <div className="rounded-xl border border-red-500/45 bg-red-950/35 px-3 py-2.5 text-[11px] text-red-100 space-y-1">
                    <div className="font-bold text-red-300">
                      Temizlik sırasında Firestore yetki / sorgu hatası oluştu:
                    </div>
                    <ul className="list-disc pl-4 space-y-0.5 font-mono text-[10px] text-red-200">
                      {lastCleanupResult.errors.map((err, idx) => (
                        <li key={`${err.step}-${err.code}-${idx}`}>
                          <strong>{err.step}</strong>: {err.code} — {err.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {lastCleanupResult && lastCleanupResult.errors.length === 0 && (
                  <div className="rounded-xl border border-emerald-500/35 bg-emerald-950/25 px-3 py-2 text-[11px] text-emerald-200">
                    Temizlik doğrulandı — Arşiv: <strong>{lastCleanupResult.deletedArchives}</strong> · Performans: <strong>{lastCleanupResult.deletedPerformanceLogs}</strong> · Kapalı Arıza: <strong>{lastCleanupResult.deletedClosedFaults}</strong>
                  </div>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* TAB: MACHINE PHYSICAL QR STICKER REGISTRY */}
      {subTab === 'qr' && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <div className="space-y-4">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!qrMachineInput.trim() || !qrCodeInput.trim()) return;
                setQrSaving(true);
                try {
                  await onSaveMachineQrMapping({
                    machine: qrMachineInput.trim(),
                    costCenter: qrCostCenterInput.trim(),
                    qrCode: qrCodeInput.trim(),
                  });
                  setQrMachineInput('');
                  setQrCostCenterInput('');
                  setQrCodeInput('');
                } finally {
                  setQrSaving(false);
                }
              }}
              className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3"
            >
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <QrCode className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                <span>Makine Fiziksel QR Etiketi Eşleştir</span>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                Makinelerin üzerindeki AppSheet (<code className="text-[#22D3EE]">...row=eac54b58</code>) veya barkod etiketlerini makine adıyla eşleştirin. Operatörler ilk okutmada da eşleştirme yapabilir.
              </p>

              {knownMachines.length > 0 && (
                <select
                  aria-label="Kayıtlı makinelerden seç"
                  value=""
                  onChange={(e) => {
                    const selected = knownMachines.find((m) => m.machine === e.target.value);
                    if (selected) {
                      setQrMachineInput(selected.machine);
                      setQrCostCenterInput(selected.costCenter);
                    }
                  }}
                  className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs font-medium text-zinc-200 focus:border-[#22D3EE] focus:outline-none"
                >
                  <option value="">Aktif / Geçmiş Makinelerden Hızlı Seç...</option>
                  {knownMachines.map((m) => (
                    <option key={m.machine} value={m.machine}>
                      {m.machine} {m.costCenter ? `(${m.costCenter})` : ''}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                required
                value={qrMachineInput}
                onChange={(e) => setQrMachineInput(e.target.value)}
                placeholder="Makine Adı (Örn: HAAS CNC VF4 / 2)"
                className="min-h-[46px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
              />

              <input
                type="text"
                value={qrCostCenterInput}
                onChange={(e) => setQrCostCenterInput(e.target.value)}
                placeholder="Maliyet Merkezi (opsiyonel)"
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
              />

              <div className="flex gap-2">
                <input
                  type="text"
                  required
                  value={qrCodeInput}
                  onChange={(e) => setQrCodeInput(e.target.value)}
                  placeholder="QR Linki veya Row ID (Örn: eac54b58)"
                  className="min-h-[46px] flex-1 rounded-xl border border-white/10 bg-[#0D1013] px-3.5 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!qrMachineInput.trim()}
                  onClick={() =>
                    setPairScanTarget({
                      machine: qrMachineInput.trim(),
                      costCenter: qrCostCenterInput.trim(),
                    })
                  }
                  title="Kamerayla makine QR etiketini okut"
                  className="inline-flex min-h-[46px] shrink-0 items-center gap-1.5 rounded-xl border border-[#22D3EE]/40 bg-[#22D3EE]/15 px-3.5 text-xs font-bold text-[#22D3EE] hover:bg-[#22D3EE]/25 disabled:opacity-40"
                >
                  <Camera className="h-4 w-4" aria-hidden="true" />
                  <span>Okut</span>
                </button>
              </div>

              <button
                type="submit"
                disabled={qrSaving || !qrMachineInput.trim() || !qrCodeInput.trim()}
                className="flex min-h-[46px] w-full items-center justify-center rounded-xl bg-[#22D3EE] px-4 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-45"
              >
                {qrSaving ? 'Kaydediliyor...' : 'Makine QR Eşleştirmesini Kaydet'}
              </button>
            </form>

            {/* Bulk Excel / Google Sheets Paste Import */}
            <div className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3">
              <div className="flex items-center gap-2 text-sm font-bold text-white">
                <Upload className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <span>Toplu QR İçe Aktar (Excel / AppSheet batkod)</span>
              </div>
              <p className="text-[11px] leading-relaxed text-zinc-400">
                AppSheet <strong className="text-zinc-200">batkod</strong> tablosundan <strong className="text-zinc-200">Makine Adı</strong> ve <strong className="text-zinc-200">QR Linki / Row ID</strong> sütunlarını kopyalayıp aşağıya yapıştırın (her satıra bir makine):
              </p>
              <textarea
                rows={4}
                value={bulkQrText}
                onChange={(e) => setBulkQrText(e.target.value)}
                placeholder={`HAAS CNC VF4 / 2\teac54b58\nYAĞ ALMA -EMO\thttps://www.appsheet.com/...&row=12ab34cd`}
                className="w-full rounded-xl border border-white/10 bg-[#0D1013] p-3 font-mono text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
              />
              <button
                type="button"
                disabled={bulkImporting || !bulkQrText.trim()}
                onClick={async () => {
                  setBulkImporting(true);
                  try {
                    const count = await onBulkImportMachineQr(bulkQrText);
                    if (count > 0) setBulkQrText('');
                  } finally {
                    setBulkImporting(false);
                  }
                }}
                className="flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-xs font-bold text-[#070A0D] hover:bg-emerald-300 disabled:opacity-45"
              >
                <Upload className="h-4 w-4" aria-hidden="true" />
                <span>{bulkImporting ? 'Aktarılıyor...' : 'Listeyi Toplu Kaydet'}</span>
              </button>
            </div>
          </div>

          {/* Registered Machine QR List */}
          <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-bold text-white">Kayıtlı Makine QR Etiketleri</h3>
                <p className="text-[11px] text-zinc-400">
                  Operatör bu makineyi açtığında yalnızca aşağıdaki QR etiketi kabul edilir.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {onRefreshEtiketQrs && (
                  <button
                    type="button"
                    disabled={refreshingEtiket}
                    onClick={async () => {
                      setRefreshingEtiket(true);
                      try {
                        await onRefreshEtiketQrs();
                      } finally {
                        setRefreshingEtiket(false);
                      }
                    }}
                    title="ETİKET tablosundan canlı verileri yeniden çek"
                    className="inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border border-[#22D3EE]/30 bg-[#22D3EE]/10 px-2.5 text-xs font-semibold text-[#22D3EE] hover:bg-[#22D3EE]/20 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${refreshingEtiket ? 'animate-spin' : ''}`} />
                    <span className="hidden sm:inline">Tablodan Yenile</span>
                  </button>
                )}
                <span className="shrink-0 font-mono text-xs tabular-nums text-[#22D3EE]">
                  {qrSearchQuery.trim()
                    ? `${filteredQrMappings.length} / ${mergedQrMappings.length} makine`
                    : `${mergedQrMappings.length} makine`}
                </span>
              </div>
            </div>

            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
                aria-hidden="true"
              />
              <input
                type="text"
                value={qrSearchQuery}
                onChange={(e) => setQrSearchQuery(e.target.value)}
                placeholder="Makine adı, bölüm veya QR kodu ara..."
                aria-label="Makine QR listesinde ara"
                className="min-h-[44px] w-full rounded-xl border border-white/10 bg-[#0D1013] pl-9 pr-9 text-sm text-white placeholder:text-zinc-500 focus:border-yellow-400/70 focus:outline-none focus:ring-2 focus:ring-yellow-400/15"
              />
              {qrSearchQuery && (
                <button
                  type="button"
                  onClick={() => setQrSearchQuery('')}
                  aria-label="Aramayı temizle"
                  className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </button>
              )}
            </div>

            {filteredQrMappings.length === 0 ? (
              <div className="py-8 text-center text-xs text-zinc-400">
                “<span className="font-semibold text-yellow-300">{qrSearchQuery}</span>” ile eşleşen makine QR kaydı bulunamadı.
              </div>
            ) : (
              <div className="max-h-[540px] divide-y divide-white/10 overflow-y-auto">
                {filteredQrMappings.map((item) => {
                  const isStoredInFirestore =
                    !item.id.startsWith('etiket-') &&
                    machineQrMappings.some((m) => m.id === item.id);
                  return (
                    <div
                      key={item.id}
                      className="flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-0"
                    >
                      <div className="min-w-0">
                        <div className="text-sm font-bold text-white truncate">
                          {renderHighlightedMatch(item.machine, qrSearchQuery)}
                        </div>
                        {item.costCenter && (
                          <div className="text-[11px] text-zinc-400 truncate">
                            {renderHighlightedMatch(item.costCenter, qrSearchQuery)}
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap items-center gap-2 font-mono text-[11px]">
                          <span className="rounded bg-[#22D3EE]/15 px-2 py-0.5 font-semibold text-[#22D3EE]">
                            QR: {renderHighlightedMatch(item.qrToken, qrSearchQuery)}
                          </span>
                          {item.pairedBy && (
                            <span className="text-zinc-500">Eşleştiren: {item.pairedBy}</span>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setPairScanTarget({
                              machine: item.machine,
                              costCenter: item.costCenter,
                            })
                          }
                          title="Kamerayla yeni QR okut"
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg border border-white/10 bg-[#0D1013] text-zinc-300 hover:border-[#22D3EE]/40 hover:text-[#22D3EE]"
                        >
                          <Camera className="h-4 w-4" />
                        </button>
                        {isStoredInFirestore && (
                          <button
                            type="button"
                            onClick={() => void onDeleteMachineQrMapping(item.id)}
                            aria-label={`${item.machine} QR eşleştirmesini sil`}
                            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-zinc-500 hover:bg-red-500/20 hover:text-red-400"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB: 3-SHIFT OPERATOR WORKLOAD & HANDOVER CONTROL */}
      {subTab === 'workload' && (
        <AdminShiftWorkloadPanel
          currentAdmin={currentAdmin}
          operators={operators}
          faults={faults}
          performanceLogs={performanceLogs}
          sheetsWebhookUrl={sheetsWebhookUrl}
          config={shiftWorkloadConfig}
          onSaveConfig={onSaveShiftWorkloadConfig}
          onSendBulkTwoMinWarning={onSendShiftEndBulkWarning}
          onResolveOperatorJob={onResolveShiftOperatorJob}
          onOpenCloseFault={onOpenCloseFaultFromAdmin}
          onExportWorkloadRows={onExportShiftWorkloadRows}
        />
      )}

      {/* TAB 6: FIREBASE DAILY QUOTA MONITOR */}
      {subTab === 'quota' && (
        <AdminQuotaPanel
          sheetsWebhookUrl={sheetsWebhookUrl}
          operatorsCount={operators.length}
          openFaultsCount={faults.length}
        />
      )}

      {pairScanTarget && (
        <QrScannerModal
          machine={pairScanTarget.machine}
          costCenter={pairScanTarget.costCenter}
          modeLabel="Makine QR Etiketi Eşleştir"
          machineQrMappings={machineQrMappings}
          isAdmin
          pairOnly
          onVerified={async (scannedCode) => {
            await onSaveMachineQrMapping({
              machine: pairScanTarget.machine,
              costCenter: pairScanTarget.costCenter,
              qrCode: scannedCode,
            });
            setPairScanTarget(null);
            setQrMachineInput('');
            setQrCostCenterInput('');
            setQrCodeInput('');
          }}
          onClose={() => setPairScanTarget(null)}
        />
      )}

      {/* Admin Confirm Delete Mistaken Fault Modal */}
      {pendingDeleteFault && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-fault-confirm-title"
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
          onClick={() => {
            if (!deletingFault) setPendingDeleteFault(null);
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md overflow-hidden rounded-t-3xl border border-red-500/40 bg-[#14171A] p-5 pb-safe-sheet text-zinc-100 shadow-2xl sm:rounded-2xl sm:pb-5"
          >
            <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-700 sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-red-500/40 bg-red-500/15 text-red-400">
                  <Trash2 className="h-5 w-5" aria-hidden="true" />
                </span>
                <div>
                  <div className="font-mono text-[10px] font-bold uppercase tracking-[0.08em] text-red-400">
                    ARIZA SİLME ONAYI
                  </div>
                  <h3
                    id="delete-fault-confirm-title"
                    className="text-base font-bold text-white"
                  >
                    Silmek istediğinizden emin misiniz?
                  </h3>
                </div>
              </div>
              <button
                type="button"
                disabled={deletingFault}
                onClick={() => setPendingDeleteFault(null)}
                aria-label="Kapat"
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-zinc-400 hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-3.5 space-y-1.5 rounded-xl border border-white/10 bg-[#0D1013] p-3 text-xs">
              <div className="font-bold text-white">{pendingDeleteFault.machine}</div>
              <div className="font-mono text-[11px] text-zinc-400">
                {pendingDeleteFault.jobType}
                {pendingDeleteFault.createdAt
                  ? ` · ${formatTrDateAndTime(pendingDeleteFault.createdAt)}`
                  : ''}
              </div>
              {pendingDeleteFault.description && (
                <p className="pt-1 text-zinc-300 line-clamp-3">
                  {pendingDeleteFault.description}
                </p>
              )}
            </div>

            {pendingDeleteFault.status === 'Müdahalede' && (
              <div className="mt-3 flex items-start gap-2 rounded-xl border border-amber-400/40 bg-amber-950/40 p-2.5 text-xs text-amber-100">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
                <span>
                  Bu arızada aktif müdahale görünüyor (
                  <strong className="text-white">
                    {formatShortOperatorName(pendingDeleteFault.assignedTo) || 'Operatör'}
                  </strong>
                  ). Silindiğinde ilgili teknisyenlerin iş kilidi otomatik açılacaktır.
                </span>
              </div>
            )}

            <p className="mt-3 text-xs leading-relaxed text-zinc-400">
              Bu işlem yanlış açılmış arıza kaydını sistemden kalıcı olarak siler; Google Sheets arşivine yazılmaz ve geri alınamaz.
            </p>

            <div className="mt-4 flex gap-2.5">
              <button
                type="button"
                disabled={deletingFault}
                onClick={() => setPendingDeleteFault(null)}
                className="flex min-h-[48px] flex-1 items-center justify-center rounded-xl border border-white/15 bg-[#0D1013] text-sm font-semibold text-zinc-300 hover:bg-white/10 hover:text-white disabled:opacity-40"
              >
                Vazgeç
              </button>
              <button
                type="button"
                disabled={deletingFault}
                onClick={async () => {
                  setDeletingFault(true);
                  try {
                    await onDeleteFault(pendingDeleteFault);
                    setPendingDeleteFault(null);
                  } finally {
                    setDeletingFault(false);
                  }
                }}
                className="flex min-h-[48px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-red-500 px-4 text-sm font-bold text-white hover:bg-red-400 disabled:opacity-50"
              >
                <Trash2 className="h-4 w-4" aria-hidden="true" />
                <span>{deletingFault ? 'Siliniyor...' : 'Evet, Arızayı Sil'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
