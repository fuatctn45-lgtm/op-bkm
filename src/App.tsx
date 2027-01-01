/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  AlertTriangle,
  ArrowLeftRight,
  Bell,
  BellOff,
  BellRing,
  CheckCircle2,
  ClipboardList,
  Clock,
  Home,
  KeyRound,
  Mail,
  MessageSquare,
  PauseCircle,
  RefreshCw,
  Settings,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { LiveFaultBoard } from './components/mobile/LiveFaultBoard';
import { LoginPinScreen } from './components/mobile/LoginPinScreen';
import type { MachineOption } from './components/mobile/MachineChangeModal';
import { SplashOverlay } from './components/mobile/SplashOverlay';
import {
  applyFontScale,
  loadSavedFontScale,
  saveFontScale,
} from './lib/fontScaleSettings';

const ActiveJobView = lazy(() =>
  import('./components/mobile/ActiveJobView').then((m) => ({ default: m.ActiveJobView })),
);
const AdminPanelView = lazy(() =>
  import('./components/mobile/AdminPanelView').then((m) => ({ default: m.AdminPanelView })),
);
const CloseFaultSheet = lazy(() =>
  import('./components/mobile/CloseFaultSheet').then((m) => ({ default: m.CloseFaultSheet })),
);
const DailyLogsView = lazy(() =>
  import('./components/mobile/DailyLogsView').then((m) => ({ default: m.DailyLogsView })),
);
const MachineChangeModal = lazy(() =>
  import('./components/mobile/MachineChangeModal').then((m) => ({ default: m.MachineChangeModal })),
);
const FontSizeModal = lazy(() =>
  import('./components/mobile/FontSizeModal').then((m) => ({ default: m.FontSizeModal })),
);
const OperatorFollowUpOverlay = lazy(() =>
  import('./components/mobile/OperatorFollowUpOverlay').then((m) => ({
    default: m.OperatorFollowUpOverlay,
  })),
);
const QrScannerModal = lazy(() =>
  import('./components/mobile/QrScannerModal').then((m) => ({ default: m.QrScannerModal })),
);
const ShiftMovementView = lazy(() =>
  import('./components/mobile/ShiftMovementView').then((m) => ({ default: m.ShiftMovementView })),
);
const TeamChatView = lazy(() =>
  import('./components/mobile/TeamChatView').then((m) => ({ default: m.TeamChatView })),
);
const WelcomeTasksModal = lazy(() =>
  import('./components/mobile/WelcomeTasksModal').then((m) => ({ default: m.WelcomeTasksModal })),
);

function LazyViewFallback() {
  return (
    <div className="flex min-h-[160px] w-full items-center justify-center">
      <div
        className="h-6 w-6 animate-spin rounded-full border-2 border-[#17363C] border-t-[#46D678]"
        aria-label="Yükleniyor"
      />
    </div>
  );
}
import { DOWNTIME_REASONS, FAULT_REASONS } from './data/defaultPlan';
import { hashPin } from './lib/firebase';
import {
  appendRowsToCustomSheet,
  DEFAULT_SPREADSHEET_ID,
  DEFAULT_VERI_OPERATORS,
  fetchLiveEtiketQrMappings,
  fetchLiveVeriSheet,
  formatTrTimeWithSeconds,
  loadCachedEtiketQrMappings,
} from './lib/googleSheets';
import { getJobTypeCardTheme, getJobTypePushStyle } from './lib/jobTypeColors';
import {
  adminResolveShiftOperatorJob,
  applyFaultPauseVariation,
  assignFaultByAdmin,
  assignFaultTeamByAdmin,
  bulkImportMachineQrMappings,
  cancelCloseApprovalRequest,
  changeFaultMachineByAdmin,
  closeFaultArchiveToSheetsAndDelete,
  createOperatorProfile,
  DEFAULT_LOG_DURATION_SETTINGS,
  DEFAULT_PUSH_SETTINGS,
  deleteAllTeamMessagesByAdmin,
  deleteFaultByAdmin,
  deleteMachineQrMapping,
  deleteOperatorProfile,
  deleteTeamMessageByAdmin,
  fetchArchivedFaultsCached,
  fetchPerformanceLogsCached,
  findOperatorActiveFault,
  forceUnlockOperator,
  formatShortOperatorName,
  getEffectiveAssignedTeam,
  getOperatorBreakInfo,
  invalidateLogsCache,
  isFaultBreakPaused,
  isJobTypeVisibleForDiscipline,
  isOperatorBreakPausedOnFault,
  isOperatorQrBypassActive,
  leaveFaultAsHelper,
  manualRefreshAllData,
  markWaitingTriggerArrived,
  mergeMachineQrMappings,
  needsMultiCloseApproval,
  normalizeOperatorName,
  pauseFaultForBreak,
  rejectFaultMachineChangeByAdmin,
  requestCloseApproval,
  requestFaultMachineChange,
  respondCloseApproval,
  resumeFaultFromBreak,
  runDailyFirestoreCleanup,
  sameOperatorName,
  saveLogDurationSettings,
  saveMachineQrMapping,
  savePushSettings,
  saveSheetsWebhookUrl,
  saveShiftScheduleConfig,
  saveShiftWorkloadConfig,
  sendTeamMessage,
  setAllOperatorsQrBypass,
  setOperatorDiscipline,
  setOperatorQrBypass,
  startOrJoinFaultWithQr,
  subscribeDailyCleanupStatus,
  subscribeFactoryMachines,
  subscribeFaults,
  subscribeLogDurationSettings,
  subscribeMachineQrMappings,
  subscribeMessages,
  subscribeOperators,
  subscribePushSettings,
  subscribeSheetsWebhookUrl,
  subscribeShiftScheduleConfig,
  subscribeShiftWorkloadConfig,
  syncOperatorsFromVeriSheet,
  syncPendingArchivesToWebhook,
  syncPendingOperatorLogsToWebhook,
  type CloseFaultInput,
  type DailyCleanupStatus,
  type PauseVariationKey,
} from './lib/maintenanceService';
import {
  formatNewFaultPushMessage,
  getNotificationPermissionState,
  playFaultAlertTone,
  registerPushForOperator,
  sendTestPushViaWebhook,
  showLocalFaultNotification,
  subscribeForegroundPushMessages,
  triggerNewFaultPushViaWebhook,
  triggerShiftEndWarningPushViaWebhook,
  triggerTeamChatPushViaWebhook,
  vibrateFaultAlert,
  type PushPermissionState,
} from './lib/pushNotificationService';
import { DEFAULT_SHIFT_SCHEDULE_CONFIG } from './lib/shiftSchedule';
import {
  DEFAULT_SHIFT_WORKLOAD_CONFIG,
  type ActiveOperatorJobInfo,
} from './lib/shiftWorkload';
import type {
  AppTab,
  ArchivedFaultRecord,
  BreakPauseReason,
  FaultRecord,
  LogDurationSettings,
  MachineQrMapping,
  MaintenanceOperator,
  PerformanceLogRecord,
  PushNotificationSettings,
  QrBypassPreset,
  ReferenceLists,
  ShiftScheduleConfig,
  ShiftWorkloadConfig,
  TeamMessage,
} from './types/app';

const SAVED_OPERATOR_KEY = 'bakim_takip_operator_session';
const CHAT_READ_STATE_PREFIX = 'bakim_takip_chat_read_';

interface ChatReadState {
  lastReadMs: number;
  readIds: string[];
}

