export type Discipline = 'Teknisyen' | 'Mekanik' | 'Elektrik' | 'Admin';
export type OperatorRole = 'operator' | 'admin';

export type FaultStatus =
  | 'Açık'
  | 'Müdahalede'
  | 'Duraklatıldı'
  | 'Parça Bekliyor'
  | 'Yedek Parça Geldi'
  | 'Dış Servis Bekliyor'
  | 'Dış Servis Geldi'
  | 'Vardiya Devri'
  | 'Arıza Devri'
  | 'Acil Geçiş / Duraklatıldı'
  | 'Kapatma Onayı Bekliyor'
  | 'Kapandı';

export type CloseApprovalStatus = 'pending' | 'approved' | 'rejected';

export interface CloseApprovalEntry {
  name: string;
  status: CloseApprovalStatus;
  respondedAt?: string | null;
  note?: string;
}

export interface CloseApprovalRequest {
  requestedBy: string;
  requestedAt: string;
  faultReason: string;
  downtimeReason: string;
  workDone: string;
  replacedParts: string;
  requiredOperators: string[];
  approvals: Record<string, CloseApprovalEntry>;
  closingBy?: string | null;
  lastRejectedBy?: string | null;
  lastRejectedNote?: string | null;
  lastRejectedAt?: string | null;
}

export type BreakPauseReason = 'Çay Molası' | 'Yemek Molası';

export interface BreakLogEntry {
  reason: BreakPauseReason | string;
  startedAt: string;
  resumedAt?: string | null;
  minutes?: number;
  pausedBy: string;
  operator?: string;
  helperExitedAt?: Record<string, string>;
}

export interface InterventionEntry {
  operator: string;
  role: 'Ana Operatör' | 'Yardımcı';
  action: string;
  minutes: number;
  startedAt?: string;
  endedAt?: string;
  note?: string;
  /** True when segment duration is held on the fault and should be logged to performansLoglari upon fault closure. */
  pendingPerformanceLog?: boolean;
}

export interface WaitingLogEntry {
  type: 'Parça Bekliyor' | 'Dış Servis Bekliyor';
  startedAt: string;
  arrivedAt?: string | null;
  minutes?: number;
  note?: string;
}

export interface ResolvedData {
  faultReason: string;
  downtimeReason: string;
  workDone: string;
  replacedParts: string;
  closedBy: string;
  closedAt: string;
}

export interface MachineChangeRequest {
  currentMachine: string;
  currentCostCenter: string;
  requestedMachine: string;
  requestedCostCenter: string;
  requestedBy: string;
  requestedAt: string;
  note?: string;
}

export interface AdminFollowUpReply {
  operatorName: string;
  text: string;
  repliedAt: string;
}

export interface AdminFollowUpEntry {
  id: string;
  message: string;
  createdBy: string;
  createdAt: string;
  targetOperators: string[];
  replies: Record<string, AdminFollowUpReply>;
  stopped?: boolean;
  stoppedAt?: string | null;
  stoppedBy?: string | null;
}

export interface FaultRecord {
  id: string;
  machine: string;
  costCenter: string;
  jobType: string;
  shift: string;
  userName: string;
  description: string;
  photoUrl: string;
  photoUploadStatus: string;
  status: string;
  createdAt: Date | null;
  startedAt: Date | null;
  activeStartedAt: Date | null;
  assignedTo: string | null;
  preAssignedTo: string | null;
  preAssignedTeam?: string[];
  assignedByAdmin: string | null;
  closeApproval?: CloseApprovalRequest | null;
  handoverNote: string | null;
  helpers: string[];
  helperJoinedAt: Record<string, string>;
  interventions: InterventionEntry[];
  waitingLogs: WaitingLogEntry[];
  breakLogs: BreakLogEntry[];
  breakPausedAt: Date | null;
  breakReason: string | null;
  pausedOperators?: Record<string, { reason: BreakPauseReason; startedAt: string }>;
  operatorDurationSummary: Record<string, number>;
  responseMinutes: number | null;
  totalDowntimeMinutes: number;
  resolvedData: ResolvedData | null;
  machineChangeRequest?: MachineChangeRequest | null;
  adminFollowUps?: AdminFollowUpEntry[];
}

export type QrBypassPreset = 'required' | '1h' | '4h' | '8h' | '24h' | 'always';

export interface MaintenanceOperator {
  id: string;
  name: string;
  pinHash: string;
  discipline: Discipline;
  role: OperatorRole;
  photoUrl?: string | null;
  activeFaultId: string | null;
  activeFaultMachine: string | null;
  activeRole: 'primary' | 'helper' | null;
  activeJobKind: 'fault' | 'planned' | null;
  /** null = QR zorunlu, 'ALWAYS' = süresiz QR'sız, ISO-8601 = bu saate kadar QR'sız */
  qrBypassUntil?: string | null;
}

