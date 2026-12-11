export type WorkflowStatus =
  | 'Açık'
  | 'Planlı Bakım'
  | 'Müdahalede'
  | 'Parça Bekliyor'
  | 'Yedek Parça Geldi'
  | 'Dış Servis Bekliyor'
  | 'Dış Servis Geldi'
  | 'Vardiya Devri'
  | 'Arıza Devri'
  | 'Acil Geçiş / Duraklatıldı'
  | 'Kapandı';

export type ActorRole =
  | 'Dış Sistem (Mevcut Form)'
  | 'Sistem / Firebase'
  | 'Bakım Op. (Mekanik / Elektrik)'
  | 'Bakım Amiri'
  | 'Yönetici';

export interface DecisionBranch {
  question: string;
  yesLabel: string;
  yesAction: string;
  noLabel: string;
  noAction: string;
  loopBackToStepId?: string;
}

export interface FlowVariation {
  id:
    | 'close'
    | 'urgent'
    | 'part'
    | 'external'
    | 'shift'
    | 'helper'
    | 'handover'
    | 'planned'
    | 'helper-exit'
    | 'part-arrived'
    | 'external-arrived';
  label: string;
  effect: string;
  unlocksOperator: boolean;
  badgeText?: string;
  targetStatus: WorkflowStatus;
}

export interface ClosingFormSpec {
  faultReasons: string[];
  downtimeReasons: string[];
}

export interface FlowStep {
  id: string;
  title: string;
  role: ActorRole;
  status: WorkflowStatus;
  summary: string;
  fields: string[];
  notes: string;
  enabled: boolean;
  decision?: DecisionBranch;
  variations?: FlowVariation[];
  closingForm?: ClosingFormSpec;
}

export interface SchemaField {
  id: string;
  name: string;
  type: 'string' | 'number' | 'boolean' | 'timestamp' | 'enum' | 'array' | 'map';
  required: boolean;
  example: string;
  description: string;
}

export interface ArchitectureNode {
  id: string;
  layer: 'client' | 'logic' | 'data';
  title: string;
  subtitle: string;
  details: string[];
  connectionNote: string;
}

export type ActiveTab = 'flowchart' | 'architecture' | 'schema';
export type LayoutOrientation = 'vertical' | 'horizontal';

export type SimulationDecisionType =
  | 'pin-valid'
  | 'pin-invalid'
  | 'pin-admin'
  | 'admin-assign'
  | 'chat-send'
  | 'admin-delete-msg'
  | 'qr-match'
  | 'qr-mismatch'
  | 'lock-blocked'
  | 'var-urgent'
  | 'var-part'
  | 'var-external'
  | 'var-shift'
  | 'var-helper'
  | 'var-helper-leave'
  | 'var-handover'
  | 'var-planned'
  | 'var-finish'
  | 'res-part-arrived'
  | 'res-external-arrived'
  | 'res-resume-qr'
  | 'approve-yes'
  | 'approve-no'
  | 'sheets-ok'
  | 'sheets-fail';

export interface SimulationState {
  active: boolean;
  currentStepIndex: number;
  activeVariation: FlowVariation['id'] | null;
  operatorLocked: boolean;
  helpersCount: number;
  reopenedCount: number;
  adminAssignedTo: string | null;
  chatMessagesCount: number;
  log: string[];
}
