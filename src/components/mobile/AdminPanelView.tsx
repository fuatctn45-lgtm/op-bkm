import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  BarChart3,
  BellRing,
  CalendarDays,
  Camera,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  Download,
  FileSpreadsheet,
  Gauge,
  KeyRound,
  LockOpen,
  Mail,
  MailOpen,
  MessageSquare,
  MessageSquareWarning,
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
import { useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { AdminQuotaPanel } from './AdminQuotaPanel';
import { AdminShiftSchedulePanel } from './AdminShiftSchedulePanel';
import { AdminShiftWorkloadPanel } from './AdminShiftWorkloadPanel';
import { AdminTargetedPushPanel } from './AdminTargetedPushPanel';
import { getOperatorTodayScheduleTag } from '../../lib/shiftSchedule';
import type { ActiveOperatorJobInfo } from '../../lib/shiftWorkload';
import { subscribeClientQuotaStats } from '../../lib/quotaTracker';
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
import {
  deleteFaultAdminFollowUp,
  extractPendingPerformanceLogsFromFaults,
  formatQrBypassRemaining,
  formatShortOperatorName,
  getEffectiveAssignedTeam,
  getFaultFollowUpSummary,
  getJobTypeSortRank,
  isOperatorQrBypassActive,
  mergeMachineQrMappings,
  normalizeOperatorName,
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
  ShiftScheduleConfig,
  ShiftWorkloadConfig,
  TeamMessage,
} from '../../types/app';
import { AdminFollowUpModal } from './AdminFollowUpModal';
import { QrScannerModal } from './QrScannerModal';
import { OperatorUserIcon } from './OperatorUserIcon';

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
  onAssignFaultTeam: (faultId: string, operatorNames: string[]) => Promise<void>;
  onRespondCloseApproval: (input: {
    fault: FaultRecord;
    decision: 'approve' | 'reject';
    note?: string;
    targetOperatorName?: string;
    adminForceClose?: boolean;
  }) => Promise<void>;
  onCancelCloseApproval: (fault: FaultRecord) => Promise<void>;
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
  openFollowUpFaultRequest?: { faultId: string; nonce: number } | null;
  onFollowUpRepliesOpened?: (faultId: string) => void;
  shiftWorkloadConfig: ShiftWorkloadConfig;
  onSaveShiftWorkloadConfig: (next: ShiftWorkloadConfig) => Promise<void>;
  shiftScheduleConfig: ShiftScheduleConfig;
  onSaveShiftScheduleConfig: (next: ShiftScheduleConfig) => Promise<void>;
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

type AdminSubTab =
  | 'assign'
  | 'workload'
  | 'schedule'
  | 'operators'
  | 'qr'
  | 'performance'
  | 'messages'
  | 'notify'
  | 'quota';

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

function shortDisciplineLabel(discipline: Discipline): string {
  if (discipline === 'Mekanik') return 'Mek';
  if (discipline === 'Elektrik') return 'Elk';
  if (discipline === 'Admin') return 'Adm';
  return 'Tek';
}

function formatOperatorSelectOption(
  op: MaintenanceOperator,
  _load?: OperatorWorkload,
  _scheduleTag?: { isOnDutyNow: boolean; shortTag: string } | null,
): string {
  return formatShortOperatorName(op.name);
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
  onAssignFaultTeam,
  onRespondCloseApproval,
  onCancelCloseApproval,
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
  openFollowUpFaultRequest,
  onFollowUpRepliesOpened,
  shiftWorkloadConfig,
  onSaveShiftWorkloadConfig,
  shiftScheduleConfig,
  onSaveShiftScheduleConfig,
  onSendShiftEndBulkWarning,
  onResolveShiftOperatorJob,
  onOpenCloseFaultFromAdmin,
  onExportShiftWorkloadRows,
}: AdminPanelViewProps) {
  const [subTab, setSubTab] = useState<AdminSubTab>('assign');
  const [adminMenuOpen, setAdminMenuOpen] = useState(false);
  const adminMenuRef = useRef<HTMLDivElement | null>(null);
  const [panelError, setPanelError] = useState<string | null>(null);

  useEffect(() => {
    if (!adminMenuOpen) return;
    const handleOutside = (e: MouseEvent | TouchEvent) => {
      if (adminMenuRef.current && !adminMenuRef.current.contains(e.target as Node)) {
        setAdminMenuOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAdminMenuOpen(false);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('touchstart', handleOutside);
    document.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('touchstart', handleOutside);
      document.removeEventListener('keydown', handleEsc);
    };
  }, [adminMenuOpen]);
  const [collapsedAssignGroups, setCollapsedAssignGroups] = useState<Record<string, boolean>>({});
  const [assignModalFaultId, setAssignModalFaultId] = useState<string | null>(null);
  const [followUpFaultId, setFollowUpFaultId] = useState<string | null>(null);
  const [expandedLogFaultKey, setExpandedLogFaultKey] = useState<string | null>(null);
  const [confirmClearLogFaultId, setConfirmClearLogFaultId] = useState<string | null>(null);
  const [deletingLogKey, setDeletingLogKey] = useState<string | null>(null);

  // Jump straight to a fault's follow-up modal when Admin taps the shaking mail icon in header
  useEffect(() => {
    if (!openFollowUpFaultRequest?.faultId) return;
    setSubTab('assign');
    setFollowUpFaultId(openFollowUpFaultRequest.faultId);
    onFollowUpRepliesOpened?.(openFollowUpFaultRequest.faultId);
  }, [openFollowUpFaultRequest?.nonce]);

  // Mark replies as seen whenever Admin opens a fault's follow-up modal
  useEffect(() => {
    if (!followUpFaultId) return;
    onFollowUpRepliesOpened?.(followUpFaultId);
  }, [followUpFaultId]);
  const [approvalBusyKey, setApprovalBusyKey] = useState<string | null>(null);
  const [adminRejectTarget, setAdminRejectTarget] = useState<{
    fault: FaultRecord;
    targetOperatorName?: string;
  } | null>(null);
  const [adminRejectNote, setAdminRejectNote] = useState('');
  const [adminRejectError, setAdminRejectError] = useState<string | null>(null);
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

  useEffect(() => {
    return subscribeClientQuotaStats((stats) => {
      setHasQuotaAlert(Boolean(stats.lastQuotaErrorAt));
    });
  }, []);

  const pendingMachineRequests = useMemo(
    () => faults.filter((f) => Boolean(f.machineChangeRequest)),
    [faults],
  );

  const pendingCloseApprovals = useMemo(
    () =>
      faults.filter(
        (f) => f.status === 'Kapatma Onayı Bekliyor' && Boolean(f.closeApproval),
      ),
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

  const pendingArchiveCount = archivedFaults.filter((a) => !a.sheetSynced && a.row.length > 0).length;
  const pendingOperatorLogCount = performanceLogs.filter(
    (log) => log.sheetSynced === false && String(log.role) !== 'Mola',
  ).length;
  const totalPendingSheetsCount = pendingArchiveCount + pendingOperatorLogCount;

  const combinedPerformanceLogs = useMemo(() => {
    const workOnlySaved = performanceLogs.filter((log) => log.role !== 'Mola');
    const pendingFromOpenFaults = extractPendingPerformanceLogsFromFaults(faults);
    if (pendingFromOpenFaults.length === 0) return workOnlySaved;
    return [...workOnlySaved, ...pendingFromOpenFaults].sort(
      (a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0),
    );
  }, [performanceLogs, faults]);

  const filteredPerformanceLogs = useMemo(() => {
    return combinedPerformanceLogs.filter((log) => {
      if (log.role === 'Yardımcı') {
        return log.minutes >= logSettings.helperMinLogMinutes;
      }
      return log.minutes >= logSettings.primaryMinLogMinutes;
    });
  }, [combinedPerformanceLogs, logSettings.helperMinLogMinutes, logSettings.primaryMinLogMinutes]);

  const handleSaveLogConfig = async (next: LogDurationSettings) => {
    setSavingLogSettings(true);
    setPanelError(null);
    try {
      await onSaveLogDurationSettings(next);
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Süre ayarları kaydedilemedi.',
      );
    } finally {
      setSavingLogSettings(false);
    }
  };

  const handleCreateOp = async (e: FormEvent) => {
    e.preventDefault();
    if (opName.trim().length < 2 || opPin.trim().length < 4) return;
    setOpBusy(true);
    setPanelError(null);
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
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Operatör oluşturulamadı.',
      );
    } finally {
      setOpBusy(false);
    }
  };

  const handleSync = async () => {
    setSyncingSheets(true);
    setPanelError(null);
    try {
      await onSyncVeriSheet();
    } catch (err) {
      setPanelError(
        err instanceof Error ? err.message : 'Veri sayfası senkronizasyonu başarısız oldu.',
      );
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
        if (
          (sameOperatorName(f.preAssignedTo, op.name) ||
            Boolean(f.preAssignedTeam?.some((n) => sameOperatorName(n, op.name)))) &&
          !activeIds.has(f.id)
        ) {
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

  // Schedule tags for today (derived from Admin 2-week shift & overtime planner)
  const todayScheduleTagByOpId = useMemo(() => {
    const map = new Map<
      string,
      ReturnType<typeof getOperatorTodayScheduleTag>
    >();
    const refNow = new Date(nowMs);
    for (const op of assignableOperators) {
      map.set(op.id, getOperatorTodayScheduleTag(shiftScheduleConfig, op.id, refNow));
    }
    return map;
  }, [assignableOperators, shiftScheduleConfig, nowMs]);

  // Options for assignment dropdowns: on-duty operators first, then least busy (Boşta)
  const operatorsSortedForAssign = useMemo(() => {
    return [...assignableOperators].sort((a, b) => {
      const schedA = todayScheduleTagByOpId.get(a.id);
      const schedB = todayScheduleTagByOpId.get(b.id);
      const onDutyDiff = (schedB?.isOnDutyNow ? 1 : 0) - (schedA?.isOnDutyNow ? 1 : 0);
      if (onDutyDiff !== 0) return onDutyDiff;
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
  }, [assignableOperators, workloadByName, todayScheduleTagByOpId]);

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
    <div className="space-y-4">
      {!sheetsWebhookUrl && subTab !== 'messages' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-400/35 bg-amber-950/40 px-4 py-3 text-xs text-amber-100 print:hidden">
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

      {/* Categorized Dropdown Admin Navigation (Design E — compact single ~44px bar) */}
      {(() => {
        const adminNavItems = [
          {
            id: 'assign' as const,
            group: 'Saha & İşler' as const,
            label:
              pendingMachineRequests.length + pendingCloseApprovals.length > 0
                ? `Görev & Onay (${pendingMachineRequests.length + pendingCloseApprovals.length})`
                : 'Görev Ata',
            shortLabel:
              pendingMachineRequests.length + pendingCloseApprovals.length > 0
                ? `Onay (${pendingMachineRequests.length + pendingCloseApprovals.length})`
                : 'Görev',
            icon: UserCheck,
            alert: pendingMachineRequests.length + pendingCloseApprovals.length > 0,
          },
          {
            id: 'workload' as const,
            group: 'Saha & İşler' as const,
            label:
              shiftWorkloadConfig.overtimeEntries.length > 0
                ? `İş Yükü (${shiftWorkloadConfig.overtimeEntries.length}M)`
                : 'İş Yükü',
            shortLabel:
              shiftWorkloadConfig.overtimeEntries.length > 0
                ? `Yük (${shiftWorkloadConfig.overtimeEntries.length}M)`
                : 'İş Yükü',
            icon: Clock,
            alert:
              faults.some(
                (f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı',
              ) && shiftWorkloadConfig.overtimeEntries.length > 0,
          },
          {
            id: 'schedule' as const,
            group: 'Saha & İşler' as const,
            label: 'Vardiya Planı',
            shortLabel: 'Vardiya',
            icon: CalendarDays,
            alert: false,
          },
          {
            id: 'operators' as const,
            group: 'Kadro & Cihaz' as const,
            label: `Operatör (${operators.length})`,
            shortLabel: `Ekip (${operators.length})`,
            icon: Users,
            alert: false,
          },
          {
            id: 'qr' as const,
            group: 'Kadro & Cihaz' as const,
            label: `Makine QR (${mergedQrMappings.length})`,
            shortLabel: 'Makine QR',
            icon: QrCode,
            alert: false,
          },
          {
            id: 'performance' as const,
            group: 'Kadro & Cihaz' as const,
            label: 'Log Süre',
            shortLabel: 'Log Süre',
            icon: BarChart3,
            alert: false,
          },
          {
            id: 'messages' as const,
            group: 'Sistem' as const,
            label: 'Mesaj & Sheets',
            shortLabel: 'Sheets',
            icon: MessageSquare,
            alert: false,
          },
          {
            id: 'notify' as const,
            group: 'Sistem' as const,
            label: 'Bildirim Gönder',
            shortLabel: 'Bildirim',
            icon: BellRing,
            alert: false,
          },
          {
            id: 'quota' as const,
            group: 'Sistem' as const,
            label: 'Kota',
            shortLabel: 'Kota',
            icon: Gauge,
            alert: hasQuotaAlert,
          },
        ];

        const activeItem =
          adminNavItems.find((item) => item.id === subTab) ?? adminNavItems[0];
        const ActiveIcon = activeItem.icon;
        const hasOtherAlert = adminNavItems.some(
          (item) => item.id !== subTab && item.alert,
        );
        const groups = ['Saha & İşler', 'Kadro & Cihaz', 'Sistem'] as const;

        return (
          <div ref={adminMenuRef} className="relative font-mono print:hidden">
            <button
              type="button"
              aria-expanded={adminMenuOpen}
              aria-haspopup="menu"
              onClick={() => setAdminMenuOpen((prev) => !prev)}
              className={`flex min-h-[44px] w-full items-center justify-between gap-2 rounded-xl border px-3.5 text-xs font-extrabold transition-colors ${
                adminMenuOpen
                  ? 'border-[#22D3EE]/70 bg-[#0D2B31] text-[#D7E8A5]'
                  : 'border-[#22D3EE]/45 bg-[#071417] text-[#D7E8A5] hover:bg-[#0D2B31]'
              }`}
            >
              <span className="flex min-w-0 items-center gap-2">
                <ActiveIcon
                  className="h-4 w-4 shrink-0 text-[#22D3EE]"
                  aria-hidden="true"
                />
                <span className="truncate">{activeItem.label}</span>
                {activeItem.alert && (
                  <span
                    className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-400"
                    aria-hidden="true"
                  />
                )}
              </span>
              <span className="flex shrink-0 items-center gap-2">
                <span className="text-[10.5px] font-bold text-[#7EA5A2]">
                  {activeItem.group}
                </span>
                {hasOtherAlert && (
                  <span
                    title="Diğer sekmelerde dikkat gerektiren uyarı var"
                    className="h-2 w-2 shrink-0 animate-pulse rounded-full bg-amber-400"
                  />
                )}
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-[#22D3EE] transition-transform duration-150 ${
                    adminMenuOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </span>
            </button>

            {adminMenuOpen && (
              <div
                role="menu"
                className="absolute left-0 right-0 top-[50px] z-30 space-y-2.5 rounded-xl border border-[#22D3EE]/45 bg-[#071417] p-2.5 shadow-2xl"
              >
                {groups.map((group) => (
                  <div key={group}>
                    <div className="mb-1 px-1 text-[9.5px] font-bold uppercase tracking-wider text-[#7EA5A2]">
                      {group}
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {adminNavItems
                        .filter((item) => item.group === group)
                        .map((item) => {
                          const Icon = item.icon;
                          const isSelected = subTab === item.id;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setSubTab(item.id);
                                setAdminMenuOpen(false);
                              }}
                              className={`flex min-h-[44px] min-w-0 flex-col items-center justify-center gap-1 rounded-lg border px-1.5 py-1.5 text-[10px] font-bold leading-tight transition-colors sm:flex-row sm:gap-1.5 sm:text-xs ${
                                isSelected
                                  ? 'border-[#22D3EE]/60 bg-[#0D2B31] text-[#D7E8A5]'
                                  : item.alert
                                    ? 'animate-pulse border-amber-400/70 bg-amber-500/15 text-amber-200 hover:bg-amber-500/25'
                                    : 'border-white/5 bg-[#061114] text-[#7EA5A2] hover:bg-[#0B2024] hover:text-[#D7E8A5]'
                              }`}
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                              <span className="max-w-full truncate sm:hidden">
                                {item.shortLabel}
                              </span>
                              <span className="hidden truncate sm:inline">
                                {item.label}
                              </span>
                            </button>
                          );
                        })}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        );
      })()}

      {panelError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-red-500/45 bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-100"
        >
          <span className="min-w-0 break-words">{panelError}</span>
          <button
            type="button"
            onClick={() => setPanelError(null)}
            aria-label="Hata bildirimini kapat"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-red-200 hover:bg-red-500/20 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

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
                            setPanelError(null);
                            try {
                              await onApproveMachineChange(
                                fault,
                                req.requestedMachine,
                                req.requestedCostCenter,
                              );
                            } catch (err) {
                              setPanelError(
                                err instanceof Error
                                  ? err.message
                                  : 'Makine değişikliği onaylanamadı.',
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
                            setPanelError(null);
                            try {
                              await onRejectMachineChange(fault.id);
                            } catch (err) {
                              setPanelError(
                                err instanceof Error
                                  ? err.message
                                  : 'Makine talebi reddedilemedi.',
                              );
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

                  <div className="overflow-hidden rounded-xl border border-[#17363C] bg-[#071417] divide-y divide-[#17363C]/70">
                    {filteredTeamWorkloads.map((w) => {
                      const isSelected = selectedWorkloadOpKey === w.key;
                      const iconColor =
                        w.status === 'busy'
                          ? '#22D3EE'
                          : w.status === 'assigned'
                            ? '#FBBF24'
                            : '#46D678';
                      const totalBadgeClass =
                        w.totalOpenCount === 0
                          ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300'
                          : w.totalOpenCount >= 5
                            ? 'border-rose-400/55 bg-rose-500/20 text-rose-200'
                            : w.status === 'busy'
                              ? 'border-cyan-400/45 bg-cyan-500/20 text-cyan-200'
                              : 'border-amber-400/45 bg-amber-500/20 text-amber-200';

                      const bucketMap = new Map<string, { label: string; count: number; order: number; cls: string }>();
                      const allAssignedFaults = [
                        ...w.activeFaults.map((af) => af.fault),
                        ...w.queuedFaults,
                      ];
                      for (const f of allAssignedFaults) {
                        const up = (f.jobType || '').trim().toLocaleUpperCase('tr-TR');
                        let bucket: { key: string; label: string; order: number; cls: string };
                        if (up.includes('PLANLI')) {
                          bucket = { key: 'PLN', label: 'PLN', order: 0, cls: 'border-amber-400/40 bg-amber-500/10 text-amber-200' };
                        } else if (up.includes('MEKAN') || up.includes('HİDROL') || up.includes('HIDROL') || up.includes('PNÖMAT') || up.includes('PNOMAT')) {
                          bucket = { key: 'MEK', label: 'MEK', order: 1, cls: 'border-cyan-400/40 bg-cyan-500/10 text-cyan-200' };
                        } else if (up.includes('ELEKTR') || up.includes('OTOMASYON') || up.includes('PLC')) {
                          bucket = { key: 'ELK', label: 'ELK', order: 2, cls: 'border-yellow-400/40 bg-yellow-500/10 text-yellow-200' };
                        } else if (up.includes('İSG') || up.includes('ISG') || up.includes('GÜVENL') || up.includes('GUVENL')) {
                          bucket = { key: 'İSG', label: 'İSG', order: 3, cls: 'border-rose-400/40 bg-rose-500/10 text-rose-200' };
                        } else {
                          bucket = { key: 'DİĞ', label: 'DİĞ', order: 4, cls: 'border-zinc-500/40 bg-zinc-500/10 text-zinc-300' };
                        }
                        const cur = bucketMap.get(bucket.key);
                        if (cur) cur.count += 1;
                        else bucketMap.set(bucket.key, { label: bucket.label, count: 1, order: bucket.order, cls: bucket.cls });
                      }
                      const bucketItems = Array.from(bucketMap.values()).sort((a, b) => a.order - b.order);

                      // Sent/received private follow-up counts for this operator
                      let opMailWaiting = 0;
                      let opMailReplied = 0;
                      const opNorm = normalizeOperatorName(w.operator.name);
                      for (const f of allAssignedFaults) {
                        for (const entry of f.adminFollowUps ?? []) {
                          const isTarget = (entry.targetOperators ?? []).some(
                            (n) => normalizeOperatorName(n) === opNorm,
                          );
                          if (!isTarget) continue;
                          if (entry.replies[opNorm]) {
                            opMailReplied += 1;
                          } else if (!entry.stopped) {
                            opMailWaiting += 1;
                          }
                        }
                      }

                      const isDimmed = selectedWorkloadOpKey !== null && !isSelected;

                      return (
                        <div
                          key={w.operator.id}
                          className={`transition-all duration-200 ${
                            isSelected
                              ? 'relative z-10 ring-1 ring-[#22D3EE]/55 bg-[#0A1F24]'
                              : isDimmed
                                ? 'opacity-35 hover:opacity-80'
                                : ''
                          }`}
                        >
                          <button
                            type="button"
                            aria-expanded={isSelected}
                            onClick={() => {
                              setExpandedLogFaultKey(null);
                              setSelectedWorkloadOpKey((prev) => (prev === w.key ? null : w.key));
                            }}
                            className={`flex w-full items-center justify-between gap-2 text-left transition-all duration-200 ${
                              isSelected
                                ? 'min-h-[52px] px-3.5 py-3 bg-[#0F272D]'
                                : isDimmed
                                  ? 'min-h-[34px] px-2.5 py-1.5 hover:bg-[#0B1E23]'
                                  : `min-h-[46px] px-3 py-2.5 ${
                                      w.totalOpenCount >= 5
                                        ? 'bg-[#191114]/60 hover:bg-[#22161B]'
                                        : 'hover:bg-[#0B1E23]'
                                    }`
                            }`}
                          >
                            <div className={`flex min-w-0 shrink-0 items-center ${isDimmed ? 'gap-1.5' : 'gap-2'}`}>
                              <OperatorUserIcon
                                className={`shrink-0 transition-all duration-200 ${
                                  isSelected ? 'h-5 w-5' : isDimmed ? 'h-3 w-3' : 'h-4 w-4'
                                }`}
                                color={iconColor}
                                strokeWidth={2.2}
                              />
                              <span
                                className={`truncate font-bold text-[#D7E8A5] transition-all duration-200 ${
                                  isSelected
                                    ? 'text-[16px] sm:text-[17px] font-extrabold'
                                    : isDimmed
                                      ? 'text-[11.5px]'
                                      : 'text-[14px] sm:text-[15px]'
                                }`}
                              >
                                {formatShortOperatorName(w.operator.name)}
                              </span>
                              <span
                                className={`font-mono font-bold uppercase text-[#7EA5A2] ${
                                  isDimmed ? 'text-[9.5px]' : 'text-[11px]'
                                }`}
                              >
                                {shortDisciplineLabel(w.operator.discipline)}
                              </span>
                              {opMailWaiting > 0 && (
                                <span
                                  className={`inline-flex shrink-0 items-center gap-0.5 rounded border border-amber-400/50 bg-amber-500/20 font-mono font-extrabold leading-none text-amber-300 animate-pulse ${
                                    isDimmed ? 'px-1 py-0.5 text-[9px]' : 'px-1 py-0.5 text-[10px]'
                                  }`}
                                  title={`${opMailWaiting} giden uyarı cevap bekliyor`}
                                >
                                  <Mail className={isDimmed ? 'h-2.5 w-2.5' : 'h-3 w-3'} aria-hidden="true" />
                                  <span>{opMailWaiting}</span>
                                </span>
                              )}
                              {opMailReplied > 0 && (
                                <span
                                  className={`inline-flex shrink-0 items-center gap-0.5 rounded border border-emerald-400/50 bg-emerald-500/20 font-mono font-extrabold leading-none text-emerald-300 ${
                                    isDimmed ? 'px-1 py-0.5 text-[9px]' : 'px-1 py-0.5 text-[10px]'
                                  }`}
                                  title={`${opMailReplied} operatör cevabı var`}
                                >
                                  <MailOpen className={isDimmed ? 'h-2.5 w-2.5' : 'h-3 w-3'} aria-hidden="true" />
                                  <span>{opMailReplied}</span>
                                </span>
                              )}
                            </div>

                            <div className="flex min-w-0 items-center justify-end gap-1.5">
                              <div className="flex flex-wrap items-center justify-end gap-1">
                                {bucketItems.length > 0 ? (
                                  bucketItems.map((b) => (
                                    <span
                                      key={`${w.operator.id}-${b.label}`}
                                      className={`inline-flex items-center gap-0.5 rounded border font-mono font-bold leading-none tabular-nums ${b.cls} ${
                                        isDimmed
                                          ? 'px-1 py-0.5 text-[9.5px]'
                                          : 'px-1.5 py-0.5 text-[11px] sm:text-xs'
                                      }`}
                                    >
                                      <span className="opacity-85">{b.label}</span>
                                      <span>{b.count}</span>
                                    </span>
                                  ))
                                ) : (
                                  <span
                                    className={`font-mono font-semibold text-emerald-300/90 ${
                                      isDimmed ? 'text-[10px]' : 'text-xs'
                                    }`}
                                  >
                                    Boşta
                                  </span>
                                )}
                              </div>
                              <span
                                className={`shrink-0 rounded border text-center font-mono font-black leading-none tabular-nums ${totalBadgeClass} ${
                                  isDimmed
                                    ? 'min-w-[20px] px-1.5 py-0.5 text-[11px]'
                                    : 'min-w-[26px] px-2 py-1 text-[13px]'
                                }`}
                              >
                                {w.totalOpenCount}
                              </span>
                              <ChevronDown
                                className={`shrink-0 text-[#7EA5A2] transition-transform ${
                                  isSelected
                                    ? 'h-4 w-4 rotate-180 text-[#22D3EE]'
                                    : isDimmed
                                      ? 'h-3 w-3'
                                      : 'h-4 w-4'
                                }`}
                                aria-hidden="true"
                              />
                            </div>
                          </button>

                          {isSelected && (
                            <div className="border-t border-[#17363C] bg-[#061114] px-3 py-2.5 space-y-2">
                              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#7EA5A2]">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-bold text-[#D7E8A5]">
                                    {w.operator.discipline}
                                  </span>
                                  <span className="font-mono text-cyan-300 tabular-nums">
                                    · {w.totalOpenCount} açık iş
                                  </span>
                                  {w.todayMinutes > 0 && (
                                    <span className="font-mono tabular-nums">
                                      · Bugün {formatTrDuration(w.todayMinutes)}
                                    </span>
                                  )}
                                </div>
                              </div>

                              {w.totalOpenCount === 0 ? (
                                <p className="text-xs text-emerald-300/90">
                                  Şu an üzerinde aktif müdahale veya bekleyen görev bulunmuyor.
                                </p>
                              ) : (
                                <div className="space-y-1.5">
                                  {w.activeFaults.map(({ fault, role }) => {
                                    const isPaused = fault.status === 'Duraklatıldı';
                                    const logKey = `${w.key}:act:${fault.id}`;
                                    const isLogOpen = expandedLogFaultKey === logKey;
                                    const isMachineDimmed =
                                      Boolean(expandedLogFaultKey && expandedLogFaultKey.startsWith(`${w.key}:`)) &&
                                      !isLogOpen;
                                    const sortedLogs = [...(fault.adminFollowUps ?? [])].sort((a, b) =>
                                      (a.createdAt || '').localeCompare(b.createdAt || ''),
                                    );
                                    const jobColor = (() => {
                                      const up = (fault.jobType || '').trim().toLocaleUpperCase('tr-TR');
                                      if (up.includes('ELEKTR')) return '#FFFF00';
                                      if (up.includes('MEKAN')) return '#4CB8C4';
                                      if (up.includes('PLANLI')) return '#F59E0B';
                                      if (up.includes('İSG') || up.includes('ISG') || up.includes('GÜVENL') || up.includes('GUVENL')) return '#FB7185';
                                      if (up.includes('TEKRAR')) return '#C084FC';
                                      return '#D7E8A5';
                                    })();
                                    return (
                                      <div
                                        key={`wl-act-${fault.id}`}
                                        className={`overflow-hidden rounded-lg border text-xs transition-all duration-200 ${
                                          isLogOpen
                                            ? 'ring-1 ring-[#22D3EE]/55 border-[#22D3EE]/55 bg-cyan-950/35'
                                            : isMachineDimmed
                                              ? 'opacity-35 hover:opacity-80 border-white/10 bg-[#071417]/60'
                                              : isPaused
                                                ? 'border-amber-400/35 bg-amber-950/35'
                                                : 'border-cyan-500/25 bg-cyan-950/25'
                                        }`}
                                      >
                                        <div
                                          className={`flex items-center justify-between gap-2 transition-all duration-200 ${
                                            isMachineDimmed ? 'px-2 py-1' : 'px-2.5 py-2'
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedLogFaultKey((prev) => {
                                                const next = prev === logKey ? null : logKey;
                                                if (next) onFollowUpRepliesOpened?.(fault.id);
                                                return next;
                                              })
                                            }
                                            className="min-w-0 flex-1 text-left"
                                          >
                                            <div className="flex items-center gap-1.5">
                                              <span
                                                className={`truncate font-bold transition-all duration-200 ${
                                                  isLogOpen
                                                    ? 'text-[14.5px] sm:text-[15px] font-extrabold'
                                                    : isMachineDimmed
                                                      ? 'text-[11px]'
                                                      : 'text-[13px]'
                                                }`}
                                                style={{ color: jobColor }}
                                              >
                                                {fault.machine}
                                              </span>
                                              <ChevronDown
                                                className={`h-3.5 w-3.5 shrink-0 text-[#7EA5A2] transition-transform ${
                                                  isLogOpen ? 'rotate-180 text-[#22D3EE]' : ''
                                                }`}
                                                aria-hidden="true"
                                              />
                                            </div>
                                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                              <span
                                                className={`font-mono font-bold ${
                                                  isPaused ? 'text-amber-300' : 'text-[#46D678]'
                                                }`}
                                              >
                                                {isPaused ? `DURAKLATILDI (${role})` : `Müdahalede (${role})`}
                                              </span>
                                              {fault.jobType && (
                                                <span className="text-[#7EA5A2]">· {fault.jobType}</span>
                                              )}
                                            </div>
                                          </button>
                                          {(() => {
                                            const fu = getFaultFollowUpSummary(fault);
                                            return (
                                              <button
                                                type="button"
                                                onClick={() => setFollowUpFaultId(fault.id)}
                                                title="Özel uyarı / yazışma"
                                                aria-label={`${fault.machine} uyarı ve yazışmaları`}
                                                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] font-bold transition ${
                                                  fu.activeCount > 0
                                                    ? 'border-amber-400/60 bg-amber-500/20 text-amber-300 animate-pulse hover:bg-amber-500/30'
                                                    : fu.repliedCount > 0
                                                      ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                                                      : 'border-white/15 bg-[#14171A] text-[#7EA5A2] hover:border-amber-400/45 hover:text-amber-200'
                                                }`}
                                              >
                                                {fu.activeCount > 0 ? (
                                                  <>
                                                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                                                    <span>{fu.pendingOpsCount}</span>
                                                  </>
                                                ) : fu.repliedCount > 0 ? (
                                                  <>
                                                    <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                                    <span>{fu.repliedCount}</span>
                                                  </>
                                                ) : (
                                                  <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                                                )}
                                              </button>
                                            );
                                          })()}
                                        </div>

                                        {isLogOpen && (
                                          <div className="border-t border-white/10 bg-[#040D10] px-3 py-2.5 space-y-2">
                                            {sortedLogs.length === 0 ? (
                                              <div className="text-[11px] text-[#7EA5A2]">
                                                Bu makinede henüz yazışma logu yok.
                                              </div>
                                            ) : (
                                              <div className="space-y-2 border-l border-dotted border-[#3A656E] pl-2.5">
                                                {sortedLogs.map((entry) => {
                                                  const eDate = entry.createdAt ? new Date(entry.createdAt) : null;
                                                  return (
                                                    <div key={entry.id} className="space-y-1">
                                                      <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                                                            <Mail className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                                                            <span className="font-bold text-amber-300">
                                                              {formatShortOperatorName(entry.createdBy)}
                                                            </span>
                                                            {eDate && !Number.isNaN(eDate.getTime()) && (
                                                              <span className="text-[#7EA5A2]">
                                                                · {formatTrDateAndTime(eDate)}
                                                              </span>
                                                            )}
                                                          </div>
                                                          <div className="mt-0.5 text-[11.5px] text-white">
                                                            {entry.message}
                                                          </div>
                                                        </div>
                                                        <div className="flex shrink-0 items-center gap-1">
                                                          {entry.stopped && (
                                                            <span className="shrink-0 rounded bg-zinc-700/70 px-1 py-0.5 font-mono text-[8.5px] font-bold text-zinc-300">
                                                              DURDU
                                                            </span>
                                                          )}
                                                          <button
                                                            type="button"
                                                            disabled={deletingLogKey !== null}
                                                            onClick={async () => {
                                                              setDeletingLogKey(entry.id);
                                                              try {
                                                                await deleteFaultAdminFollowUp({
                                                                  faultId: fault.id,
                                                                  followUpId: entry.id,
                                                                });
                                                              } finally {
                                                                setDeletingLogKey(null);
                                                              }
                                                            }}
                                                            title="Bu mesajı sil"
                                                            aria-label="Bu mesajı sil"
                                                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/10 text-zinc-400 hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-50"
                                                          >
                                                            <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                                                          </button>
                                                        </div>
                                                      </div>
                                                      {entry.targetOperators.map((opName) => {
                                                        const rep = entry.replies[normalizeOperatorName(opName)];
                                                        const rDate = rep?.repliedAt ? new Date(rep.repliedAt) : null;
                                                        return (
                                                          <div
                                                            key={`${entry.id}-${opName}`}
                                                            className="ml-2 border-l border-dotted border-[#2B4E56] pl-2 text-[11px]"
                                                          >
                                                            {rep ? (
                                                              <div>
                                                                <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                                                                  <MailOpen className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
                                                                  <span className="font-bold text-emerald-300">
                                                                    {formatShortOperatorName(opName)}
                                                                  </span>
                                                                  {rDate && !Number.isNaN(rDate.getTime()) && (
                                                                    <span className="text-[#7EA5A2]">
                                                                      · {formatTrDateAndTime(rDate)}
                                                                    </span>
                                                                  )}
                                                                </div>
                                                                <div className="mt-0.5 text-[#D7E8A5]">{rep.text}</div>
                                                              </div>
                                                            ) : (
                                                              <div className="font-mono text-[10px] text-amber-300/80">
                                                                {formatShortOperatorName(opName)} ·{' '}
                                                                {entry.stopped ? 'Durduruldu' : 'Cevap bekleniyor...'}
                                                              </div>
                                                            )}
                                                          </div>
                                                        );
                                                      })}
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            )}
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() => setFollowUpFaultId(fault.id)}
                                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/12 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-amber-200 hover:bg-amber-500/20"
                                              >
                                                <Send className="h-3 w-3" aria-hidden="true" />
                                                <span>Uyarı / Mesaj Gönder</span>
                                              </button>
                                              {sortedLogs.length > 0 && confirmClearLogFaultId !== fault.id && (
                                                <button
                                                  type="button"
                                                  disabled={deletingLogKey !== null}
                                                  onClick={() => setConfirmClearLogFaultId(fault.id)}
                                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/12 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                                                >
                                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                                  <span>Tümünü Sil</span>
                                                </button>
                                              )}
                                              {sortedLogs.length > 0 && confirmClearLogFaultId === fault.id && (
                                                <div className="inline-flex shrink-0 items-center gap-1">
                                                  <button
                                                    type="button"
                                                    disabled={deletingLogKey !== null}
                                                    onClick={async () => {
                                                      setDeletingLogKey(`all:${fault.id}`);
                                                      try {
                                                        await deleteFaultAdminFollowUp({ faultId: fault.id });
                                                        setConfirmClearLogFaultId(null);
                                                      } finally {
                                                        setDeletingLogKey(null);
                                                      }
                                                    }}
                                                    className="rounded-lg bg-rose-600 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                                                  >
                                                    {deletingLogKey === `all:${fault.id}` ? '...' : 'Evet, Sil'}
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => setConfirmClearLogFaultId(null)}
                                                    className="rounded-lg border border-white/15 px-2 py-1.5 font-mono text-[10.5px] font-semibold text-zinc-300 hover:bg-white/10"
                                                  >
                                                    İptal
                                                  </button>
                                                </div>
                                              )}
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                  {w.queuedFaults.map((fault) => {
                                    const logKey = `${w.key}:q:${fault.id}`;
                                    const isLogOpen = expandedLogFaultKey === logKey;
                                    const isMachineDimmed =
                                      Boolean(expandedLogFaultKey && expandedLogFaultKey.startsWith(`${w.key}:`)) &&
                                      !isLogOpen;
                                    const sortedLogs = [...(fault.adminFollowUps ?? [])].sort((a, b) =>
                                      (a.createdAt || '').localeCompare(b.createdAt || ''),
                                    );
                                    const jobColor = (() => {
                                      const up = (fault.jobType || '').trim().toLocaleUpperCase('tr-TR');
                                      if (up.includes('ELEKTR')) return '#FFFF00';
                                      if (up.includes('MEKAN')) return '#4CB8C4';
                                      if (up.includes('PLANLI')) return '#F59E0B';
                                      if (up.includes('İSG') || up.includes('ISG') || up.includes('GÜVENL') || up.includes('GUVENL')) return '#FB7185';
                                      if (up.includes('TEKRAR')) return '#C084FC';
                                      return '#D7E8A5';
                                    })();
                                    return (
                                      <div
                                        key={`wl-q-${fault.id}`}
                                        className={`overflow-hidden rounded-lg border text-xs transition-all duration-200 ${
                                          isLogOpen
                                            ? 'ring-1 ring-[#22D3EE]/55 border-[#22D3EE]/55 bg-amber-950/30'
                                            : isMachineDimmed
                                              ? 'opacity-35 hover:opacity-80 border-white/10 bg-[#071417]/60'
                                              : 'border-amber-400/25 bg-amber-950/20'
                                        }`}
                                      >
                                        <div
                                          className={`flex items-center justify-between gap-2 transition-all duration-200 ${
                                            isMachineDimmed ? 'px-2 py-1' : 'px-2.5 py-2'
                                          }`}
                                        >
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedLogFaultKey((prev) => {
                                                const next = prev === logKey ? null : logKey;
                                                if (next) onFollowUpRepliesOpened?.(fault.id);
                                                return next;
                                              })
                                            }
                                            className="min-w-0 flex-1 text-left"
                                          >
                                            <div className="flex items-center gap-1.5">
                                              <span
                                                className={`truncate font-bold transition-all duration-200 ${
                                                  isLogOpen
                                                    ? 'text-[14.5px] sm:text-[15px] font-extrabold'
                                                    : isMachineDimmed
                                                      ? 'text-[11px]'
                                                      : 'text-[13px]'
                                                }`}
                                                style={{ color: jobColor }}
                                              >
                                                {fault.machine}
                                              </span>
                                              <ChevronDown
                                                className={`h-3.5 w-3.5 shrink-0 text-[#7EA5A2] transition-transform ${
                                                  isLogOpen ? 'rotate-180 text-[#22D3EE]' : ''
                                                }`}
                                                aria-hidden="true"
                                              />
                                            </div>
                                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px]">
                                              <span className="font-mono font-bold text-amber-300">
                                                Atanan
                                              </span>
                                              {fault.jobType && (
                                                <span className="text-[#7EA5A2]">· {fault.jobType}</span>
                                              )}
                                            </div>
                                          </button>
                                          <div className="flex shrink-0 items-center gap-1.5">
                                            {(() => {
                                              const fu = getFaultFollowUpSummary(fault);
                                              return (
                                                <button
                                                  type="button"
                                                  onClick={() => setFollowUpFaultId(fault.id)}
                                                  title="Özel uyarı / yazışma"
                                                  aria-label={`${fault.machine} uyarı ve yazışmaları`}
                                                  className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2 py-1 font-mono text-[11px] font-bold transition ${
                                                    fu.activeCount > 0
                                                      ? 'border-amber-400/60 bg-amber-500/20 text-amber-300 animate-pulse hover:bg-amber-500/30'
                                                      : fu.repliedCount > 0
                                                        ? 'border-emerald-400/55 bg-emerald-500/20 text-emerald-300 hover:bg-emerald-500/30'
                                                        : 'border-white/15 bg-[#14171A] text-[#7EA5A2] hover:border-amber-400/45 hover:text-amber-200'
                                                  }`}
                                                >
                                                  {fu.activeCount > 0 ? (
                                                    <>
                                                      <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                                                      <span>{fu.pendingOpsCount}</span>
                                                    </>
                                                  ) : fu.repliedCount > 0 ? (
                                                    <>
                                                      <MailOpen className="h-3.5 w-3.5" aria-hidden="true" />
                                                      <span>{fu.repliedCount}</span>
                                                    </>
                                                  ) : (
                                                    <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                                                  )}
                                                </button>
                                              );
                                            })()}
                                            <button
                                              type="button"
                                              onClick={() => void onAssignFault(fault.id, null)}
                                              title="Operatör görev atamasını iptal et"
                                              className="shrink-0 rounded-md border border-rose-400/35 bg-rose-500/10 px-2.5 py-1 text-[11px] font-bold text-rose-200 hover:border-rose-400/60 hover:bg-rose-500/20"
                                            >
                                              Görev İptal
                                            </button>
                                          </div>
                                        </div>

                                        {isLogOpen && (
                                          <div className="border-t border-white/10 bg-[#040D10] px-3 py-2.5 space-y-2">
                                            {sortedLogs.length === 0 ? (
                                              <div className="text-[11px] text-[#7EA5A2]">
                                                Bu makinede henüz yazışma logu yok.
                                              </div>
                                            ) : (
                                              <div className="space-y-2 border-l border-dotted border-[#3A656E] pl-2.5">
                                                {sortedLogs.map((entry) => {
                                                  const eDate = entry.createdAt ? new Date(entry.createdAt) : null;
                                                  return (
                                                    <div key={entry.id} className="space-y-1">
                                                      <div className="flex items-start justify-between gap-2">
                                                        <div className="min-w-0">
                                                          <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                                                            <Mail className="h-3 w-3 shrink-0 text-amber-400" aria-hidden="true" />
                                                            <span className="font-bold text-amber-300">
                                                              {formatShortOperatorName(entry.createdBy)}
                                                            </span>
                                                            {eDate && !Number.isNaN(eDate.getTime()) && (
                                                              <span className="text-[#7EA5A2]">
                                                                · {formatTrDateAndTime(eDate)}
                                                              </span>
                                                            )}
                                                          </div>
                                                          <div className="mt-0.5 text-[11.5px] text-white">
                                                            {entry.message}
                                                          </div>
                                                        </div>
                                                        <div className="flex shrink-0 items-center gap-1">
                                                          {entry.stopped && (
                                                            <span className="shrink-0 rounded bg-zinc-700/70 px-1 py-0.5 font-mono text-[8.5px] font-bold text-zinc-300">
                                                              DURDU
                                                            </span>
                                                          )}
                                                          <button
                                                            type="button"
                                                            disabled={deletingLogKey !== null}
                                                            onClick={async () => {
                                                              setDeletingLogKey(entry.id);
                                                              try {
                                                                await deleteFaultAdminFollowUp({
                                                                  faultId: fault.id,
                                                                  followUpId: entry.id,
                                                                });
                                                              } finally {
                                                                setDeletingLogKey(null);
                                                              }
                                                            }}
                                                            title="Bu mesajı sil"
                                                            aria-label="Bu mesajı sil"
                                                            className="flex h-5 w-5 shrink-0 items-center justify-center rounded border border-white/10 text-zinc-400 hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-50"
                                                          >
                                                            <Trash2 className="h-2.5 w-2.5" aria-hidden="true" />
                                                          </button>
                                                        </div>
                                                      </div>
                                                      {entry.targetOperators.map((opName) => {
                                                        const rep = entry.replies[normalizeOperatorName(opName)];
                                                        const rDate = rep?.repliedAt ? new Date(rep.repliedAt) : null;
                                                        return (
                                                          <div
                                                            key={`${entry.id}-${opName}`}
                                                            className="ml-2 border-l border-dotted border-[#2B4E56] pl-2 text-[11px]"
                                                          >
                                                            {rep ? (
                                                              <div>
                                                                <div className="flex flex-wrap items-center gap-1 font-mono text-[10px]">
                                                                  <MailOpen className="h-3 w-3 shrink-0 text-emerald-400" aria-hidden="true" />
                                                                  <span className="font-bold text-emerald-300">
                                                                    {formatShortOperatorName(opName)}
                                                                  </span>
                                                                  {rDate && !Number.isNaN(rDate.getTime()) && (
                                                                    <span className="text-[#7EA5A2]">
                                                                      · {formatTrDateAndTime(rDate)}
                                                                    </span>
                                                                  )}
                                                                </div>
                                                                <div className="mt-0.5 text-[#D7E8A5]">{rep.text}</div>
                                                              </div>
                                                            ) : (
                                                              <div className="font-mono text-[10px] text-amber-300/80">
                                                                {formatShortOperatorName(opName)} ·{' '}
                                                                {entry.stopped ? 'Durduruldu' : 'Cevap bekleniyor...'}
                                                              </div>
                                                            )}
                                                          </div>
                                                        );
                                                      })}
                                                    </div>
                                                  );
                                                })}
                                              </div>
                                            )}
                                            <div className="flex flex-wrap items-center gap-1.5">
                                              <button
                                                type="button"
                                                onClick={() => setFollowUpFaultId(fault.id)}
                                                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-amber-400/40 bg-amber-500/12 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-amber-200 hover:bg-amber-500/20"
                                              >
                                                <Send className="h-3 w-3" aria-hidden="true" />
                                                <span>Uyarı / Mesaj Gönder</span>
                                              </button>
                                              {sortedLogs.length > 0 && confirmClearLogFaultId !== fault.id && (
                                                <button
                                                  type="button"
                                                  disabled={deletingLogKey !== null}
                                                  onClick={() => setConfirmClearLogFaultId(fault.id)}
                                                  className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/12 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                                                >
                                                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                                                  <span>Tümünü Sil</span>
                                                </button>
                                              )}
                                              {sortedLogs.length > 0 && confirmClearLogFaultId === fault.id && (
                                                <div className="inline-flex shrink-0 items-center gap-1">
                                                  <button
                                                    type="button"
                                                    disabled={deletingLogKey !== null}
                                                    onClick={async () => {
                                                      setDeletingLogKey(`all:${fault.id}`);
                                                      try {
                                                        await deleteFaultAdminFollowUp({ faultId: fault.id });
                                                        setConfirmClearLogFaultId(null);
                                                      } finally {
                                                        setDeletingLogKey(null);
                                                      }
                                                    }}
                                                    className="rounded-lg bg-rose-600 px-2.5 py-1.5 font-mono text-[10.5px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                                                  >
                                                    {deletingLogKey === `all:${fault.id}` ? '...' : 'Evet, Sil'}
                                                  </button>
                                                  <button
                                                    type="button"
                                                    onClick={() => setConfirmClearLogFaultId(null)}
                                                    className="rounded-lg border border-white/15 px-2 py-1.5 font-mono text-[10.5px] font-semibold text-zinc-300 hover:bg-white/10"
                                                  >
                                                    İptal
                                                  </button>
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
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}

          {pendingCloseApprovals.length > 0 && (
            <section className="rounded-2xl border border-amber-400/50 bg-[#221709] p-3.5 sm:p-4 space-y-3 shadow-lg">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-amber-300 shrink-0" aria-hidden="true" />
                  <h3 className="text-sm font-bold text-amber-200">
                    Kapatma Onayı Bekleyen Ortak Görevler ({pendingCloseApprovals.length})
                  </h3>
                </div>
                <span className="font-mono text-[10px] font-semibold text-amber-300/90">
                  Zaman aşımı yok · Süreler durduruldu
                </span>
              </div>
              <div className="space-y-3">
                {pendingCloseApprovals.map((fault) => {
                  const ca = fault.closeApproval!;
                  const reqDate = new Date(ca.requestedAt);
                  const approvedCount = ca.requiredOperators.filter(
                    (n) => ca.approvals[normalizeOperatorName(n)]?.status === 'approved',
                  ).length;
                  const busyForce = approvalBusyKey === `force::${fault.id}`;
                  const busyCancel = approvalBusyKey === `cancel::${fault.id}`;
                  return (
                    <div
                      key={`close-appr-${fault.id}`}
                      className="rounded-xl border border-amber-400/30 bg-[#0D1013] p-3 space-y-2.5"
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-bold text-white">{fault.machine}</span>
                            <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-300 tabular-nums">
                              {approvedCount}/{ca.requiredOperators.length} ONAY
                            </span>
                          </div>
                          <div className="mt-0.5 text-[11px] text-zinc-400">
                            İsteyen:{' '}
                            <strong className="text-zinc-200">
                              {formatShortOperatorName(ca.requestedBy)}
                            </strong>
                            {!Number.isNaN(reqDate.getTime()) && (
                              <span> · {formatTrDateAndTime(reqDate)}</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="grid grid-cols-1 gap-1.5 rounded-lg border border-white/10 bg-[#14171A] p-2.5 text-[11px] text-zinc-300 sm:grid-cols-2">
                        <div>
                          <span className="text-zinc-500">Arıza Nedeni:</span>{' '}
                          <strong className="text-white">{ca.faultReason}</strong>
                        </div>
                        <div>
                          <span className="text-zinc-500">Duruş Nedeni:</span>{' '}
                          <strong className="text-white">{ca.downtimeReason}</strong>
                        </div>
                        <div className="sm:col-span-2">
                          <span className="text-zinc-500">Yapılan İş:</span>{' '}
                          <span className="text-zinc-100">{ca.workDone}</span>
                        </div>
                        {ca.replacedParts && (
                          <div className="sm:col-span-2">
                            <span className="text-zinc-500">Değişen Parça:</span>{' '}
                            <span className="text-zinc-100">{ca.replacedParts}</span>
                          </div>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        {ca.requiredOperators.map((opName) => {
                          const key = normalizeOperatorName(opName);
                          const entry = ca.approvals[key];
                          const isApproved = entry?.status === 'approved';
                          const isSelfAdmin = sameOperatorName(opName, currentAdmin.name);
                          const busyOp = approvalBusyKey === `op::${fault.id}::${key}`;
                          return (
                            <div
                              key={`${fault.id}-${key}`}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-[#14171A] px-2.5 py-1.5"
                            >
                              <div className="flex min-w-0 items-center gap-2 text-xs">
                                <span
                                  className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] font-bold ${
                                    isApproved
                                      ? 'bg-emerald-500/20 text-emerald-300'
                                      : 'bg-amber-500/20 text-amber-300'
                                  }`}
                                >
                                  {isApproved ? '✓' : '…'}
                                </span>
                                <span className="truncate font-semibold text-white">
                                  {formatShortOperatorName(opName)}
                                  {isSelfAdmin ? ' (Siz)' : ''}
                                </span>
                                <span
                                  className={`font-mono text-[10px] ${
                                    isApproved ? 'text-emerald-300' : 'text-amber-300'
                                  }`}
                                >
                                  {isApproved ? 'Onayladı' : 'Bekliyor'}
                                </span>
                              </div>
                              {!isApproved && (
                                <div className="flex items-center gap-1.5">
                                  <button
                                    type="button"
                                    disabled={busyOp || busyForce || busyCancel}
                                    onClick={() => {
                                      setApprovalBusyKey(`op::${fault.id}::${key}`);
                                      void onRespondCloseApproval({
                                        fault,
                                        decision: 'approve',
                                        targetOperatorName: opName,
                                      }).finally(() => setApprovalBusyKey(null));
                                    }}
                                    className="rounded-lg bg-emerald-500/20 border border-emerald-400/40 px-2.5 py-1 text-[11px] font-bold text-emerald-200 hover:bg-emerald-500/30 disabled:opacity-50"
                                  >
                                    {busyOp ? '...' : isSelfAdmin ? 'Onayla' : 'Yerine Onayla'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={busyOp || busyForce || busyCancel}
                                    onClick={() => {
                                      setAdminRejectError(null);
                                      setAdminRejectNote('');
                                      setAdminRejectTarget({
                                        fault,
                                        targetOperatorName: opName,
                                      });
                                    }}
                                    className="rounded-lg bg-red-500/20 border border-red-400/40 px-2.5 py-1 text-[11px] font-bold text-red-200 hover:bg-red-500/30 disabled:opacity-50"
                                  >
                                    {isSelfAdmin ? 'Reddet' : 'Yerine Reddet'}
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      <div className="flex flex-wrap gap-2 pt-1">
                        <button
                          type="button"
                          disabled={busyForce || busyCancel}
                          onClick={() => {
                            setApprovalBusyKey(`force::${fault.id}`);
                            void onRespondCloseApproval({
                              fault,
                              decision: 'approve',
                              adminForceClose: true,
                            }).finally(() => setApprovalBusyKey(null));
                          }}
                          className="flex min-h-[38px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-emerald-400 px-3 text-xs font-bold text-[#070A0D] hover:bg-emerald-300 disabled:opacity-50"
                        >
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{busyForce ? 'Kapatılıyor...' : 'Tümünü Onayla & Kapat'}</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyForce || busyCancel}
                          onClick={() => {
                            setApprovalBusyKey(`cancel::${fault.id}`);
                            void onCancelCloseApproval(fault).finally(() => setApprovalBusyKey(null));
                          }}
                          className="flex min-h-[38px] items-center justify-center gap-1.5 rounded-xl border border-red-400/40 bg-red-500/15 px-3 text-xs font-bold text-red-200 hover:bg-red-500/25 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{busyCancel ? '...' : 'Süreci Sonlandır'}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          <section className="space-y-3.5">
            <div className="flex items-center justify-between gap-2 px-0.5">
              <div>
                <h3 className="text-sm font-bold text-white">
                  Açık Arızalara Görevli Ata
                </h3>
                <p className="text-[11px] text-zinc-400">
                  İş türüne dokunarak açın; tekli veya "+ Ortak" ile çoklu görevli atayabilirsiniz.
                </p>
              </div>
              <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400 shrink-0">
                {faults.length} arıza
              </span>
            </div>

            {groupedAssignFaults.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#17363C] bg-[#071417] py-8 text-center font-mono text-xs text-[#7EA5A2]">
                Şu an kapatılmamış arıza bulunmuyor.
              </div>
            ) : (
              <div className="space-y-3">
                {groupedAssignFaults.map(([jobTypeKey, groupFaults]) => {
                  const normJt = jobTypeKey.toLocaleUpperCase('tr-TR');
                  const accent =
                    normJt.includes('ELEKTRİK') || normJt.includes('ELEKTRIK')
                      ? '#FFFF00'
                      : normJt.includes('MEKANİK') || normJt.includes('MEKANIK')
                        ? '#4CB8C4'
                        : normJt.includes('GÜVENL') || normJt.includes('GUVENL') || normJt.includes('İSG') || normJt.includes('ISG')
                          ? '#FB7185'
                          : normJt.includes('PLANLI')
                            ? '#F59E0B'
                            : normJt.includes('TEKRAR') || normJt.includes('EKRAR')
                              ? '#C084FC'
                              : '#94A3B8';
                  const isCollapsed = Boolean(collapsedAssignGroups[jobTypeKey]);
                  const activeInGroup = groupFaults.filter(
                    (f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı',
                  ).length;

                  return (
                    <section
                      key={`assign-grp-${jobTypeKey}`}
                      className="overflow-hidden rounded-2xl border border-[#17363C] bg-[#071417]"
                    >
                      <button
                        type="button"
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsedAssignGroups((prev) => ({
                            ...prev,
                            [jobTypeKey]: !prev[jobTypeKey],
                          }))
                        }
                        className="flex w-full items-center justify-between gap-2 border-b border-[#17363C] bg-[#0A1B1F] px-3.5 py-2.5 text-left font-mono transition-colors hover:bg-[#0D2328]"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className="inline-block h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ background: accent }}
                            aria-hidden="true"
                          />
                          <span
                            className="truncate text-xs sm:text-sm font-bold tracking-[0.04em] uppercase"
                            style={{ color: accent }}
                          >
                            {jobTypeKey}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          {activeInGroup > 0 && (
                            <span className="text-[11px] font-bold text-[#46D678] tabular-nums">
                              {activeInGroup} aktif
                            </span>
                          )}
                          <span className="rounded bg-[#0D2B31] px-1.5 py-0.5 text-[11px] font-bold tabular-nums text-[#D7E8A5]">
                            {groupFaults.length}
                          </span>
                          <ChevronDown
                            className={`h-4 w-4 text-[#7EA5A2] transition-transform ${
                              isCollapsed ? '-rotate-90' : ''
                            }`}
                            aria-hidden="true"
                          />
                        </div>
                      </button>

                      {!isCollapsed && (
                        <div className="divide-y divide-[#17363C]/70">
                          {groupFaults.map((fault) => {
                            const isUnderIntervention = fault.status === 'Müdahalede';
                            const isBreakPaused = fault.status === 'Duraklatıldı';
                            const isWaitingApproval = fault.status === 'Kapatma Onayı Bekliyor';
                            const isWaitingPart = fault.status === 'Parça Bekliyor';
                            const isWaitingExternal = fault.status === 'Dış Servis Bekleniyor';
                            const isUrgentSwitch = fault.status === 'Acil Geçiş / Duraklatıldı';
                            const isHandover =
                              fault.status === 'Vardiya Devri' || fault.status === 'Arıza Devri';
                            const isLockedByOperator = isUnderIntervention || isBreakPaused;
                            const effectiveTeam = getEffectiveAssignedTeam(fault);
                            const needsCloseApproval =
                              isWaitingApproval || effectiveTeam.length >= 2;
                            const isAssignedRow =
                              isUnderIntervention ||
                              isBreakPaused ||
                              isWaitingApproval ||
                              effectiveTeam.length > 0 ||
                              Boolean(fault.preAssignedTo);

                            const approvalApproved = fault.closeApproval
                              ? fault.closeApproval.requiredOperators.filter(
                                  (n) =>
                                    fault.closeApproval!.approvals[normalizeOperatorName(n)]
                                      ?.status === 'approved',
                                ).length
                              : 0;
                            const approvalTotal =
                              fault.closeApproval?.requiredOperators.length ?? 0;

                            const leadText = isWaitingApproval
                              ? `Onay (${approvalApproved}/${approvalTotal})`
                              : isBreakPaused
                                ? `Mola: ${formatShortOperatorName(fault.assignedTo) || 'Op'}`
                                : isUnderIntervention
                                  ? `${formatShortOperatorName(fault.assignedTo) || 'Op'}${
                                      fault.helpers.length > 0 ? ` +${fault.helpers.length}` : ''
                                    }`
                                  : effectiveTeam.length >= 2
                                    ? `Ortak (${effectiveTeam.length}): ${effectiveTeam.map(formatShortOperatorName).join(', ')}`
                                    : effectiveTeam[0] || fault.preAssignedTo
                                      ? `Atanan: ${formatShortOperatorName(effectiveTeam[0] ?? fault.preAssignedTo)}`
                                      : '';

                            const leadColor = isWaitingApproval
                              ? '#F59E0B'
                              : isBreakPaused
                                ? '#FBBF24'
                                : isUnderIntervention
                                  ? '#46D678'
                                  : '#A5B4FC';

                            const leadBg = isWaitingApproval
                              ? 'rgba(245,158,11,0.16)'
                              : isBreakPaused
                                ? 'rgba(251,191,36,0.16)'
                                : isUnderIntervention
                                  ? 'rgba(70,214,120,0.16)'
                                  : 'rgba(165,180,252,0.14)';

                            const rightTag = isWaitingApproval
                              ? `ONAY`
                              : isBreakPaused
                                ? 'MOLA'
                                : isUnderIntervention
                                  ? 'ANA'
                                  : isWaitingPart
                                    ? 'PARÇA'
                                    : isWaitingExternal
                                      ? 'SERVİS'
                                      : isUrgentSwitch
                                        ? 'ACİL'
                                        : isHandover
                                          ? 'DEVİR'
                                          : leadText
                                            ? 'ATANDI'
                                            : 'AÇIK';

                            const rightColor = isWaitingApproval
                              ? '#F59E0B'
                              : isBreakPaused
                                ? '#FBBF24'
                                : isUnderIntervention
                                  ? '#46D678'
                                  : isWaitingPart || isWaitingExternal
                                    ? '#FB923C'
                                    : isUrgentSwitch
                                      ? '#FB7185'
                                      : isHandover
                                        ? '#A5B4FC'
                                        : leadText
                                          ? '#4CB8C4'
                                          : '#7EA5A2';

                            return (
                              <button
                                key={fault.id}
                                type="button"
                                onClick={() => setAssignModalFaultId(fault.id)}
                                className={`flex w-full items-center justify-between gap-2.5 text-left transition-all hover:bg-[#0B1E23]/70 active:bg-[#0D2B31]/60 ${
                                  isAssignedRow
                                    ? needsCloseApproval
                                      ? 'px-3.5 py-2 sm:px-4 opacity-100 hover:bg-[#171607]/60'
                                      : 'px-3.5 py-1.5 sm:px-4 opacity-50 hover:opacity-95'
                                    : 'px-3.5 py-2.5 sm:px-4'
                                }`}
                              >
                                <div className="flex min-w-0 items-start gap-2.5">
                                  {needsCloseApproval ? (
                                    <span
                                      className="gold-approval-beacon mt-0.5 shrink-0"
                                      title="Çoklu kapatma onayı gerektirir (2+ görevli)"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <span
                                      className={`shrink-0 rounded-full border-2 ${
                                        isAssignedRow ? 'mt-1 h-2 w-2' : 'mt-1.5 h-2.5 w-2.5'
                                      } ${isUnderIntervention ? 'animate-pulse' : ''}`}
                                      style={{
                                        borderColor: isUnderIntervention
                                          ? '#46D678'
                                          : isBreakPaused
                                            ? '#FBBF24'
                                            : isWaitingPart || isWaitingExternal
                                              ? '#FB923C'
                                              : accent,
                                        backgroundColor: isUnderIntervention
                                          ? '#46D678'
                                          : isWaitingPart || isWaitingExternal
                                            ? '#FB923C33'
                                            : 'transparent',
                                      }}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <div className="min-w-0">
                                    <div
                                      className={`truncate font-bold leading-tight tracking-tight ${
                                        isAssignedRow
                                          ? 'text-[12px] sm:text-[13px]'
                                          : 'text-[14px] sm:text-[15px]'
                                      }`}
                                      style={{ color: accent }}
                                    >
                                      {fault.machine}
                                    </div>
                                    <div
                                      className={`flex items-center gap-1.5 min-w-0 leading-snug text-[#7EA5A2] ${
                                        isAssignedRow ? 'mt-0.5 text-[11px]' : 'mt-1 pb-0.5 text-xs'
                                      }`}
                                    >
                                      {leadText && (
                                        <span
                                          className={`inline-flex shrink-0 items-center gap-1 rounded px-1.5 py-0.5 font-bold leading-none ${
                                            isAssignedRow ? 'text-[10px]' : 'text-[11px]'
                                          } ${
                                            isUnderIntervention && !isBreakPaused && !isWaitingApproval
                                              ? 'active-op-blink-line'
                                              : ''
                                          }`}
                                          style={{ color: leadColor, background: leadBg }}
                                        >
                                          {!isWaitingApproval && (
                                            <OperatorUserIcon
                                              className="h-3 w-3 shrink-0"
                                              color={
                                                isBreakPaused
                                                  ? '#38BDF8'
                                                  : isUnderIntervention
                                                    ? '#22D3EE'
                                                    : '#FBBF24'
                                              }
                                              strokeWidth={2.2}
                                            />
                                          )}
                                          <span>{leadText}</span>
                                        </span>
                                      )}
                                      <span className="truncate">
                                        {fault.description || (leadText ? '' : 'Açıklama girilmemiş')}
                                      </span>
                                    </div>
                                  </div>
                                </div>

                                <div className="flex shrink-0 flex-col items-end leading-tight font-mono">
                                  {(() => {
                                    const fu = getFaultFollowUpSummary(fault);
                                    if (fu.total === 0) return null;
                                    return fu.activeCount > 0 ? (
                                      <span
                                        className="mb-0.5 inline-flex items-center gap-0.5 rounded border border-amber-400/50 bg-amber-500/20 px-1 py-0.5 text-[9.5px] font-extrabold text-amber-300 animate-pulse"
                                        title={`${fu.pendingOpsCount} uyarı cevap bekliyor`}
                                      >
                                        <Mail className="h-2.5 w-2.5" aria-hidden="true" />
                                        <span>{fu.pendingOpsCount}</span>
                                      </span>
                                    ) : fu.repliedCount > 0 ? (
                                      <span
                                        className="mb-0.5 inline-flex items-center gap-0.5 rounded border border-emerald-400/50 bg-emerald-500/20 px-1 py-0.5 text-[9.5px] font-bold text-emerald-300"
                                        title={`${fu.repliedCount} cevap geldi`}
                                      >
                                        <MailOpen className="h-2.5 w-2.5" aria-hidden="true" />
                                        <span>{fu.repliedCount}</span>
                                      </span>
                                    ) : null;
                                  })()}
                                  <span
                                    className={`font-extrabold tracking-wide ${
                                      isAssignedRow ? 'text-[10px]' : 'text-[11px]'
                                    }`}
                                    style={{ color: rightColor }}
                                  >
                                    {rightTag}
                                  </span>
                                  <span
                                    className={`mt-0.5 tabular-nums text-[#7EA5A2] ${
                                      isAssignedRow ? 'text-[10px]' : 'text-[11px]'
                                    }`}
                                  >
                                    {fault.createdAt ? formatTrTime(fault.createdAt) : '--:--'}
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
          </section>

          {/* Centered Mobile-Friendly Assignment Modal */}
          {assignModalFaultId && (() => {
            const fault = faults.find((f) => f.id === assignModalFaultId);
            if (!fault) return null;
            const normJt = (fault.jobType || '').toLocaleUpperCase('tr-TR');
            const accent =
              normJt.includes('ELEKTRİK') || normJt.includes('ELEKTRIK')
                ? '#FFFF00'
                : normJt.includes('MEKANİK') || normJt.includes('MEKANIK')
                  ? '#4CB8C4'
                  : normJt.includes('GÜVENL') || normJt.includes('GUVENL') || normJt.includes('İSG') || normJt.includes('ISG')
                    ? '#FB7185'
                    : normJt.includes('PLANLI')
                      ? '#F59E0B'
                      : normJt.includes('TEKRAR') || normJt.includes('EKRAR')
                        ? '#C084FC'
                        : '#94A3B8';
            const isWaitingApproval = fault.status === 'Kapatma Onayı Bekliyor';
            const effectiveTeam = getEffectiveAssignedTeam(fault);
            const toggleTeamMember = (memberName: string) => {
              const exists = effectiveTeam.some((n) => sameOperatorName(n, memberName));
              const next = exists
                ? effectiveTeam.filter((n) => !sameOperatorName(n, memberName))
                : [...effectiveTeam, memberName];
              void onAssignFaultTeam(fault.id, next);
            };
            const adminInTeam = effectiveTeam.some((n) =>
              sameOperatorName(n, currentAdmin.name),
            );

            return (
              <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-[2px]"
                onClick={() => setAssignModalFaultId(null)}
              >
                <div
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="assign-modal-title"
                  className="w-full max-w-md overflow-hidden rounded-2xl border border-[#1E474F] bg-[#071417] text-[#E2EFEA] shadow-2xl"
                  onClick={(e) => e.stopPropagation()}
                >
                  {/* Header */}
                  <div className="relative flex items-center justify-center border-b border-[#17363C] px-12 py-3">
                    <span
                      className="truncate font-mono text-xs font-bold tracking-wider uppercase"
                      style={{ color: accent }}
                    >
                      {fault.jobType || 'ARIZA ATAMA'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setAssignModalFaultId(null)}
                      aria-label="Kapat"
                      className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-lg border border-[#17363C] text-[#7EA5A2] hover:text-white"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  {/* Body */}
                  <div className="max-h-[75vh] overflow-y-auto p-4 space-y-4">
                    <div className="text-center space-y-1">
                      <h3
                        id="assign-modal-title"
                        className="text-lg sm:text-xl font-bold leading-snug break-words"
                        style={{ color: accent }}
                      >
                        {fault.machine}
                      </h3>
                      <div className="flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 font-mono text-xs text-[#7EA5A2]">
                        <span>{fault.status}</span>
                        {fault.createdAt && (
                          <span>· {formatTrDateAndTime(fault.createdAt)}</span>
                        )}
                        {fault.userName && (
                          <span>· Açan: {formatShortOperatorName(fault.userName)}</span>
                        )}
                      </div>
                      {fault.description && (
                        <p className="mt-2 rounded-xl border border-[#17363C] bg-[#061114] px-3 py-2 text-xs leading-relaxed text-[#E2EFEA]">
                          {fault.description}
                        </p>
                      )}
                    </div>

                    {/* Button-Only Operator Assignment (Single or Multi) */}
                    {!isWaitingApproval && (
                      <div className="space-y-2.5 rounded-xl border border-[#17363C] bg-[#061114] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#D7E8A5]">
                            Görevli Seç ({effectiveTeam.length})
                          </span>
                          <div className="flex items-center gap-1.5">
                            {effectiveTeam.length > 0 && (
                              <button
                                type="button"
                                onClick={() => void onAssignFaultTeam(fault.id, [])}
                                className="min-h-[30px] rounded-lg border border-white/15 bg-[#071417] px-2 text-[10px] font-bold text-[#7EA5A2] hover:text-white"
                              >
                                Temizle
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => toggleTeamMember(currentAdmin.name)}
                              className={`min-h-[30px] rounded-lg border px-2.5 text-[11px] font-bold ${
                                adminInTeam
                                  ? 'border-emerald-400/50 bg-emerald-500/20 text-emerald-200'
                                  : 'border-amber-400/40 bg-amber-500/15 text-amber-200'
                              }`}
                            >
                              {adminInTeam ? '✓ Siz Eklisiniz' : '+ Beni Ekle'}
                            </button>
                          </div>
                        </div>

                        {effectiveTeam.length >= 2 && (
                          <div
                            className="flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-extrabold"
                            style={{
                              borderColor: 'rgba(255, 215, 0, 0.7)',
                              background: 'rgba(255, 215, 0, 0.14)',
                              color: '#FFD700',
                            }}
                          >
                            <span className="gold-approval-beacon shrink-0" style={{ width: 10, height: 10 }} aria-hidden="true" />
                            <span>Çoklu seçim açıldı — kapatmada ortak onay istenir.</span>
                          </div>
                        )}

                        <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-3">
                          {operatorsSortedForAssign.map((op) => {
                            const selected = effectiveTeam.some((n) =>
                              sameOperatorName(n, op.name),
                            );
                            return (
                              <button
                                key={`modal-team-${fault.id}-${op.id}`}
                                type="button"
                                onClick={() => toggleTeamMember(op.name)}
                                className={`min-h-[44px] rounded-xl border px-2.5 py-2 text-xs font-bold transition-colors ${
                                  selected
                                    ? 'border-[#22D3EE] bg-[#0D2B31] text-[#D7E8A5]'
                                    : 'border-[#17363C] bg-[#071417] text-[#7EA5A2] hover:text-[#D7E8A5]'
                                }`}
                              >
                                {selected ? '✓ ' : '+ '}
                                {formatShortOperatorName(op.name)}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    {/* Action Footer */}
                    {(effectiveTeam.length > 0 ||
                      Boolean(fault.preAssignedTo) ||
                      Boolean(fault.assignedTo) ||
                      (fault.adminFollowUps?.length ?? 0) > 0) && (() => {
                      const fu = getFaultFollowUpSummary(fault);
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            setAssignModalFaultId(null);
                            setFollowUpFaultId(fault.id);
                          }}
                          className={`flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-xl border px-3 text-xs font-extrabold transition ${
                            fu.activeCount > 0
                              ? 'border-amber-400 bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                              : 'border-amber-400/45 bg-amber-500/12 text-amber-300 hover:bg-amber-500/20'
                          }`}
                        >
                          <MessageSquareWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span>
                            {fu.activeCount > 0
                              ? `Uyarı Takibi (${fu.pendingOpsCount} cevap bekliyor)`
                              : fu.repliedCount > 0
                                ? `Uyarı / Sor (${fu.repliedCount} cevap var)`
                                : 'Görevliye Uyarı / Mesaj Gönder'}
                          </span>
                        </button>
                      );
                    })()}
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => {
                          setAssignModalFaultId(null);
                          onOpenMachineChangeModal(fault);
                        }}
                        className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-xl border border-amber-400/40 bg-amber-500/12 px-3 text-xs font-bold text-amber-200 hover:bg-amber-500/20"
                      >
                        <ArrowLeftRight className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Makine Değiştir</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setAssignModalFaultId(null);
                          setPendingDeleteFault(fault);
                        }}
                        className="inline-flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border border-red-500/45 bg-red-500/15 px-3.5 text-xs font-bold text-red-200 hover:bg-red-500/25"
                      >
                        <Trash2 className="h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>Sil</span>
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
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
                      setPanelError(null);
                      try {
                        await onSetAllOperatorsQrBypass(preset.id);
                        setNowMs(Date.now());
                      } catch (err) {
                        setPanelError(
                          err instanceof Error
                            ? err.message
                            : 'Toplu QR yetkisi güncellenemedi.',
                        );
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
                                setPanelError(null);
                                try {
                                  await onSetOperatorDiscipline(op, branch.id);
                                } catch (err) {
                                  setPanelError(
                                    err instanceof Error
                                      ? err.message
                                      : 'Operatör branşı güncellenemedi.',
                                  );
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
                                  setPanelError(null);
                                  try {
                                    await onSetOperatorQrBypass(op, preset.id);
                                    setNowMs(Date.now());
                                  } catch (err) {
                                    setPanelError(
                                      err instanceof Error
                                        ? err.message
                                        : 'Operatör QR yetkisi güncellenemedi.',
                                    );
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
                  const isFieldAlert =
                    !isAdminRow &&
                    (msg.senderDiscipline === 'Saha Bildirimi' || msg.senderUid === 'saha-bildirim');
                  return (
                    <div
                      key={msg.id}
                      className={`flex items-start justify-between gap-3 py-3 first:pt-1 last:pb-0 ${
                        isAdminRow
                          ? 'my-1 rounded-lg border border-amber-400/30 border-l-4 border-l-amber-400 bg-[#241B0A]/80 px-3'
                          : isFieldAlert
                            ? 'my-1 rounded-lg border border-orange-400/40 border-l-4 border-l-orange-500 bg-[#26160B]/85 px-3'
                            : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5 text-xs font-semibold text-white">
                          <span
                            className={
                              isAdminRow
                                ? 'text-amber-200 font-bold'
                                : isFieldAlert
                                  ? 'text-orange-200 font-bold'
                                  : ''
                            }
                          >
                            {isFieldAlert ? msg.senderName : formatShortOperatorName(msg.senderName)}
                          </span>
                          {isAdminRow && (
                            <span className="inline-flex items-center rounded border border-amber-400/45 bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold text-amber-300">
                              ADMIN
                            </span>
                          )}
                          {isFieldAlert && (
                            <span className="inline-flex items-center rounded border border-orange-400/50 bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold text-orange-300">
                              SAHA BİLDİRİMİ
                            </span>
                          )}
                          <span className="font-normal text-zinc-400">
                            {isAdminRow || isFieldAlert || !msg.senderDiscipline
                              ? '· '
                              : `· ${msg.senderDiscipline} · `}
                            {msg.createdAt ? `${datePrefix}${formatTrTime(msg.createdAt)}` : ''}
                          </span>
                        </div>
                        {msg.machine && (
                          <div className="font-mono text-[11px] text-[#22D3EE]">
                            {msg.machine}
                          </div>
                        )}
                        <p
                          className={`mt-1 text-xs break-words ${
                            isAdminRow || isFieldAlert ? 'text-white' : 'text-zinc-300'
                          }`}
                        >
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
                {totalPendingSheetsCount > 0 ? (
                  <span className="text-amber-300">
                    {' '}
                    (
                    {[
                      pendingArchiveCount > 0 ? `${pendingArchiveCount} arıza` : '',
                      pendingOperatorLogCount > 0 ? `${pendingOperatorLogCount} operatör logu` : '',
                    ]
                      .filter(Boolean)
                      .join(' + ')}{' '}
                    Sheets gönderimi bekliyor)
                  </span>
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

                {totalPendingSheetsCount > 0 && sheetsWebhookUrl && (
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
                        : `Bekleyen ${totalPendingSheetsCount} Kaydı Sheets’e Gönder`}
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
                  Kartsız ve tamamen ücretsiz çalışır. Yeni arıza geldiğinde (kapalıyken her dakika kontrol edilir) <strong className="text-zinc-200">Makine Adı ve İş Türü</strong> (iş türü rengiyle), sohbete mesaj yazıldığında (içerik göstermeden yalnızca “yeni mesaj var” uyarısı) <strong className="text-zinc-200">Sistem Mesajı</strong> başlığıyla bildirim gider. Görev atama bildirimleri kapalıdır.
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
                      Yalnızca Google Sheets’e aktarılmış (<code className="text-zinc-300">sheetSynced</code>) 7 günden eski kapanan arıza kayıtları ve 7 günden eski performans logları otomatik silinir (son 7 gün korunur). Ekip sohbeti otomatik silinmez, yalnızca Admin tarafından silinir.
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
          archivedFaults={archivedFaults}
          logSettings={logSettings}
          sheetsWebhookUrl={sheetsWebhookUrl}
          config={shiftWorkloadConfig}
          scheduleConfig={shiftScheduleConfig}
          onSaveConfig={onSaveShiftWorkloadConfig}
          onSendBulkTwoMinWarning={onSendShiftEndBulkWarning}
          onResolveOperatorJob={onResolveShiftOperatorJob}
          onOpenCloseFault={onOpenCloseFaultFromAdmin}
          onExportWorkloadRows={onExportShiftWorkloadRows}
        />
      )}

      {/* TAB: 2-WEEK SHIFT & WEEKEND OVERTIME PLANNER */}
      {subTab === 'schedule' && (
        <AdminShiftSchedulePanel
          currentAdmin={currentAdmin}
          operators={operators}
          sheetsWebhookUrl={sheetsWebhookUrl}
          config={shiftScheduleConfig}
          onSaveConfig={onSaveShiftScheduleConfig}
          onOpenSheetsSetup={() => setSubTab('messages')}
        />
      )}

      {/* TAB: ADMIN TARGETED PUSH NOTIFICATION */}
      {subTab === 'notify' && (
        <section className="rounded-2xl border border-[#17363C] bg-[#0B171A] p-4 shadow-lg space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2 border-b border-white/10 pb-3">
            <div className="flex items-start gap-2.5">
              <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#22D3EE]/35 bg-[#22D3EE]/12">
                <BellRing className="h-4.5 w-4.5 text-[#22D3EE]" aria-hidden="true" />
              </div>
              <div>
                <h2 className="text-sm font-extrabold tracking-tight text-white">
                  Admin Bildirim Gönder
                </h2>
                <p className="text-[11px] text-zinc-400">
                  Tek kişiye, tek cihaza, ELK/MEK bölümüne veya tüm ekibe anlık kilit ekranı bildirimi gönderin.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSubTab('messages')}
              className="rounded-lg border border-white/10 bg-[#0D1013] px-2.5 py-1.5 font-mono text-[10px] font-semibold text-zinc-300 hover:bg-white/10"
            >
              Apps Script &amp; VAPID Ayarları
            </button>
          </div>

          <AdminTargetedPushPanel
            sheetsWebhookUrl={sheetsWebhookUrl}
            operators={operators}
          />
        </section>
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
      {adminRejectTarget && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#14171A] p-4 sm:p-5 text-white shadow-2xl space-y-3">
            <h3 className="text-sm font-bold text-red-300">
              Kapatma Onayını Reddet — {adminRejectTarget.fault.machine}
            </h3>
            <p className="text-xs text-zinc-300">
              {adminRejectTarget.targetOperatorName &&
              !sameOperatorName(adminRejectTarget.targetOperatorName, currentAdmin.name)
                ? `${formatShortOperatorName(adminRejectTarget.targetOperatorName)} adına reddediyorsunuz.`
                : 'Kapatma onayını reddediyorsunuz.'}{' '}
              Yazdığınız açıklama otomatik olarak <strong>Ekip Mesajlarına</strong> düşecektir.
            </p>
            <textarea
              rows={3}
              value={adminRejectNote}
              onChange={(e) => {
                setAdminRejectError(null);
                setAdminRejectNote(e.target.value);
              }}
              placeholder="Neden kapatılmaması gerektiğini yazın (en az 3 karakter)..."
              className="w-full rounded-xl border border-white/15 bg-[#0D1013] p-3 text-xs text-white placeholder:text-zinc-500 focus:border-red-400 focus:outline-none"
            />
            {adminRejectError && (
              <p className="text-xs font-medium text-red-400">{adminRejectError}</p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setAdminRejectTarget(null)}
                className="flex min-h-[42px] flex-1 items-center justify-center rounded-xl border border-white/15 bg-[#0D1013] text-xs font-semibold text-zinc-300"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => {
                  const cleaned = adminRejectNote.trim();
                  if (cleaned.length < 3) {
                    setAdminRejectError('Lütfen en az 3 karakter açıklama yazın.');
                    return;
                  }
                  const target = adminRejectTarget;
                  setAdminRejectTarget(null);
                  void onRespondCloseApproval({
                    fault: target.fault,
                    decision: 'reject',
                    note: cleaned,
                    targetOperatorName: target.targetOperatorName,
                  });
                }}
                className="flex min-h-[42px] flex-1 items-center justify-center rounded-xl bg-red-500 text-xs font-bold text-white hover:bg-red-400"
              >
                HAYIR · Mesaja Yaz
              </button>
            </div>
          </div>
        </div>
      )}

      {followUpFaultId && (() => {
        const fuFault = faults.find((f) => f.id === followUpFaultId);
        if (!fuFault) return null;
        return (
          <AdminFollowUpModal
            fault={fuFault}
            adminName={currentAdmin.name}
            sheetsWebhookUrl={sheetsWebhookUrl}
            onClose={() => setFollowUpFaultId(null)}
          />
        );
      })()}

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