export interface SheetOperatorSeed {
  name: string;
  pin: string;
  role: OperatorRole;
  discipline: Discipline;
  photoUrl?: string;
}

export interface ChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface PlannedMaintenanceOrder {
  id: string;
  machine: string;
  costCenter: string;
  title: string;
  period: 'Haftalık' | 'Aylık' | '3 Aylık' | 'Yıllık';
  jobType: string;
  status: 'Planlı Bakım' | 'Müdahalede' | 'Duraklatıldı' | 'Tamamlandı';
  preAssignedTo: string | null;
  assignedByAdmin: string | null;
  assignedTo: string | null;
  startedAt: Date | null;
  dueDate: string;
  nextPlannedDate: string;
  notes: string;
  checklist: ChecklistItem[];
  interventions: InterventionEntry[];
}

export interface TeamMessage {
  id: string;
  senderName: string;
  senderDiscipline: string;
  senderUid: string;
  text: string;
  machine?: string | null;
  faultId?: string | null;
  createdAt: Date | null;
}

export interface PerformanceLogRecord {
  id: string;
  operator: string;
  role: string;
  minutes: number;
  machine: string;
  costCenter: string;
  jobType: string;
  action: string;
  shift: string;
  faultId?: string | null;
  jobCount?: number;
  sheetSynced?: boolean;
  createdAt: Date | null;
}

export interface ReferenceLists {
  faultReasons: string[];
  downtimeReasons: string[];
  machines: { machine: string; costCenter: string }[];
  sheetOperators: SheetOperatorSeed[];
  source: 'default' | 'sheets';
}

export interface ArchivedFaultRecord {
  id: string;
  faultId?: string | null;
  machine: string;
  costCenter: string;
  closedBy: string;
  row: string[];
  sheetSynced: boolean;
  closedAt: Date | null;
}

export interface LogDurationSettings {
  helperMinLogMinutes: number;
  primaryMinLogMinutes: number;
}

export interface PushNotificationSettings {
  vapidKey: string;
  enabled: boolean;
}

export interface MachineQrMapping {
  id: string;
  machine: string;
  costCenter: string;
  qrCode: string;
  qrToken: string;
  pairedBy?: string;
}

export interface OvertimeOperatorEntry {
  operatorId: string;
  operatorName: string;
  faultId: string;
  machine: string;
  markedAt: string;
  shiftKey: string;
  shiftLabel: string;
  baseResetAt: string | null;
}

export interface ShiftWorkloadConfig {
  sheetName: string;
  lastResetAt: string | null;
  lastClosedShiftKey: string | null;
  lastManualExportAt: string | null;
  lastWarningAt: string | null;
  lastWarningShiftKey: string | null;
  lastWarningBy: string | null;
  autoTwoMinWarning: boolean;
  overtimeEntries: OvertimeOperatorEntry[];
  /** Keys of format "${shiftKey}::${operatorId}" manually tagged as Mesai by Admin */
  manualOvertimeShiftKeys?: string[];
  /** Keys of format "${shiftKey}::${operatorId}" manually overridden to Normal by Admin */
  manualNormalShiftKeys?: string[];
}

export type ShiftSlotCode = 'v1' | 'v2' | 'v3' | 'g0818' | 'off';

export type ScheduleDayCode = 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat' | 'sun';

export interface WeekendOvertimeEntry {
  id: string;
  operatorId: string;
  operatorName: string;
  discipline: Discipline;
  day: ScheduleDayCode;
  dateIso: string; // YYYY-MM-DD
  shift: 'v1' | 'v2' | 'v3' | 'g0818';
  note?: string;
}

export interface WeeklyShiftPlan {
  weekStartIso: string; // Monday YYYY-MM-DD
  /** Map of operatorId -> weekly shift ('v1' | 'v2' | 'v3' | 'g0818' | 'off') */
  assignments: Record<string, ShiftSlotCode>;
  /** Weekend & extra overtime entries for this week */
  overtime: WeekendOvertimeEntry[];
  note?: string;
}

export interface ShiftScheduleConfig {
  /** Map of Monday ISO date ('YYYY-MM-DD') -> WeeklyShiftPlan */
  weeks: Record<string, WeeklyShiftPlan>;
  /** Saved recipient email addresses for shift & overtime reports */
  savedEmails: string[];
  lastUsedEmail: string | null;
  updatedBy?: string | null;
}

export type AppTab = 'faults' | 'active' | 'shift' | 'logs' | 'chat' | 'admin';
