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
  | 'Kapandı';

export type BreakPauseReason = 'Çay Molası' | 'Yemek Molası';

export interface BreakLogEntry {
  reason: BreakPauseReason | string;
  startedAt: string;
  resumedAt?: string | null;
  minutes?: number;
  pausedBy: string;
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
  assignedByAdmin: string | null;
  handoverNote: string | null;
  helpers: string[];
  helperJoinedAt: Record<string, string>;
  interventions: InterventionEntry[];
  waitingLogs: WaitingLogEntry[];
  breakLogs: BreakLogEntry[];
  breakPausedAt: Date | null;
  breakReason: string | null;
  operatorDurationSummary: Record<string, number>;
  responseMinutes: number | null;
  totalDowntimeMinutes: number;
  resolvedData: ResolvedData | null;
  machineChangeRequest?: MachineChangeRequest | null;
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

export type AppTab = 'faults' | 'active' | 'logs' | 'chat' | 'admin';