function loadChatReadState(operatorId: string): ChatReadState | null {
  try {
    const raw = localStorage.getItem(`${CHAT_READ_STATE_PREFIX}${operatorId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<ChatReadState>;
    if (typeof parsed.lastReadMs !== 'number') return null;
    return {
      lastReadMs: parsed.lastReadMs,
      readIds: Array.isArray(parsed.readIds)
        ? parsed.readIds.filter((id): id is string => typeof id === 'string')
        : [],
    };
  } catch {
    return null;
  }
}

function saveChatReadState(operatorId: string, state: ChatReadState) {
  try {
    localStorage.setItem(
      `${CHAT_READ_STATE_PREFIX}${operatorId}`,
      JSON.stringify({
        lastReadMs: state.lastReadMs,
        readIds: state.readIds.slice(-150),
      }),
    );
  } catch {
    // Ignore storage errors
  }
}

interface ToastMessage {
  kind: 'success' | 'error';
  text: string;
}

export default function App() {
  const [sheetsWebhookUrl, setSheetsWebhookUrl] = useState('');
  const [logSettings, setLogSettings] = useState<LogDurationSettings>({
    ...DEFAULT_LOG_DURATION_SETTINGS,
  });
  const [machineQrMappings, setMachineQrMappings] = useState<MachineQrMapping[]>([]);
  const [etiketQrMappings, setEtiketQrMappings] = useState<MachineQrMapping[]>(() =>
    loadCachedEtiketQrMappings(),
  );
  const [archivedFaults, setArchivedFaults] = useState<ArchivedFaultRecord[]>([]);

  const [operators, setOperators] = useState<MaintenanceOperator[]>([]);
  const [operatorsLoaded, setOperatorsLoaded] = useState(false);
  const [selectedActiveFaultId, setSelectedActiveFaultId] = useState<string | null>(null);
  const startInFlightRef = useRef(false);
  const helperExitInFlightRef = useRef(false);
  const closeInFlightRef = useRef(false);
  const variationInFlightRef = useRef(false);
  const pendingSheetsSyncInFlightRef = useRef(false);
  const reconnectSyncStateRef = useRef({
    sheetsWebhookUrl: '',
    archivedFaults: [] as ArchivedFaultRecord[],
    performanceLogs: [] as PerformanceLogRecord[],
    operators: [] as MaintenanceOperator[],
  });
  const [sessionOperator, setSessionOperator] = useState<MaintenanceOperator | null>(() => {
    try {
      const raw = localStorage.getItem(SAVED_OPERATOR_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw) as MaintenanceOperator;
      return parsed?.id && parsed?.name ? parsed : null;
    } catch {
      return null;
    }
  });
  const [splashOperator, setSplashOperator] = useState<MaintenanceOperator | null>(
    () => sessionOperator,
  );

  const [faults, setFaults] = useState<FaultRecord[]>([]);
  const [messages, setMessages] = useState<TeamMessage[]>([]);
  const [performanceLogs, setPerformanceLogs] = useState<PerformanceLogRecord[]>([]);

  const [referenceLists, setReferenceLists] = useState<ReferenceLists>({
    faultReasons: [...FAULT_REASONS],
    downtimeReasons: [...DOWNTIME_REASONS],
    machines: [],
    sheetOperators: [...DEFAULT_VERI_OPERATORS],
    source: 'default',
  });

  const [activeTab, setActiveTab] = useState<AppTab>(() => {
    try {
      const tabParam = new URLSearchParams(window.location.search).get('tab');
      if (tabParam === 'chat') return 'chat';
    } catch {
      // Ignore URL parse issues
    }
    return 'faults';
  });
  const [qrScanIntent, setQrScanIntent] = useState<{
    fault: FaultRecord;
    purpose: 'start' | 'unlock-actions' | 'helper-exit' | 'pause-break' | 'resume-break';
    breakReason?: BreakPauseReason;
  } | null>(null);
  const [secondQrUnlockedFaultId, setSecondQrUnlockedFaultId] = useState<string | null>(null);
  const [closingFault, setClosingFault] = useState<FaultRecord | null>(null);
  const [closingMode, setClosingMode] = useState<'fault' | 'planned'>('fault');
  const [approvalRejectFault, setApprovalRejectFault] = useState<FaultRecord | null>(null);
  const [approvalRejectNote, setApprovalRejectNote] = useState('');
  const [approvalRejectError, setApprovalRejectError] = useState<string | null>(null);
  const [approvalActionBusyId, setApprovalActionBusyId] = useState<string | null>(null);
  const [machineChangeTargetFault, setMachineChangeTargetFault] = useState<FaultRecord | null>(null);
  const [showFontSizeModal, setShowFontSizeModal] = useState(false);
  const [fontScale, setFontScale] = useState<number>(() => loadSavedFontScale());
  const [seenFollowUpReplyKeys, setSeenFollowUpReplyKeys] = useState<string[]>([]);
  const [openFollowUpFaultRequest, setOpenFollowUpFaultRequest] = useState<{
    faultId: string;
    nonce: number;
  } | null>(null);
  const [factoryMachines, setFactoryMachines] = useState<MachineOption[]>([]);
  const [dailyCleanupStatus, setDailyCleanupStatus] = useState<DailyCleanupStatus>({
    lastRunDate: null,
    lastDeletedCount: 0,
  });
  const [webhookLoaded, setWebhookLoaded] = useState(false);
  const [chatLinkedFault, setChatLinkedFault] = useState<FaultRecord | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);
  const [lastUpdatedAt, setLastUpdatedAt] = useState<Date>(() => new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const lastManualRefreshMsRef = useRef<number>(0);
  const [incomingFaultBanner, setIncomingFaultBanner] = useState<FaultRecord | null>(null);
  const [chatReadState, setChatReadState] = useState<ChatReadState | null>(null);
  const [faultsLoaded, setFaultsLoaded] = useState(false);
  const [welcomeAssignedTasks, setWelcomeAssignedTasks] = useState<FaultRecord[] | null>(null);
  const welcomeCheckedForOpRef = useRef<string | null>(null);
  const seenFaultIdsRef = useRef<Set<string>>(new Set());
  const faultsBootstrappedRef = useRef(false);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const localSentMessageIdsRef = useRef<Set<string>>(new Set());
  const messagesBootstrappedRef = useRef(false);
  const lastChatAlertMsRef = useRef(0);
  const [pushSettings, setPushSettings] = useState<PushNotificationSettings>({
    ...DEFAULT_PUSH_SETTINGS,
  });
  const [shiftWorkloadConfig, setShiftWorkloadConfig] = useState<ShiftWorkloadConfig>({
    ...DEFAULT_SHIFT_WORKLOAD_CONFIG,
  });
  const [shiftScheduleConfig, setShiftScheduleConfig] = useState<ShiftScheduleConfig>({
    ...DEFAULT_SHIFT_SCHEDULE_CONFIG,
  });
  const [liveTeamNeedsSchedule, setLiveTeamNeedsSchedule] = useState(false);
  const lastAlertedShiftWarningRef = useRef<string | null>(null);
  const [shiftBannerTickMs, setShiftBannerTickMs] = useState(() => Date.now());
  const [pushPermission, setPushPermission] = useState<PushPermissionState>(() =>
    getNotificationPermissionState(),
  );
  const [pushMode, setPushMode] = useState<'fcm' | 'local-only' | 'none'>(() =>
    getNotificationPermissionState() === 'granted' ? 'local-only' : 'none',
  );
  const [enablingPush, setEnablingPush] = useState(false);

  const effectiveMachineQrMappings = useMemo(
    () => mergeMachineQrMappings(machineQrMappings, etiketQrMappings),
    [machineQrMappings, etiketQrMappings],
  );

  const knownMachines = useMemo<MachineOption[]>(() => {
    const map = new Map<string, MachineOption>();
    const addMachine = (machine: string, costCenter: string) => {
      const cleanM = machine.trim();
      const cleanC = costCenter.trim();
      if (!cleanM) return;
      const key = cleanM.toLocaleUpperCase('tr-TR');
      const existing = map.get(key);
      if (!existing || (!existing.costCenter && cleanC)) {
        map.set(key, { machine: cleanM, costCenter: cleanC });
      }
    };
    for (const m of factoryMachines) addMachine(m.machine, m.costCenter);
    for (const m of referenceLists.machines) addMachine(m.machine, m.costCenter);
    for (const m of effectiveMachineQrMappings) addMachine(m.machine, m.costCenter);
    for (const f of faults) addMachine(f.machine, f.costCenter);
    for (const a of archivedFaults) addMachine(a.machine, a.costCenter);
    for (const p of performanceLogs) addMachine(p.machine, p.costCenter);
    return Array.from(map.values()).sort((a, b) => a.machine.localeCompare(b.machine, 'tr'));
  }, [factoryMachines, referenceLists.machines, effectiveMachineQrMappings, faults, archivedFaults, performanceLogs]);

  const pendingMachineRequests = useMemo(
    () => faults.filter((f) => Boolean(f.machineChangeRequest)),
    [faults],
  );

  const showToast = (kind: ToastMessage['kind'], text: string) => {
    setToast({ kind, text });
  };

  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4200);
    return () => window.clearTimeout(id);
  }, [toast]);

  // Live ETİKET (batkod) QR master list sync (0 Firestore reads)
  useEffect(() => {

    let cancelled = false;
    const refreshEtiketQrs = async () => {
      const list = await fetchLiveEtiketQrMappings();
      if (!cancelled && list.length > 0) {
        setEtiketQrMappings(list);
      }
    };

    void refreshEtiketQrs();

    const handleVis = () => {
      if (document.visibilityState === 'visible') {
        void refreshEtiketQrs();
      }
    };
    document.addEventListener('visibilitychange', handleVis);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVis);
    };
  }, []);

  // Automatically read live "veri" tab from Google Sheets on startup & foreground return (zero Google login needed)
  useEffect(() => {
    let cancelled = false;

    const refreshFromVeri = async () => {
      const lists = await fetchLiveVeriSheet(DEFAULT_SPREADSHEET_ID);
      if (cancelled || lists.source !== 'sheets') return;
      setReferenceLists(lists);

      // Re-validate saved session against live "veri" sheet passwords & roles
      if (sessionOperator && lists.sheetOperators.length > 0) {
        const matchedSeed = lists.sheetOperators.find(
          (s) =>
            s.name.trim().toLocaleUpperCase('tr-TR') ===
            sessionOperator.name.trim().toLocaleUpperCase('tr-TR'),
        );
        if (matchedSeed) {
          const livePinHash = await hashPin(matchedSeed.pin.trim());
          if (cancelled) return;
          if (sessionOperator.pinHash !== livePinHash) {
            try {
              localStorage.removeItem(SAVED_OPERATOR_KEY);
            } catch {
              // Ignore storage errors
            }
            resetSessionUiState();
            setSessionOperator(null);
            showToast('error', 'Şifreniz veri sayfasında değiştirildi. Lütfen yeni şifrenizle giriş yapın.');
          } else {
            const preservedDiscipline =
              sessionOperator.discipline === 'Mekanik' || sessionOperator.discipline === 'Elektrik'
                ? sessionOperator.discipline
                : matchedSeed.discipline;
            if (
              sessionOperator.role !== matchedSeed.role ||
              sessionOperator.discipline !== preservedDiscipline
            ) {
              const refreshed: MaintenanceOperator = {
                ...sessionOperator,
                role: matchedSeed.role,
                discipline: preservedDiscipline,
                photoUrl: matchedSeed.photoUrl ?? sessionOperator.photoUrl ?? null,
              };
              setSessionOperator(refreshed);
              try {
                localStorage.setItem(SAVED_OPERATOR_KEY, JSON.stringify(refreshed));
              } catch {
                // Ignore storage errors
              }
            }
          }
        }
      }
    };

    void refreshFromVeri();

    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void refreshFromVeri();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [sessionOperator?.id, sessionOperator?.pinHash]);

  // Keep Firestore bakimOplari automatically synced with any changed rows in live "veri" sheet (0 writes when unchanged)
  useEffect(() => {
    if (!operatorsLoaded || referenceLists.source !== 'sheets' || referenceLists.sheetOperators.length === 0) return;
    void syncOperatorsFromVeriSheet(referenceLists.sheetOperators, operators).catch(() => {
      // Non-fatal if temporarily offline
    });
  }, [referenceLists, operators.length, operatorsLoaded]);

  // Before PIN login, only cached operator roster runs for PIN verification (0 extra listeners)
  useEffect(() => {
    const unsubOps = subscribeOperators(
      (list) => {
        setOperators(list);
        setOperatorsLoaded(true);
        setLastUpdatedAt(new Date());
      },
      (err) => {
        setOperatorsLoaded(true);
        showToast('error', `Operatör listesi alınamadı: ${err.message}`);
      },
    );
    return () => {
      unsubOps();
    };
  }, []);

  const isSignedInOperator = Boolean(sessionOperator);

  // Start core shop-floor subscriptions only after PIN sign-in
  useEffect(() => {
    if (!isSignedInOperator) {
      faultsBootstrappedRef.current = false;
      seenFaultIdsRef.current.clear();
      setFaultsLoaded(false);
      return;
    }

    const unsubFaults = subscribeFaults(
      (list) => {
        if (!faultsBootstrappedRef.current) {
          for (const f of list) seenFaultIdsRef.current.add(f.id);
          faultsBootstrappedRef.current = true;
        }
        setFaults(list);
        setFaultsLoaded(true);
        setLastUpdatedAt(new Date());
      },
      (err) => {
        faultsBootstrappedRef.current = true;
        setFaultsLoaded(true);
        showToast('error', `Arızalar yüklenemedi: ${err.message}`);
      },
    );

    const unsubWebhook = subscribeSheetsWebhookUrl((url) => {
      setSheetsWebhookUrl(url);
      setWebhookLoaded(true);
    });
    const unsubLogSettings = subscribeLogDurationSettings((settings) => setLogSettings(settings));
    const unsubPushSettings = subscribePushSettings((settings) => setPushSettings(settings));
    const unsubFactoryMachines = subscribeFactoryMachines((list) => setFactoryMachines(list));
    const unsubMachineQrs = subscribeMachineQrMappings((list) => setMachineQrMappings(list));
    const unsubCleanup = subscribeDailyCleanupStatus((status) => setDailyCleanupStatus(status));
    const unsubShiftWorkload = subscribeShiftWorkloadConfig((cfg) => setShiftWorkloadConfig(cfg));

    return () => {
      unsubFaults();
      unsubWebhook();
      unsubLogSettings();
      unsubPushSettings();
      unsubFactoryMachines();
      unsubMachineQrs();
      unsubCleanup();
      unsubShiftWorkload();
    };
  }, [isSignedInOperator]);

  // Keep a single fixed limit(40) team messages listener while signed in (never tear down/reopen on tab switch)
  useEffect(() => {
    if (!isSignedInOperator) {
      messagesBootstrappedRef.current = false;
      seenMessageIdsRef.current.clear();
      return;
    }
    const unsubMessages = subscribeMessages(
      (list) => {
        if (!messagesBootstrappedRef.current) {
          for (const m of list) seenMessageIdsRef.current.add(m.id);
          messagesBootstrappedRef.current = true;
        }
        setMessages(list);
        setLastUpdatedAt(new Date());
      },
      () => {
        // Non-fatal if collection empty
      },
      25,
    );
    return () => unsubMessages();
  }, [isSignedInOperator]);

  // Load performance logs & closed-fault archive via 2-min cached getDocs (no onSnapshot) when Loglar or Admin is open
  useEffect(() => {
    if (!isSignedInOperator) return;
    if (activeTab !== 'logs' && activeTab !== 'shift' && activeTab !== 'admin') return;
    let cancelled = false;
    void Promise.all([
      fetchPerformanceLogsCached().catch(() => null),
      fetchArchivedFaultsCached().catch(() => null),
    ]).then(([perfList, archiveList]) => {
      if (cancelled) return;
      if (perfList) setPerformanceLogs(perfList);
      if (archiveList) setArchivedFaults(archiveList);
      if (perfList || archiveList) setLastUpdatedAt(new Date());
    });
    return () => {
      cancelled = true;
    };
  }, [isSignedInOperator, activeTab]);

  // Automatic daily Firestore cleanup (Admin devices only, runs at most once per calendar day)
  useEffect(() => {
    const isAdminSession =
      sessionOperator?.role === 'admin' || sessionOperator?.discipline === 'Admin';
    if (!webhookLoaded || !isAdminSession) return;

    const triggerDailyCleanup = () => {
      void runDailyFirestoreCleanup({ sheetsWebhookUrl })
        .then((res) => {
          if (res.errors.length > 0) {
            console.warn('[dailyCleanup] Otomatik temizlikte hata oluştu:', res.errors);
          } else if (!res.skipped) {
            const d = new Date();
            const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            setDailyCleanupStatus({
              lastRunDate: todayKey,
              lastDeletedCount: res.totalDeleted,
            });
          }
        })
        .catch((err) => {
          console.warn('[dailyCleanup] Otomatik temizlik çalıştırılamadı:', err);
        });
    };

    triggerDailyCleanup();

    const intervalId = window.setInterval(triggerDailyCleanup, 60 * 60 * 1000);
    return () => {
      window.clearInterval(intervalId);
    };
  }, [webhookLoaded, sheetsWebhookUrl, sessionOperator?.role, sessionOperator?.discipline]);

  // Keep latest state in a ref for reconnect sync without re-subscribing window listeners
  reconnectSyncStateRef.current = {
    sheetsWebhookUrl,
    archivedFaults,
    performanceLogs,
    operators,
  };

  // Auto-resend pending ariza-giris archives & operator_logs when network returns after offline period
  useEffect(() => {
    if (!isSignedInOperator) return;
    let wasOffline = typeof navigator !== 'undefined' && navigator.onLine === false;

    const handleOffline = () => {
      wasOffline = true;
    };

    const handleOnline = () => {
      const snapshot = reconnectSyncStateRef.current;
      const cleanUrl = snapshot.sheetsWebhookUrl.trim();
      if (!cleanUrl || pendingSheetsSyncInFlightRef.current) {
        wasOffline = false;
        return;
      }

      const localPendingArchives = snapshot.archivedFaults.filter(
        (a) => !a.sheetSynced && a.row.length > 0,
      );
      const localPendingLogs = snapshot.performanceLogs.filter(
        (log) => log.sheetSynced === false && String(log.role) !== 'Mola',
      );
      if (!wasOffline && localPendingArchives.length === 0 && localPendingLogs.length === 0) {
        return;
      }
      const cameBackFromOffline = wasOffline;
      wasOffline = false;

      pendingSheetsSyncInFlightRef.current = true;
      void (async () => {
        try {
          let archivesSource = snapshot.archivedFaults;
          let logsSource = snapshot.performanceLogs;
          if (cameBackFromOffline && archivesSource.length === 0 && logsSource.length === 0) {
            const [freshLogs, freshArchives] = await Promise.all([
              fetchPerformanceLogsCached({ force: true }),
              fetchArchivedFaultsCached({ force: true }),
            ]);
            logsSource = freshLogs;
            archivesSource = freshArchives;
            setPerformanceLogs(freshLogs);
            setArchivedFaults(freshArchives);
          }

          const hasPendingArch = archivesSource.some((a) => !a.sheetSynced && a.row.length > 0);
          const hasPendingLogs = logsSource.some(
            (log) => log.sheetSynced === false && String(log.role) !== 'Mola',
          );
          if (!hasPendingArch && !hasPendingLogs) return;

          const [sentArchives, sentOpLogs] = await Promise.all([
            hasPendingArch
              ? syncPendingArchivesToWebhook(cleanUrl, archivesSource).catch(() => 0)
              : Promise.resolve(0),
            hasPendingLogs
              ? syncPendingOperatorLogsToWebhook(cleanUrl, logsSource, snapshot.operators).catch(
                  () => 0,
                )
              : Promise.resolve(0),
          ]);

          if (sentArchives > 0) {
            setArchivedFaults((prev) =>
              prev.map((a) =>
                !a.sheetSynced && a.row.length > 0 ? { ...a, sheetSynced: true } : a,
              ),
            );
          }
          if (sentOpLogs > 0) {
            setPerformanceLogs((prev) =>
              prev.map((log) =>
                log.sheetSynced === false && String(log.role) !== 'Mola'
                  ? { ...log, sheetSynced: true }
                  : log,
              ),
            );
          }
        } finally {
          pendingSheetsSyncInFlightRef.current = false;
        }
      })();
    };

    window.addEventListener('offline', handleOffline);
    window.addEventListener('online', handleOnline);
    return () => {
      window.removeEventListener('offline', handleOffline);
      window.removeEventListener('online', handleOnline);
    };
  }, [isSignedInOperator]);

  const currentOperator = useMemo(() => {
    if (!sessionOperator) return null;
    const byId = operators.find((o) => o.id === sessionOperator.id);
    if (byId) return byId;
    const byName =
      operators.find(
        (o) => sameOperatorName(o.name, sessionOperator.name) && o.id.startsWith('op-'),
      ) ?? operators.find((o) => sameOperatorName(o.name, sessionOperator.name));
    return byName ?? sessionOperator;
  }, [operators, sessionOperator]);

  // Load persisted per-operator chat read state whenever operator changes
  useEffect(() => {
    if (!currentOperator) {
      setChatReadState(null);
      return;
    }
    setChatReadState(loadChatReadState(currentOperator.id));
    const savedScale = loadSavedFontScale(currentOperator.id);
    setFontScale(savedScale);
    applyFontScale(savedScale);
    try {
      const rawSeen = localStorage.getItem(
        `bakim_admin_seen_fu_replies_v1:${currentOperator.id}`,
      );
      const parsed = rawSeen ? (JSON.parse(rawSeen) as unknown) : [];
      setSeenFollowUpReplyKeys(Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : []);
    } catch {
      setSeenFollowUpReplyKeys([]);
    }
  }, [currentOperator?.id]);

  // Compute unread team messages from other operators (persists across refreshes & PIN switches)
  const unreadMessageCount = useMemo(() => {
    if (!currentOperator || activeTab === 'chat') return 0;
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;
    const readIdSet = chatReadState ? new Set(chatReadState.readIds) : null;

    return messages.filter((m) => {
      if (sameOperatorName(m.senderName, currentOperator.name)) return false;
      const msgTime = m.createdAt?.getTime() ?? null;
      if (chatReadState && readIdSet) {
        if (readIdSet.has(m.id)) return false;
        if (msgTime !== null && msgTime <= chatReadState.lastReadMs) return false;
        return true;
      }
      // First visit on this device for this operator: surface team messages from the last 24 hours
      return msgTime === null || msgTime >= cutoff24h;
    }).length;
  }, [messages, currentOperator, chatReadState, activeTab]);

  // Mark all current messages read while operator is viewing Sohbet
  useEffect(() => {
    if (activeTab !== 'chat' || !currentOperator) return;
    const maxMsgMs = messages.reduce(
      (max, m) => Math.max(max, m.createdAt?.getTime() ?? 0),
      0,
    );
    const nextState: ChatReadState = {
      lastReadMs: Math.max(Date.now(), maxMsgMs),
      readIds: messages.map((m) => m.id),
    };
    saveChatReadState(currentOperator.id, nextState);
    setChatReadState(nextState);
  }, [activeTab, currentOperator?.id, messages]);

  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(id);
  }, []);

  const isAdmin = useMemo(() => {
    if (!currentOperator) return false;
    return currentOperator.role === 'admin' || currentOperator.discipline === 'Admin';
  }, [currentOperator]);

  const unseenFollowUpReplies = useMemo(() => {
    if (!isAdmin) return [];
    const seenSet = new Set(seenFollowUpReplyKeys);
    const items: {
      key: string;
      faultId: string;
      repliedAt: string;
    }[] = [];
    for (const fault of faults) {
      for (const entry of fault.adminFollowUps ?? []) {
        for (const [opKey, rep] of Object.entries(entry.replies ?? {})) {
          if (!rep?.text) continue;
          const key = `${fault.id}:${entry.id}:${opKey}:${rep.repliedAt || ''}`;
          if (!seenSet.has(key)) {
            items.push({
              key,
              faultId: fault.id,
              repliedAt: rep.repliedAt || '',
            });
          }
        }
      }
    }
    return items.sort((a, b) => b.repliedAt.localeCompare(a.repliedAt));
  }, [isAdmin, faults, seenFollowUpReplyKeys]);

  const markFaultFollowUpRepliesSeen = (faultId: string) => {
    if (!currentOperator || !isAdmin) return;
    const targetFault = faults.find((f) => f.id === faultId);
    if (!targetFault) return;
    const keysToAdd: string[] = [];
    for (const entry of targetFault.adminFollowUps ?? []) {
      for (const [opKey, rep] of Object.entries(entry.replies ?? {})) {
        if (!rep?.text) continue;
        keysToAdd.push(`${targetFault.id}:${entry.id}:${opKey}:${rep.repliedAt || ''}`);
      }
    }
    if (keysToAdd.length === 0) return;
    setSeenFollowUpReplyKeys((prev) => {
      const merged = Array.from(new Set([...prev, ...keysToAdd])).slice(-300);
      try {
        localStorage.setItem(
          `bakim_admin_seen_fu_replies_v1:${currentOperator.id}`,
          JSON.stringify(merged),
        );
      } catch {
        // Ignore storage errors
      }
      return merged;
    });
  };

  const handleOpenLatestFollowUpReply = () => {
    const newest = unseenFollowUpReplies[0];
    if (!newest) return;
    setActiveTab('admin');
    setOpenFollowUpFaultRequest({ faultId: newest.faultId, nonce: Date.now() });
    markFaultFollowUpRepliesSeen(newest.faultId);
  };

  // Load shift schedule config (15-min TTL cached getDoc) only when Admin is viewing Admin tab
  // or when an operator opens the Canlı Ekip tab
  useEffect(() => {
    if ((!isAdmin || activeTab !== 'admin') && !liveTeamNeedsSchedule) return;
    const unsubShiftSchedule = subscribeShiftScheduleConfig((cfg) => setShiftScheduleConfig(cfg));
    return () => {
      unsubShiftSchedule();
    };
  }, [isAdmin, activeTab, liveTeamNeedsSchedule]);

  const pendingFaultPushTimersRef = useRef<number[]>([]);

  useEffect(() => {
    return () => {
      for (const t of pendingFaultPushTimersRef.current) {
        window.clearTimeout(t);
      }
      pendingFaultPushTimersRef.current = [];
    };
  }, []);

  // Detect brand-new incoming open faults -> instant audio/vibration/banner/local notification + low-contention coordinated Apps Script FCM push
  useEffect(() => {
    if (!faultsBootstrappedRef.current) return;

    const newlyArrived = faults.filter((f) => !seenFaultIdsRef.current.has(f.id));
    if (newlyArrived.length === 0) return;

    for (const f of newlyArrived) {
      seenFaultIdsRef.current.add(f.id);
    }

    if (!pushSettings.enabled) return;

    const newOpenFaults = newlyArrived.filter((f) => !f.status || f.status === 'Açık');
    if (newOpenFaults.length === 0) return;

    // Coordinate lock-screen FCM push via Apps Script bridge without thundering-herd simultaneous POSTs from every open device.
    // Apps Script's 1-minute server trigger already guarantees delivery even if no browser triggers immediately.
    if (sheetsWebhookUrl && document.visibilityState === 'visible') {
      const DEDUPE_STORAGE_KEY = 'bakim_push_triggered_faults_v1';
      const DEDUPE_TTL_MS = 10 * 60 * 1000;
      const MAX_FRESH_FAULT_AGE_MS = 90 * 1000;
      const now = Date.now();

      const readTriggeredMap = (): Record<string, number> => {
        try {
          const raw = window.localStorage.getItem(DEDUPE_STORAGE_KEY);
          if (!raw) return {};
          const parsed = JSON.parse(raw) as Record<string, number>;
          const pruned: Record<string, number> = {};
          for (const [k, ts] of Object.entries(parsed)) {
            if (typeof ts === 'number' && now - ts < DEDUPE_TTL_MS) {
              pruned[k] = ts;
            }
          }
          return pruned;
        } catch {
          return {};
        }
      };

      const markTriggered = (faultId: string) => {
        try {
          const map = readTriggeredMap();
          map[faultId] = Date.now();
          window.localStorage.setItem(DEDUPE_STORAGE_KEY, JSON.stringify(map));
        } catch {
          // ignore storage errors
        }
      };

      const stableBucketHash = (input: string): number => {
        let h = 2166136261;
        for (let i = 0; i < input.length; i++) {
          h ^= input.charCodeAt(i);
          h = Math.imul(h, 16777619);
        }
        return h >>> 0;
      };

      const triggeredMap = readTriggeredMap();
      const actorKey = currentOperator?.id || currentOperator?.name || 'anon';

      for (const f of newOpenFaults) {
        if (triggeredMap[f.id]) continue;

        // Skip stale faults (e.g. reconnected device catching up); server trigger already handled them
        const createdMs =
          f.createdAt instanceof Date
            ? f.createdAt.getTime()
            : f.createdAt
              ? Date.parse(String(f.createdAt))
              : NaN;
        if (Number.isFinite(createdMs) && now - createdMs > MAX_FRESH_FAULT_AGE_MS) {
          continue;
        }

        // Priority coordination:
        // - Visible Admin device acts as primary fast coordinator (350ms - 1100ms jitter).
        // - Non-Admin visible devices sample ~1/3 deterministically per fault with 2.6s - 5.6s jitter
        //   as fallback when no Admin screen is open (reducing simultaneous calls by ~67%+).
        const shouldCoordinate =
          isAdmin || stableBucketHash(`${f.id}:${actorKey}`) % 3 === 0;
        if (!shouldCoordinate) continue;

        const delayMs = isAdmin
          ? 350 + Math.floor(Math.random() * 750)
          : 2600 + Math.floor(Math.random() * 3000);

        const timerId = window.setTimeout(() => {
          pendingFaultPushTimersRef.current = pendingFaultPushTimersRef.current.filter(
            (id) => id !== timerId,
          );
          if (document.visibilityState !== 'visible') return;
          const latestMap = readTriggeredMap();
          if (latestMap[f.id]) return;
          markTriggered(f.id);
          void triggerNewFaultPushViaWebhook(sheetsWebhookUrl, f).catch(() => {});
        }, delayMs);

        pendingFaultPushTimersRef.current.push(timerId);
      }
    }

    if (!currentOperator) return;

    const relevant = [...newOpenFaults]
      .reverse()
      .find(
        (f) =>
          isAdmin ||
          isJobTypeVisibleForDiscipline(f.jobType, currentOperator.discipline) ||
          sameOperatorName(f.preAssignedTo, currentOperator.name),
      );

    if (relevant) {
      setIncomingFaultBanner(relevant);
      playFaultAlertTone();
      vibrateFaultAlert();
      const windowUnfocused =
        document.visibilityState !== 'visible' ||
        (typeof document.hasFocus === 'function' && !document.hasFocus());
      if (windowUnfocused) {
        const msg = formatNewFaultPushMessage(relevant);
        void showLocalFaultNotification(msg.title, msg.body, `ariza-${relevant.id}`, {
          tab: 'faults',
          faultId: relevant.id,
          type: 'new_fault',
        });
      }
    }
  }, [faults, currentOperator, isAdmin, pushSettings.enabled, sheetsWebhookUrl]);

  // Silently sync FCM token whenever operator is signed in & notification permission was already granted
  useEffect(() => {
    if (!currentOperator || !pushSettings.enabled) return;
    if (getNotificationPermissionState() !== 'granted') return;
    let cancelled = false;
    void registerPushForOperator({
      operator: currentOperator,
      vapidKey: pushSettings.vapidKey,
      sheetsWebhookUrl,
      interactive: false,
    }).then((res) => {
      if (cancelled) return;
      setPushPermission(res.permission);
      if (res.ok) setPushMode(res.mode);
    });
    return () => {
      cancelled = true;
    };
  }, [
    currentOperator?.id,
    currentOperator?.discipline,
    currentOperator?.role,
    pushSettings.vapidKey,
    pushSettings.enabled,
    sheetsWebhookUrl,
  ]);

  // Listen for Service Worker notification click deep-links (e.g., tapping "Ekip Sohbeti" or fault push)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const handleSwMessage = (event: MessageEvent) => {
      const payload = event.data as { type?: string; tab?: string } | null;
      if (payload?.type === 'OPEN_TAB') {
        if (payload.tab === 'chat') {
          setActiveTab('chat');
        } else if (payload.tab === 'faults') {
          setActiveTab('faults');
        }
      }
    };
    navigator.serviceWorker.addEventListener('message', handleSwMessage);
    return () => {
      navigator.serviceWorker.removeEventListener('message', handleSwMessage);
    };
  }, []);

  // Detect brand-new incoming team messages from other devices -> instant alert tone, vibration, toast & OS notification
  useEffect(() => {
    if (!messagesBootstrappedRef.current || !currentOperator) return;
    const newlyArrived = messages.filter((m) => !seenMessageIdsRef.current.has(m.id));
    if (newlyArrived.length === 0) return;

    for (const m of newlyArrived) {
      seenMessageIdsRef.current.add(m.id);
    }

    const fromOtherDevices = newlyArrived.filter(
      (m) => !localSentMessageIdsRef.current.has(m.id),
    );
    if (fromOtherDevices.length === 0) return;

    const windowUnfocused =
      document.visibilityState !== 'visible' ||
      (typeof document.hasFocus === 'function' && !document.hasFocus());

    if (activeTab !== 'chat' || windowUnfocused) {
      const now = Date.now();
      if (now - lastChatAlertMsRef.current >= 2500) {
        lastChatAlertMsRef.current = now;
        playFaultAlertTone();
        vibrateFaultAlert();
        showToast('success', 'Sistem Mesajı — Sistem mesajı geldi.');
      }

      if (windowUnfocused) {
        const latest = fromOtherDevices[fromOtherDevices.length - 1];
        void showLocalFaultNotification(
          'Sistem Mesajı',
          'Sistem mesajı geldi.',
          `ekip-sohbeti-${latest.id}`,
          { tab: 'chat', type: 'team_chat' },
        );
      }
    }
  }, [messages, currentOperator, activeTab]);

  // Listen for foreground FCM messages (e.g., team chat push, fault push, or test push while app is open)
  useEffect(() => {
    let cleanup: (() => void) | null = null;
    let active = true;
    void subscribeForegroundPushMessages(({ title, body, faultId, tag, type, tab }) => {
      if (!active) return;
      const windowUnfocused =
        document.visibilityState !== 'visible' ||
        (typeof document.hasFocus === 'function' && !document.hasFocus());

      if (type === 'team_chat' || tab === 'chat') {
        const now = Date.now();
        if (now - lastChatAlertMsRef.current >= 2500) {
          lastChatAlertMsRef.current = now;
          playFaultAlertTone();
          vibrateFaultAlert();
          showToast('success', `${title} — ${body}`);
        }
        if (windowUnfocused) {
          void showLocalFaultNotification(
            title || 'Sistem Mesajı',
            body || 'Sistem mesajı geldi.',
            tag || `ekip-sohbeti-${Date.now()}`,
            { tab: 'chat', type: 'team_chat' },
          );
        }
        return;
      }
      playFaultAlertTone();
      vibrateFaultAlert();
      showToast('success', `${title}${body ? ` — ${body}` : ''}`);
      if (windowUnfocused) {
        void showLocalFaultNotification(
          title || 'Arıza Bildirimi',
          body || 'Arıza geldi.',
          tag || (faultId ? `ariza-${faultId}` : `bakim-takip-${Date.now()}`),
          { tab: tab || 'faults', faultId, type },
        );
      }
    }).then((unsub) => {
      if (active) {
        cleanup = unsub;
      } else {
        unsub();
      }
    });
    return () => {
      active = false;
      if (cleanup) cleanup();
    };
  }, []);

  const handleSendShiftEndBulkWarning = async (shiftKey: string, shiftLabel: string) => {
    if (!currentOperator) return;
    const warningText = `VARDİYA SONU UYARISI (${shiftLabel}): Vardiya sonu raporu çıkartılacak — lütfen 2 dk içinde vardiyanızı devredin veya işinizi kapatın.`;
    const messageId = await sendTeamMessage({
      senderName: currentOperator.name,
      senderDiscipline: currentOperator.discipline,
      senderUid: currentOperator.id,
      text: warningText,
      machine: null,
      faultId: null,
    });
    localSentMessageIdsRef.current.add(messageId);
    const nowIso = new Date().toISOString();
    const updatedCfg: ShiftWorkloadConfig = {
      ...shiftWorkloadConfig,
      lastWarningAt: nowIso,
      lastWarningShiftKey: shiftKey,
      lastWarningBy: currentOperator.name,
    };
    await saveShiftWorkloadConfig(updatedCfg);
    if (sheetsWebhookUrl) {
      void triggerShiftEndWarningPushViaWebhook(sheetsWebhookUrl, {
        shiftLabel,
        messageId,
      }).catch(() => {});
    }
    showToast(
      'success',
      'Tüm operatörlere 2 dakikalık vardiya sonu uyarısı gönderildi.',
    );
  };

  // Live 1-second tick only while 2-minute shift-end warning banner is active
  const shiftWarningRemainingSec = useMemo(() => {
    if (!shiftWorkloadConfig.lastWarningAt) return 0;
    const warnMs = new Date(shiftWorkloadConfig.lastWarningAt).getTime();
    if (!Number.isFinite(warnMs)) return 0;
    const elapsedSec = Math.floor((shiftBannerTickMs - warnMs) / 1000);
    if (elapsedSec < 0 || elapsedSec >= 120) return 0;
    return 120 - elapsedSec;
  }, [shiftWorkloadConfig.lastWarningAt, shiftBannerTickMs]);

  useEffect(() => {
    if (!shiftWorkloadConfig.lastWarningAt) return;
    const warnMs = new Date(shiftWorkloadConfig.lastWarningAt).getTime();
    if (!Number.isFinite(warnMs)) return;
    const elapsedSec = Math.floor((Date.now() - warnMs) / 1000);
    if (elapsedSec >= 120) return;

    // Alert operator devices immediately when a fresh shift-end warning arrives
    if (lastAlertedShiftWarningRef.current !== shiftWorkloadConfig.lastWarningAt) {
      lastAlertedShiftWarningRef.current = shiftWorkloadConfig.lastWarningAt;
      if (elapsedSec < 90) {
        playFaultAlertTone();
        vibrateFaultAlert();
        const unfocused =
          document.visibilityState !== 'visible' ||
          (typeof document.hasFocus === 'function' && !document.hasFocus());
        if (unfocused) {
          void showLocalFaultNotification(
            'Vardiya Sonu Uyarısı',
            'Vardiya sonu raporu çıkartılacak — 2 dk içinde vardiyanızı devredin.',
            `vardiya-sonu-${warnMs}`,
            { tab: 'faults', type: 'shift_warning' },
          );
        }
      }
    }

    setShiftBannerTickMs(Date.now());
    const id = window.setInterval(() => setShiftBannerTickMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [shiftWorkloadConfig.lastWarningAt]);

  const handleTogglePushNotifications = async () => {
    if (!currentOperator || enablingPush) return;
    setEnablingPush(true);
    try {
      const res = await registerPushForOperator({
        operator: currentOperator,
        vapidKey: pushSettings.vapidKey,
        sheetsWebhookUrl,
        interactive: true,
      });
      setPushPermission(res.permission);
      setPushMode(res.mode);
      showToast(res.ok ? 'success' : 'error', res.message);
    } finally {
      setEnablingPush(false);
    }
  };

  const canBypassQr = useMemo(() => {
    if (!currentOperator) return false;
    return isAdmin || isOperatorQrBypassActive(currentOperator, nowMs);
  }, [currentOperator, isAdmin, nowMs]);

  const myActiveFaults = useMemo(() => {
    if (!currentOperator) return [];
    return faults.filter(
      (f) =>
        (f.status === 'Müdahalede' || f.status === 'Duraklatıldı') &&
        (sameOperatorName(f.assignedTo, currentOperator.name) ||
          f.helpers.some((h) => sameOperatorName(h, currentOperator.name))),
    );
  }, [faults, currentOperator]);

  const handleRespondCloseApproval = async (input: {
    fault: FaultRecord;
    decision: 'approve' | 'reject';
    note?: string;
    targetOperatorName?: string;
    adminForceClose?: boolean;
  }) => {
    if (!currentOperator) return;
    setApprovalActionBusyId(input.fault.id);
    try {
      const res = await respondCloseApproval({
        fault: input.fault,
        actor: currentOperator,
        allOperators: operators,
        decision: input.decision,
        note: input.note,
        targetOperatorName: input.targetOperatorName,
        adminForceClose: input.adminForceClose,
        sheetsWebhookUrl: sheetsWebhookUrl || null,
        logSettings,
      });
      if (res.outcome === 'closed') {
        setFaults((prev) => prev.filter((f) => f.id !== input.fault.id));
        invalidateLogsCache();
        if (res.sheetSynced) {
          showToast('success', `${input.fault.machine}: Tüm onaylar tamamlandı, arıza kapatılıp arşivlendi.`);
        } else if (sheetsWebhookUrl) {
          showToast(
            'error',
            `${input.fault.machine} kapatıldı fakat Sheets senkron hatası: ${res.sheetError || 'Bağlantı hatası'}.`,
          );
        } else {
          showToast('success', `${input.fault.machine}: Tüm onaylar tamamlandı, arıza kapatıldı.`);
        }
      } else if (res.outcome === 'approved-waiting') {
        const waiting = (res.pendingOperators ?? []).map(formatShortOperatorName).join(', ');
        showToast('success', `Onay kaydedildi. Bekleyen: ${waiting}`);
      } else if (res.outcome === 'rejected') {
        showToast('success', `${input.fault.machine} kapatma onayı reddedildi ve mesajlara yazıldı.`);
      } else if (res.outcome === 'already-closed') {
        showToast('success', 'Bu arıza zaten kapatılmış.');
      } else if (res.outcome === 'cancelled') {
        showToast('error', 'Bu kapatma onayı süreci artık aktif değil.');
      }
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Onay işlemi kaydedilemedi.');
    } finally {
      setApprovalActionBusyId(null);
    }
  };

  const handleCancelCloseApproval = async (fault: FaultRecord) => {
    if (!currentOperator) return;
    try {
      await cancelCloseApprovalRequest(fault, currentOperator);
      showToast('success', `${fault.machine} kapatma onayı süreci sonlandırıldı.`);
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Süreç sonlandırılamadı.');
    }
  };

  const pendingCloseApprovalsAll = useMemo(
    () =>
      faults.filter(
        (f) => f.status === 'Kapatma Onayı Bekliyor' && Boolean(f.closeApproval),
      ),
    [faults],
  );

  const pendingCloseApprovalsForMe = useMemo(() => {
    if (!currentOperator) return [];
    const myKey = normalizeOperatorName(currentOperator.name);
    return pendingCloseApprovalsAll.filter((f) => {
      const ca = f.closeApproval!;
      const isRequired = ca.requiredOperators.some((n) => sameOperatorName(n, currentOperator.name));
      if (!isRequired) return false;
      return ca.approvals[myKey]?.status !== 'approved';
    });
  }, [pendingCloseApprovalsAll, currentOperator]);

  const activeFaultForCurrentOp = useMemo(() => {
    if (!currentOperator) return null;
    if (selectedActiveFaultId) {
      const selected = myActiveFaults.find((f) => f.id === selectedActiveFaultId);
      if (selected) return selected;
    }
    return findOperatorActiveFault(faults, currentOperator);
  }, [faults, currentOperator, myActiveFaults, selectedActiveFaultId]);

  const isSecondQrUnlocked = Boolean(
    activeFaultForCurrentOp &&
      (canBypassQr || secondQrUnlockedFaultId === activeFaultForCurrentOp.id),
  );

  useEffect(() => {
    if (
      secondQrUnlockedFaultId &&
      (!activeFaultForCurrentOp || activeFaultForCurrentOp.id !== secondQrUnlockedFaultId)
    ) {
      setSecondQrUnlockedFaultId(null);
    }
  }, [activeFaultForCurrentOp, secondQrUnlockedFaultId]);

  // Re-lock 2nd QR whenever the operator leaves the Aktif İş tab or backgrounds the app,
  // so closing/pause/handover options always require a fresh scan at the machine.
  useEffect(() => {
    if (!secondQrUnlockedFaultId) return;
    if (activeTab !== 'active' && !closingFault && !qrScanIntent) {
      setSecondQrUnlockedFaultId(null);
    }
  }, [activeTab, closingFault, qrScanIntent, secondQrUnlockedFaultId]);

  useEffect(() => {
    if (!secondQrUnlockedFaultId) return;
    const handleVisibility = () => {
      if (document.hidden && !closingFault) {
        setSecondQrUnlockedFaultId(null);
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [secondQrUnlockedFaultId, closingFault]);

  // Startup / PIN login check: show 10s welcome alert only if operator has waiting assigned tasks
  useEffect(() => {
    if (!currentOperator || !faultsLoaded) return;
    if (welcomeCheckedForOpRef.current === currentOperator.id) return;
    welcomeCheckedForOpRef.current = currentOperator.id;

    const assignedWaiting = faults.filter((f) => {
      if (f.status === 'Kapandı') return false;
      if (isOperatorBreakPausedOnFault(f, currentOperator.name)) {
        return true;
      }
      if (f.status === 'Müdahalede') return false;
      if (sameOperatorName(f.preAssignedTo, currentOperator.name)) return true;
      return false;
    });

    if (assignedWaiting.length > 0) {
      setWelcomeAssignedTasks(assignedWaiting);
    }
  }, [currentOperator?.id, currentOperator?.name, faultsLoaded, faults]);

  const resetSessionUiState = () => {
    welcomeCheckedForOpRef.current = null;
    setClosingFault(null);
    setApprovalRejectFault(null);
    setApprovalRejectNote('');
    setApprovalRejectError(null);
    setMachineChangeTargetFault(null);
    setIncomingFaultBanner(null);
    setWelcomeAssignedTasks(null);
    setSecondQrUnlockedFaultId(null);
    setSelectedActiveFaultId(null);
    setQrScanIntent(null);
    setChatLinkedFault(null);
    setActiveTab('faults');
  };

  const handleOperatorSwitch = () => {
    try {
      localStorage.removeItem(SAVED_OPERATOR_KEY);
    } catch {
      // Ignore storage errors
    }
    resetSessionUiState();
    setSplashOperator(null);
    setSessionOperator(null);
  };

  const handlePinSuccess = (
    operator: MaintenanceOperator,
    liveVeri?: ReferenceLists | null,
  ) => {
    resetSessionUiState();
    if (liveVeri && liveVeri.source === 'sheets') {
      setReferenceLists(liveVeri);
    }
    setSessionOperator(operator);
    setSplashOperator(operator);
    try {
      localStorage.setItem(SAVED_OPERATOR_KEY, JSON.stringify(operator));
    } catch {
      // Ignore storage errors
    }
    setActiveTab('faults');
    showToast(
      'success',
      `Hoş geldiniz, ${formatShortOperatorName(operator.name)} (${operator.discipline})`,
    );
  };

  const handleManualRefresh = async () => {
    if (isRefreshing) return;
    const MANUAL_REFRESH_COOLDOWN_MS = 30_000;
    const elapsedMs = Date.now() - lastManualRefreshMsRef.current;
    if (lastManualRefreshMsRef.current > 0 && elapsedMs < MANUAL_REFRESH_COOLDOWN_MS) {
      const remainingSec = Math.max(1, Math.ceil((MANUAL_REFRESH_COOLDOWN_MS - elapsedMs) / 1000));
      showToast('error', `Tekrar yenilemek için ${remainingSec} sn bekleyin.`);
      return;
    }
    lastManualRefreshMsRef.current = Date.now();
    const refreshScope: 'faults' | 'logs' | 'admin' =
      activeTab === 'admin'
        ? 'admin'
        : activeTab === 'logs' || activeTab === 'shift'
          ? 'logs'
          : 'faults';
    setIsRefreshing(true);
    try {
      const [refreshed, liveEtiket] = await Promise.all([
        manualRefreshAllData({ scope: refreshScope }),
        fetchLiveEtiketQrMappings(),
      ]);
      if (liveEtiket.length > 0) setEtiketQrMappings(liveEtiket);
      if (refreshed.faults) setFaults(refreshed.faults);
      if (refreshed.operators) {
        setOperators(refreshed.operators);
        setOperatorsLoaded(true);
      }
      if (refreshed.performanceLogs) setPerformanceLogs(refreshed.performanceLogs);
      if (refreshed.archivedFaults) setArchivedFaults(refreshed.archivedFaults);
      if (refreshed.liveVeri && refreshed.liveVeri.source === 'sheets') {
        setReferenceLists(refreshed.liveVeri);
        const targetOps = refreshed.operators ?? operators;
        if (refreshed.liveVeri.sheetOperators.length > 0 && targetOps.length > 0) {
          void syncOperatorsFromVeriSheet(refreshed.liveVeri.sheetOperators, targetOps).catch(
            () => {},
          );
        }
      }
      if ('serviceWorker' in navigator) {
        const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
        await Promise.all(regs.map((r) => r.update().catch(() => {})));
      }
      const now = new Date();
      setLastUpdatedAt(now);
      showToast('success', `Sistem güncellendi (${formatTrTimeWithSeconds(now)})`);
    } catch {
      showToast('error', 'Güncelleme sırasında bağlantı hatası oluştu.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const syncLocalOperatorLock = (
    lock: {
      activeFaultId: string | null;
      activeFaultMachine: string | null;
      activeRole: 'primary' | 'helper' | null;
      activeJobKind: 'fault' | 'planned' | null;
    },
  ) => {
    if (!currentOperator) return;
    setOperators((prev) =>
      prev.map((op) =>
        op.id === currentOperator.id || sameOperatorName(op.name, currentOperator.name)
          ? { ...op, ...lock }
          : op,
      ),
    );
    setSessionOperator((prev) => {
      if (!prev) return prev;
      const updated = { ...prev, ...lock };
      try {
        localStorage.setItem(SAVED_OPERATOR_KEY, JSON.stringify(updated));
      } catch {
        // Ignore storage errors
      }
      return updated;
    });
  };

  const executeStartFault = async (
    fault: FaultRecord,
    options?: { rethrowOnError?: boolean },
  ) => {
    if (!currentOperator || startInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    const otherActive = findOperatorActiveFault(faults, currentOperator, liveTarget.id);
    if (otherActive) {
      const msg = isOperatorBreakPausedOnFault(otherActive, currentOperator.name)
        ? `Duraklatma Kilidi: "${otherActive.machine}" arızanız molada duraklatılmış durumda. Başka işe bakamazsınız.`
        : `Tek Aktif İş Kilidi: Şu an "${otherActive.machine}" arızasında aktif müdahaledesiniz. Yeni arızaya geçmeden önce mevcut işi kapatın veya duraklatın.`;
      showToast('error', msg);
      if (options?.rethrowOnError) {
        throw new Error(msg);
      }
      setQrScanIntent(null);
      return;
    }
    startInFlightRef.current = true;
    try {
      const { outcome, fault: updatedFault } = await startOrJoinFaultWithQr(
        liveTarget,
        currentOperator,
        faults,
      );
      setFaults((prev) => prev.map((f) => (f.id === updatedFault.id ? updatedFault : f)));
      syncLocalOperatorLock({
        activeFaultId: updatedFault.id,
        activeFaultMachine: updatedFault.machine,
        activeRole: outcome === 'joined-helper' ? 'helper' : 'primary',
        activeJobKind: 'fault',
      });
      setQrScanIntent(null);
      setSecondQrUnlockedFaultId(null);
      setSelectedActiveFaultId(updatedFault.id);
      setActiveTab('active');
      if (outcome === 'joined-helper') {
        showToast('success', `${updatedFault.machine} arızasına Yardımcı olarak katıldınız.`);
      } else if (outcome === 'resumed') {
        showToast('success', `${updatedFault.machine} müdahalesine kaldığınız yerden devam edildi.`);
      } else {
        showToast('success', `${updatedFault.machine} için bakım başlatıldı.`);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Müdahale başlatılamadı.';
      showToast('error', msg);
      if (options?.rethrowOnError) {
        throw err instanceof Error ? err : new Error(msg);
      }
    } finally {
      startInFlightRef.current = false;
    }
  };

  const executePauseBreak = async (
    fault: FaultRecord,
    reason: BreakPauseReason,
    options?: { rethrowOnError?: boolean },
  ) => {
    if (!currentOperator || startInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    startInFlightRef.current = true;
    try {
      const { allPaused } = await pauseFaultForBreak(
        liveTarget,
        currentOperator,
        operators,
        reason,
      );
      setQrScanIntent(null);
      setSecondQrUnlockedFaultId(null);
      setSelectedActiveFaultId(liveTarget.id);
      setActiveTab('active');
      showToast(
        'success',
        allPaused
          ? `DURAKLATILDI (${reason}): Süreniz durduruldu. Dönüşte QR okutarak devam edin.`
          : `DURAKLATILDI (${reason}): Yalnızca sizin süreniz durduruldu, diğer ekip arkadaşları kesintisiz devam ediyor.`,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Arıza duraklatılamadı.';
      showToast('error', msg);
      if (options?.rethrowOnError) {
        throw err instanceof Error ? err : new Error(msg);
      }
    } finally {
      startInFlightRef.current = false;
    }
  };

  const executeResumeBreak = async (
    fault: FaultRecord,
    options?: { rethrowOnError?: boolean },
  ) => {
    if (!currentOperator || startInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    startInFlightRef.current = true;
    try {
      await resumeFaultFromBreak(liveTarget, currentOperator, operators);
      setQrScanIntent(null);
      setSecondQrUnlockedFaultId(null);
      setSelectedActiveFaultId(liveTarget.id);
      setActiveTab('active');
      showToast('success', `${liveTarget.machine} bakımına kaldığınız yerden devam edildi.`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bakıma devam edilemedi.';
      showToast('error', msg);
      if (options?.rethrowOnError) {
        throw err instanceof Error ? err : new Error(msg);
      }
    } finally {
      startInFlightRef.current = false;
    }
  };

  const handleRequestFaultStart = (fault: FaultRecord) => {
    if (!currentOperator || startInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    if (isOperatorBreakPausedOnFault(liveTarget, currentOperator.name)) {
      handleRequestBreakResume(liveTarget);
      return;
    }
    if (isFaultBreakPaused(liveTarget)) {
      showToast(
        'error',
        `Bu arıza şu an "${liveTarget.breakReason || 'Mola'}" nedeniyle duraklatıldı. Moladaki bakımcı QR okutup devam ettirene kadar işlem yapılamaz.`,
      );
      return;
    }
    const otherActive = findOperatorActiveFault(faults, currentOperator, liveTarget.id);
    if (otherActive) {
      showToast(
        'error',
        isOperatorBreakPausedOnFault(otherActive, currentOperator.name)
          ? `Duraklatma Kilidi: "${otherActive.machine}" arızanız molada duraklatılmış durumda. Başka işe bakamazsınız.`
          : `Tek Aktif İş Kilidi: Şu an "${otherActive.machine}" arızasında aktif müdahaledesiniz. Yeni arızaya geçmeden önce mevcut işi kapatın veya duraklatın.`,
      );
      return;
    }
    if (canBypassQr) {
      void executeStartFault(liveTarget);
      return;
    }
    setQrScanIntent({ fault: liveTarget, purpose: 'start' });
  };

  const handleRequestBreakPause = (fault: FaultRecord, reason: BreakPauseReason) => {
    if (!currentOperator || startInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    // Always require a fresh machine QR scan for tea/meal breaks for all non-admin operators
    if (isAdmin) {
      void executePauseBreak(liveTarget, reason);
      return;
    }
    setQrScanIntent({ fault: liveTarget, purpose: 'pause-break', breakReason: reason });
  };

  const handleRequestBreakResume = (fault: FaultRecord) => {
    if (!currentOperator || startInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    setSelectedActiveFaultId(liveTarget.id);
    // Always require a fresh machine QR scan when returning from tea/meal break for all non-admin operators
    if (isAdmin) {
      void executeResumeBreak(liveTarget);
      return;
    }
    setQrScanIntent({ fault: liveTarget, purpose: 'resume-break' });
  };

  const handleRequestSecondQr = (fault: FaultRecord) => {
    if (!currentOperator) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    setSelectedActiveFaultId(liveTarget.id);
    const isHelperOnFault =
      !sameOperatorName(liveTarget.assignedTo, currentOperator.name) &&
      liveTarget.helpers.some((h) => sameOperatorName(h, currentOperator.name));

    if (isOperatorBreakPausedOnFault(liveTarget, currentOperator.name) && !isHelperOnFault) {
      setActiveTab('active');
      return;
    }

    if (canBypassQr || secondQrUnlockedFaultId === liveTarget.id) {
      setSecondQrUnlockedFaultId(liveTarget.id);
      setActiveTab('active');
      return;
    }
    setQrScanIntent({
      fault: liveTarget,
      purpose: 'unlock-actions',
    });
  };

  const handleQrVerified = async () => {
    if (!qrScanIntent || !currentOperator) return;
    const liveTarget = faults.find((f) => f.id === qrScanIntent.fault.id) ?? qrScanIntent.fault;
    if (qrScanIntent.purpose === 'helper-exit') {
      await handleLeaveAsHelper(liveTarget, undefined, { rethrowOnError: true });
      return;
    }
    if (qrScanIntent.purpose === 'unlock-actions') {
      const isHelperOnTarget =
        !sameOperatorName(liveTarget.assignedTo, currentOperator.name) &&
        liveTarget.helpers.some((h) => sameOperatorName(h, currentOperator.name));
      setSecondQrUnlockedFaultId(liveTarget.id);
      setQrScanIntent(null);
      setActiveTab('active');
      showToast(
        'success',
        isHelperOnTarget
          ? `${liveTarget.machine}: 2. QR doğrulandı, yapılan iş açıklamasını yazıp yardımcılıktan çıkış yapabilirsiniz.`
          : `${liveTarget.machine}: 2. QR doğrulandı, işlem seçenekleri açıldı.`,
      );
      return;
    }
    if (qrScanIntent.purpose === 'pause-break') {
      await executePauseBreak(liveTarget, qrScanIntent.breakReason ?? 'Çay Molası', {
        rethrowOnError: true,
      });
      return;
    }
    if (qrScanIntent.purpose === 'resume-break') {
      await executeResumeBreak(liveTarget, { rethrowOnError: true });
      return;
    }
    await executeStartFault(liveTarget, { rethrowOnError: true });
  };

  const handleApplyVariation = async (
    fault: FaultRecord,
    variation: PauseVariationKey,
    note?: string,
  ) => {
    if (!currentOperator || variationInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    if (!canBypassQr && secondQrUnlockedFaultId !== liveTarget.id) {
      handleRequestSecondQr(liveTarget);
      return;
    }
    variationInFlightRef.current = true;
    try {
      const { heldHelpersCount } = await applyFaultPauseVariation(
        liveTarget,
        currentOperator,
        operators,
        variation,
        note,
        logSettings,
        sheetsWebhookUrl || null,
      );
      syncLocalOperatorLock({
        activeFaultId: null,
        activeFaultMachine: null,
        activeRole: null,
        activeJobKind: null,
      });
      setSecondQrUnlockedFaultId(null);
      setSelectedActiveFaultId(null);
      setActiveTab('faults');
      showToast(
        'success',
        heldHelpersCount > 0
          ? `Çalışma süreniz performans kayıtlarına anlık olarak işlendi ve kilidiniz açıldı. (${heldHelpersCount} yardımcı bakımcının kilidi de açıldı.)`
          : 'Çalışma süreniz performans kayıtlarına anlık olarak işlendi ve kilidiniz açıldı.',
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'İşlem kaydedilemedi.');
    } finally {
      variationInFlightRef.current = false;
    }
  };

  const handleLeaveAsHelper = async (
    fault: FaultRecord,
    helperNote?: string,
    options?: { rethrowOnError?: boolean },
  ) => {
    if (!currentOperator || helperExitInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === fault.id) ?? fault;
    if (!options?.rethrowOnError && !canBypassQr && secondQrUnlockedFaultId !== liveTarget.id) {
      handleRequestSecondQr(liveTarget);
      return;
    }
    helperExitInFlightRef.current = true;
    try {
      const { mins, logged, alreadyClosed, exitedDuringBreak, updatedFault } =
        await leaveFaultAsHelper(
          liveTarget,
          currentOperator,
          logSettings,
          operators,
          sheetsWebhookUrl || null,
          helperNote,
        );
      if (updatedFault) {
        setFaults((prev) => prev.map((f) => (f.id === updatedFault.id ? updatedFault : f)));
      } else if (alreadyClosed) {
        setFaults((prev) => prev.filter((f) => f.id !== liveTarget.id));
      }
      syncLocalOperatorLock({
        activeFaultId: null,
        activeFaultMachine: null,
        activeRole: null,
        activeJobKind: null,
      });
      setQrScanIntent(null);
      setSecondQrUnlockedFaultId(null);
      setSelectedActiveFaultId(null);
      setActiveTab('faults');
      if (alreadyClosed) {
        showToast(
          'success',
          'Arıza daha önce kapatılmış veya devredilmiş; yardımcı iş kilidiniz temizlendi.',
        );
      } else if (exitedDuringBreak) {
        showToast(
          'success',
          'Duraklatma sırasında yardımcılıktan çıkıldı. Çalışma süreniz performans kayıtlarına anlık olarak işlendi ve kilidiniz açıldı.',
        );
      } else {
        showToast(
          'success',
          logged
            ? `Yardımcılıktan çıkıldı${mins > 0 ? ` (${mins} dk)` : ''}. Çalışma süreniz performans kayıtlarına anlık olarak işlendi ve kilidiniz açıldı.`
            : 'Yardımcılıktan çıkıldı. Yalnızca sizin kilidiniz açıldı.',
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Yardımcılıktan çıkış yapılamadı.';
      showToast('error', msg);
      if (options?.rethrowOnError) {
        throw err instanceof Error ? err : new Error(msg);
      }
    } finally {
      helperExitInFlightRef.current = false;
    }
  };

  const handleConfirmCloseFault = async (input: CloseFaultInput) => {
    if (!closingFault || !currentOperator || closeInFlightRef.current) return;
    const liveTarget = faults.find((f) => f.id === closingFault.id) ?? closingFault;
    closeInFlightRef.current = true;
    try {
      // Multi-operator assigned task: freeze timers, release requester lock, and request approval
      if (
        needsMultiCloseApproval(liveTarget) &&
        liveTarget.status !== 'Kapatma Onayı Bekliyor'
      ) {
        const { requiredOperators } = await requestCloseApproval(
          liveTarget,
          currentOperator,
          operators,
          input,
        );
        syncLocalOperatorLock({
          activeFaultId: null,
          activeFaultMachine: null,
          activeRole: null,
          activeJobKind: null,
        });
        setClosingFault(null);
        setSecondQrUnlockedFaultId(null);
        setSelectedActiveFaultId(null);
        if (activeTab !== 'admin') {
          setActiveTab('faults');
        }
        showToast(
          'success',
          `Kapatma onayı istendi (${requiredOperators.length} görevli). Süreniz durduruldu ve iş kilidiniz açıldı.`,
        );
        return;
      }

      const {
        sheetSynced,
        sheetError,
        alreadyClosed,
        closedHelpersCount,
        processedHelpersCount,
        queuedOffline,
      } = await closeFaultArchiveToSheetsAndDelete(
        liveTarget,
        currentOperator,
        operators,
        input,
        sheetsWebhookUrl || null,
        logSettings,
      );
      syncLocalOperatorLock({
        activeFaultId: null,
        activeFaultMachine: null,
        activeRole: null,
        activeJobKind: null,
      });
      if (queuedOffline || alreadyClosed) {
        setFaults((prev) => prev.filter((f) => f.id !== liveTarget.id));
      }
      setClosingFault(null);
      setSecondQrUnlockedFaultId(null);
      setSelectedActiveFaultId(null);
      if (alreadyClosed) {
        if (activeTab !== 'admin') {
          setActiveTab('faults');
        }
        showToast(
          'success',
          'Bu arıza daha önce kapatılmış; çift kayıt engellendi ve iş kilidiniz temizlendi.',
        );
        return;
      }
      if (!queuedOffline) {
        invalidateLogsCache();
        if (activeTab === 'admin' || activeTab === 'logs' || activeTab === 'shift') {
          void Promise.all([
            fetchPerformanceLogsCached({ force: true }),
            fetchArchivedFaultsCached({ force: true }),
          ])
            .then(([freshLogs, freshArchives]) => {
              setPerformanceLogs(freshLogs);
              setArchivedFaults(freshArchives);
            })
            .catch(() => {});
        }
      }
      if (activeTab !== 'admin') {
        setActiveTab('faults');
      }
      if (queuedOffline) {
        showToast(
          'success',
          'Çevrimdışı/zayıf bağlantı algılandı — kapatma kaydı yerel çevrimdışı kuyruğa alındı, internet gelince otomatik senkronize edilecek.',
        );
        return;
      }
      const helperSuffix =
        processedHelpersCount > 0
          ? ` (${processedHelpersCount} yardımcı bakımcı süresi işlendi${closedHelpersCount > 0 ? ', aktif yardımcılar kapatıldı' : ''}).`
          : closedHelpersCount > 0
            ? ` ve ${closedHelpersCount} yardımcı da kapatıldı.`
            : '.';
      if (sheetSynced) {
        showToast(
          'success',
          `Arıza Google Sheets (ariza-giris) sekmesine yazıldı, aktif listeden silindi${helperSuffix}`,
        );
      } else if (sheetsWebhookUrl) {
        showToast(
          'error',
          `Arıza kapatılıp arşive alındı fakat Sheets'e yazılamadı: ${sheetError || 'Bağlantı hatası'}. Admin → Mesaj & Sheets'ten tekrar gönderebilirsiniz.`,
        );
      } else {
        showToast(
          'success',
          `Arıza kapatıldı ve arşive kaydedildi${helperSuffix} (Google Sheets'e otomatik düşmesi için Admin → Mesaj & Sheets kurulumunu 1 kez tamamlayın)`,
        );
      }
    } finally {
      closeInFlightRef.current = false;
    }
  };

  const handleMarkWaitingArrived = async (
    fault: FaultRecord,
    trigger: 'part-arrived' | 'external-arrived',
  ) => {
    try {
      await markWaitingTriggerArrived(fault, trigger);
      showToast(
        'success',
        trigger === 'part-arrived'
          ? `${fault.machine}: Yedek parça geldi işaretlendi — QR ile devam edilebilir.`
          : `${fault.machine}: Dış servis geldi işaretlendi — QR ile devam edilebilir.`,
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Durum güncellenemedi.');
    }
  };

  const handleSyncVeriSheet = async () => {
    const lists = await fetchLiveVeriSheet(DEFAULT_SPREADSHEET_ID);
    setReferenceLists(lists);
    const { total, updated } = await syncOperatorsFromVeriSheet(lists.sheetOperators, operators);
    showToast(
      'success',
      lists.source === 'sheets'
        ? `"veri" sekmesi güncellendi (${total} operatör okundu, ${updated} kayıt yenilendi, ${lists.faultReasons.length} arıza ve ${lists.downtimeReasons.length} duruş nedeni).`
        : `"veri" sekmesine erişilemedi; mevcut ${total} operatör kaydı korundu.`,
    );
  };

  const handleSaveSheetsWebhookUrl = async (url: string) => {
    const cleaned = url.trim();
    await saveSheetsWebhookUrl(cleaned);
    if (!cleaned) {
      showToast('success', 'Otomatik yazma adresi temizlendi.');
      return;
    }

    const pendingArchiveCount = archivedFaults.filter((a) => !a.sheetSynced && a.row.length > 0).length;
    const pendingOpLogCount = performanceLogs.filter(
      (log) => log.sheetSynced === false && String(log.role) !== 'Mola',
    ).length;
    if (pendingArchiveCount > 0 || pendingOpLogCount > 0) {
      try {
        const [sentArchives, sentOpLogs] = await Promise.all([
          pendingArchiveCount > 0
            ? syncPendingArchivesToWebhook(cleaned, archivedFaults)
            : Promise.resolve(0),
          pendingOpLogCount > 0
            ? syncPendingOperatorLogsToWebhook(cleaned, performanceLogs, operators)
            : Promise.resolve(0),
        ]);
        if (sentArchives > 0) {
          setArchivedFaults((prev) =>
            prev.map((a) => (!a.sheetSynced && a.row.length > 0 ? { ...a, sheetSynced: true } : a)),
          );
        }
        if (sentOpLogs > 0) {
          setPerformanceLogs((prev) =>
            prev.map((log) =>
              log.sheetSynced === false && String(log.role) !== 'Mola'
                ? { ...log, sheetSynced: true }
                : log,
            ),
          );
        }
        const parts: string[] = [];
        if (sentArchives > 0) parts.push(`${sentArchives} kapanan arıza (ariza-giris)`);
        if (sentOpLogs > 0) parts.push(`${sentOpLogs} operatör kaydı (operator_logs)`);
        showToast(
          'success',
          parts.length > 0
            ? `Sheets bağlantısı kaydedildi ve bekleyen ${parts.join(' + ')} doğrudan tabloya yazıldı!`
            : 'Google Sheets otomatik yazma adresi doğrulandı ve tüm cihazlar için kaydedildi.',
        );
        return;
      } catch (err) {
        showToast(
          'error',
          err instanceof Error
            ? `Adres kaydedildi ancak bekleyen kayıtlar gönderilemedi: ${err.message}`
            : 'Adres kaydedildi ancak bekleyen kayıtlar gönderilemedi.',
        );
        return;
      }
    }

    showToast(
      'success',
      'Google Sheets otomatik yazma adresi doğrulandı ve tüm cihazlar için kaydedildi.',
    );
  };

  const handlePushPendingArchives = async () => {
    if (!sheetsWebhookUrl) {
      showToast('error', 'Önce Google Sheets Web App adresini kaydedin.');
      return;
    }
    if (pendingSheetsSyncInFlightRef.current) return;
    pendingSheetsSyncInFlightRef.current = true;
    try {
      const [sentArchives, sentOpLogs] = await Promise.all([
        syncPendingArchivesToWebhook(sheetsWebhookUrl, archivedFaults),
        syncPendingOperatorLogsToWebhook(sheetsWebhookUrl, performanceLogs, operators),
      ]);
      if (sentArchives > 0) {
        setArchivedFaults((prev) =>
          prev.map((a) => (!a.sheetSynced && a.row.length > 0 ? { ...a, sheetSynced: true } : a)),
        );
      }
      if (sentOpLogs > 0) {
        setPerformanceLogs((prev) =>
          prev.map((log) =>
            log.sheetSynced === false && String(log.role) !== 'Mola'
              ? { ...log, sheetSynced: true }
              : log,
          ),
        );
      }
      const parts: string[] = [];
      if (sentArchives > 0) parts.push(`${sentArchives} kapanan arıza (ariza-giris)`);
      if (sentOpLogs > 0) parts.push(`${sentOpLogs} operatör logu (operator_logs)`);
      showToast(
        'success',
        parts.length > 0
          ? `Bekleyen ${parts.join(' ve ')} Google Sheets'e gönderildi.`
          : 'Gönderilmeyi bekleyen kayıt bulunmuyor.',
      );
    } catch (err) {
      showToast('error', err instanceof Error ? err.message : 'Gönderim başarısız oldu.');
    } finally {
      pendingSheetsSyncInFlightRef.current = false;
    }
  };

  if (!currentOperator) {
    return (
      <>
        <LoginPinScreen operators={operators} onPinSuccess={handlePinSuccess} />
        {splashOperator && (
        <SplashOverlay
          operator={splashOperator}
          onDone={() => setSplashOperator(null)}
        />
      )}

      <OfflineIndicator />
      </>
    );
  }

  const visibleFaultCount = faults.filter(
    (f) =>
      isJobTypeVisibleForDiscipline(f.jobType, currentOperator.discipline) ||
      sameOperatorName(f.preAssignedTo, currentOperator.name) ||
      sameOperatorName(f.assignedTo, currentOperator.name) ||
      f.helpers.some((h) => sameOperatorName(h, currentOperator.name)),
  ).length;

  const navItems: {
    id: AppTab;
    label: string;
    icon: typeof AlertTriangle;
    badge?: number;
    alert?: boolean;
  }[] = [
    { id: 'faults', label: 'Arızalar', icon: AlertTriangle, badge: visibleFaultCount },
    {
      id: 'shift',
      label: 'Performans',
      icon: Clock,
    },
    { id: 'logs', label: 'Loglar', icon: ClipboardList },
    {
      id: 'chat',
      label: 'Sohbet',
      icon: MessageSquare,
      badge: unreadMessageCount > 0 ? unreadMessageCount : undefined,
      alert: unreadMessageCount > 0 && activeTab !== 'chat',
    },
    ...(isAdmin
      ? [
          {
            id: 'admin' as const,
            label: 'Admin',
            icon: ShieldCheck,
            badge: pendingMachineRequests.length > 0 ? pendingMachineRequests.length : undefined,
            alert: pendingMachineRequests.length > 0 && activeTab !== 'admin',
          },
        ]
      : []),
  ];

  return (
    <div className="flex min-h-[100dvh] w-full flex-col bg-[#070A0D] text-zinc-100 print:min-h-0 print:bg-white print:text-slate-900">
      {/* Compact Sticky Top App Bar with Notch Safe-Area */}
      <header className="sticky top-0 z-30 w-full border-b border-[#17363C] bg-[#061114]/95 backdrop-blur-md pt-safe print:hidden">
        <div className="mx-auto flex h-13 sm:h-14 w-full max-w-6xl items-center justify-between gap-2 sm:gap-3 px-2 sm:px-4 md:gap-6 md:px-6">
          {/* Zone 1: Home Icon Button */}
          <button
            type="button"
            onClick={() => setActiveTab('faults')}
            aria-label="Ana Sayfa"
            title="Ana Sayfa"
            className={`flex h-9 w-9 sm:h-10 sm:w-10 shrink-0 items-center justify-center rounded-xl border transition-colors ${
              activeTab === 'faults'
                ? 'border-[#22D3EE]/50 bg-[#0D2B31] text-[#D7E8A5]'
                : 'border-[#17363C] bg-[#071417] text-[#7EA5A2] hover:border-[#22D3EE]/35 hover:text-[#D7E8A5]'
            }`}
          >
            <Home className="h-5 w-5" aria-hidden="true" />
          </button>

          {/* Zone 2: Desktop Single-line Navigation Links */}
          <nav
            aria-label="Ana menü"
            className="hidden md:flex items-center gap-6 font-mono text-sm font-bold text-[#7EA5A2]"
          >
            {navItems.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative inline-flex items-center gap-1.5 py-1 transition-colors whitespace-nowrap shrink-0 ${
                  activeTab === item.id
                    ? 'text-[#D7E8A5] underline decoration-[#46D678] decoration-2 underline-offset-8'
                    : item.alert
                      ? 'text-red-400 hover:text-red-300'
                      : 'hover:text-[#D7E8A5]'
                }`}
              >
                {item.alert && (
                  <span className="relative flex h-2.5 w-2.5" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-red-500" />
                  </span>
                )}
                <span>{item.label}</span>
                {item.alert && item.badge ? (
                  <span className="inline-flex min-w-[20px] items-center justify-center rounded-md bg-red-500 px-1.5 py-0.5 font-mono text-[11px] font-bold leading-none text-white tabular-nums shadow-[0_0_10px_rgba(239,68,68,0.55)]">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                ) : item.badge ? (
                  <span className="font-mono text-xs opacity-80">({item.badge})</span>
                ) : null}
              </button>
            ))}
          </nav>

          {/* Zone 3: Last Update Clock + Manual Refresh + Quick Chat Alert + Short Operator Name */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {unreadMessageCount > 0 && activeTab !== 'chat' && (
              <button
                type="button"
                onClick={() => setActiveTab('chat')}
                aria-label={`${unreadMessageCount} okunmamış sohbet mesajı`}
                className="relative inline-flex min-h-[38px] items-center gap-1 rounded-lg border border-red-500/60 bg-red-500/20 px-2 text-xs font-bold text-red-200 shadow-[0_0_14px_rgba(239,68,68,0.35)] transition-colors hover:bg-red-500/30 md:hidden"
              >
                <span className="relative flex h-2 w-2" aria-hidden="true">
                  <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                  <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
                </span>
                <MessageSquare className="h-3.5 w-3.5 text-red-300" aria-hidden="true" />
                <span className="font-mono tabular-nums text-white">
                  {unreadMessageCount > 99 ? '99+' : unreadMessageCount}
                </span>
              </button>
            )}

            {/* Last Updated Time (always visible on mobile & desktop) + Manual Refresh Icon Button */}
            <div className="flex items-center gap-1 rounded-lg border border-[#17363C] bg-[#071417] pl-2 pr-0.5 py-0.5 sm:gap-1.5 sm:pr-1 shrink-0">
              <div className="flex flex-col leading-none">
                <span className="text-[8px] font-mono font-bold uppercase tracking-wider text-[#7EA5A2]">
                  Son Günc.
                </span>
                <span
                  className="font-mono text-[11px] sm:text-xs font-bold tabular-nums text-[#D7E8A5]"
                  title={`Son güncelleme: ${formatTrTimeWithSeconds(lastUpdatedAt)}`}
                >
                  <span className="sm:hidden">{formatTrTimeWithSeconds(lastUpdatedAt).slice(0, 5)}</span>
                  <span className="hidden sm:inline">{formatTrTimeWithSeconds(lastUpdatedAt)}</span>
                </span>
              </div>
              <button
                type="button"
                onClick={() => void handleManualRefresh()}
                disabled={isRefreshing}
                aria-label="Sistemi manuel güncelle"
                title={`Sistemi manuel güncelle (Son: ${formatTrTimeWithSeconds(lastUpdatedAt)})`}
                className="flex h-8 w-8 items-center justify-center rounded-md border border-[#46D678]/35 bg-[#0B2A1E] text-[#46D678] transition-colors hover:bg-[#0F3A29] active:scale-95 disabled:opacity-60"
              >
                <RefreshCw
                  className={`h-4 w-4 ${isRefreshing ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
              </button>
            </div>

            {isAdmin && unseenFollowUpReplies.length > 0 && (
              <button
                type="button"
                onClick={handleOpenLatestFollowUpReply}
                aria-label={`${unseenFollowUpReplies.length} yeni görev cevabı`}
                title={`Yeni görev cevabı (${unseenFollowUpReplies.length}) — Aç`}
                className="relative flex h-[38px] min-w-[38px] sm:h-[40px] sm:min-w-[40px] items-center justify-center gap-1 rounded-lg border border-emerald-400/60 bg-emerald-500/20 px-2 text-emerald-300 shadow-[0_0_14px_rgba(70,214,120,0.35)] transition-colors hover:bg-emerald-500/30 shrink-0"
              >
                <Mail className="mail-wiggle h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="font-mono text-[11px] font-black tabular-nums text-white">
                  {unseenFollowUpReplies.length}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void handleTogglePushNotifications()}
              disabled={enablingPush}
              aria-label={
                pushPermission === 'granted'
                  ? pushMode === 'fcm'
                    ? 'Kilit ekranı arıza bildirimleri aktif'
                    : 'Tarayıcı arıza bildirimleri aktif'
                  : 'Arıza bildirimlerini aç'
              }
              title={
                pushPermission === 'granted'
                  ? pushMode === 'fcm'
                    ? 'Arıza Bildirimleri Aktif (Kilit Ekranı + Sesli)'
                    : 'Arıza Bildirimleri Aktif (Tarayıcı)'
                  : pushPermission === 'denied'
                    ? 'Bildirim izni engelli — tarayıcı ayarlarından açın'
                    : 'Arıza Bildirimlerini Aç'
              }
              className={`relative flex h-[38px] w-[38px] sm:h-[40px] sm:w-[40px] items-center justify-center rounded-lg border transition-colors shrink-0 ${
                pushPermission === 'granted'
                  ? pushMode === 'fcm'
                    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25'
                    : 'border-[#22D3EE]/35 bg-[#22D3EE]/12 text-[#22D3EE] hover:bg-[#22D3EE]/20'
                  : pushPermission === 'denied'
                    ? 'border-white/10 bg-[#14171A] text-zinc-500 hover:text-zinc-300'
                    : 'border-amber-400/45 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25'
              } disabled:opacity-60`}
            >
              {pushPermission === 'granted' ? (
                <BellRing className="h-4 w-4" aria-hidden="true" />
              ) : pushPermission === 'denied' ? (
                <BellOff className="h-4 w-4" aria-hidden="true" />
              ) : (
                <>
                  <Bell className="h-4 w-4" aria-hidden="true" />
                  <span className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5" aria-hidden="true">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-400 opacity-75" />
                    <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-amber-400" />
                  </span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowFontSizeModal(true)}
              aria-label="Ayarlar ve yazı boyutu"
              title={`Ayarlar · Yazı Boyutu (%${fontScale})`}
              className={`flex h-[38px] w-[38px] sm:h-[40px] sm:w-[40px] items-center justify-center rounded-lg border transition-colors shrink-0 ${
                fontScale !== 100
                  ? 'border-[#22D3EE]/55 bg-[#0D2B31] text-[#D7E8A5]'
                  : 'border-white/15 bg-[#14171A] text-[#22D3EE] hover:border-[#22D3EE]/50 hover:bg-[#191E22]'
              }`}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>

            <PWAInstallButton />
            <button
              type="button"
              onClick={handleOperatorSwitch}
              title={`${currentOperator.name} · Operatör / Şifre Değiştir`}
              className="inline-flex min-h-[38px] sm:min-h-[40px] items-center gap-1.5 rounded-lg border border-white/15 bg-[#14171A] px-2 sm:px-3 text-xs font-semibold text-zinc-100 transition-colors hover:border-white/30 hover:bg-[#191E22] whitespace-nowrap shrink-0"
            >
              <KeyRound className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]" aria-hidden="true" />
              <span className="max-w-[70px] sm:max-w-[130px] truncate">
                {formatShortOperatorName(currentOperator.name)}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Single Sticky Top Banner Stack (prevents overlapping banners at identical top offsets) */}
      {(incomingFaultBanner ||
        shiftWarningRemainingSec > 0 ||
        pendingCloseApprovalsForMe.length > 0 ||
        (isAdmin && pendingCloseApprovalsAll.length > 0 && activeTab !== 'admin') ||
        (isAdmin && pendingMachineRequests.length > 0 && activeTab !== 'admin') ||
        (activeFaultForCurrentOp &&
          isOperatorBreakPausedOnFault(activeFaultForCurrentOp, currentOperator.name))) && (
        <div className="sticky top-[calc(3.25rem+env(safe-area-inset-top,0px))] sm:top-[calc(3.5rem+env(safe-area-inset-top,0px))] z-30 flex w-full flex-col print:hidden">
          {/* Live Top Incoming New Fault Alert Banner */}
          {incomingFaultBanner && (() => {
            const bannerTheme = getJobTypeCardTheme(incomingFaultBanner.jobType);
            const bannerPushStyle = getJobTypePushStyle(incomingFaultBanner.jobType);
            return (
              <div
                className={`w-full border-b-2 ${bannerPushStyle.bannerBorderClass} ${bannerPushStyle.bannerBgClass} backdrop-blur-md text-white shadow-xl`}
              >
                <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2.5 px-2.5 sm:px-4 py-2.5 md:px-6">
                  <button
                    type="button"
                    onClick={() => {
                      setIncomingFaultBanner(null);
                      setActiveTab('faults');
                    }}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${bannerTheme.headerBgClass}`}
                    >
                      <BellRing className="h-4.5 w-4.5 animate-bounce" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="truncate text-sm sm:text-base font-extrabold tracking-tight text-white">
                          {incomingFaultBanner.machine}
                        </span>
                        {incomingFaultBanner.jobType && (
                          <span
                            className={`inline-flex shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] sm:text-xs font-extrabold uppercase tracking-wide ${bannerTheme.headerBgClass}`}
                          >
                            {incomingFaultBanner.jobType}
                          </span>
                        )}
                      </div>
                      {(incomingFaultBanner.costCenter || incomingFaultBanner.description) && (
                        <p className="mt-0.5 truncate text-xs font-semibold text-zinc-200/90">
                          {incomingFaultBanner.costCenter ? `${incomingFaultBanner.costCenter} · ` : ''}
                          {incomingFaultBanner.description || 'Yeni arıza kaydı açıldı'}
                        </p>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded-lg px-2.5 py-1 text-xs font-extrabold ${bannerTheme.primaryButtonClass}`}
                    >
                      Gör
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setIncomingFaultBanner(null)}
                    aria-label="Yeni arıza bildirimini kapat"
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-zinc-300 hover:bg-white/10 hover:text-white"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Live Top 2-Minute Shift-End Warning Banner for All Operators */}
          {shiftWarningRemainingSec > 0 && (
            <div className="w-full border-b-2 border-amber-400/80 bg-[#2A1806]/95 backdrop-blur-md text-white shadow-xl">
              <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2.5 px-3 py-2.5 md:px-6">
                <div className="flex min-w-0 flex-1 items-center gap-2.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/25 text-amber-300">
                    <BellRing className="h-4 w-4 animate-bounce" aria-hidden="true" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-xs font-bold text-amber-300">
                      <span>VARDİYA SONU UYARISI</span>
                      <span className="rounded bg-amber-400 px-1.5 py-0.5 text-[#070A0D] tabular-nums">
                        {String(Math.floor(shiftWarningRemainingSec / 60)).padStart(2, '0')}:
                        {String(shiftWarningRemainingSec % 60).padStart(2, '0')}
                      </span>
                    </div>
                    <p className="text-xs font-medium text-amber-50">
                      Vardiya sonu raporu çıkartılacak — lütfen 2 dk içinde işlerinizi devredin veya kapatın.
                    </p>
                  </div>
                </div>
                {myActiveFaults.length > 0 && activeTab !== 'active' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('active')}
                    className="shrink-0 rounded-lg bg-amber-400 px-3 py-1.5 text-xs font-bold text-[#070A0D] hover:bg-amber-300"
                  >
                    Aktif İşe Git
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Live Top Multi-Operator Close Approval Banner (No QR required, 1-tap EVET / HAYIR) */}
          {pendingCloseApprovalsForMe.length > 0 && (() => {
            const apprFault = pendingCloseApprovalsForMe[0];
            const ca = apprFault.closeApproval!;
            const isBusy = approvalActionBusyId === apprFault.id;
            return (
              <div className="w-full border-b-2 border-amber-400/80 bg-[#251A06]/95 backdrop-blur-md text-white shadow-xl">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between md:px-6">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] font-bold text-amber-300">
                      <span>KAPATMA ONAYI ({pendingCloseApprovalsForMe.length})</span>
                      <span aria-hidden="true" className="text-zinc-500">·</span>
                      <span className="truncate font-sans text-white">{apprFault.machine}</span>
                    </div>
                    <p className="mt-0.5 text-xs text-amber-50">
                      <strong>{formatShortOperatorName(ca.requestedBy)}</strong> bu işi kapatmak istiyor — onaylıyor musun?
                      {ca.workDone ? <span className="text-amber-200/90"> ({ca.workDone})</span> : null}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() =>
                        void handleRespondCloseApproval({
                          fault: apprFault,
                          decision: 'approve',
                        })
                      }
                      className="rounded-lg bg-emerald-400 px-3.5 py-1.5 text-xs font-extrabold text-[#070A0D] hover:bg-emerald-300 disabled:opacity-50"
                    >
                      {isBusy ? '...' : 'EVET'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => {
                        setApprovalRejectError(null);
                        setApprovalRejectNote('');
                        setApprovalRejectFault(apprFault);
                      }}
                      className="rounded-lg bg-red-500 px-3.5 py-1.5 text-xs font-extrabold text-white hover:bg-red-400 disabled:opacity-50"
                    >
                      HAYIR
                    </button>
                  </div>
                </div>
              </div>
            );
          })()}

          {/* Live Top Admin Alert Banner for Pending Close Approvals when Admin is not personally pending */}
          {isAdmin &&
            pendingCloseApprovalsAll.length > 0 &&
            pendingCloseApprovalsForMe.length === 0 &&
            activeTab !== 'admin' && (() => {
            const firstAppr = pendingCloseApprovalsAll[0];
            return (
              <div className="w-full border-b border-amber-400/55 bg-[#201607]/95 backdrop-blur-md text-white shadow-lg">
                <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2.5 px-3 py-2 md:px-6">
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300">
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="font-mono text-[11px] font-bold text-amber-300">
                        KAPATMA ONAYI BEKLİYOR ({pendingCloseApprovalsAll.length})
                      </div>
                      <p className="truncate text-xs text-amber-100">
                        {firstAppr.machine} · İsteyen: {formatShortOperatorName(firstAppr.closeApproval?.requestedBy)}
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-[#070A0D]">
                      İncele
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Live Top Admin Alert Banner for Pending Wrong-Machine Requests */}
          {isAdmin && pendingMachineRequests.length > 0 && activeTab !== 'admin' && (() => {
            const firstFault = pendingMachineRequests[0];
            const req = firstFault.machineChangeRequest!;
            return (
              <div className="w-full border-b border-amber-400/55 bg-[#1B1408]/95 backdrop-blur-md text-white shadow-lg">
                <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2.5 px-2.5 sm:px-4 py-2 md:px-6">
                  <button
                    type="button"
                    onClick={() => setActiveTab('admin')}
                    className="flex min-w-0 flex-1 items-center gap-2.5 text-left"
                  >
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-amber-400/20 text-amber-300">
                      <ArrowLeftRight className="h-4 w-4" aria-hidden="true" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 font-mono text-[11px] font-bold text-amber-300">
                        <span>YANLIŞ MAKİNE TALEBİ ({pendingMachineRequests.length})</span>
                        <span aria-hidden="true" className="text-zinc-500">·</span>
                        <span className="truncate font-sans text-white">
                          {formatShortOperatorName(req.requestedBy)}
                        </span>
                      </div>
                      <p className="truncate text-xs font-medium text-amber-100">
                        {req.currentMachine || firstFault.machine} →{' '}
                        <strong className="text-emerald-300">{req.requestedMachine}</strong>
                      </p>
                    </div>
                    <span className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 text-[11px] font-extrabold text-[#070A0D]">
                      OK’le
                    </span>
                  </button>
                </div>
              </div>
            );
          })()}

          {/* Persistent Global "DURAKLATILDI" Banner whenever current operator is personally on Tea/Meal break */}
          {activeFaultForCurrentOp &&
            isOperatorBreakPausedOnFault(activeFaultForCurrentOp, currentOperator.name) && (() => {
            const pausedFault = activeFaultForCurrentOp;
            const myBreakInfo = getOperatorBreakInfo(pausedFault, currentOperator.name);
            return (
              <div className="w-full border-b border-amber-400/70 bg-amber-400 text-[#070A0D] shadow-lg">
                <div className="mx-auto flex w-full max-w-6xl items-center justify-between gap-2 px-2.5 sm:px-4 py-1.5 md:px-6">
                  <button
                    type="button"
                    onClick={() => setActiveTab('active')}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                  >
                    <PauseCircle className="h-4 w-4 shrink-0 text-[#070A0D]" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-x-1.5 text-xs font-black tracking-wide">
                        <span>DURAKLATILDI</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-bold">
                          {myBreakInfo?.reason || pausedFault.breakReason || 'Mola'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="truncate font-bold">{pausedFault.machine}</span>
                      </div>
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRequestBreakResume(pausedFault)}
                    className="shrink-0 rounded-lg bg-[#070A0D] px-2.5 py-1 text-[11px] font-extrabold text-amber-300 hover:bg-zinc-900"
                  >
                    {isAdmin ? 'Devam Et' : 'QR · Devam Et'}
                  </button>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* Toast Feedback Banner */}
      {toast && (
        <div className="mx-auto w-full max-w-6xl px-2 sm:px-4 pt-2 md:px-6 print:hidden">
          <div
            role="status"
            className={`flex items-center justify-between gap-2.5 rounded-xl border px-3 py-2 text-xs font-medium ${
              toast.kind === 'success'
                ? 'border-emerald-400/35 bg-emerald-950/60 text-emerald-100'
                : 'border-red-500/40 bg-red-950/60 text-red-100'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {toast.kind === 'success' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              )}
              <span className="break-words">{toast.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setToast(null)}
              aria-label="Bildirimi kapat"
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg opacity-75 hover:bg-white/10 hover:opacity-100"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Main Scrollable Viewport — Full-screen edge-to-edge on phones */}
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-2 py-2.5 pb-safe-nav sm:px-4 sm:py-4 md:px-6 md:py-6 md:pb-10 print:m-0 print:max-w-none print:p-0">
        {activeTab === 'faults' && (
          <LiveFaultBoard
            faults={faults}
            operators={operators}
            shiftScheduleConfig={shiftScheduleConfig}
            onRequestShiftSchedule={() => setLiveTeamNeedsSchedule(true)}
            currentOperator={currentOperator}
            isAdmin={isAdmin}
            canBypassQr={canBypassQr}
            secondQrUnlockedFaultId={secondQrUnlockedFaultId}
            onRequestQrStart={handleRequestFaultStart}
            onRequestBreakResume={handleRequestBreakResume}
            onOpenActiveFault={handleRequestSecondQr}
            onMarkWaitingArrived={handleMarkWaitingArrived}
            onOpenFaultChat={(fault) => {
              setChatLinkedFault(fault);
              setActiveTab('chat');
            }}
            onOpenMachineChange={(fault) => setMachineChangeTargetFault(fault)}
          />
        )}

        {activeTab === 'active' && (
          <Suspense fallback={<LazyViewFallback />}>
            <ActiveJobView
            currentOperator={currentOperator}
            activeFault={activeFaultForCurrentOp}
            canBypassQr={canBypassQr}
            isAdmin={isAdmin}
            isSecondQrUnlocked={isSecondQrUnlocked}
            onRequestSecondQr={handleRequestSecondQr}
            onRequestBreakPause={handleRequestBreakPause}
            onRequestBreakResume={handleRequestBreakResume}
            onOpenCloseSheet={(fault, mode = 'fault') => {
              if (!canBypassQr && secondQrUnlockedFaultId !== fault.id) {
                handleRequestSecondQr(fault);
                return;
              }
              setClosingMode(mode);
              setClosingFault(fault);
            }}
            onApplyVariation={handleApplyVariation}
            onLeaveAsHelper={handleLeaveAsHelper}
            onGoToFaults={() => setActiveTab('faults')}
          />
          </Suspense>
        )}

        {activeTab === 'shift' && (
          <Suspense fallback={<LazyViewFallback />}>
            <ShiftMovementView
            currentOperator={currentOperator}
            activeFault={activeFaultForCurrentOp}
            archivedFaults={archivedFaults}
            performanceLogs={performanceLogs}
            onOpenActiveFault={() => setActiveTab('active')}
            onRequestBreakResume={handleRequestBreakResume}
            onGoHome={() => setActiveTab('faults')}
          />
          </Suspense>
        )}

        {activeTab === 'logs' && (
          <Suspense fallback={<LazyViewFallback />}>
            <DailyLogsView
            currentOperator={currentOperator}
            operators={operators}
            archivedFaults={archivedFaults}
            performanceLogs={performanceLogs}
          />
          </Suspense>
        )}

        {activeTab === 'chat' && (
          <Suspense fallback={<LazyViewFallback />}>
            <TeamChatView
            messages={messages}
            currentOperator={currentOperator}
            isAdmin={isAdmin}
            linkedFault={chatLinkedFault}
            onClearLinkedFault={() => setChatLinkedFault(null)}
            onSendMessage={async (text, linked) => {
              const messageId = await sendTeamMessage({
                senderName: currentOperator.name,
                senderDiscipline: currentOperator.discipline,
                senderUid: currentOperator.id,
                text,
                machine: linked?.machine ?? null,
                faultId: linked?.id ?? null,
              });
              localSentMessageIdsRef.current.add(messageId);
              if (sheetsWebhookUrl) {
                void triggerTeamChatPushViaWebhook(sheetsWebhookUrl, {
                  messageId,
                  senderName: currentOperator.name,
                }).catch(() => {});
              }
            }}
            onDeleteMessage={async (msgId) => {
              await deleteTeamMessageByAdmin(msgId);
              showToast('success', 'Mesaj Admin yetkisiyle silindi.');
            }}
            onDeleteAllMessages={async () => {
              const count = await deleteAllTeamMessagesByAdmin();
              showToast(
                'success',
                count > 0
                  ? `${count} ekip mesajı Admin yetkisiyle kalıcı olarak silindi.`
                  : 'Silinecek ekip mesajı bulunmuyor.',
              );
            }}
          />
          </Suspense>
        )}

        {activeTab === 'admin' && isAdmin && (
          <Suspense fallback={<LazyViewFallback />}>
            <AdminPanelView
            currentAdmin={currentOperator}
            faults={faults}
            operators={operators}
            messages={messages}
            performanceLogs={performanceLogs}
            archivedFaults={archivedFaults}
            referenceLists={{
              ...referenceLists,
              machines: knownMachines,
            }}
            spreadsheetId={DEFAULT_SPREADSHEET_ID}
            sheetsWebhookUrl={sheetsWebhookUrl}
            logSettings={logSettings}
            machineQrMappings={effectiveMachineQrMappings}
            onAssignFault={async (faultId, opName) => {
              await assignFaultByAdmin(faultId, opName, currentOperator.name);
              showToast(
                'success',
                opName
                  ? `Görevli atandı: ${formatShortOperatorName(opName)}`
                  : 'Arıza serbest kuyruğa alındı.',
              );
            }}
            onAssignFaultTeam={async (faultId, opNames) => {
              const saved = await assignFaultTeamByAdmin(faultId, opNames, currentOperator.name);
              showToast(
                'success',
                saved.length >= 2
                  ? `Ortak görev atandı (${saved.length} kişi): kapatmada çoklu onay istenecek.`
                  : saved.length === 1
                    ? `Görevli atandı: ${formatShortOperatorName(saved[0])}`
                    : 'Arıza serbest kuyruğa alındı.',
              );
            }}
            onRespondCloseApproval={handleRespondCloseApproval}
            onCancelCloseApproval={handleCancelCloseApproval}
            onDeleteFault={async (fault) => {
              await deleteFaultByAdmin(fault, operators);
              showToast('success', `${fault.machine} arıza kaydı silindi.`);
            }}
            onCreateOperator={async (input) => {
              await createOperatorProfile(input);
              showToast('success', `${input.name} şifresiyle sisteme eklendi.`);
            }}
            onDeleteOperator={async (opId) => {
              await deleteOperatorProfile(opId);
              showToast('success', 'Operatör kaydı silindi.');
            }}
            onForceUnlockOperator={async (opId) => {
              const targetOp = operators.find((op) => op.id === opId) ?? null;
              await forceUnlockOperator(
                opId,
                targetOp,
                faults,
                operators,
                logSettings,
                sheetsWebhookUrl || null,
              );
              showToast(
                'success',
                targetOp
                  ? `${formatShortOperatorName(targetOp.name)} iş kilidi ve aktif arıza bağlantısı temizlendi.`
                  : 'Operatör iş kilidi açıldı.',
              );
            }}
            onSetOperatorDiscipline={async (op, discipline) => {
              await setOperatorDiscipline(op.id, discipline);
              showToast('success', `${op.name} branşı "${discipline}" olarak ayarlandı.`);
            }}
            onSetOperatorQrBypass={async (op, preset: QrBypassPreset) => {
              await setOperatorQrBypass(op.id, preset);
              const labelMap: Record<QrBypassPreset, string> = {
                required: `${op.name} için QR okutma zorunlu yapıldı.`,
                '1h': `${op.name} için 1 saat QR’sız doğrudan geçiş açıldı.`,
                '4h': `${op.name} için 4 saat QR’sız doğrudan geçiş açıldı.`,
                '8h': `${op.name} için 8 saat QR’sız doğrudan geçiş açıldı.`,
                '24h': `${op.name} için 1 gün QR’sız doğrudan geçiş açıldı.`,
                always: `${op.name} için süresiz QR’sız doğrudan geçiş açıldı.`,
              };
              showToast('success', labelMap[preset]);
            }}
            onSetAllOperatorsQrBypass={async (preset: QrBypassPreset) => {
              const count = await setAllOperatorsQrBypass(operators, preset);
              const suffixMap: Record<QrBypassPreset, string> = {
                required: 'QR okutma zorunlu yapıldı.',
                '1h': '1 saat QR’sız geçiş açıldı.',
                '4h': '4 saat QR’sız geçiş açıldı.',
                '8h': '8 saat QR’sız geçiş açıldı.',
                '24h': '1 gün QR’sız geçiş açıldı.',
                always: 'süresiz QR’sız geçiş açıldı.',
              };
              showToast('success', `${count} teknisyen için ${suffixMap[preset]}`);
            }}
            onSaveLogDurationSettings={async (nextSettings) => {
              const saved = await saveLogDurationSettings(nextSettings);
              setLogSettings(saved);
              showToast(
                'success',
                `Log süresi güncellendi: Yardımcı ${
                  saved.helperMinLogMinutes > 0 ? `≥ ${saved.helperMinLogMinutes} dk` : 'Tümü'
                }, Ana Op. ${
                  saved.primaryMinLogMinutes > 0 ? `≥ ${saved.primaryMinLogMinutes} dk` : 'Tümü'
                }.`,
              );
            }}
            onSaveMachineQrMapping={async (input) => {
              const saved = await saveMachineQrMapping({
                ...input,
                pairedBy: currentOperator.name,
              });
              showToast('success', `${saved.machine} QR etiketi kaydedildi (${saved.qrToken}).`);
            }}
            onDeleteMachineQrMapping={async (id) => {
              await deleteMachineQrMapping(id);
              showToast('success', 'Makine QR eşleştirmesi silindi.');
            }}
            onBulkImportMachineQr={async (rawText) => {
              const count = await bulkImportMachineQrMappings(rawText, currentOperator.name);
              showToast(
                count > 0 ? 'success' : 'error',
                count > 0
                  ? `${count} makine QR etiketi toplu olarak kaydedildi.`
                  : 'Geçerli "Makine Adı + QR Kodu" satırı bulunamadı.',
              );
              return count;
            }}
            onRefreshEtiketQrs={async () => {
              const list = await fetchLiveEtiketQrMappings();
              if (list.length > 0) {
                setEtiketQrMappings(list);
                showToast('success', `${list.length} makine QR kodu güncellendi.`);
              }
            }}
            onDeleteMessage={async (msgId) => {
              await deleteTeamMessageByAdmin(msgId);
              showToast('success', 'Mesaj silindi.');
            }}
            onDeleteAllMessages={async () => {
              const count = await deleteAllTeamMessagesByAdmin();
              showToast(
                'success',
                count > 0
                  ? `${count} ekip mesajı kalıcı olarak silindi.`
                  : 'Silinecek ekip mesajı bulunmuyor.',
              );
            }}
            onSyncVeriSheet={handleSyncVeriSheet}
            onSaveSheetsWebhookUrl={handleSaveSheetsWebhookUrl}
            onPushPendingArchives={handlePushPendingArchives}
            onApproveMachineChange={async (fault, newMachine, newCostCenter) => {
              await changeFaultMachineByAdmin({
                fault,
                newMachine,
                newCostCenter,
                admin: currentOperator,
                operators,
              });
              showToast('success', `Makine adı güncellendi: ${fault.machine} → ${newMachine}`);
            }}
            onRejectMachineChange={async (faultId) => {
              await rejectFaultMachineChangeByAdmin(faultId);
              showToast('success', 'Yanlış makine talebi reddedildi.');
            }}
            onOpenMachineChangeModal={(fault) => setMachineChangeTargetFault(fault)}
            dailyCleanupStatus={dailyCleanupStatus}
            onRunDailyCleanupNow={async () => {
              const res = await runDailyFirestoreCleanup({
                force: true,
                sheetsWebhookUrl,
              });
              invalidateLogsCache();
              void Promise.all([
                fetchPerformanceLogsCached({ force: true }),
                fetchArchivedFaultsCached({ force: true }),
              ])
                .then(([freshLogs, freshArchives]) => {
                  setPerformanceLogs(freshLogs);
                  setArchivedFaults(freshArchives);
                })
                .catch(() => {});
              if (res.errors.length > 0) {
                const detail = res.errors.map((e) => `${e.step} (${e.code})`).join(', ');
                showToast(
                  'error',
                  `Temizlik hatası: ${detail}.${res.totalDeleted > 0 ? ` (${res.totalDeleted} kayıt silindi)` : ''}`,
                );
              } else {
                const d = new Date();
                const todayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                setDailyCleanupStatus({
                  lastRunDate: todayKey,
                  lastDeletedCount: res.totalDeleted,
                });
                showToast(
                  'success',
                  res.totalDeleted > 0
                    ? `Temizlik tamamlandı: ${res.totalDeleted} eski kayıt silindi (Arşiv: ${res.deletedArchives}, Performans: ${res.deletedPerformanceLogs}, Kapalı Arıza: ${res.deletedClosedFaults}).`
                    : 'Temizlenecek eski kayıt bulunmadı.',
                );
              }
              return res;
            }}
            pushSettings={pushSettings}
            pushPermission={pushPermission}
            pushMode={pushMode}
            onSavePushSettings={async (nextPush) => {
              const saved = await savePushSettings(nextPush);
              setPushSettings(saved);
              showToast(
                'success',
                saved.vapidKey
                  ? 'Firebase Push (VAPID) ayarı tüm cihazlar için kaydedildi.'
                  : 'Bildirim ayarı güncellendi.',
              );
            }}
            onEnablePushOnThisDevice={handleTogglePushNotifications}
            onSendTestPush={async () => {
              return sendTestPushViaWebhook(sheetsWebhookUrl, currentOperator.name);
            }}
            openFollowUpFaultRequest={openFollowUpFaultRequest}
            onFollowUpRepliesOpened={markFaultFollowUpRepliesSeen}
            shiftWorkloadConfig={shiftWorkloadConfig}
            onSaveShiftWorkloadConfig={async (nextCfg) => {
              const saved = await saveShiftWorkloadConfig(nextCfg);
              setShiftWorkloadConfig(saved);
              showToast('success', 'Vardiya iş yükü ayarları kaydedildi.');
            }}
            shiftScheduleConfig={shiftScheduleConfig}
            onSaveShiftScheduleConfig={async (nextSchedule) => {
              const saved = await saveShiftScheduleConfig(nextSchedule);
              setShiftScheduleConfig(saved);
              showToast('success', 'Vardiya ve mesai planı kaydedildi.');
            }}
            onSendShiftEndBulkWarning={handleSendShiftEndBulkWarning}
            onResolveShiftOperatorJob={async (
              job: ActiveOperatorJobInfo,
              action: 'shift' | 'urgent' | 'part',
            ) => {
              await adminResolveShiftOperatorJob({
                fault: job.fault,
                operator: job.operator,
                role: job.role,
                allOperators: operators,
                action,
                adminName: currentOperator.name,
                logSettings,
                sheetsWebhookUrl: sheetsWebhookUrl || null,
              });
              invalidateLogsCache();
              void fetchPerformanceLogsCached({ force: true })
                .then((list) => setPerformanceLogs(list))
                .catch(() => {});
              const actionLabel =
                action === 'shift'
                  ? 'vardiya devri yapıldı'
                  : action === 'part'
                    ? 'parça bekliyor olarak durduruldu'
                    : 'durduruldu';
              showToast(
                'success',
                `${formatShortOperatorName(job.operator.name)} — ${job.fault.machine} ${actionLabel}.`,
              );
            }}
            onOpenCloseFaultFromAdmin={(fault) => {
              setClosingFault(fault);
              setClosingMode('fault');
            }}
            onExportShiftWorkloadRows={async (input) => {
              if (!sheetsWebhookUrl) {
                showToast('error', 'Önce Mesaj & Sheets sekmesinden Google Sheets bağlantısını kurun.');
                return false;
              }
              let writtenCount = 0;
              let updatedCount = 0;
              if (input.rows.length > 0) {
                const res = await appendRowsToCustomSheet(
                  sheetsWebhookUrl,
                  input.sheetName,
                  input.rows,
                  input.headers,
                  [0, 1, 2],
                );
                if (!res.ok) {
                  showToast('error', res.error || 'E-Tablo aktarımı başarısız oldu.');
                  return false;
                }
                writtenCount = res.written ?? input.rows.length;
                updatedCount = res.updated ?? 0;
              }

              const nowIso = new Date().toISOString();
              if (input.overtimeOperatorIdToClear) {
                const nextCfg: ShiftWorkloadConfig = {
                  ...shiftWorkloadConfig,
                  overtimeEntries: shiftWorkloadConfig.overtimeEntries.filter(
                    (e) => e.operatorId !== input.overtimeOperatorIdToClear,
                  ),
                };
                const saved = await saveShiftWorkloadConfig(nextCfg);
                setShiftWorkloadConfig(saved);
                showToast(
                  'success',
                  `Mesai raporu "${input.sheetName}" sayfasında güncellendi ve mesai sayacı sıfırlandı.`,
                );
                return true;
              }

              if (input.resetAfterExport) {
                const nextCfg: ShiftWorkloadConfig = {
                  ...shiftWorkloadConfig,
                  lastResetAt: nowIso,
                  lastClosedShiftKey: input.shiftKey,
                };
                const saved = await saveShiftWorkloadConfig(nextCfg);
                setShiftWorkloadConfig(saved);
                showToast(
                  'success',
                  writtenCount > 0
                    ? `Vardiya sonu: ${writtenCount} operatör "${input.sheetName}" sayfasına işlendi ve süreler sıfırlandı.`
                    : `Vardiya sonu kapatıldı ve operatör süreleri sıfırlandı.`,
                );
                return true;
              }

              const nextCfg: ShiftWorkloadConfig = {
                ...shiftWorkloadConfig,
                lastManualExportAt: nowIso,
              };
              const saved = await saveShiftWorkloadConfig(nextCfg);
              setShiftWorkloadConfig(saved);
              showToast(
                'success',
                updatedCount > 0
                  ? `"${input.sheetName}" sayfasında ${updatedCount} mevcut satır üzerine güncellendi (toplam ${writtenCount} operatör, süreler sıfırlanmadı).`
                  : `${writtenCount} operatör kaydı "${input.sheetName}" sayfasına manuel gönderildi (süreler sıfırlanmadı).`,
              );
              return true;
            }}
          />
          </Suspense>
        )}
      </main>

      {/* Mobile Fixed Bottom Thumb-Zone Navigation Bar */}
      <nav
        aria-label="Mobil gezinme"
        className="fixed bottom-0 left-0 right-0 z-40 border-t border-[#17363C] bg-[#061114]/95 font-mono backdrop-blur-md pb-safe md:hidden print:hidden"
      >
        <div
          className={`grid h-[62px] items-stretch ${
            navItems.length === 5
              ? 'grid-cols-5'
              : navItems.length === 4
                ? 'grid-cols-4'
                : 'grid-cols-3'
          }`}
        >
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const isAlert = Boolean(item.alert);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex min-h-[52px] flex-col items-center justify-center gap-1 transition-colors active:bg-white/5 ${
                  isActive
                    ? 'text-[#D7E8A5]'
                    : isAlert
                      ? 'text-red-400'
                      : 'text-[#638A87] hover:text-[#D7E8A5]'
                }`}
              >
                {isActive && (
                  <span
                    className="absolute top-0 left-1/2 h-[2.5px] w-10 -translate-x-1/2 rounded-b-full bg-[#46D678]"
                    aria-hidden="true"
                  />
                )}
                <div className="relative flex items-center justify-center">
                  <Icon className="h-[21px] w-[21px]" aria-hidden="true" />
                  {isAlert && item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute -top-2 -right-3.5 inline-flex min-w-[18px] h-[18px] items-center justify-center rounded-full bg-red-500 px-1 font-mono text-[10px] font-bold leading-none tabular-nums text-white shadow-[0_0_10px_rgba(239,68,68,0.8)]">
                      <span
                        className="absolute inset-0 animate-ping rounded-full bg-red-400 opacity-60"
                        aria-hidden="true"
                      />
                      <span className="relative">{item.badge > 99 ? '99+' : item.badge}</span>
                    </span>
                  )}
                  {!isAlert && item.badge !== undefined && item.badge > 0 && (
                    <span className="absolute -top-1.5 -right-3 font-mono text-[10px] font-bold leading-none tabular-nums text-[#22D3EE]">
                      {item.badge}
                    </span>
                  )}
                </div>
                <span
                  className={`text-[11px] tracking-tight leading-none ${
                    isAlert ? 'font-bold text-red-300' : isActive ? 'font-bold' : 'font-medium'
                  }`}
                >
                  {isAlert ? (item.id === 'admin' ? 'Yeni Talep' : 'Yeni Mesaj') : item.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Real Mobile Camera QR Scanner Modal (1st Scan / 2nd Scan / Helper Exit / Break Pause / Break Resume) */}
      {qrScanIntent && (() => {
        const target = faults.find((f) => f.id === qrScanIntent.fault.id) ?? qrScanIntent.fault;
        const isPauseBreak = qrScanIntent.purpose === 'pause-break';
        const isResumeBreak = qrScanIntent.purpose === 'resume-break';
        const isHelperExit = qrScanIntent.purpose === 'helper-exit';
        const isHelperUnlock =
          qrScanIntent.purpose === 'unlock-actions' &&
          !sameOperatorName(target.assignedTo, currentOperator.name) &&
          target.helpers.some((h) => sameOperatorName(h, currentOperator.name));
        const isJoiningHelper =
          qrScanIntent.purpose === 'start' &&
          target.status === 'Müdahalede' &&
          Boolean(target.assignedTo) &&
          !sameOperatorName(target.assignedTo, currentOperator.name);
        const isResuming =
          qrScanIntent.purpose === 'start' && !isJoiningHelper && target.interventions.length > 0;

        const modeLabel = isPauseBreak
          ? `QR Okutma — Molada Duraklat (${qrScanIntent.breakReason ?? 'Mola'})`
          : isResumeBreak
            ? 'QR Okutma — Moladan Dönüş · Bakıma Devam Et'
            : isHelperExit
              ? '2. QR Okutma — Yardımcılıktan Çık'
              : isHelperUnlock
                ? '2. QR Okutma — Yardımcı Çıkışını Aç'
                : qrScanIntent.purpose === 'unlock-actions'
                  ? '2. QR Okutma — İşlem Seçeneklerini Aç'
                  : isJoiningHelper
                    ? '1. QR Okutma — Yardımcı Olarak Katıl'
                    : isResuming
                      ? '1. QR Okutma — Bakıma Devam Et'
                      : '1. QR Okutma — Bakıma Başla';

        const confirmButtonLabel = isPauseBreak
          ? `Duraklat · ${qrScanIntent.breakReason ?? 'Mola'}`
          : isResumeBreak
            ? 'Bakıma Devam Et'
            : isHelperExit
              ? 'Yardımcılıktan Çık & Süremi Kaydet'
              : qrScanIntent.purpose === 'unlock-actions'
                ? undefined
                : isJoiningHelper
                  ? 'Yardımcı Olarak Başla'
                  : isResuming
                    ? 'Bakıma Devam Et'
                    : 'Bakıma Başla';

        const verifiedHeading = isPauseBreak
          ? 'QR DOĞRULANDI · MOLA DURAKLATMA'
          : isResumeBreak
            ? 'QR DOĞRULANDI · MOLADAN DÖNÜŞ'
            : isHelperExit
              ? '2. QR DOĞRULANDI · YARDIMCI ÇIKIŞI'
              : isJoiningHelper
                ? '1. QR DOĞRULANDI · YARDIMCI KATILIMI'
                : undefined;

        const verifiedDescription = isPauseBreak
          ? 'Makine QR kodu doğrulandı. Aşağıdaki butona bastığınızda yalnızca sizin çalışma süreniz durdurulacak, diğer ekip arkadaşlarınız kesintisiz devam edecektir.'
          : isResumeBreak
            ? 'Makine QR kodu doğrulandı. Aşağıdaki butona bastığınızda yalnızca sizin çalışma süreniz kaldığı yerden yeniden başlayacaktır.'
            : isHelperExit
              ? 'Makine QR kodu doğrulandı. Aşağıdaki butona bastığınızda çalışma süreniz performans kayıtlarına anlık olarak işlenecek ve kilidiniz açılacaktır.'
              : isJoiningHelper
                ? 'Makine QR kodu doğrulandı. Aşağıdaki butona bastığınızda bu arızaya yardımcı bakımcı olarak katılacaksınız; desteğiniz bittiğinde çıkış için 2. kez QR okutacaksınız.'
                : undefined;

        return (
          <Suspense fallback={<LazyViewFallback />}>
            <QrScannerModal
            machine={target.machine}
            costCenter={target.costCenter}
            modeLabel={modeLabel}
            confirmButtonLabel={confirmButtonLabel}
            verifiedHeading={verifiedHeading}
            verifiedDescription={verifiedDescription}
            machineQrMappings={effectiveMachineQrMappings}
            isAdmin={isAdmin}
            onVerified={handleQrVerified}
            onPairAndVerify={async (scannedCode) => {
              await saveMachineQrMapping({
                machine: target.machine,
                costCenter: target.costCenter,
                qrCode: scannedCode,
                pairedBy: currentOperator.name,
              });
              if (qrScanIntent.purpose === 'helper-exit') {
                await handleLeaveAsHelper(target, undefined, { rethrowOnError: true });
              } else if (qrScanIntent.purpose === 'unlock-actions') {
                setSecondQrUnlockedFaultId(target.id);
                setQrScanIntent(null);
                setActiveTab('active');
                showToast(
                  'success',
                  isHelperUnlock
                    ? `${target.machine}: 2. QR doğrulandı, yapılan iş açıklamasını yazıp yardımcılıktan çıkış yapabilirsiniz.`
                    : `${target.machine}: 2. QR doğrulandı, işlem seçenekleri açıldı.`,
                );
              } else if (qrScanIntent.purpose === 'pause-break') {
                await executePauseBreak(target, qrScanIntent.breakReason ?? 'Çay Molası', {
                  rethrowOnError: true,
                });
              } else if (qrScanIntent.purpose === 'resume-break') {
                await executeResumeBreak(target, { rethrowOnError: true });
              } else {
                await executeStartFault(target, { rethrowOnError: true });
              }
            }}
            onClose={() => setQrScanIntent(null)}
          />
          </Suspense>
        );
      })()}

      {/* Mandatory Closing Form + Confirmation Sheet (Zero Google Sign-In) */}
      {closingFault && (() => {
        const liveClosingFault = faults.find((f) => f.id === closingFault.id) ?? closingFault;
        const multiTeam = needsMultiCloseApproval(liveClosingFault)
          ? getEffectiveAssignedTeam(liveClosingFault)
          : undefined;
        return (
          <Suspense fallback={<LazyViewFallback />}>
            <CloseFaultSheet
            fault={liveClosingFault}
            operator={currentOperator}
            referenceLists={referenceLists}
            hasSheetsWebhook={!!sheetsWebhookUrl}
            logSettings={logSettings}
            closeMode={closingMode}
            requiresMultiApprovalTeam={multiTeam}
            onConfirmClose={handleConfirmCloseFault}
            onCancel={() => setClosingFault(null)}
          />
          </Suspense>
        );
      })()}

      {/* Operator Close-Approval Reject Reason Modal (Required -> posts to Ekip Mesajları) */}
      {approvalRejectFault && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-md rounded-2xl border border-red-500/40 bg-[#14171A] p-4 sm:p-5 text-white shadow-2xl space-y-3">
            <h3 className="text-sm font-bold text-red-300">
              Kapatma Onayını Reddet — {approvalRejectFault.machine}
            </h3>
            <p className="text-xs text-zinc-300">
              Neden kapatılmaması gerektiğini yazın. Açıklamanız otomatik olarak{' '}
              <strong>Ekip Mesajlarına</strong> gönderilecek ve arıza kapanmayacaktır.
            </p>
            <textarea
              rows={3}
              value={approvalRejectNote}
              onChange={(e) => {
                setApprovalRejectError(null);
                setApprovalRejectNote(e.target.value);
              }}
              placeholder="Örn: Sensör tekrar arıza verdi, kalibrasyon eksik..."
              className="w-full rounded-xl border border-white/15 bg-[#0D1013] p-3 text-xs text-white placeholder:text-zinc-500 focus:border-red-400 focus:outline-none"
            />
            {approvalRejectError && (
              <p className="text-xs font-medium text-red-400">{approvalRejectError}</p>
            )}
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setApprovalRejectFault(null)}
                className="flex min-h-[42px] flex-1 items-center justify-center rounded-xl border border-white/15 bg-[#0D1013] text-xs font-semibold text-zinc-300"
              >
                Vazgeç
              </button>
              <button
                type="button"
                onClick={() => {
                  const cleaned = approvalRejectNote.trim();
                  if (cleaned.length < 3) {
                    setApprovalRejectError('Lütfen en az 3 karakter açıklama yazın.');
                    return;
                  }
                  const target = approvalRejectFault;
                  setApprovalRejectFault(null);
                  void handleRespondCloseApproval({
                    fault: target,
                    decision: 'reject',
                    note: cleaned,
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

      {/* Wrong Machine Report (Operator) / Direct Machine Rename (Admin) Modal */}
      {machineChangeTargetFault && (
        <Suspense fallback={<LazyViewFallback />}>
          <MachineChangeModal
          fault={machineChangeTargetFault}
          machines={knownMachines}
          isAdmin={isAdmin}
          onSubmit={async ({ requestedMachine, requestedCostCenter, note }) => {
            if (isAdmin) {
              await changeFaultMachineByAdmin({
                fault: machineChangeTargetFault,
                newMachine: requestedMachine,
                newCostCenter: requestedCostCenter,
                admin: currentOperator,
                operators,
              });
              showToast(
                'success',
                `Makine adı değiştirildi: ${machineChangeTargetFault.machine} → ${requestedMachine}`,
              );
            } else {
              await requestFaultMachineChange({
                fault: machineChangeTargetFault,
                requestedMachine,
                requestedCostCenter,
                operator: currentOperator,
                note,
              });
              showToast(
                'success',
                `Yanlış makine talebi Admine gönderildi: ${machineChangeTargetFault.machine} → ${requestedMachine}`,
              );
            }
          }}
          onClose={() => setMachineChangeTargetFault(null)}
        />
        </Suspense>
      )}

      {welcomeAssignedTasks && welcomeAssignedTasks.length > 0 && currentOperator && (
        <Suspense fallback={null}>
          <WelcomeTasksModal
            operator={currentOperator}
            tasks={welcomeAssignedTasks}
            durationSeconds={20}
            onGoToTasks={() => {
              setWelcomeAssignedTasks(null);
              setActiveTab('faults');
            }}
            onClose={() => setWelcomeAssignedTasks(null)}
          />
        </Suspense>
      )}

      {showFontSizeModal && currentOperator && (
        <Suspense fallback={null}>
          <FontSizeModal
            operator={currentOperator}
            currentScale={fontScale}
            onChangeScale={(pct) => {
              const saved = saveFontScale(pct, currentOperator.id);
              setFontScale(saved);
            }}
            onClose={() => setShowFontSizeModal(false)}
          />
        </Suspense>
      )}

      {currentOperator && !isAdmin && (
        <Suspense fallback={null}>
          <OperatorFollowUpOverlay
            faults={faults}
            operator={currentOperator}
            isAdmin={isAdmin}
          />
        </Suspense>
      )}

      {splashOperator && (
        <SplashOverlay
          operator={splashOperator}
          onDone={() => setSplashOperator(null)}
        />
      )}

      <OfflineIndicator />
    </div>
  );
}
