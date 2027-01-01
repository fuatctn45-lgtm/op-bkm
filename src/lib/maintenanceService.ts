import {
  addDoc as fsAddDoc,
  collection,
  deleteDoc as fsDeleteDoc,
  doc,
  documentId,
  getDoc,
  getDocs,
  getDocsFromServer,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction as fsRunTransaction,
  serverTimestamp,
  setDoc as fsSetDoc,
  Timestamp,
  updateDoc as fsUpdateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import type {
  AdminFollowUpEntry,
  AdminFollowUpReply,
  ArchivedFaultRecord,
  BreakLogEntry,
  BreakPauseReason,
  ChecklistItem,
  CloseApprovalEntry,
  CloseApprovalRequest,
  Discipline,
  FaultRecord,
  InterventionEntry,
  LogDurationSettings,
  MachineChangeRequest,
  MachineQrMapping,
  MaintenanceOperator,
  OperatorRole,
  OvertimeOperatorEntry,
  PerformanceLogRecord,
  PlannedMaintenanceOrder,
  QrBypassPreset,
  ScheduleDayCode,
  SheetOperatorSeed,
  ShiftScheduleConfig,
  ShiftSlotCode,
  ShiftWorkloadConfig,
  TeamMessage,
  WaitingLogEntry,
  WeekendOvertimeEntry,
  WeeklyShiftPlan,
} from '../types/app';
import { db, handleFirestoreError, hashPin, OperationType } from './firebase';
import {
  recordFirestoreDeletes,
  recordFirestoreErrorIfQuota,
  recordFirestoreReads,
  recordFirestoreWrites,
  type QuotaReadSource,
} from './quotaTracker';

const addDoc: typeof fsAddDoc = async (...args) => {
  const res = await fsAddDoc(...args);
  recordFirestoreWrites(1);
  return res;
};

const setDoc: typeof fsSetDoc = (async (...args: Parameters<typeof fsSetDoc>) => {
  const res = await (fsSetDoc as (...a: unknown[]) => Promise<void>)(...args);
  recordFirestoreWrites(1);
  return res;
}) as typeof fsSetDoc;

const updateDoc: typeof fsUpdateDoc = (async (...args: Parameters<typeof fsUpdateDoc>) => {
  const res = await (fsUpdateDoc as (...a: unknown[]) => Promise<void>)(...args);
  recordFirestoreWrites(1);
  return res;
}) as typeof fsUpdateDoc;

const deleteDoc: typeof fsDeleteDoc = async (...args) => {
  const res = await fsDeleteDoc(...args);
  recordFirestoreDeletes(1);
  return res;
};

const runTransaction: typeof fsRunTransaction = async (firestore, updateFunction, options) => {
  let txReads = 0;
  let txWrites = 0;
  let txDeletes = 0;
  const result = await fsRunTransaction(
    firestore,
    async (tx) => {
      txReads = 0;
      txWrites = 0;
      txDeletes = 0;
      const wrappedTx = new Proxy(tx, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (typeof value !== 'function') return value;
          if (prop === 'get') {
            return (...a: unknown[]) => {
              txReads += 1;
              return value.apply(target, a);
            };
          }
          if (prop === 'set' || prop === 'update') {
            return (...a: unknown[]) => {
              txWrites += 1;
              return value.apply(target, a);
            };
          }
          if (prop === 'delete') {
            return (...a: unknown[]) => {
              txDeletes += 1;
              return value.apply(target, a);
            };
          }
          return value.bind(target);
        },
      });
      return updateFunction(wrappedTx);
    },
    options,
  );
  if (txReads > 0) recordFirestoreReads(txReads, 'arizalar', false);
  if (txWrites > 0) recordFirestoreWrites(txWrites);
  if (txDeletes > 0) recordFirestoreDeletes(txDeletes);
  return result;
};
import { DEFAULT_ETIKET_QR_CATALOG } from '../data/defaultEtiketCatalog';
import {
  buildArizaGirisRow,
  DEFAULT_SPREADSHEET_ID,
  fetchLiveVeriSheet,
  formatTrDate,
  formatTrTime,
  sendOperatorLogsToWebhook,
  sendRowsToSheetsWebhook,
  type OperatorLogSheetPayload,
} from './googleSheets';

function toDateOrNull(val: unknown): Date | null {
  if (!val) return null;
  if (val instanceof Date) return Number.isNaN(val.getTime()) ? null : val;
  if (val instanceof Timestamp) return val.toDate();
  if (typeof val === 'object' && val !== null && 'toDate' in val) {
    try {
      return (val as { toDate: () => Date }).toDate();
    } catch {
      return null;
    }
  }
  if (typeof val === 'object' && val !== null && 'seconds' in val) {
    const secs = Number((val as { seconds: number }).seconds);
    if (!Number.isNaN(secs)) return new Date(secs * 1000);
  }
  if (typeof val === 'string' || typeof val === 'number') {
    const parsed = new Date(val);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }
  return null;
}

export const DEFAULT_LOG_DURATION_SETTINGS: LogDurationSettings = {
  helperMinLogMinutes: 2,
  primaryMinLogMinutes: 0,
};

export function diffMinutes(start: Date | null, end: Date = new Date()): number {
  if (!start) return 0;
  const ms = end.getTime() - start.getTime();
  return Math.max(0, Math.round(ms / 60000));
}

export function meetsMinLogDuration(
  start: Date | null,
  end: Date,
  minMinutes: number,
): boolean {
  if (minMinutes <= 0) return true;
  if (!start) return false;
  return end.getTime() - start.getTime() >= minMinutes * 60000;
}

function getEntryDurationMs(entry: InterventionEntry): number {
  if (entry.startedAt && entry.endedAt) {
    const startMs = Date.parse(entry.startedAt);
    const endMs = Date.parse(entry.endedAt);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      return endMs - startMs;
    }
  }
  return Math.max(0, entry.minutes) * 60000;
}

export function resolveHelperJoinedAt(
  helperJoinedAt: Record<string, string>,
  helperName: string,
): Date | null {
  if (helperJoinedAt[helperName]) {
    const exact = toDateOrNull(helperJoinedAt[helperName]);
    if (exact) return exact;
  }
  const matchedKey = Object.keys(helperJoinedAt).find((k) => sameOperatorName(k, helperName));
  if (matchedKey) {
    return toDateOrNull(helperJoinedAt[matchedKey]);
  }
  return null;
}

function isDateToday(value: Date | string | null | undefined): boolean {
  const dt = toDateOrNull(value);
  if (!dt) return false;
  const now = new Date();
  return (
    dt.getFullYear() === now.getFullYear() &&
    dt.getMonth() === now.getMonth() &&
    dt.getDate() === now.getDate()
  );
}

export function isFaultFromToday(createdAt: Date | null): boolean {
  if (!createdAt) return true;
  const now = new Date();
  return (
    createdAt.getFullYear() === now.getFullYear() &&
    createdAt.getMonth() === now.getMonth() &&
    createdAt.getDate() === now.getDate()
  );
}

export function isFaultBreakPaused(fault: FaultRecord | null | undefined): boolean {
  return Boolean(fault && fault.status === 'Duraklatıldı');
}

export function getOperatorBreakInfo(
  fault: FaultRecord | null | undefined,
  operatorName: string | null | undefined,
): { reason: BreakPauseReason; startedAt: string } | null {
  if (!fault || !operatorName) return null;
  const pausedMap = fault.pausedOperators ?? {};
  const pausedKeys = Object.keys(pausedMap);
  for (const key of pausedKeys) {
    if (sameOperatorName(key, operatorName)) {
      return pausedMap[key];
    }
  }
  // Backward compatibility for legacy fault-wide 'Duraklatıldı' records with empty pausedOperators
  if (fault.status === 'Duraklatıldı' && pausedKeys.length === 0) {
    const isOnFault =
      sameOperatorName(fault.assignedTo, operatorName) ||
      fault.helpers.some((h) => sameOperatorName(h, operatorName));
    if (isOnFault) {
      const rawReason = fault.breakReason || 'Çay Molası';
      const reason: BreakPauseReason = rawReason.toLocaleUpperCase('tr-TR').includes('YEMEK')
        ? 'Yemek Molası'
        : 'Çay Molası';
      const openBreak = fault.breakLogs.find((b) => !b.resumedAt);
      const startedAt =
        fault.breakPausedAt?.toISOString() ??
        openBreak?.startedAt ??
        fault.startedAt?.toISOString() ??
        new Date().toISOString();
      return { reason, startedAt };
    }
  }
  return null;
}

export function isOperatorBreakPausedOnFault(
  fault: FaultRecord | null | undefined,
  operatorName: string | null | undefined,
): boolean {
  return getOperatorBreakInfo(fault, operatorName) !== null;
}

export function isOverdueFaultOpenedToday(fault: FaultRecord): boolean {
  if (isFaultFromToday(fault.createdAt)) return false;
  if (fault.status === 'Müdahalede' || fault.status === 'Duraklatıldı') return true;
  if (isDateToday(fault.activeStartedAt)) return true;
  if (isDateToday(fault.breakPausedAt)) return true;
  if (isDateToday(fault.startedAt)) return true;
  if (
    fault.interventions.some(
      (entry) => isDateToday(entry.startedAt) || isDateToday(entry.endedAt),
    )
  ) {
    return true;
  }
  if (
    fault.waitingLogs.some(
      (w) => isDateToday(w.startedAt) || isDateToday(w.arrivedAt),
    )
  ) {
    return true;
  }
  return false;
}

export function isFaultInTodayList(fault: FaultRecord): boolean {
  return isFaultFromToday(fault.createdAt) || isOverdueFaultOpenedToday(fault);
}

function normalizeDisciplineText(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toUpperCase()
    .replace(/İ/g, 'I')
    .replace(/I\u0307/g, 'I')
    .replace(/Ş/g, 'S')
    .replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U')
    .replace(/Ö/g, 'O')
    .replace(/Ç/g, 'C')
    .replace(/\s+/g, ' ');
}

function classifyDisciplineJobType(jobType: string | null | undefined): {
  isElektrik: boolean;
  isMekanik: boolean;
} {
  const jt = normalizeDisciplineText(jobType);
  if (!jt) return { isElektrik: false, isMekanik: false };
  const isElektrik =
    jt.includes('ELEKTRIK') || jt.includes('OTOMASYON') || jt.includes('PLC');
  const isMekanik =
    jt.includes('MEKANIK') || jt.includes('HIDROLIK') || jt.includes('PNOMATIK');
  return { isElektrik, isMekanik };
}

export function isJobTypeVisibleForDiscipline(
  _jobType: string | null | undefined,
  _discipline: Discipline,
): boolean {
  return true;
}

export function isOwnDisciplineJobType(
  jobType: string | null | undefined,
  discipline: Discipline,
): boolean {
  if (discipline !== 'Elektrik' && discipline !== 'Mekanik') {
    return false;
  }
  const { isElektrik, isMekanik } = classifyDisciplineJobType(jobType);
  if (discipline === 'Elektrik') return isElektrik;
  if (discipline === 'Mekanik') return isMekanik;
  return false;
}

export function getJobTypeSortRank(jobTypeKey: string, discipline: Discipline): number {
  const norm = normalizeDisciplineText(jobTypeKey);
  const { isElektrik, isMekanik } = classifyDisciplineJobType(jobTypeKey);
  const isIsg = norm.includes('GUVENL') || norm.includes('ISG');
  const isTekrar = norm.includes('TEKRAR') || norm.includes('EKRAR');
  const isPlanli = norm.includes('PLANLI');

  if (discipline === 'Elektrik') {
    if (isElektrik) return 0;
    if (isMekanik) return 1;
    if (isIsg) return 2;
    if (isTekrar) return 3;
    if (isPlanli) return 4;
    return 5;
  }

  // Mekanik & default order: Mekanik -> Elektrik -> İSG -> Tekrar Eden Arıza -> Planlı Bakım
  if (isMekanik) return 0;
  if (isElektrik) return 1;
  if (isIsg) return 2;
  if (isTekrar) return 3;
  if (isPlanli) return 4;
  return 5;
}

export function normalizeQrToken(value: string): string {
  return value
    .trim()
    .toLocaleUpperCase('tr-TR')
    .replace(/\s+/g, ' ');
}

export function normalizeOperatorName(name: string | null | undefined): string {
  if (!name) return '';
  return name
    .trim()
    .toLocaleUpperCase('tr-TR')
    .replace(/\s+/g, ' ');
}

export function sameOperatorName(
  a: string | null | undefined,
  b: string | null | undefined,
): boolean {
  const na = normalizeOperatorName(a);
  const nb = normalizeOperatorName(b);
  return na.length > 0 && na === nb;
}

export function formatShortOperatorName(name: string | null | undefined): string {
  const cleaned = (name ?? '').trim().replace(/\s+/g, ' ');
  if (!cleaned) return '';
  const parts = cleaned.split(' ').filter(Boolean);
  const capitalizeTr = (word: string) => {
    const chars = Array.from(word);
    if (chars.length === 0) return '';
    return (
      chars[0].toLocaleUpperCase('tr-TR') +
      chars.slice(1).join('').toLocaleLowerCase('tr-TR')
    );
  };
  if (parts.length === 1) {
    return capitalizeTr(parts[0]);
  }
  const firstInitial = Array.from(parts[0])[0]?.toLocaleUpperCase('tr-TR') ?? '';
  const lastName = capitalizeTr(parts[parts.length - 1]);
  return `${firstInitial}.${lastName}`;
}

export function isOperatorQrBypassActive(
  operator: MaintenanceOperator | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  if (!operator) return false;
  if (operator.role === 'admin' || operator.discipline === 'Admin') return true;
  const raw = operator.qrBypassUntil;
  if (!raw) return false;
  if (raw === 'ALWAYS') return true;
  const untilMs = Date.parse(raw);
  return !Number.isNaN(untilMs) && untilMs > nowMs;
}

export function formatQrBypassRemaining(
  qrBypassUntil: string | null | undefined,
  nowMs: number = Date.now(),
): string | null {
  if (!qrBypassUntil) return null;
  if (qrBypassUntil === 'ALWAYS') return 'Süresiz QR’sız';
  const untilMs = Date.parse(qrBypassUntil);
  if (Number.isNaN(untilMs) || untilMs <= nowMs) return null;

  const diffMins = Math.max(1, Math.ceil((untilMs - nowMs) / 60000));
  const untilDate = new Date(untilMs);
  const hh = String(untilDate.getHours()).padStart(2, '0');
  const mm = String(untilDate.getMinutes()).padStart(2, '0');

  if (diffMins < 60) {
    return `QR’sız · ${diffMins} dk kaldı (${hh}:${mm}’e kadar)`;
  }
  const hours = Math.floor(diffMins / 60);
  const remMins = diffMins % 60;
  if (hours < 24) {
    return remMins > 0
      ? `QR’sız · ${hours} sa ${remMins} dk kaldı (${hh}:${mm}’e kadar)`
      : `QR’sız · ${hours} sa kaldı (${hh}:${mm}’e kadar)`;
  }
  const days = Math.floor(hours / 24);
  const remHours = hours % 24;
  return remHours > 0
    ? `QR’sız · ${days} gün ${remHours} sa kaldı`
    : `QR’sız · ${days} gün kaldı`;
}

export function computeQrBypassUntilValue(preset: QrBypassPreset): string | null {
  const now = Date.now();
  switch (preset) {
    case 'required':
      return null;
    case '1h':
      return new Date(now + 60 * 60 * 1000).toISOString();
    case '4h':
      return new Date(now + 4 * 60 * 60 * 1000).toISOString();
    case '8h':
      return new Date(now + 8 * 60 * 60 * 1000).toISOString();
    case '24h':
      return new Date(now + 24 * 60 * 60 * 1000).toISOString();
    case 'always':
      return 'ALWAYS';
  }
}

export const FACTORY_APPSHEET_APP_ID = '40b79839-494a-418a-a67f-8f1c8e84d57f';

export const BUILTIN_MACHINE_QR_MAPPINGS: MachineQrMapping[] = [
  {
    id: 'mqr-haas-cnc-vf4-2',
    machine: 'HAAS CNC VF4 / 2',
    costCenter: '22-351321-AL TALASLI IMALAT',
    qrCode:
      'https://www.appsheet.com/start/40b79839-494a-418a-a67f-8f1c8e84d57f#view=batkod_Detail&row=eac54b58',
    qrToken: 'EAC54B58',
    pairedBy: 'Sistem',
  },
];

export function makeMachineQrDocId(machine: string): string {
  const trMap: Record<string, string> = {
    ç: 'c',
    Ç: 'c',
    ğ: 'g',
    Ğ: 'g',
    ı: 'i',
    İ: 'i',
    ö: 'o',
    Ö: 'o',
    ş: 's',
    Ş: 's',
    ü: 'u',
    Ü: 'u',
  };
  const ascii = machine
    .trim()
    .split('')
    .map((ch) => trMap[ch] ?? ch)
    .join('')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `mqr-${ascii || 'makine'}`.slice(0, 100);
}

export function extractQrToken(rawQr: string): string {
  const trimmed = rawQr.trim();
  if (!trimmed) return '';
  let decoded = trimmed;
  try {
    decoded = decodeURIComponent(trimmed);
  } catch {
    decoded = trimmed;
  }
  const rowMatch = decoded.match(/(?:[&#?]|^)row=([^&#\s]+)/i);
  if (rowMatch?.[1]) {
    return rowMatch[1]
      .trim()
      .replace(/[.,;!?]+$/g, '')
      .toUpperCase();
  }
  return normalizeQrToken(decoded);
}

export function isFactoryAppSheetQr(rawQr: string): boolean {
  const lower = rawQr.trim().toLowerCase();
  if (!lower.includes('appsheet.com')) return false;
  return lower.includes(FACTORY_APPSHEET_APP_ID) || /[&#?]row=[^&#\s]+/i.test(lower);
}

const TR_CHAR_FOLD_MAP: Record<string, string> = {
  İ: 'I',
  I: 'I',
  ı: 'I',
  i: 'I',
  Ş: 'S',
  ş: 'S',
  Ğ: 'G',
  ğ: 'G',
  Ü: 'U',
  ü: 'U',
  Ö: 'O',
  ö: 'O',
  Ç: 'C',
  ç: 'C',
};

function foldTurkishAsciiUpper(value: string): string {
  return value
    .trim()
    .split('')
    .map((ch) => TR_CHAR_FOLD_MAP[ch] ?? ch)
    .join('')
    .toUpperCase();
}

export function normalizeMachineNameKey(value: string): string {
  return foldTurkishAsciiUpper(value)
    .replace(/\s*\(\s*/g, '(')
    .replace(/\s*\)\s*/g, ')')
    .replace(/\s*[-/]\s*/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeQrTokenStrict(value: string): string {
  return foldTurkishAsciiUpper(value).replace(/\s+/g, ' ').trim();
}

export function mergeMachineQrMappings(
  firestoreMappings: MachineQrMapping[],
  sheetMappings: MachineQrMapping[] = [],
): MachineQrMapping[] {
  // Always guarantee all 242+ official factory machines from DEFAULT_ETIKET_QR_CATALOG / sheet
  const baseSheet = sheetMappings.length > 0 ? sheetMappings : DEFAULT_ETIKET_QR_CATALOG;
  const combined = [...firestoreMappings, ...baseSheet];

  // Tier 1: Official ETİKET (batkod) rows with real AppSheet row IDs — single source of truth
  const officialBatkod = combined.filter(
    (item) => item.id.startsWith('etiket-') && !item.id.startsWith('etiket-lst-'),
  );
  // Tier 2: Manual Firestore pairings (mqr-*)
  const manual = combined.filter((item) => !item.id.startsWith('etiket-'));
  // Tier 3: MAKİNE LİSTESİ fallback entries (etiket-lst-*) for machines not yet in batkod
  const listFallbacks = combined.filter((item) => item.id.startsWith('etiket-lst-'));

  const registry = new Map<string, MachineQrMapping>();
  const officialTokens = new Set<string>();
  const officialMachines = new Set<string>();

  // 1. Official ETİKET (batkod) entries always win and preserve multiple stickers per machine
  for (const item of officialBatkod) {
    registry.set(item.id, item);
    const tok = normalizeQrTokenStrict(item.qrToken || extractQrToken(item.qrCode));
    const mKey = normalizeMachineNameKey(item.machine);
    if (tok) officialTokens.add(tok);
    if (mKey) officialMachines.add(mKey);
  }

  // 2. Manual Firestore pairings only when neither machine nor QR token conflicts with official batkod
  const coveredMachines = new Set<string>(officialMachines);
  const coveredTokens = new Set<string>(officialTokens);

  for (const item of manual) {
    const tok = normalizeQrTokenStrict(item.qrToken || extractQrToken(item.qrCode));
    const mKey = normalizeMachineNameKey(item.machine);
    if (!mKey) continue;
    if (officialMachines.has(mKey) || (tok && officialTokens.has(tok))) continue;
    registry.set(item.id, item);
    coveredMachines.add(mKey);
    if (tok) coveredTokens.add(tok);
  }

  // 3. Built-in fallbacks when not covered
  for (const item of BUILTIN_MACHINE_QR_MAPPINGS) {
    const tok = normalizeQrTokenStrict(item.qrToken || extractQrToken(item.qrCode));
    const mKey = normalizeMachineNameKey(item.machine);
    if (!mKey || coveredMachines.has(mKey) || (tok && coveredTokens.has(tok))) continue;
    registry.set(item.id, item);
    coveredMachines.add(mKey);
    if (tok) coveredTokens.add(tok);
  }

  // 4. MAKİNE LİSTESİ entries for machines not yet in batkod or manually paired
  for (const item of listFallbacks) {
    const mKey = normalizeMachineNameKey(item.machine);
    if (!mKey || coveredMachines.has(mKey)) continue;
    registry.set(item.id, item);
    coveredMachines.add(mKey);
  }

  return Array.from(registry.values()).sort((a, b) =>
    a.machine.localeCompare(b.machine, 'tr'),
  );
}

export function buildExpectedQrCode(machine: string, costCenter: string): string {
  const m = machine.trim();
  const c = costCenter.trim();
  if (!c) return m;
  return `${m}-${c}`;
}

export function matchesMachineQr(
  scannedText: string,
  machine: string,
  costCenter: string,
): boolean {
  const scanned = normalizeQrTokenStrict(scannedText);
  if (!scanned) return false;
  const normMachine = normalizeQrTokenStrict(machine);
  const normMachineCompact = normalizeMachineNameKey(machine);
  const scannedCompact = normalizeMachineNameKey(scannedText);
  const normCost = normalizeQrTokenStrict(costCenter);
  const expected = normalizeMachineNameKey(buildExpectedQrCode(machine, costCenter));

  if (scannedCompact === expected) return true;
  if (normMachine && scanned === normMachine) return true;
  if (normMachineCompact && scannedCompact === normMachineCompact) return true;
  if (normCost && normCost.length >= 4 && scanned === normCost) return true;

  // Match KÜÇÜ ETİKET format: "<MACHINE NAME>-<COST_CENTER_CODE>" (e.g. "MONTAJ IST 1-500 KG PERGEL VINC-351430-1")
  // Enforce boundary after machine name so "...-1" never falsely matches "...-13"
  if (normMachineCompact && scannedCompact.startsWith(normMachineCompact)) {
    const tail = scannedCompact.slice(normMachineCompact.length);
    if (!tail || /^[- ]\d{4,}/.test(tail)) {
      return true;
    }
  }

  // Match costCenter code prefix (e.g. 351321-4 inside 22-351321-AL TALASLI İMALAT)
  const numericCost = normCost.match(/\d{5,}(?:-\d+)?/)?.[0];
  if (
    numericCost &&
    scanned.includes(numericCost) &&
    (!normMachineCompact || scannedCompact.includes(normMachineCompact.split(' ')[0]))
  ) {
    return true;
  }
  return false;
}

export type MachineQrScanEvaluation =
  | { status: 'matched'; matchedVia: 'mapping' | 'label' }
  | { status: 'wrong-machine'; conflictMachine: string }
  | { status: 'unpaired-can-bind'; qrToken: string; isFactoryAppSheet: boolean }
  | { status: 'mismatch'; expectedToken?: string };

export function evaluateMachineQrScan(
  scannedText: string,
  machine: string,
  costCenter: string,
  firestoreMappings: MachineQrMapping[] = [],
): MachineQrScanEvaluation {
  const merged = mergeMachineQrMappings(firestoreMappings);
  const scannedNorm = normalizeQrTokenStrict(scannedText);
  const scannedCompact = normalizeMachineNameKey(scannedText);
  const scannedToken = normalizeQrTokenStrict(extractQrToken(scannedText));
  const targetMachineKey = normalizeMachineNameKey(machine);

  // Check if any mapping matches the scanned QR code / token
  const matchingOwners = merged.filter((item) => {
    const itemToken = normalizeQrTokenStrict(item.qrToken || extractQrToken(item.qrCode));
    const itemCode = normalizeQrTokenStrict(item.qrCode);
    const itemCodeCompact = normalizeMachineNameKey(item.qrCode);
    return (
      (scannedToken && itemToken === scannedToken) ||
      (scannedNorm && itemCode === scannedNorm) ||
      (scannedCompact && itemCodeCompact === scannedCompact)
    );
  });

  if (matchingOwners.length > 0) {
    const exactOwner = matchingOwners.find(
      (item) => normalizeMachineNameKey(item.machine) === targetMachineKey,
    );
    if (exactOwner) {
      return { status: 'matched', matchedVia: 'mapping' };
    }
    return { status: 'wrong-machine', conflictMachine: matchingOwners[0].machine };
  }

  if (matchesMachineQr(scannedText, machine, costCenter)) {
    return { status: 'matched', matchedVia: 'label' };
  }

  // Only treat as hard mismatch if target machine has an official batkod or manual QR mapping
  // (if it only has a MAKİNE LİSTESİ placeholder, allow pairing a newly scanned AppSheet sticker)
  const targetMapping = merged.find(
    (item) =>
      normalizeMachineNameKey(item.machine) === targetMachineKey &&
      !item.id.startsWith('etiket-lst-'),
  );
  if (targetMapping) {
    return {
      status: 'mismatch',
      expectedToken: targetMapping.qrToken || extractQrToken(targetMapping.qrCode),
    };
  }

  return {
    status: 'unpaired-can-bind',
    qrToken: scannedToken,
    isFactoryAppSheet: isFactoryAppSheetQr(scannedText),
  };
}

function normalizeInterventions(raw: unknown): InterventionEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => {
      const entry: InterventionEntry = {
        operator: String(item.operator ?? 'Bilinmiyor'),
        role: item.role === 'Yardımcı' ? 'Yardımcı' : 'Ana Operatör',
        action: String(item.action ?? item.exitReason ?? 'MÜDAHALE'),
        minutes: Number(item.minutes ?? 0) || 0,
      };
      if (typeof item.startedAt === 'string' && item.startedAt) {
        entry.startedAt = item.startedAt;
      }
      if (typeof item.endedAt === 'string' && item.endedAt) {
        entry.endedAt = item.endedAt;
      }
      if (typeof item.note === 'string' && item.note) {
        entry.note = item.note;
      }
      if (typeof item.pendingPerformanceLog === 'boolean') {
        entry.pendingPerformanceLog = item.pendingPerformanceLog;
      }
      return entry;
    });
}

function normalizeWaitingLogs(raw: unknown): WaitingLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => {
      const entry: WaitingLogEntry = {
        type:
          item.type === 'Dış Servis Bekliyor' ? 'Dış Servis Bekliyor' : 'Parça Bekliyor',
        startedAt:
          typeof item.startedAt === 'string' && item.startedAt
            ? item.startedAt
            : new Date().toISOString(),
        arrivedAt: typeof item.arrivedAt === 'string' ? item.arrivedAt : null,
      };
      if (typeof item.minutes === 'number' && !Number.isNaN(item.minutes)) {
        entry.minutes = item.minutes;
      }
      if (typeof item.note === 'string' && item.note) {
        entry.note = item.note;
      }
      return entry;
    });
}

function normalizeBreakLogs(raw: unknown): BreakLogEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((item): item is Record<string, unknown> => typeof item === 'object' && item !== null)
    .map((item) => {
      const entry: BreakLogEntry = {
        reason: typeof item.reason === 'string' && item.reason.trim() ? item.reason.trim() : 'Mola',
        startedAt:
          typeof item.startedAt === 'string' && item.startedAt
            ? item.startedAt
            : new Date().toISOString(),
        resumedAt: typeof item.resumedAt === 'string' ? item.resumedAt : null,
        pausedBy: typeof item.pausedBy === 'string' ? item.pausedBy : '',
      };
      if (typeof item.minutes === 'number' && !Number.isNaN(item.minutes)) {
        entry.minutes = item.minutes;
      }
      if (typeof item.operator === 'string' && item.operator.trim()) {
        entry.operator = item.operator.trim();
      }
      if (
        typeof item.helperExitedAt === 'object' &&
        item.helperExitedAt !== null &&
        !Array.isArray(item.helperExitedAt)
      ) {
        const helperExitedAt: Record<string, string> = {};
        for (const [k, v] of Object.entries(item.helperExitedAt as Record<string, unknown>)) {
          if (typeof v === 'string' && v.trim()) {
            helperExitedAt[k] = v.trim();
          }
        }
        if (Object.keys(helperExitedAt).length > 0) {
          entry.helperExitedAt = helperExitedAt;
        }
      }
      return entry;
    });
}

function hasHelperExitedBreak(
  helperExitedAt: Record<string, string> | undefined,
  operatorName: string,
): boolean {
  if (!helperExitedAt) return false;
  return Object.keys(helperExitedAt).some((k) => sameOperatorName(k, operatorName));
}

function getTotalBreakDurationMs(breakLogs: BreakLogEntry[], now: Date = new Date()): number {
  let totalMs = 0;
  for (const b of breakLogs) {
    const startMs = Date.parse(b.startedAt);
    const endMs = b.resumedAt ? Date.parse(b.resumedAt) : now.getTime();
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      totalMs += endMs - startMs;
    } else if (typeof b.minutes === 'number' && b.minutes > 0) {
      totalMs += b.minutes * 60000;
    }
  }
  return totalMs;
}

export function getOperatorAccumulatedWorkMinutes(
  fault: FaultRecord,
  operatorName: string | null | undefined,
): number {
  if (!operatorName) return 0;
  let totalMs = 0;
  for (const entry of fault.interventions) {
    if (!sameOperatorName(entry.operator, operatorName)) continue;
    totalMs += getEntryDurationMs(entry);
  }
  return Math.max(0, Math.round(totalMs / 60000));
}

function computeOperatorSummary(entries: InterventionEntry[]): Record<string, number> {
  const msByOp = new Map<string, { label: string; totalMs: number }>();
  for (const e of entries) {
    const key = normalizeOperatorName(e.operator);
    if (!key) continue;
    const prev = msByOp.get(key) ?? { label: e.operator, totalMs: 0 };
    prev.totalMs += getEntryDurationMs(e);
    msByOp.set(key, prev);
  }
  const summary: Record<string, number> = {};
  for (const { label, totalMs } of msByOp.values()) {
    summary[label] = Math.max(0, Math.round(totalMs / 60000));
  }
  return summary;
}

export function normalizeFaultDoc(id: string, data: Record<string, unknown>): FaultRecord {
  const createdAt = toDateOrNull(data.createdAt);
  const startedAt = toDateOrNull(data.startedAt);
  const status = String(data.status ?? 'Açık');
  const assignedTo =
    typeof data.assignedTo === 'string' && data.assignedTo.trim() ? data.assignedTo : null;

  const rawPausedOperators =
    typeof data.pausedOperators === 'object' &&
    data.pausedOperators !== null &&
    !Array.isArray(data.pausedOperators)
      ? (data.pausedOperators as Record<string, unknown>)
      : {};
  const pausedOperators: Record<string, { reason: BreakPauseReason; startedAt: string }> = {};
  for (const [k, v] of Object.entries(rawPausedOperators)) {
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
      const entry = v as Record<string, unknown>;
      const rawReason =
        typeof entry.reason === 'string' && entry.reason.trim()
          ? entry.reason.trim()
          : 'Çay Molası';
      const reason: BreakPauseReason = rawReason.toLocaleUpperCase('tr-TR').includes('YEMEK')
        ? 'Yemek Molası'
        : 'Çay Molası';
      const dt = toDateOrNull(entry.startedAt);
      if (dt) {
        pausedOperators[k] = { reason, startedAt: dt.toISOString() };
      }
    }
  }

  const isPrimaryPaused = Boolean(
    assignedTo && Object.keys(pausedOperators).some((k) => sameOperatorName(k, assignedTo)),
  );
  const activeStartedAt =
    status === 'Duraklatıldı' || isPrimaryPaused
      ? null
      : toDateOrNull(data.activeStartedAt) ?? startedAt;
  const breakPausedAt = status === 'Duraklatıldı' ? toDateOrNull(data.breakPausedAt) : null;
  const breakReason =
    status === 'Duraklatıldı' && typeof data.breakReason === 'string' && data.breakReason.trim()
      ? data.breakReason.trim()
      : null;
  const helpers = Array.isArray(data.helpers)
    ? data.helpers.filter((h): h is string => typeof h === 'string' && h.trim().length > 0)
    : [];
  const rawHelperJoinedAt =
    typeof data.helperJoinedAt === 'object' && data.helperJoinedAt !== null
      ? (data.helperJoinedAt as Record<string, unknown>)
      : {};
  const helperJoinedAt: Record<string, string> = {};
  for (const [k, v] of Object.entries(rawHelperJoinedAt)) {
    const dt = toDateOrNull(v);
    helperJoinedAt[k] = dt ? dt.toISOString() : typeof v === 'string' ? v : new Date().toISOString();
  }

  const interventions = normalizeInterventions(data.interventions);
  const waitingLogs = normalizeWaitingLogs(data.waitingLogs);
  const breakLogs = normalizeBreakLogs(data.breakLogs);

  const preAssignedTo =
    typeof data.preAssignedTo === 'string' && data.preAssignedTo.trim()
      ? data.preAssignedTo.trim()
      : null;

  const preAssignedTeamRaw = Array.isArray(data.preAssignedTeam)
    ? data.preAssignedTeam.filter(
        (n): n is string => typeof n === 'string' && n.trim().length > 0,
      )
    : [];
  const preAssignedTeamSeen = new Set<string>();
  const preAssignedTeam: string[] = [];
  for (const name of preAssignedTeamRaw) {
    const key = normalizeOperatorName(name);
    if (key && !preAssignedTeamSeen.has(key)) {
      preAssignedTeamSeen.add(key);
      preAssignedTeam.push(name.trim());
    }
  }
  if (preAssignedTeam.length === 0 && preAssignedTo) {
    preAssignedTeam.push(preAssignedTo);
  }

  let closeApproval: CloseApprovalRequest | null = null;
  if (
    typeof data.closeApproval === 'object' &&
    data.closeApproval !== null &&
    !Array.isArray(data.closeApproval)
  ) {
    const ca = data.closeApproval as Record<string, unknown>;
    const requiredOperators = Array.isArray(ca.requiredOperators)
      ? ca.requiredOperators.filter(
          (n): n is string => typeof n === 'string' && n.trim().length > 0,
        )
      : [];
    const requestedBy = typeof ca.requestedBy === 'string' ? ca.requestedBy.trim() : '';
    if (requestedBy && requiredOperators.length > 0) {
      const approvalsRaw =
        typeof ca.approvals === 'object' && ca.approvals !== null && !Array.isArray(ca.approvals)
          ? (ca.approvals as Record<string, unknown>)
          : {};
      const approvals: Record<string, CloseApprovalEntry> = {};
      for (const [k, v] of Object.entries(approvalsRaw)) {
        if (typeof v === 'object' && v !== null && !Array.isArray(v)) {
          const entry = v as Record<string, unknown>;
          const rawStatus = String(entry.status ?? 'pending');
          const entryStatus =
            rawStatus === 'approved' || rawStatus === 'rejected' ? rawStatus : 'pending';
          approvals[k] = {
            name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim() : k,
            status: entryStatus,
            respondedAt: typeof entry.respondedAt === 'string' ? entry.respondedAt : null,
            ...(typeof entry.note === 'string' && entry.note.trim()
              ? { note: entry.note.trim() }
              : {}),
          };
        }
      }
      closeApproval = {
        requestedBy,
        requestedAt:
          typeof ca.requestedAt === 'string' && ca.requestedAt.trim()
            ? ca.requestedAt
            : new Date().toISOString(),
        faultReason: String(ca.faultReason ?? ''),
        downtimeReason: String(ca.downtimeReason ?? ''),
        workDone: String(ca.workDone ?? ''),
        replacedParts: String(ca.replacedParts ?? ''),
        requiredOperators,
        approvals,
        closingBy: typeof ca.closingBy === 'string' && ca.closingBy.trim() ? ca.closingBy : null,
        lastRejectedBy:
          typeof ca.lastRejectedBy === 'string' && ca.lastRejectedBy.trim()
            ? ca.lastRejectedBy
            : null,
        lastRejectedNote:
          typeof ca.lastRejectedNote === 'string' && ca.lastRejectedNote.trim()
            ? ca.lastRejectedNote
            : null,
        lastRejectedAt:
          typeof ca.lastRejectedAt === 'string' && ca.lastRejectedAt.trim()
            ? ca.lastRejectedAt
            : null,
      };
    }
  }

  return {
    id,
    machine: String(data.machine ?? 'Bilinmeyen Makine'),
    costCenter: String(data.costCenter ?? ''),
    jobType: String(data.jobType ?? 'GENEL ARIZA'),
    shift: String(data.shift ?? ''),
    userName: String(data.userName ?? ''),
    description: String(data.description ?? ''),
    photoUrl: String(data.photoUrl ?? ''),
    photoUploadStatus: String(data.photoUploadStatus ?? 'none'),
    status,
    createdAt,
    startedAt,
    activeStartedAt,
    assignedTo,
    preAssignedTo: preAssignedTeam[0] ?? preAssignedTo,
    preAssignedTeam,
    assignedByAdmin:
      typeof data.assignedByAdmin === 'string' && data.assignedByAdmin.trim()
        ? data.assignedByAdmin
        : null,
    closeApproval,
    handoverNote:
      typeof data.handoverNote === 'string' && data.handoverNote.trim()
        ? data.handoverNote
        : null,
    helpers,
    helperJoinedAt,
    interventions,
    waitingLogs,
    breakLogs,
    breakPausedAt,
    breakReason,
    pausedOperators,
    operatorDurationSummary:
      typeof data.operatorDurationSummary === 'object' && data.operatorDurationSummary !== null
        ? (data.operatorDurationSummary as Record<string, number>)
        : computeOperatorSummary(interventions),
    responseMinutes: typeof data.responseMinutes === 'number' ? data.responseMinutes : null,
    totalDowntimeMinutes: Number(data.totalDowntimeMinutes ?? 0) || 0,
    resolvedData:
      typeof data.resolvedData === 'object' && data.resolvedData !== null
        ? (data.resolvedData as FaultRecord['resolvedData'])
        : null,
    machineChangeRequest: (() => {
      if (typeof data.machineChangeRequest !== 'object' || data.machineChangeRequest === null) {
        return null;
      }
      const req = data.machineChangeRequest as Record<string, unknown>;
      const requestedMachine = String(req.requestedMachine ?? '').trim();
      if (!requestedMachine) return null;
      const parsed: MachineChangeRequest = {
        currentMachine: String(req.currentMachine ?? data.machine ?? '').trim(),
        currentCostCenter: String(req.currentCostCenter ?? data.costCenter ?? '').trim(),
        requestedMachine,
        requestedCostCenter: String(req.requestedCostCenter ?? '').trim(),
        requestedBy: String(req.requestedBy ?? 'Operatör').trim(),
        requestedAt:
          typeof req.requestedAt === 'string' && req.requestedAt
            ? req.requestedAt
            : new Date().toISOString(),
      };
      if (typeof req.note === 'string' && req.note.trim()) {
        parsed.note = req.note.trim();
      }
      return parsed;
    })(),
    adminFollowUps: (() => {
      if (!Array.isArray(data.adminFollowUps)) return [];
      return data.adminFollowUps
        .map((raw): AdminFollowUpEntry | null => {
          if (!raw || typeof raw !== 'object') return null;
          const r = raw as Record<string, unknown>;
          const id = String(r.id ?? '').trim();
          const message = String(r.message ?? '').trim();
          if (!id || !message) return null;
          const targetOperators = Array.isArray(r.targetOperators)
            ? r.targetOperators.map((x) => String(x ?? '').trim()).filter(Boolean)
            : [];
          const rawReplies =
            r.replies && typeof r.replies === 'object'
              ? (r.replies as Record<string, unknown>)
              : {};
          const replies: Record<string, AdminFollowUpReply> = {};
          for (const [k, v] of Object.entries(rawReplies)) {
            if (!v || typeof v !== 'object') continue;
            const rv = v as Record<string, unknown>;
            const text = String(rv.text ?? '').trim();
            if (!text) continue;
            replies[k] = {
              operatorName: String(rv.operatorName ?? '').trim(),
              text,
              repliedAt: String(rv.repliedAt ?? ''),
            };
          }
          return {
            id,
            message,
            createdBy: String(r.createdBy ?? 'Admin').trim(),
            createdAt: String(r.createdAt ?? ''),
            targetOperators,
            replies,
            stopped: Boolean(r.stopped),
            stoppedAt: typeof r.stoppedAt === 'string' ? r.stoppedAt : null,
            stoppedBy: typeof r.stoppedBy === 'string' ? r.stoppedBy : null,
          };
        })
        .filter((item): item is AdminFollowUpEntry => item !== null);
    })(),
  };
}

function trackSnapshotReads(
  snapshot: { size: number; docChanges: () => unknown[]; metadata?: { fromCache?: boolean } },
  source: QuotaReadSource,
  isFirstRef: { current: boolean },
) {
  const fromCache = Boolean(snapshot.metadata?.fromCache);
  const count = isFirstRef.current ? snapshot.size : snapshot.docChanges().length;
  isFirstRef.current = false;
  if (count > 0) {
    recordFirestoreReads(count, source, fromCache);
  }
}

export function subscribeFaults(
  onData: (faults: FaultRecord[]) => void,
  onError?: (err: Error) => void,
) {
  const path = 'arizalar';
  const q = query(collection(db, path), where('machine', '>=', ''), limit(200));
  const isFirst = { current: true };
  return onSnapshot(
    q,
    (snapshot) => {
      trackSnapshotReads(snapshot, 'arizalar', isFirst);
      const list = snapshot.docs
        .map((d) => normalizeFaultDoc(d.id, d.data() as Record<string, unknown>))
        .filter((f) => f.status !== 'Kapandı')
        .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      onData(list);
    },
    (error) => {
      recordFirestoreErrorIfQuota(error);
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

const OPERATORS_CACHE_KEY = 'bakim_cache_operators_v1';
const OPERATORS_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min (updated immediately on admin save/sync)
const operatorSubscribers = new Set<(operators: MaintenanceOperator[]) => void>();
let cachedOperatorsInMemory: MaintenanceOperator[] | null = null;
let operatorsFetchInFlight: Promise<MaintenanceOperator[]> | null = null;

function mapOperatorDoc(id: string, data: Record<string, unknown>): MaintenanceOperator {
  return {
    id,
    name: String(data.name ?? ''),
    pinHash: String(data.pinHash ?? ''),
    discipline: (data.discipline as Discipline) ?? 'Teknisyen',
    role: (data.role as OperatorRole) ?? 'operator',
    photoUrl: typeof data.photoUrl === 'string' ? data.photoUrl : null,
    activeFaultId: typeof data.activeFaultId === 'string' ? data.activeFaultId : null,
    activeFaultMachine:
      typeof data.activeFaultMachine === 'string' ? data.activeFaultMachine : null,
    activeRole:
      data.activeRole === 'primary'
        ? ('primary' as const)
        : data.activeRole === 'helper'
          ? ('helper' as const)
          : null,
    activeJobKind:
      data.activeJobKind === 'fault'
        ? ('fault' as const)
        : data.activeJobKind === 'planned'
          ? ('planned' as const)
          : null,
    qrBypassUntil:
      typeof data.qrBypassUntil === 'string' && data.qrBypassUntil.trim()
        ? data.qrBypassUntil.trim()
        : null,
  };
}

function setOperatorsCacheAndNotify(list: MaintenanceOperator[]): MaintenanceOperator[] {
  const sorted = [...list].sort((a, b) => a.name.localeCompare(b.name, 'tr'));
  cachedOperatorsInMemory = sorted;
  writeLocalTtlCache(OPERATORS_CACHE_KEY, sorted);
  for (const cb of operatorSubscribers) {
    try {
      cb(sorted);
    } catch {
      // Ignore subscriber errors
    }
  }
  return sorted;
}

function updateOperatorsCacheAndNotify(
  updater: (prev: MaintenanceOperator[]) => MaintenanceOperator[],
): void {
  const base =
    cachedOperatorsInMemory ??
    readLocalTtlCache<MaintenanceOperator[]>(OPERATORS_CACHE_KEY, OPERATORS_CACHE_TTL_MS) ??
    [];
  setOperatorsCacheAndNotify(updater(base));
}

export function subscribeOperators(
  onData: (operators: MaintenanceOperator[]) => void,
  onError?: (err: Error) => void,
) {
  operatorSubscribers.add(onData);
  const cached =
    cachedOperatorsInMemory ??
    readLocalTtlCache<MaintenanceOperator[]>(OPERATORS_CACHE_KEY, OPERATORS_CACHE_TTL_MS);
  if (cached !== null) {
    cachedOperatorsInMemory = cached;
    onData(cached);
    return () => {
      operatorSubscribers.delete(onData);
    };
  }

  let cancelled = false;
  const path = 'bakimOplari';
  if (!operatorsFetchInFlight) {
    const q = query(collection(db, path), where('name', '>=', ''), limit(100));
    operatorsFetchInFlight = getDocs(q)
      .then((snapshot) => {
        recordFirestoreReads(Math.max(1, snapshot.size), 'bakimOplari', false);
        const list = snapshot.docs.map((d) =>
          mapOperatorDoc(d.id, d.data() as Record<string, unknown>),
        );
        return setOperatorsCacheAndNotify(list);
      })
      .catch((error) => {
        recordFirestoreErrorIfQuota(error);
        throw error;
      })
      .finally(() => {
        operatorsFetchInFlight = null;
      });
  }

  void operatorsFetchInFlight.then(
    (list) => {
      if (!cancelled) onData(list);
    },
    (error: unknown) => {
      if (cancelled) return;
      const errObj = error instanceof Error ? error : new Error(String(error));
      if (onError) {
        onError(errObj);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );

  return () => {
    cancelled = true;
    operatorSubscribers.delete(onData);
  };
}

export function subscribePlannedMaintenance(
  onData: (orders: PlannedMaintenanceOrder[]) => void,
  onError?: (err: Error) => void,
) {
  const path = 'planliBakimlar';
  const q = query(collection(db, path), where('machine', '>=', ''), limit(120));
  return onSnapshot(
    q,
    (snapshot) => {
      const list: PlannedMaintenanceOrder[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        return {
          id: d.id,
          machine: String(data.machine ?? ''),
          costCenter: String(data.costCenter ?? ''),
          title: String(data.title ?? ''),
          period: (data.period as PlannedMaintenanceOrder['period']) ?? 'Aylık',
          jobType: String(data.jobType ?? 'PLANLI BAKIM'),
          status: (data.status as PlannedMaintenanceOrder['status']) ?? 'Planlı Bakım',
          preAssignedTo: typeof data.preAssignedTo === 'string' ? data.preAssignedTo : null,
          assignedByAdmin: typeof data.assignedByAdmin === 'string' ? data.assignedByAdmin : null,
          assignedTo: typeof data.assignedTo === 'string' ? data.assignedTo : null,
          startedAt: toDateOrNull(data.startedAt),
          dueDate: String(data.dueDate ?? ''),
          nextPlannedDate: String(data.nextPlannedDate ?? ''),
          notes: String(data.notes ?? ''),
          checklist: Array.isArray(data.checklist) ? (data.checklist as ChecklistItem[]) : [],
          interventions: normalizeInterventions(data.interventions),
        };
      });
      onData(list);
    },
    (error) => {
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );
}

function normalizeTeamMessageDoc(
  id: string,
  data: Record<string, unknown>,
): TeamMessage | null {
  const text = String(data.text || data.mesaj || data.metin || '').trim();
  if (!text) return null;

  const senderName = String(
    data.senderName || data.gonderen || data.isim || data.sender || 'Sahadan Bildirim',
  ).trim();
  const senderDiscipline = String(
    data.senderDiscipline || (data.timestamp && !data.createdAt ? 'Saha Bildirimi' : ''),
  ).trim();
  const senderUid = String(data.senderUid || 'saha-bildirim');
  const createdAt =
    toDateOrNull(data.createdAt) ??
    toDateOrNull(data.timestamp) ??
    toDateOrNull(data['olusturulma tarihi']);

  return {
    id,
    senderName,
    senderDiscipline,
    senderUid,
    text,
    machine:
      typeof data.machine === 'string'
        ? data.machine
        : typeof data.makine === 'string'
          ? data.makine
          : null,
    faultId: typeof data.faultId === 'string' ? data.faultId : null,
    createdAt,
  };
}

export function subscribeMessages(
  onData: (messages: TeamMessage[]) => void,
  onError?: (err: Error) => void,
  maxCount = 60,
) {
  const path = 'mesajlar';
  const primaryLimit = Math.min(Math.max(1, maxCount), 300);
  const externalLimit = Math.min(Math.max(1, Math.min(maxCount, 10)), 100);

  const qPrimary = query(
    collection(db, path),
    where('createdAt', '>=', Timestamp.fromMillis(0)),
    orderBy('createdAt', 'desc'),
    limit(primaryLimit),
  );
  const qExternal = query(
    collection(db, path),
    where('timestamp', '>=', Timestamp.fromMillis(0)),
    orderBy('timestamp', 'desc'),
    limit(externalLimit),
  );

  const isFirstPrimary = { current: true };
  const isFirstExternal = { current: true };
  const primaryMap = new Map<string, TeamMessage>();
  const externalMap = new Map<string, TeamMessage>();
  let primarySettled = false;
  let externalSettled = false;
  let disposed = false;

  const emitMerged = () => {
    if (disposed || !primarySettled || !externalSettled) return;
    const merged = new Map<string, TeamMessage>();
    for (const [id, msg] of externalMap) {
      merged.set(id, msg);
    }
    for (const [id, msg] of primaryMap) {
      merged.set(id, msg);
    }
    const fallbackMs = Date.now();
    const list = Array.from(merged.values()).sort(
      (a, b) =>
        (a.createdAt?.getTime() ?? fallbackMs) - (b.createdAt?.getTime() ?? fallbackMs),
    );
    onData(list);
  };

  const unsubPrimary = onSnapshot(
    qPrimary,
    (snapshot) => {
      trackSnapshotReads(snapshot, 'mesajlar', isFirstPrimary);
      primaryMap.clear();
      for (const d of snapshot.docs) {
        const normalized = normalizeTeamMessageDoc(d.id, d.data() as Record<string, unknown>);
        if (normalized) primaryMap.set(d.id, normalized);
      }
      primarySettled = true;
      emitMerged();
    },
    (error) => {
      recordFirestoreErrorIfQuota(error);
      primarySettled = true;
      emitMerged();
      if (onError) {
        onError(error);
      } else {
        handleFirestoreError(error, OperationType.LIST, path);
      }
    },
  );

  const unsubExternal = onSnapshot(
    qExternal,
    (snapshot) => {
      trackSnapshotReads(snapshot, 'mesajlar', isFirstExternal);
      externalMap.clear();
      for (const d of snapshot.docs) {
        const normalized = normalizeTeamMessageDoc(d.id, d.data() as Record<string, unknown>);
        if (normalized) externalMap.set(d.id, normalized);
      }
      externalSettled = true;
      emitMerged();
    },
    (error) => {
      recordFirestoreErrorIfQuota(error);
      externalSettled = true;
      emitMerged();
      if (onError) {
        onError(error);
      }
    },
  );

  return () => {
    disposed = true;
    unsubPrimary();
    unsubExternal();
  };
}

/**
 * Builds virtual PerformanceLogRecord entries for segments still held on open faults
 * (`pendingPerformanceLog === true`, e.g., pre-break segments or historical handed-over helper work).
 * Once flushed to `performansLoglari` (`pendingPerformanceLog: false`) or once the fault closes,
 * these automatically disappear from open faults so there is zero double-counting.
 */
export function extractPendingPerformanceLogsFromFaults(
  faults: FaultRecord[],
): PerformanceLogRecord[] {
  const out: PerformanceLogRecord[] = [];
  for (const fault of faults) {
    if (fault.status === 'Kapandı') continue;
    fault.interventions.forEach((entry, idx) => {
      if (entry.pendingPerformanceLog !== true) return;
      const durationMs = getEntryDurationMs(entry);
      const mins = Math.max(0, Math.round(durationMs / 60000));
      if (mins <= 0) return;
      const effectiveDate =
        toDateOrNull(entry.endedAt) ??
        toDateOrNull(entry.startedAt) ??
        fault.breakPausedAt ??
        fault.startedAt ??
        fault.createdAt;
      out.push({
        id: `pending::${fault.id}::${idx}`,
        operator: entry.operator,
        role: entry.role,
        minutes: mins,
        machine: fault.machine,
        costCenter: fault.costCenter,
        jobType: fault.jobType,
        action: entry.action,
        shift: fault.shift,
        createdAt: effectiveDate,
      });
    });
  }
  return out.sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
}

function buildDaySplitPerformanceEntries(
  segments: InterventionEntry[],
  displayName: string,
  role: 'Ana Operatör' | 'Yardımcı',
  action: string,
  options?: { minOneMinute?: boolean; earlierDayAction?: string },
): InterventionEntry[] {
  const byDay = new Map<
    string,
    { totalMs: number; earliestStart?: string; latestEnd?: string }
  >();

  for (const seg of segments) {
    const durationMs = getEntryDurationMs(seg);
    if (durationMs <= 0) continue;
    const refDate = toDateOrNull(seg.endedAt) ?? toDateOrNull(seg.startedAt) ?? new Date();
    const dayKey = getLocalDateKey(refDate);
    const bucket = byDay.get(dayKey) ?? { totalMs: 0 };
    bucket.totalMs += durationMs;
    if (seg.startedAt && (!bucket.earliestStart || seg.startedAt < bucket.earliestStart)) {
      bucket.earliestStart = seg.startedAt;
    }
    if (seg.endedAt && (!bucket.latestEnd || seg.endedAt > bucket.latestEnd)) {
      bucket.latestEnd = seg.endedAt;
    }
    byDay.set(dayKey, bucket);
  }

  const sortedDayEntries = Array.from(byDay.entries()).sort(([a], [b]) => a.localeCompare(b));
  const out: InterventionEntry[] = [];
  sortedDayEntries.forEach(([, bucket], idx) => {
    let mins = Math.round(bucket.totalMs / 60000);
    if (mins <= 0) {
      if (options?.minOneMinute && bucket.totalMs > 0) {
        mins = 1;
      } else {
        return;
      }
    }
    const isLatestDay = idx === sortedDayEntries.length - 1;
    const entryAction =
      !isLatestDay && options?.earlierDayAction ? options.earlierDayAction : action;
    out.push({
      operator: displayName,
      role,
      action: entryAction,
      minutes: mins,
      ...(bucket.earliestStart ? { startedAt: bucket.earliestStart } : {}),
      ...(bucket.latestEnd ? { endedAt: bucket.latestEnd } : {}),
    });
  });
  return out;
}

const LOGS_CACHE_TTL_MS = 10 * 60 * 1000; // 10 min (invalidated immediately on writes)
const PERF_LOGS_LOOKBACK_MS = 48 * 60 * 60 * 1000; // 48 hours
let cachedPerfLogsEntry: { ts: number; data: PerformanceLogRecord[] } | null = null;
let perfLogsInFlight: Promise<PerformanceLogRecord[]> | null = null;
let cachedArchivedFaultsEntry: { ts: number; data: ArchivedFaultRecord[] } | null = null;
let archivedFaultsInFlight: Promise<ArchivedFaultRecord[]> | null = null;

function mapPerformanceLogDoc(id: string, data: Record<string, unknown>): PerformanceLogRecord {
  return {
    id,
    operator: String(data.operator ?? ''),
    role: String(data.role ?? 'Ana Operatör'),
    minutes: Number(data.minutes ?? 0) || 0,
    machine: String(data.machine ?? ''),
    costCenter: String(data.costCenter ?? ''),
    jobType: String(data.jobType ?? ''),
    action: String(data.action ?? ''),
    shift: String(data.shift ?? ''),
    ...(typeof data.faultId === 'string' && data.faultId.trim()
      ? { faultId: data.faultId.trim() }
      : {}),
    ...(typeof data.jobCount === 'number' && Number.isFinite(data.jobCount)
      ? { jobCount: data.jobCount }
      : {}),
    ...(typeof data.sheetSynced === 'boolean' ? { sheetSynced: data.sheetSynced } : {}),
    createdAt: toDateOrNull(data.createdAt),
  };
}

function mapArchivedFaultDoc(id: string, data: Record<string, unknown>): ArchivedFaultRecord {
  return {
    id,
    ...(typeof data.faultId === 'string' && data.faultId.trim()
      ? { faultId: data.faultId.trim() }
      : {}),
    machine: String(data.machine ?? ''),
    costCenter: String(data.costCenter ?? ''),
    closedBy: String(data.closedBy ?? ''),
    row: Array.isArray(data.row) ? data.row.map((c) => String(c ?? '')) : [],
    sheetSynced: Boolean(data.sheetSynced),
    closedAt: toDateOrNull(data.closedAt),
  };
}

export function invalidateLogsCache(): void {
  cachedPerfLogsEntry = null;
  cachedArchivedFaultsEntry = null;
}

export async function fetchPerformanceLogsCached(options?: {
  force?: boolean;
}): Promise<PerformanceLogRecord[]> {
  const force = Boolean(options?.force);
  if (
    !force &&
    cachedPerfLogsEntry &&
    Date.now() - cachedPerfLogsEntry.ts < LOGS_CACHE_TTL_MS
  ) {
    return cachedPerfLogsEntry.data;
  }
  if (!force && perfLogsInFlight) {
    return perfLogsInFlight;
  }
  const path = 'performansLoglari';
  const q = query(
    collection(db, path),
    where('createdAt', '>=', Timestamp.fromMillis(Date.now() - PERF_LOGS_LOOKBACK_MS)),
    orderBy('createdAt', 'desc'),
    limit(300),
  );
  const req = getDocs(q)
    .then((snapshot) => {
      recordFirestoreReads(Math.max(1, snapshot.size), 'loglar', false);
      const list = snapshot.docs
        .map((d) => mapPerformanceLogDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
      cachedPerfLogsEntry = { ts: Date.now(), data: list };
      return list;
    })
    .catch((error) => {
      recordFirestoreErrorIfQuota(error);
      throw error;
    })
    .finally(() => {
      if (perfLogsInFlight === req) perfLogsInFlight = null;
    });

  if (!force) perfLogsInFlight = req;
  return req;
}

export async function fetchArchivedFaultsCached(options?: {
  force?: boolean;
}): Promise<ArchivedFaultRecord[]> {
  const force = Boolean(options?.force);
  if (
    !force &&
    cachedArchivedFaultsEntry &&
    Date.now() - cachedArchivedFaultsEntry.ts < LOGS_CACHE_TTL_MS
  ) {
    return cachedArchivedFaultsEntry.data;
  }
  if (!force && archivedFaultsInFlight) {
    return archivedFaultsInFlight;
  }
  const path = 'kapananArizalar';
  const q = query(collection(db, path), where('machine', '>=', ''), limit(150));
  const req = getDocs(q)
    .then((snapshot) => {
      recordFirestoreReads(Math.max(1, snapshot.size), 'arsiv', false);
      const list = snapshot.docs
        .map((d) => mapArchivedFaultDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.closedAt?.getTime() ?? 0) - (a.closedAt?.getTime() ?? 0));
      cachedArchivedFaultsEntry = { ts: Date.now(), data: list };
      return list;
    })
    .catch((error) => {
      recordFirestoreErrorIfQuota(error);
      throw error;
    })
    .finally(() => {
      if (archivedFaultsInFlight === req) archivedFaultsInFlight = null;
    });

  if (!force) archivedFaultsInFlight = req;
  return req;
}

export function subscribePerformanceLogs(
  onData: (logs: PerformanceLogRecord[]) => void,
  onError?: (err: Error) => void,
) {
  let cancelled = false;
  void fetchPerformanceLogsCached().then(
    (list) => {
      if (!cancelled) onData(list);
    },
    (error: unknown) => {
      if (cancelled) return;
      const errObj = error instanceof Error ? error : new Error(String(error));
      if (onError) {
        onError(errObj);
      } else {
        handleFirestoreError(error, OperationType.LIST, 'performansLoglari');
      }
    },
  );
  return () => {
    cancelled = true;
  };
}

const istanbulHourFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Istanbul',
  hour: '2-digit',
  hour12: false,
});

function resolveIstanbulShiftLabel(date: Date): string {
  const rawHour = Number(istanbulHourFormatter.format(date));
  const hour = Number.isNaN(rawHour) ? 0 : rawHour % 24;
  if (hour < 8) return '1. Vardiya';
  if (hour < 16) return '2. Vardiya';
  return '3. Vardiya';
}

function resolveOperatorDiscipline(
  operatorName: string,
  allOperators?: MaintenanceOperator[],
): string {
  const pool =
    allOperators && allOperators.length > 0
      ? allOperators
      : (cachedOperatorsInMemory ?? []);
  const matched = pool.find((op) => sameOperatorName(op.name, operatorName));
  return matched?.discipline || 'Teknisyen';
}

function resolveSheetsWebhookUrl(explicitUrl?: string | null): string {
  const direct = (explicitUrl ?? '').trim();
  if (direct) return direct;
  if (lastKnownSheetsWebhookUrl) return lastKnownSheetsWebhookUrl;
  const cached = readLocalTtlCache<string>('bakim_cache_sheets_webhook_v1', CONFIG_CACHE_TTL_MS);
  return typeof cached === 'string' ? cached.trim() : '';
}

function syncOperatorLogsToSheetsInBackground(
  webhookUrl: string,
  items: OperatorLogSheetPayload[],
): void {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl || items.length === 0) return;

  void sendOperatorLogsToWebhook(cleanUrl, items)
    .then(async (res) => {
      if (!res.ok) return;
      for (const item of items) {
        if (!item.logId) continue;
        try {
          await updateDoc(doc(db, 'performansLoglari', item.logId), {
            sheetSynced: true,
          });
        } catch {
          // Keep sheetSynced: false if update fails
        }
      }
    })
    .catch(() => {
      // Background sync failure leaves sheetSynced: false without blocking UI
    });
}

function isClosurePerformanceAction(action: string, role: string): boolean {
  const normalizedRole = String(role || '').trim().toLocaleUpperCase('tr-TR');
  if (normalizedRole === 'MOLA' || normalizedRole === 'YARDIMCI') {
    return false;
  }
  const upper = String(action || '').trim().toLocaleUpperCase('tr-TR');
  if (!upper) return false;
  if (upper.includes('ÖNCEKİ GÜN') || upper.includes('ONCEKI GUN')) {
    return false;
  }
  return (
    upper.includes('ARIZAYI KAPATTI') ||
    upper.includes('KAPAT') ||
    upper.includes('TAMAMLA') ||
    upper.includes('ARIZAYI GİDERDİ') ||
    upper.includes('ARIZAYI GIDERDI')
  );
}

function resolvePerformanceJobCount(action: string, role: string): number {
  return isClosurePerformanceAction(action, role) ? 1 : 0;
}

function splitBreakDurationByDay(
  startedAt: Date | null,
  endedAt: Date,
  fallbackMinutes: number,
): { minutes: number; endedAt: Date; isHistorical: boolean }[] {
  if (
    !startedAt ||
    Number.isNaN(startedAt.getTime()) ||
    startedAt.getTime() >= endedAt.getTime()
  ) {
    return fallbackMinutes > 0
      ? [{ minutes: fallbackMinutes, endedAt, isHistorical: false }]
      : [];
  }
  const sameCalendarDay =
    startedAt.getFullYear() === endedAt.getFullYear() &&
    startedAt.getMonth() === endedAt.getMonth() &&
    startedAt.getDate() === endedAt.getDate();
  if (sameCalendarDay) {
    const mins = Math.max(0, Math.round((endedAt.getTime() - startedAt.getTime()) / 60000));
    return mins > 0 ? [{ minutes: mins, endedAt, isHistorical: false }] : [];
  }
  const slices: { minutes: number; endedAt: Date; isHistorical: boolean }[] = [];
  let cursor = new Date(startedAt.getTime());
  const endMs = endedAt.getTime();
  let guard = 0;
  while (cursor.getTime() < endMs && guard < 14) {
    guard += 1;
    const nextMidnight = new Date(
      cursor.getFullYear(),
      cursor.getMonth(),
      cursor.getDate() + 1,
      0,
      0,
      0,
      0,
    );
    const crossesMidnight = nextMidnight.getTime() < endMs;
    const sliceEndMs = crossesMidnight ? nextMidnight.getTime() : endMs;
    const mins = Math.max(0, Math.round((sliceEndMs - cursor.getTime()) / 60000));
    if (mins > 0) {
      const sliceTimestamp = crossesMidnight
        ? new Date(nextMidnight.getTime() - 1000) // 23:59:59 of the day the break portion occurred
        : endedAt;
      slices.push({
        minutes: mins,
        endedAt: sliceTimestamp,
        isHistorical: crossesMidnight,
      });
    }
    cursor = nextMidnight;
  }
  return slices;
}

async function recordPerformanceEntries(
  entries: InterventionEntry[],
  meta: {
    machine: string;
    costCenter: string;
    jobType: string;
    shift: string;
    faultId?: string | null;
    jobCount?: number;
  },
  logSettings: LogDurationSettings = DEFAULT_LOG_DURATION_SETTINGS,
  options?: {
    sheetsWebhookUrl?: string | null;
    allOperators?: MaintenanceOperator[];
  },
) {
  const path = 'performansLoglari';
  const nowDate = new Date();
  const nowMs = nowDate.getTime();
  const createdForSheet: OperatorLogSheetPayload[] = [];

  for (const e of entries) {
    const roundedMins = Math.max(0, Math.round(e.minutes));
    const minRequired =
      e.role === 'Yardımcı'
        ? logSettings.helperMinLogMinutes
        : logSettings.primaryMinLogMinutes;
    if (minRequired > 0 && roundedMins < minRequired) {
      continue;
    }
    // When primaryMinLogMinutes === 0 (or minRequired <= 0), ensure genuine sub-30s active movements still log at least 1 min
    const effectiveMins = minRequired <= 0 && roundedMins <= 0 ? 1 : roundedMins;
    const effectiveJobCount =
      typeof meta.jobCount === 'number' && Number.isFinite(meta.jobCount)
        ? meta.jobCount
        : resolvePerformanceJobCount(e.action, e.role);
    const endedDate = toDateOrNull(e.endedAt);
    const useHistoricalTimestamp =
      Boolean(endedDate) &&
      endedDate!.getTime() <= nowMs &&
      nowMs - endedDate!.getTime() > 60_000;
    const effectiveDate = useHistoricalTimestamp && endedDate ? endedDate : nowDate;
    const createdAtValue =
      useHistoricalTimestamp && endedDate
        ? Timestamp.fromDate(endedDate)
        : serverTimestamp();
    try {
      const docRef = await addDoc(collection(db, path), {
        operator: e.operator,
        role: e.role,
        minutes: effectiveMins,
        machine: meta.machine,
        costCenter: meta.costCenter,
        jobType: meta.jobType,
        action: e.action,
        shift: meta.shift,
        ...(meta.faultId ? { faultId: meta.faultId } : {}),
        jobCount: effectiveJobCount,
        sheetSynced: false,
        createdAt: createdAtValue,
      });

      if (String(e.role) !== 'Mola') {
        createdForSheet.push({
          date: formatTrDate(effectiveDate),
          time: formatTrTime(effectiveDate),
          shift: resolveIstanbulShiftLabel(effectiveDate),
          operator: e.operator,
          role: e.role,
          discipline: resolveOperatorDiscipline(e.operator, options?.allOperators),
          machine: meta.machine || '-',
          jobType: meta.jobType || '-',
          action: e.action || '-',
          minutes: Number(effectiveMins) || 0,
          jobCount: effectiveJobCount,
          faultId: meta.faultId || '-',
          logId: docRef.id,
        });
      }
    } catch (error) {
      handleFirestoreError(error, OperationType.CREATE, path);
    }
  }

  const webhookUrl = resolveSheetsWebhookUrl(options?.sheetsWebhookUrl);
  if (webhookUrl && createdForSheet.length > 0) {
    syncOperatorLogsToSheetsInBackground(webhookUrl, createdForSheet);
  }
}

function isFirestoreNotFoundError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const code = 'code' in error ? String((error as { code?: unknown }).code ?? '') : '';
  const msg = error instanceof Error ? error.message : String(error);
  return (
    code === 'not-found' ||
    msg.toLowerCase().includes('no document to update') ||
    msg.toLowerCase().includes('not_found')
  );
}

async function setOperatorLock(
  opId: string,
  lock: {
    activeFaultId: string | null;
    activeFaultMachine: string | null;
    activeRole: 'primary' | 'helper' | null;
    activeJobKind: 'fault' | 'planned' | null;
  },
  operatorFallback?: MaintenanceOperator | null,
) {
  if (!opId) return;
  const path = `bakimOplari/${opId}`;
  try {
    await updateDoc(doc(db, 'bakimOplari', opId), {
      ...lock,
      updatedAt: serverTimestamp(),
    });
    updateOperatorsCacheAndNotify((prev) =>
      prev.map((op) => (op.id === opId ? { ...op, ...lock } : op)),
    );
  } catch (error) {
    if (isFirestoreNotFoundError(error)) {
      // When unlocking a stale/non-existent operator doc, never trap the operator.
      if (lock.activeFaultId === null) {
        updateOperatorsCacheAndNotify((prev) =>
          prev.map((op) => (op.id === opId ? { ...op, ...lock } : op)),
        );
        return;
      }
      // When locking an operator whose doc hasn't been synced yet, create it cleanly with required schema fields.
      if (operatorFallback && operatorFallback.name && operatorFallback.pinHash) {
        try {
          await setDoc(
            doc(db, 'bakimOplari', opId),
            {
              name: operatorFallback.name,
              pinHash: operatorFallback.pinHash,
              discipline: operatorFallback.discipline,
              role: operatorFallback.role,
              photoUrl: operatorFallback.photoUrl ?? null,
              qrBypassUntil: operatorFallback.qrBypassUntil ?? null,
              ...lock,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true },
          );
          const createdOp: MaintenanceOperator = {
            ...operatorFallback,
            id: opId,
            ...lock,
          };
          updateOperatorsCacheAndNotify((prev) => [
            ...prev.filter((op) => op.id !== opId),
            createdOp,
          ]);
          return;
        } catch (createErr) {
          handleFirestoreError(createErr, OperationType.WRITE, path);
        }
      }
      return;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

async function releaseOperatorLocksByName(
  operator: MaintenanceOperator,
  allOperators?: MaintenanceOperator[],
) {
  const targetIds = new Set<string>();
  if (operator.id) targetIds.add(operator.id);
  if (allOperators) {
    for (const op of allOperators) {
      if (op.id === operator.id || sameOperatorName(op.name, operator.name)) {
        targetIds.add(op.id);
      }
    }
  }
  const clearLock = {
    activeFaultId: null,
    activeFaultMachine: null,
    activeRole: null,
    activeJobKind: null,
  };
  for (const id of targetIds) {
    await setOperatorLock(id, clearLock);
  }
}

async function fetchLiveFaultOrFallback(fault: FaultRecord): Promise<FaultRecord | null> {
  try {
    const snap = await getDoc(doc(db, 'arizalar', fault.id));
    recordFirestoreReads(1, 'arizalar', false);
    if (!snap.exists()) return null;
    return normalizeFaultDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (err) {
    recordFirestoreErrorIfQuota(err);
    return fault;
  }
}

export function findOperatorActiveFault(
  faults: FaultRecord[],
  operator: MaintenanceOperator | null | undefined,
  excludeFaultId?: string,
): FaultRecord | null {
  if (!operator) return null;

  const isLockedStatus = (status: string) =>
    status === 'Müdahalede' || status === 'Duraklatıldı';

  const byAssignment = faults.find(
    (f) =>
      f.id !== excludeFaultId &&
      isLockedStatus(f.status) &&
      (sameOperatorName(f.assignedTo, operator.name) ||
        f.helpers.some((h) => sameOperatorName(h, operator.name))),
  );
  if (byAssignment) return byAssignment;

  return null;
}

export interface StartOrJoinFaultResult {
  outcome: 'started' | 'resumed' | 'joined-helper';
  fault: FaultRecord;
}

const OFFLINE_ACTION_ERROR =
  'İnternet bağlantısı kesik — bağlantı geldiğinde tekrar deneyin.';

function isDeviceOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

function isOfflineOrNetworkError(error: unknown): boolean {
  if (isDeviceOffline()) return true;
  if (!error || typeof error !== 'object') return false;
  const code =
    'code' in error ? String((error as { code?: unknown }).code ?? '').toLowerCase() : '';
  const msg = (error instanceof Error ? error.message : String(error)).toLowerCase();
  return (
    code === 'unavailable' ||
    code === 'deadline-exceeded' ||
    msg.includes('client is offline') ||
    msg.includes('could not reach cloud firestore') ||
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network error') ||
    msg.includes('unavailable') ||
    (msg.includes('transaction') && msg.includes('offline'))
  );
}

export async function startOrJoinFaultWithQr(
  fault: FaultRecord,
  operator: MaintenanceOperator,
  liveFaults?: FaultRecord[],
): Promise<StartOrJoinFaultResult> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  // 1. Immediate client-state check against live faults (applies equally to operators AND admins)
  if (liveFaults) {
    const otherActive = findOperatorActiveFault(liveFaults, operator, fault.id);
    if (otherActive) {
      if (isOperatorBreakPausedOnFault(otherActive, operator.name)) {
        throw new Error(
          `Tek Aktif İş Kilidi: "${otherActive.machine}" arızanız molada duraklatılmış durumda. Duraklatma süresince başka işe bakamazsınız; önce duraklatılan arızaya QR okutup devam edin.`,
        );
      }
      throw new Error(
        `Tek Aktif İş Kilidi: Şu an "${otherActive.machine}" arızasında aktif müdahaledesiniz. Yeni bir arızaya geçmeden önce mevcut işi kapatın veya duraklatın.`,
      );
    }
  } else if (!operator.id && operator.activeFaultId && operator.activeFaultId !== fault.id) {
    throw new Error(
      `Tek Aktif İş Kilidi: Şu an "${operator.activeFaultMachine ?? 'başka bir iş'}" üzerinde aktif göreviniz var. Yeni iş başlatmadan önce mevcut işi kapatın veya duraklatın.`,
    );
  }

  // 2. Authoritative single-doc lock check on bakimOplari/{operator.id} with automatic stale-lock cleanup
  if (operator.id) {
    try {
      const opSnap = await getDoc(doc(db, 'bakimOplari', operator.id));
      recordFirestoreReads(1, 'bakimOplari', false);
      if (opSnap.exists()) {
        const opData = opSnap.data() as Record<string, unknown>;
        const activeFaultId =
          typeof opData.activeFaultId === 'string' && opData.activeFaultId.trim()
            ? opData.activeFaultId.trim()
            : null;
        const activeJobKind =
          opData.activeJobKind === 'planned' ? 'planned' : 'fault';
        if (activeFaultId && activeFaultId !== fault.id) {
          const fallbackMachine =
            typeof opData.activeFaultMachine === 'string' && opData.activeFaultMachine.trim()
              ? opData.activeFaultMachine.trim()
              : 'başka bir makine';
          const clearStaleLock = async () => {
            await setOperatorLock(operator.id, {
              activeFaultId: null,
              activeFaultMachine: null,
              activeRole: null,
              activeJobKind: null,
            });
          };

          if (activeJobKind === 'planned') {
            const plannedSnap = await getDoc(doc(db, 'planliBakimlar', activeFaultId));
            recordFirestoreReads(1, 'diger', false);
            if (!plannedSnap.exists()) {
              await clearStaleLock();
            } else {
              const pData = plannedSnap.data() as Record<string, unknown>;
              const pStatus = String(pData.status ?? '').trim();
              const pAssigned = typeof pData.assignedTo === 'string' ? pData.assignedTo : null;
              if (pStatus !== 'Müdahalede' || !sameOperatorName(pAssigned, operator.name)) {
                await clearStaleLock();
              } else {
                const pMachine =
                  typeof pData.machine === 'string' && pData.machine.trim()
                    ? pData.machine.trim()
                    : fallbackMachine;
                throw new Error(
                  `Tek Aktif İş Kilidi: Şu an "${pMachine}" planlı bakımında aktif müdahaledesiniz. Yeni bir arızaya geçmeden önce mevcut işi tamamlayın veya duraklatın.`,
                );
              }
            }
          } else {
            const matchedLiveFault = liveFaults?.find((f) => f.id === activeFaultId);
            if (matchedLiveFault) {
              const isStillActive =
                matchedLiveFault.status === 'Müdahalede' ||
                matchedLiveFault.status === 'Duraklatıldı';
              const isStillOnFault =
                sameOperatorName(matchedLiveFault.assignedTo, operator.name) ||
                matchedLiveFault.helpers.some((h) => sameOperatorName(h, operator.name));
              if (!isStillActive || !isStillOnFault) {
                await clearStaleLock();
              } else if (isOperatorBreakPausedOnFault(matchedLiveFault, operator.name)) {
                throw new Error(
                  `Tek Aktif İş Kilidi: "${matchedLiveFault.machine}" arızanız molada duraklatılmış durumda. Duraklatma süresince başka bir arızaya bakamazsınız.`,
                );
              } else {
                throw new Error(
                  `Tek Aktif İş Kilidi: Şu an "${matchedLiveFault.machine}" arızasında aktif müdahaledesiniz. Aynı anda 2 arızaya müdahale edilemez; önce mevcut işi kapatın veya duraklatın.`,
                );
              }
            } else {
              // activeFaultId is not in liveFaults -> inspect ONLY that single document (1 read) to verify or auto-clear stale lock
              const lockedFaultSnap = await getDoc(doc(db, 'arizalar', activeFaultId));
              recordFirestoreReads(1, 'arizalar', false);
              if (!lockedFaultSnap.exists()) {
                await clearStaleLock();
              } else {
                const lockedFault = normalizeFaultDoc(
                  lockedFaultSnap.id,
                  lockedFaultSnap.data() as Record<string, unknown>,
                );
                const isStillActive =
                  lockedFault.status === 'Müdahalede' || lockedFault.status === 'Duraklatıldı';
                const isStillOnFault =
                  sameOperatorName(lockedFault.assignedTo, operator.name) ||
                  lockedFault.helpers.some((h) => sameOperatorName(h, operator.name));
                if (lockedFault.status === 'Kapandı' || !isStillActive || !isStillOnFault) {
                  await clearStaleLock();
                } else if (isOperatorBreakPausedOnFault(lockedFault, operator.name)) {
                  throw new Error(
                    `Tek Aktif İş Kilidi: "${lockedFault.machine || fallbackMachine}" arızanız molada duraklatılmış durumda. Duraklatma süresince başka bir arızaya bakamazsınız.`,
                  );
                } else {
                  throw new Error(
                    `Tek Aktif İş Kilidi: Şu an "${lockedFault.machine || fallbackMachine}" arızasında aktif müdahaledesiniz. Aynı anda 2 arızaya müdahale edilemez; önce mevcut işi kapatın veya duraklatın.`,
                  );
                }
              }
            }
          }
        }
      }
    } catch (err) {
      if (err instanceof Error && err.message.startsWith('Tek Aktif İş Kilidi:')) {
        throw err;
      }
      recordFirestoreErrorIfQuota(err);
      // If offline/network read fails, fall back to the local checks above
    }
  }

  const now = new Date();
  const nowIso = now.toISOString();
  const path = `arizalar/${fault.id}`;
  const faultRef = doc(db, 'arizalar', fault.id);

  let txResult: {
    outcome: 'started' | 'resumed' | 'joined-helper';
    role: 'primary' | 'helper';
    updatedFault: FaultRecord;
  };

  try {
    txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(faultRef);
      if (!snap.exists()) {
        throw new Error('Bu arıza az önce kapatıldı veya silindi.');
      }

      const liveFault = normalizeFaultDoc(snap.id, snap.data() as Record<string, unknown>);

      if (liveFault.status === 'Kapandı') {
        throw new Error('Bu arıza zaten kapatılmış.');
      }

      if (isOperatorBreakPausedOnFault(liveFault, operator.name)) {
        const opBreak = getOperatorBreakInfo(liveFault, operator.name);
        throw new Error(
          `Bu arızada şu an "${opBreak?.reason || liveFault.breakReason || 'Mola'}" nedeniyle moladasınız. Devam etmek için "Moladan Dön / Devam Et" ile QR okutun.`,
        );
      }

      if (liveFault.status === 'Duraklatıldı') {
        throw new Error(
          `Bu arıza şu an "${liveFault.breakReason || 'Mola'}" nedeniyle duraklatıldı (${formatShortOperatorName(liveFault.assignedTo) || 'Ana Bakımcı'}). Moladaki bakımcı QR okutup devam ettirene kadar işlem yapılamaz.`,
        );
      }

      // Case 0: Already the active Primary operator on this exact fault -> preserve timer & re-sync lock
      if (
        liveFault.status === 'Müdahalede' &&
        liveFault.assignedTo &&
        sameOperatorName(liveFault.assignedTo, operator.name)
      ) {
        if (!liveFault.activeStartedAt) {
          tx.update(faultRef, {
            activeStartedAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
        return {
          outcome: 'resumed' as const,
          role: 'primary' as const,
          updatedFault: {
            ...liveFault,
            activeStartedAt: liveFault.activeStartedAt ?? now,
          },
        };
      }

      // Case 1: Fault already has a different active primary operator -> atomically join as Helper!
      if (
        liveFault.status === 'Müdahalede' &&
        liveFault.assignedTo &&
        !sameOperatorName(liveFault.assignedTo, operator.name)
      ) {
        const alreadyHelper = liveFault.helpers.some((h) => sameOperatorName(h, operator.name));
        const existingJoinedAt = resolveHelperJoinedAt(liveFault.helperJoinedAt, operator.name);

        if (alreadyHelper && existingJoinedAt) {
          return {
            outcome: 'joined-helper' as const,
            role: 'helper' as const,
            updatedFault: liveFault,
          };
        }

        const dedupedHelpers = liveFault.helpers.filter((h) => !sameOperatorName(h, operator.name));
        const nextHelpers = [...dedupedHelpers, operator.name];
        const nextHelperJoinedAt: Record<string, string> = {};
        for (const [k, v] of Object.entries(liveFault.helperJoinedAt)) {
          if (!sameOperatorName(k, operator.name)) {
            nextHelperJoinedAt[k] = v;
          }
        }
        nextHelperJoinedAt[operator.name] = existingJoinedAt ? existingJoinedAt.toISOString() : nowIso;

        tx.update(faultRef, {
          helpers: nextHelpers,
          helperJoinedAt: nextHelperJoinedAt,
          updatedAt: serverTimestamp(),
        });

        return {
          outcome: 'joined-helper' as const,
          role: 'helper' as const,
          updatedFault: {
            ...liveFault,
            helpers: nextHelpers,
            helperJoinedAt: nextHelperJoinedAt,
          },
        };
      }

      // Case 2: Claim as Primary Operator (first start or resume from waiting/handover/pause)
      const isResuming = liveFault.interventions.length > 0 || liveFault.startedAt !== null;
      const closedWaitingLogs = liveFault.waitingLogs.map((w) => {
        if (!w.arrivedAt) {
          const startDate = toDateOrNull(w.startedAt);
          return {
            ...w,
            arrivedAt: nowIso,
            minutes: diffMinutes(startDate, now),
          };
        }
        return w;
      });

      const responseMinutes =
        liveFault.responseMinutes !== null
          ? liveFault.responseMinutes
          : liveFault.createdAt
            ? diffMinutes(liveFault.createdAt, now)
            : 0;

      // Ensure the new primary is never simultaneously listed in helpers
      const cleanedHelpers = liveFault.helpers.filter((h) => !sameOperatorName(h, operator.name));
      const cleanedHelperJoinedAt: Record<string, string> = {};
      for (const [k, v] of Object.entries(liveFault.helperJoinedAt)) {
        if (!sameOperatorName(k, operator.name)) {
          cleanedHelperJoinedAt[k] = v;
        }
      }

      tx.update(faultRef, {
        status: 'Müdahalede',
        assignedTo: operator.name,
        helpers: cleanedHelpers,
        helperJoinedAt: cleanedHelperJoinedAt,
        startedAt: liveFault.startedAt ?? serverTimestamp(),
        activeStartedAt: serverTimestamp(),
        breakPausedAt: null,
        breakReason: null,
        pausedOperators: {},
        closeApproval: null,
        waitingLogs: closedWaitingLogs,
        responseMinutes,
        updatedAt: serverTimestamp(),
      });

      return {
        outcome: (isResuming ? 'resumed' : 'started') as 'started' | 'resumed',
        role: 'primary' as const,
        updatedFault: {
          ...liveFault,
          status: 'Müdahalede',
          assignedTo: operator.name,
          helpers: cleanedHelpers,
          helperJoinedAt: cleanedHelperJoinedAt,
          startedAt: liveFault.startedAt ?? now,
          activeStartedAt: now,
          breakPausedAt: null,
          breakReason: null,
          pausedOperators: {},
          closeApproval: null,
          waitingLogs: closedWaitingLogs,
          responseMinutes,
        },
      };
    });
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    if (
      error instanceof Error &&
      (error.message.includes('arız') ||
        error.message.includes('duraklatıldı') ||
        error.message.includes('kapatılmış') ||
        error.message.includes('silindi'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }

  await setOperatorLock(
    operator.id,
    {
      activeFaultId: txResult.updatedFault.id,
      activeFaultMachine: txResult.updatedFault.machine,
      activeRole: txResult.role,
      activeJobKind: 'fault',
    },
    operator,
  );

  return {
    outcome: txResult.outcome,
    fault: txResult.updatedFault,
  };
}

export async function leaveFaultAsHelper(
  fault: FaultRecord,
  operator: MaintenanceOperator,
  logSettings: LogDurationSettings = DEFAULT_LOG_DURATION_SETTINGS,
  allOperators?: MaintenanceOperator[],
  sheetsWebhookUrl?: string | null,
  helperNote?: string,
): Promise<{
  mins: number;
  logged: boolean;
  alreadyClosed?: boolean;
  exitedDuringBreak?: boolean;
  updatedFault?: FaultRecord;
}> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const cleanHelperNote = (helperNote ?? '').trim().replace(/\s+/g, ' ').slice(0, 120);
  const helperActionText = cleanHelperNote
    ? `YARDIMCI OLDU: ${cleanHelperNote}`.slice(0, 155)
    : 'YARDIMCI OLDU';
  const path = `arizalar/${fault.id}`;
  const faultRef = doc(db, 'arizalar', fault.id);

  let txResult: {
    mins: number;
    logged: boolean;
    alreadyClosed: boolean;
    exitedDuringBreak?: boolean;
    updatedFault?: FaultRecord;
    perfEntriesToRecord: InterventionEntry[];
    perfMeta?: { machine: string; costCenter: string; jobType: string; shift: string; faultId?: string };
    helperBreakLogsToRecord?: { reason: string; minutes: number }[];
  };

  try {
    txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(faultRef);
      if (!snap.exists()) {
        // Primary already closed or admin deleted the fault: still unlock helper cleanly!
        return { mins: 0, logged: false, alreadyClosed: true, perfEntriesToRecord: [] };
      }

      const liveFault = normalizeFaultDoc(snap.id, snap.data() as Record<string, unknown>);

      if (liveFault.status === 'Kapandı') {
        return {
          mins: 0,
          logged: false,
          alreadyClosed: true,
          updatedFault: liveFault,
          perfEntriesToRecord: [],
        };
      }

      if (sameOperatorName(liveFault.assignedTo, operator.name)) {
        throw new Error(
          'Bu arızada ana bakımcı sizsiniz; yardımcılıktan çıkış yapılamaz.',
        );
      }

      const isCurrentlyHelper = liveFault.helpers.some((h) => sameOperatorName(h, operator.name));
      if (!isCurrentlyHelper) {
        // Already removed (e.g. primary paused/handed over or double tap): unlock cleanly without bogus log
        return {
          mins: 0,
          logged: false,
          alreadyClosed: true,
          updatedFault: liveFault,
          perfEntriesToRecord: [],
        };
      }

      const nextHelpers = liveFault.helpers.filter((h) => !sameOperatorName(h, operator.name));
      const nextHelperJoinedAt: Record<string, string> = {};
      for (const [k, v] of Object.entries(liveFault.helperJoinedAt)) {
        if (!sameOperatorName(k, operator.name)) {
          nextHelperJoinedAt[k] = v;
        }
      }

      const pendingForHelper = liveFault.interventions.filter(
        (seg) =>
          seg.role === 'Yardımcı' &&
          seg.pendingPerformanceLog === true &&
          sameOperatorName(seg.operator, operator.name),
      );
      const pendingHelperMs = pendingForHelper.reduce(
        (acc, seg) => acc + getEntryDurationMs(seg),
        0,
      );

      const nextPausedOperators: Record<string, { reason: BreakPauseReason; startedAt: string }> = {};
      for (const [k, v] of Object.entries(liveFault.pausedOperators ?? {})) {
        if (!sameOperatorName(k, operator.name)) {
          nextPausedOperators[k] = v;
        }
      }
      const remainingParticipants = [liveFault.assignedTo, ...nextHelpers].filter(
        (n): n is string => Boolean(n && n.trim()),
      );
      const remainingAllPaused =
        remainingParticipants.length > 0 &&
        remainingParticipants.every((p) =>
          Object.keys(nextPausedOperators).some((k) => sameOperatorName(k, p)),
        );
      const firstRemainingPaused = Object.values(nextPausedOperators)[0] ?? null;

      const helperBreakInfo = getOperatorBreakInfo(liveFault, operator.name);

      // If THIS helper is personally on break (individual pausedOperators or legacy fault-wide Duraklatıldı):
      // pre-break work was already saved when their break started. Remove this helper cleanly,
      // close ONLY their own break (or mark helperExitedAt on legacy break), and flush pre-break work + personal break log.
      if (helperBreakInfo) {
        const totalBreakExitMins = Math.round(pendingHelperMs / 60000);
        const meetsThreshold =
          totalBreakExitMins > 0 &&
          (logSettings.helperMinLogMinutes <= 0 ||
            pendingHelperMs >= logSettings.helperMinLogMinutes * 60000);

        const lastHelperPendingIdx = liveFault.interventions.reduce(
          (lastIdx, seg, idx) =>
            seg.role === 'Yardımcı' &&
            seg.pendingPerformanceLog === true &&
            sameOperatorName(seg.operator, operator.name)
              ? idx
              : lastIdx,
          -1,
        );
        const shouldAttachNoteToPending = Boolean(cleanHelperNote && lastHelperPendingIdx >= 0);

        const settledInterventions =
          meetsThreshold || shouldAttachNoteToPending
            ? liveFault.interventions.map((seg, idx) => {
                const isHelperPending =
                  seg.role === 'Yardımcı' &&
                  seg.pendingPerformanceLog === true &&
                  sameOperatorName(seg.operator, operator.name);
                if (!isHelperPending) return seg;
                return {
                  ...seg,
                  ...(meetsThreshold ? { pendingPerformanceLog: false } : {}),
                  ...(idx === lastHelperPendingIdx && cleanHelperNote
                    ? { action: helperActionText, note: cleanHelperNote }
                    : {}),
                };
              })
            : liveFault.interventions;

        const perfEntriesToRecord = meetsThreshold
          ? buildDaySplitPerformanceEntries(
              pendingForHelper,
              operator.name,
              'Yardımcı',
              helperActionText,
            )
          : [];

        const helperBreakLogsToRecord: { reason: string; minutes: number }[] = [];
        let breakLogsChanged = false;
        const nextBreakLogs = liveFault.breakLogs.map((b) => {
          if (b.resumedAt) return b;
          // Per-operator break belonging strictly to this helper -> close it
          if (b.operator && sameOperatorName(b.operator, operator.name)) {
            breakLogsChanged = true;
            const breakStart = toDateOrNull(b.startedAt);
            const breakMins = diffMinutes(breakStart, now);
            if (breakMins > 0) {
              helperBreakLogsToRecord.push({
                reason: b.reason,
                minutes: breakMins,
              });
            }
            return {
              ...b,
              resumedAt: nowIso,
              minutes: breakMins,
            };
          }
          // Legacy shared open break (no b.operator) -> mark helperExitedAt without disturbing primary
          if (!b.operator) {
            breakLogsChanged = true;
            const breakStart = toDateOrNull(b.startedAt);
            const breakMins = diffMinutes(breakStart, now);
            if (breakMins > 0) {
              helperBreakLogsToRecord.push({
                reason: b.reason,
                minutes: breakMins,
              });
            }
            return {
              ...b,
              helperExitedAt: {
                ...(b.helperExitedAt || {}),
                [operator.name]: nowIso,
              },
            };
          }
          return b;
        });

        if (helperBreakLogsToRecord.length === 0) {
          const fallbackMins = diffMinutes(toDateOrNull(helperBreakInfo.startedAt), now);
          if (fallbackMins > 0) {
            helperBreakLogsToRecord.push({
              reason: helperBreakInfo.reason,
              minutes: fallbackMins,
            });
          }
        }

        const nextStatus =
          remainingAllPaused ||
          (liveFault.status === 'Duraklatıldı' && Object.keys(liveFault.pausedOperators ?? {}).length === 0)
            ? 'Duraklatıldı'
            : 'Müdahalede';

        tx.update(faultRef, {
          helpers: nextHelpers,
          helperJoinedAt: nextHelperJoinedAt,
          pausedOperators: nextPausedOperators,
          ...(nextStatus === 'Duraklatıldı' && firstRemainingPaused
            ? {
                status: 'Duraklatıldı',
                breakPausedAt: liveFault.breakPausedAt?.toISOString() ?? firstRemainingPaused.startedAt,
                breakReason: liveFault.breakReason ?? firstRemainingPaused.reason,
              }
            : {}),
          ...(breakLogsChanged ? { breakLogs: nextBreakLogs } : {}),
          ...(meetsThreshold || shouldAttachNoteToPending
            ? { interventions: settledInterventions }
            : {}),
          updatedAt: serverTimestamp(),
        });

        return {
          mins: totalBreakExitMins,
          logged: meetsThreshold,
          alreadyClosed: false,
          exitedDuringBreak: true,
          perfEntriesToRecord,
          helperBreakLogsToRecord,
          perfMeta: {
            machine: liveFault.machine,
            costCenter: liveFault.costCenter,
            jobType: liveFault.jobType,
            shift: liveFault.shift,
            faultId: liveFault.id,
          },
          updatedFault: {
            ...liveFault,
            status: nextStatus,
            helpers: nextHelpers,
            helperJoinedAt: nextHelperJoinedAt,
            pausedOperators: nextPausedOperators,
            breakLogs: breakLogsChanged ? nextBreakLogs : liveFault.breakLogs,
            interventions: settledInterventions,
          },
        };
      }

      const joinedAt =
        resolveHelperJoinedAt(liveFault.helperJoinedAt, operator.name) ??
        liveFault.activeStartedAt ??
        liveFault.startedAt ??
        now;
      const elapsedMs = Math.max(0, now.getTime() - joinedAt.getTime());
      const mins = Math.round(elapsedMs / 60000);
      const totalHelperMs = pendingHelperMs + elapsedMs;
      const totalHelperMins = Math.round(totalHelperMs / 60000);
      const shouldFlushNow =
        totalHelperMins > 0 &&
        (logSettings.helperMinLogMinutes <= 0 ||
          totalHelperMs >= logSettings.helperMinLogMinutes * 60000);
      const shouldStoreSegment = elapsedMs > 0;

      const entry: InterventionEntry = {
        operator: operator.name,
        role: 'Yardımcı',
        action: helperActionText,
        ...(cleanHelperNote ? { note: cleanHelperNote } : {}),
        minutes: mins,
        startedAt: joinedAt.toISOString(),
        endedAt: nowIso,
        pendingPerformanceLog: !shouldFlushNow,
      };

      const settledInterventions = shouldFlushNow
        ? liveFault.interventions.map((seg) =>
            seg.role === 'Yardımcı' &&
            seg.pendingPerformanceLog === true &&
            sameOperatorName(seg.operator, operator.name)
              ? { ...seg, pendingPerformanceLog: false }
              : seg,
          )
        : liveFault.interventions;

      const nextInterventions = shouldStoreSegment
        ? [...settledInterventions, entry]
        : [...settledInterventions];
      const nextSummary = computeOperatorSummary(nextInterventions);

      const perfEntriesToRecord = shouldFlushNow
        ? buildDaySplitPerformanceEntries(
            [...pendingForHelper, ...(shouldStoreSegment ? [entry] : [])],
            operator.name,
            'Yardımcı',
            helperActionText,
          )
        : [];

      const nextStatusAfterActiveExit = remainingAllPaused ? 'Duraklatıldı' : liveFault.status;

      tx.update(faultRef, {
        helpers: nextHelpers,
        helperJoinedAt: nextHelperJoinedAt,
        pausedOperators: nextPausedOperators,
        ...(remainingAllPaused && firstRemainingPaused
          ? {
              status: 'Duraklatıldı',
              breakPausedAt: firstRemainingPaused.startedAt,
              breakReason: firstRemainingPaused.reason,
            }
          : {}),
        interventions: nextInterventions,
        operatorDurationSummary: nextSummary,
        updatedAt: serverTimestamp(),
      });

      return {
        mins: totalHelperMins || mins,
        logged: shouldFlushNow || shouldStoreSegment,
        alreadyClosed: false,
        exitedDuringBreak: false,
        perfEntriesToRecord,
        perfMeta: {
          machine: liveFault.machine,
          costCenter: liveFault.costCenter,
          jobType: liveFault.jobType,
          shift: liveFault.shift,
          faultId: liveFault.id,
        },
        updatedFault: {
          ...liveFault,
          status: nextStatusAfterActiveExit,
          helpers: nextHelpers,
          helperJoinedAt: nextHelperJoinedAt,
          pausedOperators: nextPausedOperators,
          interventions: nextInterventions,
          operatorDurationSummary: nextSummary,
        },
      };
    });
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    if (error instanceof Error && error.message.includes('ana bakımcı')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }

  // Record qualifying helper duration immediately to performansLoglari so daily shift reports stay live
  if (txResult.perfEntriesToRecord.length > 0 && txResult.perfMeta) {
    await recordPerformanceEntries(
      txResult.perfEntriesToRecord,
      txResult.perfMeta,
      {
        ...logSettings,
        helperMinLogMinutes: 0,
      },
      {
        sheetsWebhookUrl,
        allOperators,
      },
    );
  }

  // When a helper leaves during a break, record ONLY their own elapsed break duration to performansLoglari
  if (
    txResult.exitedDuringBreak &&
    txResult.helperBreakLogsToRecord &&
    txResult.helperBreakLogsToRecord.length > 0 &&
    txResult.perfMeta
  ) {
    for (const hb of txResult.helperBreakLogsToRecord) {
      if (hb.minutes <= 0) continue;
      const actionLabel = hb.reason.toLocaleUpperCase('tr-TR').includes('YEMEK')
        ? 'YEMEK MOLASI'
        : 'ÇAY MOLASI';
      try {
        await addDoc(collection(db, 'performansLoglari'), {
          operator: operator.name,
          role: 'Mola',
          minutes: hb.minutes,
          machine: txResult.perfMeta.machine,
          costCenter: txResult.perfMeta.costCenter,
          jobType: txResult.perfMeta.jobType,
          action: actionLabel,
          shift: txResult.perfMeta.shift,
          faultId: txResult.perfMeta.faultId ?? fault.id,
          jobCount: 0,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal: helper exit timestamp is already recorded inside fault.breakLogs
      }
    }
  }

  // Always release the helper's lock (including any duplicate operator docs with same name)
  await releaseOperatorLocksByName(operator, allOperators);
  invalidateLogsCache();

  return {
    mins: txResult.mins,
    logged: txResult.logged,
    alreadyClosed: txResult.alreadyClosed,
    exitedDuringBreak: txResult.exitedDuringBreak,
    updatedFault: txResult.updatedFault,
  };
}

/**
 * Independent per-operator Tea / Meal break pause.
 * - Both the primary technician AND any active helper can pause their own timer independently.
 * - Saves ONLY this operator's elapsed segment up to the break into `interventions` (pendingPerformanceLog: true).
 * - Other active teammates keep running untouched! Fault status becomes 'Duraklatıldı' ONLY when all
 *   active participants (assignedTo + helpers) are paused; otherwise it stays 'Müdahalede'.
 */
export async function pauseFaultForBreak(
  fault: FaultRecord,
  operator: MaintenanceOperator,
  _allOperators: MaintenanceOperator[],
  reason: BreakPauseReason,
): Promise<{ pausedHelpersCount: number; allPaused: boolean }> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const path = `arizalar/${fault.id}`;
  const faultRef = doc(db, 'arizalar', fault.id);

  let txResult: { role: 'primary' | 'helper'; allPaused: boolean; machine: string };

  try {
    txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(faultRef);
      if (!snap.exists()) {
        throw new Error('Bu arıza az önce kapatıldı veya silindi.');
      }
      const liveFault = normalizeFaultDoc(snap.id, snap.data() as Record<string, unknown>);
      if (liveFault.status !== 'Müdahalede' && liveFault.status !== 'Duraklatıldı') {
        throw new Error('Yalnızca aktif müdahaledeki arızalar mola için duraklatılabilir.');
      }

      const isPrimary = sameOperatorName(liveFault.assignedTo, operator.name);
      const isHelper = !isPrimary && liveFault.helpers.some((h) => sameOperatorName(h, operator.name));
      if (!isPrimary && !isHelper) {
        throw new Error('Bu arızada aktif görevli olmadığınız için mola başlatamazsınız.');
      }
      if (isOperatorBreakPausedOnFault(liveFault, operator.name)) {
        throw new Error('Şu an zaten molada görünüyorsunuz.');
      }

      const segStart = isPrimary
        ? liveFault.activeStartedAt ?? liveFault.startedAt ?? now
        : resolveHelperJoinedAt(liveFault.helperJoinedAt, operator.name) ??
          liveFault.activeStartedAt ??
          liveFault.startedAt ??
          now;
      const elapsedMs = Math.max(0, now.getTime() - segStart.getTime());
      const elapsedMins = Math.round(elapsedMs / 60000);

      const newEntries: InterventionEntry[] = [];
      if (elapsedMs > 0) {
        newEntries.push({
          operator: operator.name,
          role: isPrimary ? 'Ana Operatör' : 'Yardımcı',
          action: reason === 'Yemek Molası' ? 'YEMEK MOLASI DURAKLATILDI' : 'ÇAY MOLASI DURAKLATILDI',
          minutes: elapsedMins,
          startedAt: segStart.toISOString(),
          endedAt: nowIso,
          pendingPerformanceLog: true,
        });
      }

      const nextPausedOperators: Record<string, { reason: BreakPauseReason; startedAt: string }> = {};
      for (const [k, v] of Object.entries(liveFault.pausedOperators ?? {})) {
        if (!sameOperatorName(k, operator.name)) {
          nextPausedOperators[k] = v;
        }
      }
      nextPausedOperators[operator.name] = { reason, startedAt: nowIso };

      const nextHelperJoinedAt: Record<string, string> = {};
      for (const [k, v] of Object.entries(liveFault.helperJoinedAt)) {
        if (isHelper && sameOperatorName(k, operator.name)) continue;
        nextHelperJoinedAt[k] = v;
      }

      const allParticipants = [liveFault.assignedTo, ...liveFault.helpers].filter(
        (n): n is string => Boolean(n && n.trim()),
      );
      const allPaused =
        allParticipants.length > 0 &&
        allParticipants.every((p) =>
          Object.keys(nextPausedOperators).some((k) => sameOperatorName(k, p)),
        );

      const nextInterventions = [...liveFault.interventions, ...newEntries];
      const nextSummary = computeOperatorSummary(nextInterventions);
      const nextBreakLogs: BreakLogEntry[] = [
        ...liveFault.breakLogs,
        {
          reason,
          startedAt: nowIso,
          resumedAt: null,
          pausedBy: operator.name,
          operator: operator.name,
        },
      ];

      const updatePayload: Record<string, unknown> = {
        status: allPaused ? 'Duraklatıldı' : 'Müdahalede',
        breakPausedAt: allPaused ? nowIso : null,
        breakReason: allPaused ? reason : null,
        pausedOperators: nextPausedOperators,
        breakLogs: nextBreakLogs,
        interventions: nextInterventions,
        operatorDurationSummary: nextSummary,
        updatedAt: serverTimestamp(),
      };
      if (isPrimary) {
        updatePayload.activeStartedAt = null;
      } else {
        updatePayload.helperJoinedAt = nextHelperJoinedAt;
      }

      tx.update(faultRef, updatePayload);
      return {
        role: isPrimary ? ('primary' as const) : ('helper' as const),
        allPaused,
        machine: liveFault.machine,
      };
    });
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    if (
      error instanceof Error &&
      (error.message.includes('mola') ||
        error.message.includes('kapatıldı') ||
        error.message.includes('aktif'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }

  // Keep ONLY this pausing operator locked to this fault during their personal break
  await setOperatorLock(
    operator.id,
    {
      activeFaultId: fault.id,
      activeFaultMachine: txResult.machine,
      activeRole: txResult.role,
      activeJobKind: 'fault',
    },
    operator,
  );

  return { pausedHelpersCount: 0, allPaused: txResult.allPaused };
}

/**
 * Independent per-operator break resume after QR verification.
 * - Both primary and helper can return from their own break independently via QR.
 * - Removes ONLY this operator from `pausedOperators`, closes ONLY their open break log,
 *   and writes a personal `role: 'Mola'` performance log for ONLY this operator.
 * - Other teammates currently on break remain undisturbed in `pausedOperators`.
 */
export async function resumeFaultFromBreak(
  fault: FaultRecord,
  operator: MaintenanceOperator,
  allOperators: MaintenanceOperator[],
): Promise<{ resumedHelpersCount: number }> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const path = `arizalar/${fault.id}`;
  const faultRef = doc(db, 'arizalar', fault.id);

  let txResult: {
    role: 'primary' | 'helper';
    machine: string;
    costCenter: string;
    jobType: string;
    shift: string;
    breakLogsToPersist: { operator: string; reason: string; minutes: number }[];
    legacyResumedHelpers: string[];
  };

  try {
    txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(faultRef);
      if (!snap.exists()) {
        throw new Error('Bu arıza az önce kapatıldı veya silindi.');
      }
      const liveFault = normalizeFaultDoc(snap.id, snap.data() as Record<string, unknown>);
      if (liveFault.status !== 'Müdahalede' && liveFault.status !== 'Duraklatıldı') {
        throw new Error('Bu arıza şu an aktif veya duraklatılmış durumda değil.');
      }

      const isPrimary = sameOperatorName(liveFault.assignedTo, operator.name);
      const isHelper = !isPrimary && liveFault.helpers.some((h) => sameOperatorName(h, operator.name));
      if (!isPrimary && !isHelper) {
        throw new Error('Bu arızada aktif görevli olmadığınız için moladan dönüş yapamazsınız.');
      }

      const myBreakInfo = getOperatorBreakInfo(liveFault, operator.name);
      if (!myBreakInfo) {
        throw new Error('Şu an molada görünmüyorsunuz.');
      }

      const existingPausedKeys = Object.keys(liveFault.pausedOperators ?? {});
      const isLegacyFaultWidePause =
        liveFault.status === 'Duraklatıldı' && existingPausedKeys.length === 0;

      const breakLogsToPersist: { operator: string; reason: string; minutes: number }[] = [];
      let legacyResumedHelpers: string[] = [];

      if (isLegacyFaultWidePause && isPrimary) {
        // Legacy fault-wide pause resumed by primary: close legacy open break(s) and restart remaining team
        const nextBreakLogs = liveFault.breakLogs.map((b) => {
          if (!b.resumedAt) {
            const startDate = toDateOrNull(b.startedAt);
            const mins = diffMinutes(startDate, now);
            if (mins > 0) {
              const recipients = b.operator
                ? [b.operator]
                : [operator.name, ...liveFault.helpers];
              for (const rec of recipients) {
                if (!b.operator && hasHelperExitedBreak(b.helperExitedAt, rec)) continue;
                breakLogsToPersist.push({ operator: rec, reason: b.reason, minutes: mins });
              }
            }
            return {
              ...b,
              resumedAt: nowIso,
              minutes: mins,
            };
          }
          return b;
        });

        const nextHelperJoinedAt: Record<string, string> = {};
        for (const helperName of liveFault.helpers) {
          nextHelperJoinedAt[helperName] = nowIso;
        }
        legacyResumedHelpers = [...liveFault.helpers];

        tx.update(faultRef, {
          status: 'Müdahalede',
          activeStartedAt: serverTimestamp(),
          helperJoinedAt: nextHelperJoinedAt,
          breakPausedAt: null,
          breakReason: null,
          pausedOperators: {},
          breakLogs: nextBreakLogs,
          updatedAt: serverTimestamp(),
        });

        return {
          role: 'primary' as const,
          machine: liveFault.machine,
          costCenter: liveFault.costCenter,
          jobType: liveFault.jobType,
          shift: liveFault.shift,
          breakLogsToPersist,
          legacyResumedHelpers,
        };
      }

      // Per-operator independent resume (or helper returning early from a legacy fault-wide pause)
      const nextPausedOperators: Record<string, { reason: BreakPauseReason; startedAt: string }> = {};
      if (isLegacyFaultWidePause) {
        // Keep all other legacy-paused participants paused in pausedOperators while this helper resumes
        const others = [liveFault.assignedTo, ...liveFault.helpers].filter(
          (n): n is string => Boolean(n && n.trim() && !sameOperatorName(n, operator.name)),
        );
        for (const other of others) {
          nextPausedOperators[other] = {
            reason: myBreakInfo.reason,
            startedAt: myBreakInfo.startedAt,
          };
        }
      } else {
        for (const [k, v] of Object.entries(liveFault.pausedOperators ?? {})) {
          if (!sameOperatorName(k, operator.name)) {
            nextPausedOperators[k] = v;
          }
        }
      }

      let matchedOwnOpenBreak = false;
      const nextBreakLogs = liveFault.breakLogs.map((b) => {
        if (b.resumedAt) return b;
        if (b.operator && sameOperatorName(b.operator, operator.name)) {
          matchedOwnOpenBreak = true;
          const startDate = toDateOrNull(b.startedAt);
          const mins = diffMinutes(startDate, now);
          if (mins > 0) {
            breakLogsToPersist.push({ operator: operator.name, reason: b.reason, minutes: mins });
          }
          return {
            ...b,
            resumedAt: nowIso,
            minutes: mins,
          };
        }
        if (!b.operator) {
          if (isPrimary && sameOperatorName(b.pausedBy, operator.name) && Object.keys(nextPausedOperators).length === 0) {
            matchedOwnOpenBreak = true;
            const startDate = toDateOrNull(b.startedAt);
            const mins = diffMinutes(startDate, now);
            if (mins > 0) {
              breakLogsToPersist.push({ operator: operator.name, reason: b.reason, minutes: mins });
            }
            return {
              ...b,
              resumedAt: nowIso,
              minutes: mins,
            };
          }
          // Legacy shared open break while someone else is still paused: mark only this returning operator's exit
          matchedOwnOpenBreak = true;
          const startDate = toDateOrNull(b.startedAt);
          const mins = diffMinutes(startDate, now);
          if (mins > 0) {
            breakLogsToPersist.push({ operator: operator.name, reason: b.reason, minutes: mins });
          }
          return {
            ...b,
            helperExitedAt: {
              ...(b.helperExitedAt || {}),
              [operator.name]: nowIso,
            },
          };
        }
        return b;
      });

      if (!matchedOwnOpenBreak) {
        const mins = diffMinutes(toDateOrNull(myBreakInfo.startedAt), now);
        if (mins > 0) {
          breakLogsToPersist.push({
            operator: operator.name,
            reason: myBreakInfo.reason,
            minutes: mins,
          });
        }
      }

      const updatePayload: Record<string, unknown> = {
        status: 'Müdahalede',
        breakPausedAt: null,
        breakReason: null,
        pausedOperators: nextPausedOperators,
        breakLogs: nextBreakLogs,
        updatedAt: serverTimestamp(),
      };

      if (isPrimary) {
        updatePayload.activeStartedAt = serverTimestamp();
      } else {
        const nextHelperJoinedAt: Record<string, string> = {};
        for (const [k, v] of Object.entries(liveFault.helperJoinedAt)) {
          if (!sameOperatorName(k, operator.name)) {
            nextHelperJoinedAt[k] = v;
          }
        }
        nextHelperJoinedAt[operator.name] = nowIso;
        updatePayload.helperJoinedAt = nextHelperJoinedAt;
      }

      tx.update(faultRef, updatePayload);

      return {
        role: isPrimary ? ('primary' as const) : ('helper' as const),
        machine: liveFault.machine,
        costCenter: liveFault.costCenter,
        jobType: liveFault.jobType,
        shift: liveFault.shift,
        breakLogsToPersist,
        legacyResumedHelpers,
      };
    });
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    if (
      error instanceof Error &&
      (error.message.includes('mola') ||
        error.message.includes('kapatıldı') ||
        error.message.includes('aktif'))
    ) {
      throw error;
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }

  // Persist completed Tea/Meal break duration(s) to performansLoglari (role: 'Mola')
  if (txResult.breakLogsToPersist.length > 0) {
    for (const entry of txResult.breakLogsToPersist) {
      if (entry.minutes <= 0) continue;
      const actionLabel = entry.reason.toLocaleUpperCase('tr-TR').includes('YEMEK')
        ? 'YEMEK MOLASI'
        : 'ÇAY MOLASI';
      try {
        await addDoc(collection(db, 'performansLoglari'), {
          operator: entry.operator,
          role: 'Mola',
          minutes: entry.minutes,
          machine: txResult.machine,
          costCenter: txResult.costCenter,
          jobType: txResult.jobType,
          action: actionLabel,
          shift: txResult.shift,
          faultId: fault.id,
          jobCount: 0,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Non-fatal: break already recorded inside fault.breakLogs
      }
    }
  }

  // Reconfirm active lock for this returning operator (and any legacy-resumed helpers)
  await setOperatorLock(
    operator.id,
    {
      activeFaultId: fault.id,
      activeFaultMachine: txResult.machine,
      activeRole: txResult.role,
      activeJobKind: 'fault',
    },
    operator,
  );
  for (const helperName of txResult.legacyResumedHelpers) {
    const helperOps = allOperators.filter((op) => sameOperatorName(op.name, helperName));
    for (const helperOp of helperOps) {
      await setOperatorLock(
        helperOp.id,
        {
          activeFaultId: fault.id,
          activeFaultMachine: txResult.machine,
          activeRole: 'helper',
          activeJobKind: 'fault',
        },
        helperOp,
      );
    }
  }

  if (txResult.breakLogsToPersist.length > 0) {
    invalidateLogsCache();
  }

  return { resumedHelpersCount: txResult.legacyResumedHelpers.length };
}

export type PauseVariationKey = 'urgent' | 'part' | 'external' | 'shift' | 'handover';

const VARIATION_META: Record<
  PauseVariationKey,
  { status: string; actionText: string; waitingType?: 'Parça Bekliyor' | 'Dış Servis Bekliyor' }
> = {
  urgent: {
    status: 'Acil Geçiş / Duraklatıldı',
    actionText: 'ACİL BAŞKA ARIZAYA GEÇTİ',
  },
  part: {
    status: 'Parça Bekliyor',
    actionText: 'PARÇA BEKLİYOR',
    waitingType: 'Parça Bekliyor',
  },
  external: {
    status: 'Dış Servis Bekliyor',
    actionText: 'DIŞ SERVİS BEKLİYOR DURUMUNA ALDI',
    waitingType: 'Dış Servis Bekliyor',
  },
  shift: {
    status: 'Vardiya Devri',
    actionText: 'VARDİYAYA DEVRETTİ',
  },
  handover: {
    status: 'Arıza Devri',
    actionText: 'ARIZAYI DEVRETTİ',
  },
};

export async function applyFaultPauseVariation(
  fault: FaultRecord,
  operator: MaintenanceOperator,
  allOperators: MaintenanceOperator[],
  variation: PauseVariationKey,
  note?: string,
  logSettings: LogDurationSettings = DEFAULT_LOG_DURATION_SETTINGS,
  sheetsWebhookUrl?: string | null,
): Promise<{ heldHelpersCount: number }> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  let liveFault: FaultRecord;
  try {
    const liveSnap = await getDoc(doc(db, 'arizalar', fault.id));
    recordFirestoreReads(1, 'arizalar', false);
    if (!liveSnap.exists()) {
      await releaseOperatorLocksByName(operator, allOperators);
      throw new Error('Bu arıza daha önce kapatılmış veya silinmiş; iş kilidiniz temizlendi.');
    }
    liveFault = normalizeFaultDoc(liveSnap.id, liveSnap.data() as Record<string, unknown>);
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    throw error;
  }
  if (liveFault.status === 'Kapandı') {
    await releaseOperatorLocksByName(operator, allOperators);
    throw new Error('Bu arıza zaten kapatılmış; iş kilidiniz temizlendi.');
  }
  const isAdminOp = operator.role === 'admin' || operator.discipline === 'Admin';
  if (!isAdminOp && !sameOperatorName(liveFault.assignedTo, operator.name)) {
    await releaseOperatorLocksByName(operator, allOperators);
    throw new Error('Bu arıza artık başka bir operatör üzerinde görünüyor; işlem iptal edildi.');
  }
  const now = new Date();
  const nowIso = now.toISOString();
  const meta = VARIATION_META[variation];
  const isBreakPaused = isOperatorBreakPausedOnFault(liveFault, operator.name);
  const hasActivePrimarySession =
    !isBreakPaused && Boolean(liveFault.activeStartedAt || liveFault.interventions.length === 0);
  const primaryStart =
    liveFault.activeStartedAt ?? (hasActivePrimarySession ? liveFault.startedAt ?? now : now);
  const currentPrimaryMs = !hasActivePrimarySession
    ? 0
    : Math.max(0, now.getTime() - primaryStart.getTime());
  const primaryMins = !hasActivePrimarySession ? 0 : Math.round(currentPrimaryMs / 60000);

  // Flush any previously held pending break-pause primary segments for this operator into the performance total
  let pendingPrimaryMs = 0;
  let lastPendingPrimaryEndedAt: string | null = null;
  let lastPendingPrimaryEndedMs = -1;
  const pendingPrimarySegments: InterventionEntry[] = [];
  const settledInterventions = liveFault.interventions.map((entry) => {
    if (
      entry.role === 'Ana Operatör' &&
      entry.pendingPerformanceLog === true &&
      sameOperatorName(entry.operator, operator.name)
    ) {
      pendingPrimaryMs += getEntryDurationMs(entry);
      pendingPrimarySegments.push(entry);
      const entryEndDate = toDateOrNull(entry.endedAt);
      if (entryEndDate && entryEndDate.getTime() > lastPendingPrimaryEndedMs) {
        lastPendingPrimaryEndedMs = entryEndDate.getTime();
        lastPendingPrimaryEndedAt = entry.endedAt ?? entryEndDate.toISOString();
      }
      return { ...entry, pendingPerformanceLog: false };
    }
    return entry;
  });

  // Close any open Tea/Meal break log entry so each paused operator gets ONLY their own break duration
  const closedBreakEntries: {
    operator?: string;
    reason: string;
    startedAt: string;
    minutes: number;
    helperExitedAt?: Record<string, string>;
  }[] = [];
  const nextBreakLogs = liveFault.breakLogs.map((b) => {
    if (!b.resumedAt) {
      const startDate = toDateOrNull(b.startedAt);
      const mins = diffMinutes(startDate, now);
      closedBreakEntries.push({
        operator: b.operator,
        reason: b.reason,
        startedAt: b.startedAt,
        minutes: mins,
        helperExitedAt: b.helperExitedAt,
      });
      return {
        ...b,
        resumedAt: nowIso,
        minutes: mins,
      };
    }
    return b;
  });

  const cleanedNote = (note ?? '').trim().replace(/\s+/g, ' ');
  const perfActionText =
    variation === 'urgent' && cleanedNote
      ? `${meta.actionText}: ${cleanedNote}`.slice(0, 160)
      : meta.actionText;

  const primaryEntries: InterventionEntry[] = [];
  if (currentPrimaryMs > 0) {
    primaryEntries.push({
      operator: operator.name,
      role: 'Ana Operatör',
      action: meta.actionText,
      minutes: primaryMins,
      startedAt: primaryStart.toISOString(),
      endedAt: nowIso,
      pendingPerformanceLog: false,
      ...(cleanedNote ? { note: cleanedNote } : {}),
    });
  }

  const primaryPerfEndedAt =
    isBreakPaused && lastPendingPrimaryEndedAt ? lastPendingPrimaryEndedAt : nowIso;
  const primarySegmentsForPerf: InterventionEntry[] = [
    ...pendingPrimarySegments,
    ...primaryEntries,
  ];
  const allowSubMinutePrimaryLog = logSettings.primaryMinLogMinutes <= 0;
  let primaryPerfEntries: InterventionEntry[] = buildDaySplitPerformanceEntries(
    primarySegmentsForPerf,
    operator.name,
    'Ana Operatör',
    perfActionText,
    { minOneMinute: allowSubMinutePrimaryLog },
  );
  // Guarantee sub-30s (Math.round === 0) active handover/part-wait still logs when primaryMinLogMinutes === 0,
  // but NEVER fabricate a bogus 1-min work entry when primary was paused on break with no active/pending work.
  if (
    primaryPerfEntries.length === 0 &&
    allowSubMinutePrimaryLog &&
    !isBreakPaused &&
    hasActivePrimarySession
  ) {
    const fallbackTotalMins = Math.round((pendingPrimaryMs + currentPrimaryMs) / 60000);
    primaryPerfEntries = [
      {
        operator: operator.name,
        role: 'Ana Operatör',
        action: perfActionText,
        minutes: Math.max(1, fallbackTotalMins),
        startedAt: primaryStart.toISOString(),
        endedAt: primaryPerfEndedAt,
        pendingPerformanceLog: false,
        ...(cleanedNote ? { note: cleanedNote } : {}),
      },
    ];
  }

  // Collect EVERY actively working helper (skip helpers personally on break whose pre-break work is already pending)
  const activeHelperEntries: InterventionEntry[] = [];
  for (const helperName of liveFault.helpers) {
    if (isOperatorBreakPausedOnFault(liveFault, helperName)) continue;
    const joinedAt = resolveHelperJoinedAt(liveFault.helperJoinedAt, helperName) ?? now;
    const elapsedMs = Math.max(0, now.getTime() - joinedAt.getTime());
    if (elapsedMs <= 0) continue;
    const helperMins = Math.round(elapsedMs / 60000);
    activeHelperEntries.push({
      operator: helperName,
      role: 'Yardımcı',
      action: 'YARDIMCI OLDU',
      minutes: helperMins,
      startedAt: joinedAt.toISOString(),
      endedAt: nowIso,
      pendingPerformanceLog: true,
    });
  }

  const helperBuckets = new Map<
    string,
    { displayName: string; segments: InterventionEntry[]; totalMs: number }
  >();
  for (const seg of [...settledInterventions, ...activeHelperEntries]) {
    if (seg.role !== 'Yardımcı' || seg.pendingPerformanceLog !== true) continue;
    const key = normalizeOperatorName(seg.operator);
    if (!key) continue;
    const durationMs = getEntryDurationMs(seg);
    if (durationMs <= 0) continue;
    const bucket = helperBuckets.get(key) ?? {
      displayName: seg.operator,
      segments: [],
      totalMs: 0,
    };
    bucket.segments.push(seg);
    bucket.totalMs += durationMs;
    helperBuckets.set(key, bucket);
  }

  const flushedHelperKeys = new Set<string>();
  const helperPerfEntries: InterventionEntry[] = [];
  for (const [key, bucket] of helperBuckets.entries()) {
    const totalMins = Math.round(bucket.totalMs / 60000);
    const meetsThreshold =
      totalMins > 0 &&
      (logSettings.helperMinLogMinutes <= 0 ||
        bucket.totalMs >= logSettings.helperMinLogMinutes * 60000);
    if (!meetsThreshold) continue;
    flushedHelperKeys.add(key);
    helperPerfEntries.push(
      ...buildDaySplitPerformanceEntries(
        bucket.segments,
        bucket.displayName,
        'Yardımcı',
        'YARDIMCI OLDU',
      ),
    );
  }

  const finalSettledInterventions = settledInterventions.map((entry) => {
    if (
      entry.role === 'Yardımcı' &&
      entry.pendingPerformanceLog === true &&
      flushedHelperKeys.has(normalizeOperatorName(entry.operator))
    ) {
      return { ...entry, pendingPerformanceLog: false };
    }
    return entry;
  });

  const finalActiveHelperEntries = activeHelperEntries.map((entry) =>
    flushedHelperKeys.has(normalizeOperatorName(entry.operator))
      ? { ...entry, pendingPerformanceLog: false }
      : entry,
  );

  const nextInterventions = [
    ...finalSettledInterventions,
    ...primaryEntries,
    ...finalActiveHelperEntries,
  ];
  const nextSummary = computeOperatorSummary(nextInterventions);
  const nextWaitingLogs: WaitingLogEntry[] = meta.waitingType
    ? [
        ...liveFault.waitingLogs,
        {
          type: meta.waitingType,
          startedAt: now.toISOString(),
          arrivedAt: null,
          ...(note?.trim() ? { note: note.trim() } : {}),
        },
      ]
    : liveFault.waitingLogs;

  // Build ONE atomic writeBatch(db) for fault status update + all known operator lock releases
  const knownOperatorIds = new Set(allOperators.map((op) => op.id));
  const unlockIds = new Set<string>();
  if (operator.id && knownOperatorIds.has(operator.id)) unlockIds.add(operator.id);
  for (const op of allOperators) {
    if (
      op.id === operator.id ||
      sameOperatorName(op.name, operator.name) ||
      op.activeFaultId === liveFault.id ||
      liveFault.helpers.some((h) => sameOperatorName(h, op.name))
    ) {
      unlockIds.add(op.id);
    }
  }
  const clearedLock = {
    activeFaultId: null,
    activeFaultMachine: null,
    activeRole: null,
    activeJobKind: null,
  };

  const path = `arizalar/${liveFault.id}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'arizalar', liveFault.id), {
      status: meta.status,
      assignedTo: null,
      activeStartedAt: null,
      breakPausedAt: null,
      breakReason: null,
      pausedOperators: {},
      breakLogs: nextBreakLogs,
      helpers: [],
      helperJoinedAt: {},
      interventions: nextInterventions,
      operatorDurationSummary: nextSummary,
      waitingLogs: nextWaitingLogs,
      handoverNote: note?.trim() ? note.trim() : liveFault.handoverNote,
      totalDowntimeMinutes: liveFault.createdAt
        ? diffMinutes(liveFault.createdAt, now)
        : liveFault.totalDowntimeMinutes,
      updatedAt: serverTimestamp(),
    });
    for (const opId of unlockIds) {
      batch.update(doc(db, 'bakimOplari', opId), {
        ...clearedLock,
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
    recordFirestoreWrites(1 + unlockIds.size);
    if (unlockIds.size > 0) {
      updateOperatorsCacheAndNotify((prev) =>
        prev.map((op) => (unlockIds.has(op.id) ? { ...op, ...clearedLock } : op)),
      );
    }
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  // Log BOTH primary operator AND qualifying helpers immediately so daily shift totals stay accurate
  const perfMeta = {
    machine: liveFault.machine,
    costCenter: liveFault.costCenter,
    jobType: liveFault.jobType,
    shift: liveFault.shift,
    faultId: liveFault.id,
  };
  if (primaryPerfEntries.length > 0) {
    await recordPerformanceEntries(primaryPerfEntries, perfMeta, logSettings, {
      sheetsWebhookUrl,
      allOperators,
    });
  }
  if (helperPerfEntries.length > 0) {
    await recordPerformanceEntries(
      helperPerfEntries,
      perfMeta,
      {
        ...logSettings,
        helperMinLogMinutes: 0,
      },
      {
        sheetsWebhookUrl,
        allOperators,
      },
    );
  }

  // Persist any open break that was just closed during pause variation (role: 'Mola'), split cleanly across midnight if needed
  const loggedBreakOpKeys = new Set<string>();
  const breakWrites: {
    operator: string;
    reason: string;
    minutes: number;
    startedAt?: string | null;
  }[] = [];
  if (closedBreakEntries.length > 0) {
    const legacyRecipients: string[] = [];
    const legacySeen = new Set<string>();
    for (const candidate of [operator.name, ...liveFault.helpers]) {
      const key = normalizeOperatorName(candidate);
      if (key && !legacySeen.has(key)) {
        legacySeen.add(key);
        legacyRecipients.push(candidate);
      }
    }
    for (const cb of closedBreakEntries) {
      if (cb.minutes <= 0) continue;
      if (cb.operator) {
        const key = normalizeOperatorName(cb.operator);
        if (key) loggedBreakOpKeys.add(key);
        breakWrites.push({
          operator: cb.operator,
          reason: cb.reason,
          minutes: cb.minutes,
          startedAt: cb.startedAt,
        });
      } else {
        for (const recipient of legacyRecipients) {
          if (hasHelperExitedBreak(cb.helperExitedAt, recipient)) continue;
          const key = normalizeOperatorName(recipient);
          if (key) loggedBreakOpKeys.add(key);
          breakWrites.push({
            operator: recipient,
            reason: cb.reason,
            minutes: cb.minutes,
            startedAt: cb.startedAt,
          });
        }
      }
    }
  }
  for (const [pausedName, info] of Object.entries(liveFault.pausedOperators ?? {})) {
    const key = normalizeOperatorName(pausedName);
    if (!key || loggedBreakOpKeys.has(key)) continue;
    const mins = diffMinutes(toDateOrNull(info.startedAt), now);
    if (mins > 0) {
      loggedBreakOpKeys.add(key);
      breakWrites.push({
        operator: pausedName,
        reason: info.reason,
        minutes: mins,
        startedAt: info.startedAt,
      });
    }
  }
  for (const bw of breakWrites) {
    const actionLabel = bw.reason.toLocaleUpperCase('tr-TR').includes('YEMEK')
      ? 'YEMEK MOLASI'
      : 'ÇAY MOLASI';
    const breakSlices = splitBreakDurationByDay(toDateOrNull(bw.startedAt), now, bw.minutes);
    for (const slice of breakSlices) {
      try {
        await addDoc(collection(db, 'performansLoglari'), {
          operator: bw.operator,
          role: 'Mola',
          minutes: slice.minutes,
          machine: liveFault.machine,
          costCenter: liveFault.costCenter,
          jobType: liveFault.jobType,
          action: actionLabel,
          shift: liveFault.shift,
          faultId: liveFault.id,
          jobCount: 0,
          createdAt: slice.isHistorical ? Timestamp.fromDate(slice.endedAt) : serverTimestamp(),
        });
      } catch {
        // Non-fatal: break already recorded inside fault.breakLogs
      }
    }
  }

  invalidateLogsCache();

  return { heldHelpersCount: finalActiveHelperEntries.length };
}

export async function markWaitingTriggerArrived(
  fault: FaultRecord,
  trigger: 'part-arrived' | 'external-arrived',
): Promise<void> {
  const now = new Date();
  const targetStatus = trigger === 'part-arrived' ? 'Yedek Parça Geldi' : 'Dış Servis Geldi';
  const nextWaitingLogs = fault.waitingLogs.map((w) => {
    if (!w.arrivedAt) {
      const startDate = toDateOrNull(w.startedAt);
      return {
        ...w,
        arrivedAt: now.toISOString(),
        minutes: diffMinutes(startDate, now),
      };
    }
    return w;
  });

  const path = `arizalar/${fault.id}`;
  try {
    await updateDoc(doc(db, 'arizalar', fault.id), {
      status: targetStatus,
      waitingLogs: nextWaitingLogs,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface CloseFaultInput {
  faultReason: string;
  downtimeReason: string;
  workDone: string;
  replacedParts: string;
}

export function getEffectiveAssignedTeam(fault: Pick<FaultRecord, 'preAssignedTeam' | 'preAssignedTo'>): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  const rawList =
    Array.isArray(fault.preAssignedTeam) && fault.preAssignedTeam.length > 0
      ? fault.preAssignedTeam
      : fault.preAssignedTo
        ? [fault.preAssignedTo]
        : [];
  for (const name of rawList) {
    const cleaned = (name || '').trim();
    const key = normalizeOperatorName(cleaned);
    if (cleaned && key && !seen.has(key)) {
      seen.add(key);
      result.push(cleaned);
    }
  }
  return result;
}

export function needsMultiCloseApproval(
  fault: Pick<FaultRecord, 'preAssignedTeam' | 'preAssignedTo'>,
): boolean {
  return getEffectiveAssignedTeam(fault).length >= 2;
}

export function buildClosingEntriesPreview(
  fault: FaultRecord,
  primaryOperatorName: string,
  logSettings: LogDurationSettings = DEFAULT_LOG_DURATION_SETTINGS,
  options?: {
    frozenAt?: Date;
    flushAllPendingPrimary?: boolean;
  },
) {
  const now = options?.frozenAt && !Number.isNaN(options.frozenAt.getTime())
    ? options.frozenAt
    : new Date();
  const isApprovalFrozenClose = Boolean(options?.flushAllPendingPrimary);
  const isPrimaryPaused =
    isApprovalFrozenClose || isOperatorBreakPausedOnFault(fault, primaryOperatorName);
  const hasActivePrimarySession =
    !isPrimaryPaused && Boolean(fault.activeStartedAt || fault.interventions.length === 0);
  const primaryStart =
    fault.activeStartedAt ??
    (hasActivePrimarySession ? fault.startedAt ?? fault.createdAt ?? now : now);
  const currentPrimaryMs = !hasActivePrimarySession
    ? 0
    : Math.max(0, now.getTime() - primaryStart.getTime());
  const primaryMins = Math.round(currentPrimaryMs / 60000);

  // Sum any held pending primary segments (for closing operator, or all primaries on approval-frozen close)
  let pendingPrimaryMs = 0;
  let lastPendingPrimaryEndedAt: string | null = null;
  let lastPendingPrimaryEndedMs = -1;
  const pendingPrimarySegments: InterventionEntry[] = [];
  const otherPendingPrimarySegmentsByOp = new Map<
    string,
    { displayName: string; segments: InterventionEntry[] }
  >();
  for (const seg of fault.interventions) {
    if (seg.role !== 'Ana Operatör' || seg.pendingPerformanceLog !== true) continue;
    if (sameOperatorName(seg.operator, primaryOperatorName)) {
      pendingPrimaryMs += getEntryDurationMs(seg);
      pendingPrimarySegments.push(seg);
      const segEndDate = toDateOrNull(seg.endedAt);
      if (segEndDate && segEndDate.getTime() > lastPendingPrimaryEndedMs) {
        lastPendingPrimaryEndedMs = segEndDate.getTime();
        lastPendingPrimaryEndedAt = seg.endedAt ?? segEndDate.toISOString();
      }
    } else if (isApprovalFrozenClose) {
      const key = normalizeOperatorName(seg.operator);
      if (!key) continue;
      const bucket = otherPendingPrimarySegmentsByOp.get(key) ?? {
        displayName: seg.operator,
        segments: [],
      };
      bucket.segments.push(seg);
      otherPendingPrimarySegmentsByOp.set(key, bucket);
    }
  }
  const allowSubMinutePrimaryLog = logSettings.primaryMinLogMinutes <= 0;
  const rawPrimaryCombinedPerfMinutes = Math.round((pendingPrimaryMs + currentPrimaryMs) / 60000);
  const primaryCombinedPerfMinutes =
    allowSubMinutePrimaryLog &&
    ((!isPrimaryPaused && hasActivePrimarySession) || pendingPrimaryMs > 0)
      ? Math.max(1, rawPrimaryCombinedPerfMinutes)
      : rawPrimaryCombinedPerfMinutes;
  const primaryPerformanceEndedAt =
    isPrimaryPaused && pendingPrimaryMs > 0 && lastPendingPrimaryEndedAt
      ? lastPendingPrimaryEndedAt
      : now.toISOString();

  const primaryClosingEntry: InterventionEntry = {
    operator: primaryOperatorName,
    role: 'Ana Operatör',
    action: 'ARIZAYI KAPATTI',
    minutes: primaryMins,
    startedAt: primaryStart.toISOString(),
    endedAt: now.toISOString(),
    pendingPerformanceLog: true,
  };

  const primaryPerformanceEntry: InterventionEntry = {
    operator: primaryOperatorName,
    role: 'Ana Operatör',
    action: 'ARIZAYI KAPATTI',
    minutes: primaryCombinedPerfMinutes,
    startedAt: primaryStart.toISOString(),
    endedAt: primaryPerformanceEndedAt,
  };

  // Day-split primary segments (pre-break + active) so midnight-spanning work credits each day accurately
  const primarySegmentsForPerf: InterventionEntry[] = [
    ...pendingPrimarySegments,
    ...(hasActivePrimarySession && currentPrimaryMs > 0 ? [primaryClosingEntry] : []),
  ];
  let primaryPerformanceEntries: InterventionEntry[] = buildDaySplitPerformanceEntries(
    primarySegmentsForPerf,
    primaryOperatorName,
    'Ana Operatör',
    'ARIZAYI KAPATTI',
    {
      minOneMinute: allowSubMinutePrimaryLog,
      earlierDayAction: 'ARIZA MÜDAHALESİ (ÖNCEKİ GÜN)',
    },
  );
  if (
    primaryPerformanceEntries.length === 0 &&
    allowSubMinutePrimaryLog &&
    ((!isPrimaryPaused && hasActivePrimarySession) || isApprovalFrozenClose)
  ) {
    primaryPerformanceEntries = [primaryPerformanceEntry];
  }
  if (isApprovalFrozenClose) {
    for (const bucket of otherPendingPrimarySegmentsByOp.values()) {
      primaryPerformanceEntries.push(
        ...buildDaySplitPerformanceEntries(
          bucket.segments,
          bucket.displayName,
          'Ana Operatör',
          'ARIZA MÜDAHALESİ',
          {
            minOneMinute: allowSubMinutePrimaryLog,
            earlierDayAction: 'ARIZA MÜDAHALESİ (ÖNCEKİ GÜN)',
          },
        ),
      );
    }
  }

  // Capture currently active helper sessions at fault close (skip helpers currently on break)
  const activeHelperSegments: InterventionEntry[] = [];
  for (const helperName of fault.helpers) {
    if (isOperatorBreakPausedOnFault(fault, helperName)) continue;
    const joinedAt = resolveHelperJoinedAt(fault.helperJoinedAt, helperName);
    if (!joinedAt && fault.status === 'Duraklatıldı') continue;
    const effectiveStart = joinedAt ?? now;
    const elapsedMs = Math.max(0, now.getTime() - effectiveStart.getTime());
    if (elapsedMs <= 0) continue;
    activeHelperSegments.push({
      operator: helperName,
      role: 'Yardımcı',
      action: 'YARDIMCI OLDU',
      minutes: Math.round(elapsedMs / 60000),
      startedAt: effectiveStart.toISOString(),
      endedAt: now.toISOString(),
      pendingPerformanceLog: true,
    });
  }

  // Separate primary/non-helper entries from helper segments across the entire fault lifecycle
  const nonHelperInterventions = fault.interventions.filter((e) => e.role !== 'Yardımcı');
  const allHelperSegments = [
    ...fault.interventions.filter((e) => e.role === 'Yardımcı'),
    ...activeHelperSegments,
  ];

  const helpersByOp = new Map<
    string,
    {
      displayName: string;
      segments: InterventionEntry[];
      totalMs: number;
      pendingMs: number;
      earliestStart?: string;
      latestEnd?: string;
    }
  >();

  for (const seg of allHelperSegments) {
    const key = normalizeOperatorName(seg.operator);
    if (!key) continue;
    const durationMs = getEntryDurationMs(seg);
    // Ignore pure join markers without end timestamp or elapsed time
    if (durationMs <= 0 && !seg.endedAt) continue;

    const bucket = helpersByOp.get(key) ?? {
      displayName: seg.operator,
      segments: [],
      totalMs: 0,
      pendingMs: 0,
    };

    bucket.segments.push(seg);
    bucket.totalMs += durationMs;
    if (seg.pendingPerformanceLog === true) {
      bucket.pendingMs += durationMs;
    }
    if (seg.startedAt && (!bucket.earliestStart || seg.startedAt < bucket.earliestStart)) {
      bucket.earliestStart = seg.startedAt;
    }
    if (seg.endedAt && (!bucket.latestEnd || seg.endedAt > bucket.latestEnd)) {
      bucket.latestEnd = seg.endedAt;
    }
    helpersByOp.set(key, bucket);
  }

  const qualifyingHelperSegments: InterventionEntry[] = [];
  const helperPerformanceEntries: InterventionEntry[] = [];
  const skippedHelpers: string[] = [];

  for (const bucket of helpersByOp.values()) {
    const totalMinutes = Math.round(bucket.totalMs / 60000);
    const meetsThreshold =
      totalMinutes > 0 &&
      (logSettings.helperMinLogMinutes <= 0 ||
        bucket.totalMs >= logSettings.helperMinLogMinutes * 60000);

    if (!meetsThreshold) {
      skippedHelpers.push(bucket.displayName);
      continue;
    }

    qualifyingHelperSegments.push(...bucket.segments);

    if (bucket.pendingMs > 0) {
      const pendingSegments = bucket.segments.filter((seg) => seg.pendingPerformanceLog === true);
      helperPerformanceEntries.push(
        ...buildDaySplitPerformanceEntries(
          pendingSegments,
          bucket.displayName,
          'Yardımcı',
          'YARDIMCI OLDU',
        ),
      );
    }
  }

  const closingEntries: InterventionEntry[] = [primaryPerformanceEntry, ...helperPerformanceEntries];
  const finalInterventions: InterventionEntry[] = [
    ...nonHelperInterventions,
    ...qualifyingHelperSegments,
    primaryClosingEntry,
  ];
  const totalBreakMs = getTotalBreakDurationMs(fault.breakLogs, now);
  const totalMinutes = fault.startedAt
    ? Math.max(0, Math.round((now.getTime() - fault.startedAt.getTime() - totalBreakMs) / 60000))
    : finalInterventions.reduce((acc, item) => acc + item.minutes, 0);

  return {
    now,
    primaryClosingEntry,
    primaryPerformanceEntry,
    primaryPerformanceEntries,
    helperPerformanceEntries,
    closingEntries,
    finalInterventions,
    totalMinutes,
    skippedHelpers,
  };
}

export async function closeFaultArchiveToSheetsAndDelete(
  fault: FaultRecord,
  operator: MaintenanceOperator,
  allOperators: MaintenanceOperator[],
  input: CloseFaultInput,
  sheetsWebhookUrl: string | null,
  logSettings: LogDurationSettings = DEFAULT_LOG_DURATION_SETTINGS,
  options?: {
    skipOwnerCheck?: boolean;
    frozenAt?: Date;
    flushAllPendingPrimary?: boolean;
  },
): Promise<{
  sheetSynced: boolean;
  sheetError?: string;
  alreadyClosed?: boolean;
  closedHelpersCount: number;
  processedHelpersCount: number;
  queuedOffline?: boolean;
}> {
  const offlineAtStart = isDeviceOffline();
  // Always read the latest Firestore fault doc when online to guard against double-close & stale ownership
  let liveFault: FaultRecord = fault;
  if (!offlineAtStart) {
    try {
      const liveSnap = await getDoc(doc(db, 'arizalar', fault.id));
      recordFirestoreReads(1, 'arizalar', false);
      if (!liveSnap.exists()) {
        await releaseOperatorLocksByName(operator, allOperators);
        return {
          sheetSynced: true,
          alreadyClosed: true,
          closedHelpersCount: 0,
          processedHelpersCount: 0,
        };
      }
      liveFault = normalizeFaultDoc(liveSnap.id, liveSnap.data() as Record<string, unknown>);
      if (liveFault.status === 'Kapandı') {
        await releaseOperatorLocksByName(operator, allOperators);
        return {
          sheetSynced: true,
          alreadyClosed: true,
          closedHelpersCount: 0,
          processedHelpersCount: 0,
        };
      }
      const isAdminOp = operator.role === 'admin' || operator.discipline === 'Admin';
      if (
        !options?.skipOwnerCheck &&
        !isAdminOp &&
        !sameOperatorName(liveFault.assignedTo, operator.name)
      ) {
        await releaseOperatorLocksByName(operator, allOperators);
        throw new Error(
          'Bu arıza artık başka bir operatör üzerinde görünüyor; kapatma iptal edildi.',
        );
      }
    } catch (err) {
      if (err instanceof Error && err.message.includes('kapatma iptal edildi')) {
        throw err;
      }
      recordFirestoreErrorIfQuota(err);
      liveFault = fault;
    }
  }

  const {
    now,
    primaryPerformanceEntries,
    helperPerformanceEntries,
    finalInterventions,
    totalMinutes,
  } = buildClosingEntriesPreview(liveFault, operator.name, logSettings, {
    frozenAt: options?.frozenAt,
    flushAllPendingPrimary: options?.flushAllPendingPrimary,
  });

  const row = buildArizaGirisRow(liveFault, {
    faultReason: input.faultReason,
    downtimeReason: input.downtimeReason,
    workDone: input.workDone,
    replacedParts: input.replacedParts,
    closedAt: now,
    finalInterventions,
    totalMinutes,
  });

  // STEP 1: Send directly to Google Sheets (ariza-giris A-P) via Apps Script bridge if online & configured
  let sheetSynced = false;
  let sheetError: string | undefined;
  if (sheetsWebhookUrl && sheetsWebhookUrl.trim()) {
    if (isDeviceOffline()) {
      sheetSynced = false;
      sheetError = 'Çevrimdışı — bağlantı geldiğinde arşivden senkronize edilebilir.';
    } else {
      try {
        const res = await sendRowsToSheetsWebhook(sheetsWebhookUrl, [row], [liveFault.id]);
        sheetSynced = res.ok;
        sheetError = res.error;
      } catch {
        sheetSynced = false;
        sheetError = 'Google Sheets bağlantısı kurulamadı.';
      }
    }
  }

  // STEP 2: Build ONE atomic writeBatch(db) for archive + performance logs + operator unlocks + fault delete
  const batch = writeBatch(db);
  let batchWrites = 0;

  // 2a. Permanent archive backup in kapananArizalar
  const archiveRef = doc(collection(db, 'kapananArizalar'));
  batch.set(archiveRef, {
    faultId: liveFault.id,
    machine: liveFault.machine || 'Bilinmeyen Makine',
    costCenter: liveFault.costCenter || '-',
    closedBy: operator.name,
    row,
    sheetSynced,
    closedAt: serverTimestamp(),
  });
  batchWrites += 1;

  // 2b. Performance rows in performansLoglari (primary + helpers + open breaks)
  const nowMs = now.getTime();
  const createdForSheet: OperatorLogSheetPayload[] = [];
  const queuePerformanceEntriesToBatch = (
    entries: InterventionEntry[],
    effectiveSettings: LogDurationSettings,
  ) => {
    for (const e of entries) {
      const roundedMins = Math.max(0, Math.round(e.minutes));
      const minRequired =
        e.role === 'Yardımcı'
          ? effectiveSettings.helperMinLogMinutes
          : effectiveSettings.primaryMinLogMinutes;
      if (minRequired > 0 && roundedMins < minRequired) {
        continue;
      }
      const effectiveMins = minRequired <= 0 && roundedMins <= 0 ? 1 : roundedMins;
      const endedDate = toDateOrNull(e.endedAt);
      const useHistoricalTimestamp =
        Boolean(endedDate) &&
        endedDate!.getTime() <= nowMs &&
        nowMs - endedDate!.getTime() > 60_000;
      const effectiveDate = useHistoricalTimestamp && endedDate ? endedDate : now;
      const createdAtValue =
        useHistoricalTimestamp && endedDate
          ? Timestamp.fromDate(endedDate)
          : serverTimestamp();
      const entryJobCount = resolvePerformanceJobCount(e.action, e.role);
      const perfRef = doc(collection(db, 'performansLoglari'));
      batch.set(perfRef, {
        operator: e.operator,
        role: e.role,
        minutes: effectiveMins,
        machine: liveFault.machine,
        costCenter: liveFault.costCenter,
        jobType: liveFault.jobType,
        action: e.action,
        shift: liveFault.shift,
        faultId: liveFault.id,
        jobCount: entryJobCount,
        sheetSynced: false,
        createdAt: createdAtValue,
      });
      batchWrites += 1;

      if (String(e.role) !== 'Mola') {
        createdForSheet.push({
          date: formatTrDate(effectiveDate),
          time: formatTrTime(effectiveDate),
          shift: resolveIstanbulShiftLabel(effectiveDate),
          operator: e.operator,
          role: e.role,
          discipline: resolveOperatorDiscipline(e.operator, allOperators),
          machine: liveFault.machine || '-',
          jobType: liveFault.jobType || '-',
          action: e.action || '-',
          minutes: Number(effectiveMins) || 0,
          jobCount: entryJobCount,
          faultId: liveFault.id,
          logId: perfRef.id,
        });
      }
    }
  };

  if (primaryPerformanceEntries.length > 0) {
    queuePerformanceEntriesToBatch(primaryPerformanceEntries, logSettings);
  }
  if (helperPerformanceEntries.length > 0) {
    queuePerformanceEntriesToBatch(helperPerformanceEntries, {
      ...logSettings,
      helperMinLogMinutes: 0,
    });
  }

  // Persist any still-open break (per-operator or legacy) atomically in the same batch, split across midnight if needed
  const loggedCloseBreakOpKeys = new Set<string>();
  const closeBreakWrites: {
    operator: string;
    reason: string;
    minutes: number;
    startedAt?: string | null;
  }[] = [];
  const openBreaksAtClose = liveFault.breakLogs.filter((b) => !b.resumedAt);
  if (openBreaksAtClose.length > 0) {
    const recipientSeen = new Set<string>();
    const legacyRecipients: string[] = [];
    for (const candidate of [operator.name, ...liveFault.helpers]) {
      const key = normalizeOperatorName(candidate);
      if (key && !recipientSeen.has(key)) {
        recipientSeen.add(key);
        legacyRecipients.push(candidate);
      }
    }
    for (const openBreak of openBreaksAtClose) {
      const breakMins = diffMinutes(toDateOrNull(openBreak.startedAt), now);
      if (breakMins <= 0) continue;
      if (openBreak.operator) {
        const key = normalizeOperatorName(openBreak.operator);
        if (key) loggedCloseBreakOpKeys.add(key);
        closeBreakWrites.push({
          operator: openBreak.operator,
          reason: openBreak.reason,
          minutes: breakMins,
          startedAt: openBreak.startedAt,
        });
      } else {
        for (const recipient of legacyRecipients) {
          if (hasHelperExitedBreak(openBreak.helperExitedAt, recipient)) continue;
          const key = normalizeOperatorName(recipient);
          if (key) loggedCloseBreakOpKeys.add(key);
          closeBreakWrites.push({
            operator: recipient,
            reason: openBreak.reason,
            minutes: breakMins,
            startedAt: openBreak.startedAt,
          });
        }
      }
    }
  }
  for (const [pausedOpName, info] of Object.entries(liveFault.pausedOperators ?? {})) {
    const key = normalizeOperatorName(pausedOpName);
    if (!key || loggedCloseBreakOpKeys.has(key)) continue;
    const mins = diffMinutes(toDateOrNull(info.startedAt), now);
    if (mins > 0) {
      loggedCloseBreakOpKeys.add(key);
      closeBreakWrites.push({
        operator: pausedOpName,
        reason: info.reason,
        minutes: mins,
        startedAt: info.startedAt,
      });
    }
  }
  for (const cbw of closeBreakWrites) {
    const actionLabel = cbw.reason.toLocaleUpperCase('tr-TR').includes('YEMEK')
      ? 'YEMEK MOLASI'
      : 'ÇAY MOLASI';
    const breakSlices = splitBreakDurationByDay(toDateOrNull(cbw.startedAt), now, cbw.minutes);
    for (const slice of breakSlices) {
      const breakRef = doc(collection(db, 'performansLoglari'));
      batch.set(breakRef, {
        operator: cbw.operator,
        role: 'Mola',
        minutes: slice.minutes,
        machine: liveFault.machine,
        costCenter: liveFault.costCenter,
        jobType: liveFault.jobType,
        action: actionLabel,
        shift: liveFault.shift,
        faultId: liveFault.id,
        jobCount: 0,
        sheetSynced: false,
        createdAt: slice.isHistorical ? Timestamp.fromDate(slice.endedAt) : serverTimestamp(),
      });
      batchWrites += 1;
    }
  }

  // 2c. Unlock primary operator AND all active helper operators (only known existing operator docs)
  const knownOperatorIds = new Set(allOperators.map((op) => op.id));
  const unlockIds = new Set<string>();
  if (operator.id && knownOperatorIds.has(operator.id)) unlockIds.add(operator.id);
  for (const op of allOperators) {
    if (
      op.id === operator.id ||
      sameOperatorName(op.name, operator.name) ||
      op.activeFaultId === liveFault.id ||
      liveFault.helpers.some((h) => sameOperatorName(h, op.name))
    ) {
      unlockIds.add(op.id);
    }
  }
  const clearedLock = {
    activeFaultId: null,
    activeFaultMachine: null,
    activeRole: null,
    activeJobKind: null,
  };
  for (const opId of unlockIds) {
    batch.update(doc(db, 'bakimOplari', opId), {
      ...clearedLock,
      updatedAt: serverTimestamp(),
    });
    batchWrites += 1;
  }

  // 2d. Delete active fault from arizalar atomically in the same batch
  batch.delete(doc(db, 'arizalar', liveFault.id));

  // STEP 3: Commit batch atomically with offline / 5-second timeout protection so UI never freezes on "Kapatılıyor..."
  const commitPromise = batch.commit();
  recordFirestoreWrites(batchWrites);
  recordFirestoreDeletes(1);

  let queuedOffline = false;
  if (isDeviceOffline()) {
    queuedOffline = true;
    void commitPromise.catch((err) => {
      console.warn('[closeFault] Çevrimdışı kuyruk senkronizasyon uyarısı:', err);
    });
  } else {
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    try {
      const timedOut = await Promise.race([
        commitPromise.then(() => false),
        new Promise<boolean>((resolve) => {
          timeoutHandle = setTimeout(() => resolve(true), 5000);
        }),
      ]);
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
      if (timedOut) {
        queuedOffline = true;
        void commitPromise.catch((err) => {
          console.warn('[closeFault] Gecikmeli senkronizasyon uyarısı:', err);
        });
      }
    } catch (error) {
      if (timeoutHandle !== undefined) clearTimeout(timeoutHandle);
      if (isOfflineOrNetworkError(error)) {
        queuedOffline = true;
      } else {
        handleFirestoreError(error, OperationType.WRITE, `arizalar/${liveFault.id}`);
      }
    }
  }

  // Keep local operators cache immediately unlocked even while offline
  if (unlockIds.size > 0 || operator.id) {
    const localUnlockIds = new Set(unlockIds);
    if (operator.id) localUnlockIds.add(operator.id);
    updateOperatorsCacheAndNotify((prev) =>
      prev.map((op) => (localUnlockIds.has(op.id) ? { ...op, ...clearedLock } : op)),
    );
  }

  // Background operator_logs Sheets sync when online
  const resolvedWebhook = resolveSheetsWebhookUrl(sheetsWebhookUrl);
  if (!queuedOffline && resolvedWebhook && createdForSheet.length > 0) {
    syncOperatorLogsToSheetsInBackground(resolvedWebhook, createdForSheet);
  }

  invalidateLogsCache();

  return {
    sheetSynced,
    sheetError,
    closedHelpersCount: liveFault.helpers.length,
    processedHelpersCount: helperPerformanceEntries.length,
    queuedOffline,
  };
}

// ==================== ADMIN & OPERATOR ACCOUNTS ====================

export function makeOperatorSlugId(name: string): string {
  const trMap: Record<string, string> = {
    ç: 'c',
    Ç: 'c',
    ğ: 'g',
    Ğ: 'g',
    ı: 'i',
    İ: 'i',
    ö: 'o',
    Ö: 'o',
    ş: 's',
    Ş: 's',
    ü: 'u',
    Ü: 'u',
  };
  const ascii = name
    .trim()
    .split('')
    .map((ch) => trMap[ch] ?? ch)
    .join('')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `op-${ascii || 'personel'}`.slice(0, 80);
}

export async function createOperatorProfile(input: {
  name: string;
  pin: string;
  discipline: Discipline;
  role: OperatorRole;
  photoUrl?: string;
}): Promise<MaintenanceOperator> {
  const pinHash = await hashPin(input.pin);
  const opId = makeOperatorSlugId(input.name);
  const path = `bakimOplari/${opId}`;
  try {
    await setDoc(doc(db, 'bakimOplari', opId), {
      name: input.name.trim(),
      pinHash,
      discipline: input.discipline,
      role: input.role,
      photoUrl: input.photoUrl?.trim() || null,
      activeFaultId: null,
      activeFaultMachine: null,
      activeRole: null,
      activeJobKind: null,
      qrBypassUntil: null,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
  const created: MaintenanceOperator = {
    id: opId,
    name: input.name.trim(),
    pinHash,
    discipline: input.discipline,
    role: input.role,
    photoUrl: input.photoUrl?.trim() || null,
    activeFaultId: null,
    activeFaultMachine: null,
    activeRole: null,
    activeJobKind: null,
    qrBypassUntil: null,
  };
  updateOperatorsCacheAndNotify((prev) => [...prev.filter((o) => o.id !== opId), created]);
  return created;
}

function resolvePreservedDiscipline(
  existingDiscipline: Discipline | undefined,
  sheetDiscipline: Discipline,
): Discipline {
  if (sheetDiscipline === 'Mekanik' || sheetDiscipline === 'Elektrik') {
    return sheetDiscipline;
  }
  if (existingDiscipline === 'Mekanik' || existingDiscipline === 'Elektrik') {
    return existingDiscipline;
  }
  return sheetDiscipline;
}

export async function resolveOperatorByPin(
  pin: string,
  firestoreOperators: MaintenanceOperator[],
): Promise<{
  operator: MaintenanceOperator | null;
  liveVeri: Awaited<ReturnType<typeof fetchLiveVeriSheet>> | null;
}> {
  const cleaned = pin.trim();
  if (cleaned.length < 3) return { operator: null, liveVeri: null };
  const hashed = await hashPin(cleaned);

  // 1. LIVE source of truth: fetch Google Sheets "veri" tab (OP İSİLERİ, şifre, YETKİ, FOTO)
  const liveVeri = await fetchLiveVeriSheet(DEFAULT_SPREADSHEET_ID);

  if (liveVeri.source === 'sheets' && liveVeri.sheetOperators.length > 0) {
    const matchedSeed = liveVeri.sheetOperators.find((item) => item.pin.trim() === cleaned);
    if (matchedSeed) {
      const opId = makeOperatorSlugId(matchedSeed.name);
      const existing = firestoreOperators.find((o) => o.id === opId);
      const effectiveDiscipline = resolvePreservedDiscipline(
        existing?.discipline,
        matchedSeed.discipline,
      );
      const updatedOp: MaintenanceOperator = {
        id: opId,
        name: matchedSeed.name.trim(),
        pinHash: hashed,
        discipline: effectiveDiscipline,
        role: matchedSeed.role,
        photoUrl: matchedSeed.photoUrl?.trim() || existing?.photoUrl || null,
        activeFaultId: existing?.activeFaultId ?? null,
        activeFaultMachine: existing?.activeFaultMachine ?? null,
        activeRole: existing?.activeRole ?? null,
        activeJobKind: existing?.activeJobKind ?? null,
        qrBypassUntil: existing?.qrBypassUntil ?? null,
      };

      const needsWrite =
        !existing ||
        existing.pinHash !== hashed ||
        existing.name !== updatedOp.name ||
        existing.role !== updatedOp.role ||
        existing.discipline !== updatedOp.discipline ||
        (existing.photoUrl ?? null) !== (updatedOp.photoUrl ?? null);

      if (needsWrite) {
        try {
          await setDoc(
            doc(db, 'bakimOplari', opId),
            {
              name: updatedOp.name,
              pinHash: hashed,
              discipline: updatedOp.discipline,
              role: updatedOp.role,
              photoUrl: updatedOp.photoUrl ?? null,
              updatedAt: serverTimestamp(),
              ...(!existing
                ? {
                    activeFaultId: null,
                    activeFaultMachine: null,
                    activeRole: null,
                    activeJobKind: null,
                    qrBypassUntil: null,
                    createdAt: serverTimestamp(),
                  }
                : {}),
            },
            { merge: true },
          );
          updateOperatorsCacheAndNotify((prev) => [
            ...prev.filter((o) => o.id !== opId),
            updatedOp,
          ]);
        } catch {
          // Non-fatal if offline; operator can still work locally
        }
      }
      return { operator: updatedOp, liveVeri };
    }

    // If PIN didn't match anyone in the live "veri" sheet:
    // ONLY allow Firestore-only custom operators that are NOT listed in "veri"
    // (so if someone's password in "veri" was changed, their old password is immediately rejected!)
    const sheetNameSet = new Set(
      liveVeri.sheetOperators.map((s) => s.name.trim().toLocaleUpperCase('tr-TR')),
    );
    const firestoreOnlyMatch = firestoreOperators.find(
      (op) =>
        op.pinHash === hashed && !sheetNameSet.has(op.name.trim().toLocaleUpperCase('tr-TR')),
    );
    return { operator: firestoreOnlyMatch ?? null, liveVeri };
  }

  // 2. Offline fallback (Google Sheets unreachable): verify strictly against Firestore bakimOplari SHA-256 pinHash records
  const fromFirestore = firestoreOperators.find((op) => op.pinHash === hashed);
  if (fromFirestore) return { operator: fromFirestore, liveVeri: null };

  return { operator: null, liveVeri: null };
}

export async function syncOperatorsFromVeriSheet(
  seeds: SheetOperatorSeed[],
  existingOperators: MaintenanceOperator[],
): Promise<{ total: number; updated: number }> {
  let updated = 0;
  const updatedById = new Map<string, MaintenanceOperator>();
  for (const seed of seeds) {
    const opId = makeOperatorSlugId(seed.name);
    const existing = existingOperators.find((o) => o.id === opId);
    const pinHash = await hashPin(seed.pin.trim());
    const nextPhoto = seed.photoUrl?.trim() || existing?.photoUrl || null;
    const nextName = seed.name.trim();
    const nextDiscipline = resolvePreservedDiscipline(existing?.discipline, seed.discipline);

    const unchanged =
      existing &&
      existing.name === nextName &&
      existing.pinHash === pinHash &&
      existing.discipline === nextDiscipline &&
      existing.role === seed.role &&
      (existing.photoUrl ?? null) === nextPhoto;

    if (unchanged) continue;

    const path = `bakimOplari/${opId}`;
    try {
      await setDoc(
        doc(db, 'bakimOplari', opId),
        {
          name: nextName,
          pinHash,
          discipline: nextDiscipline,
          role: seed.role,
          photoUrl: nextPhoto,
          updatedAt: serverTimestamp(),
          ...(!existing
            ? {
                activeFaultId: null,
                activeFaultMachine: null,
                activeRole: null,
                activeJobKind: null,
                qrBypassUntil: null,
                createdAt: serverTimestamp(),
              }
            : {}),
        },
        { merge: true },
      );
      updated += 1;
      updatedById.set(opId, {
        id: opId,
        name: nextName,
        pinHash,
        discipline: nextDiscipline,
        role: seed.role,
        photoUrl: nextPhoto,
        activeFaultId: existing?.activeFaultId ?? null,
        activeFaultMachine: existing?.activeFaultMachine ?? null,
        activeRole: existing?.activeRole ?? null,
        activeJobKind: existing?.activeJobKind ?? null,
        qrBypassUntil: existing?.qrBypassUntil ?? null,
      });
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, path);
    }
  }
  if (updatedById.size > 0) {
    updateOperatorsCacheAndNotify((prev) => {
      const base = prev.length > 0 ? prev : existingOperators;
      const merged = new Map<string, MaintenanceOperator>();
      for (const op of base) merged.set(op.id, op);
      for (const [id, op] of updatedById.entries()) merged.set(id, op);
      return Array.from(merged.values());
    });
  }
  return { total: seeds.length, updated };
}

export async function setOperatorDiscipline(
  opId: string,
  discipline: Discipline,
): Promise<void> {
  const path = `bakimOplari/${opId}`;
  try {
    await updateDoc(doc(db, 'bakimOplari', opId), {
      discipline,
      updatedAt: serverTimestamp(),
    });
    updateOperatorsCacheAndNotify((prev) =>
      prev.map((op) => (op.id === opId ? { ...op, discipline } : op)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteOperatorProfile(opId: string): Promise<void> {
  const path = `bakimOplari/${opId}`;
  try {
    await deleteDoc(doc(db, 'bakimOplari', opId));
    updateOperatorsCacheAndNotify((prev) => prev.filter((op) => op.id !== opId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function forceUnlockOperator(
  opId: string,
  operator?: MaintenanceOperator | null,
  activeFaults?: FaultRecord[],
  allOperators?: MaintenanceOperator[],
  logSettings: LogDurationSettings = DEFAULT_LOG_DURATION_SETTINGS,
  sheetsWebhookUrl?: string | null,
): Promise<void> {
  const targetOp = operator ?? allOperators?.find((op) => op.id === opId) ?? null;

  if (targetOp && Array.isArray(activeFaults) && activeFaults.length > 0) {
    const opsList = allOperators && allOperators.length > 0 ? allOperators : [targetOp];
    for (const f of activeFaults) {
      if (f.status === 'Kapandı') continue;

      const isPrimaryOnFault = sameOperatorName(f.assignedTo, targetOp.name);
      const isHelperOnFault = f.helpers.some((h) => sameOperatorName(h, targetOp.name));
      const hasPausedEntry = Object.keys(f.pausedOperators ?? {}).some((k) =>
        sameOperatorName(k, targetOp.name),
      );

      if (!isPrimaryOnFault && !isHelperOnFault && !hasPausedEntry) continue;

      if (isPrimaryOnFault) {
        if (f.status === 'Müdahalede' || f.status === 'Duraklatıldı') {
          try {
            await applyFaultPauseVariation(
              f,
              targetOp,
              opsList,
              'handover',
              'Admin kilit açma ile devredildi',
              logSettings,
              sheetsWebhookUrl ?? null,
            );
            continue;
          } catch {
            // Fall back to direct fault cleanup below
          }
        }
        const nextPaused: Record<string, { reason: BreakPauseReason; startedAt: string }> = {};
        for (const [k, v] of Object.entries(f.pausedOperators ?? {})) {
          if (!sameOperatorName(k, targetOp.name)) nextPaused[k] = v;
        }
        try {
          await updateDoc(doc(db, 'arizalar', f.id), {
            status: 'Arıza Devri',
            assignedTo: null,
            activeStartedAt: null,
            breakPausedAt: null,
            breakReason: null,
            pausedOperators: nextPaused,
            updatedAt: serverTimestamp(),
          });
          recordFirestoreWrites(1);
        } catch {
          // Proceed to unlock operator document
        }
      } else if (isHelperOnFault) {
        try {
          await leaveFaultAsHelper(
            f,
            targetOp,
            logSettings,
            opsList,
            sheetsWebhookUrl ?? null,
          );
        } catch {
          // Proceed to unlock operator document
        }
      } else if (hasPausedEntry) {
        const nextPaused: Record<string, { reason: BreakPauseReason; startedAt: string }> = {};
        for (const [k, v] of Object.entries(f.pausedOperators ?? {})) {
          if (!sameOperatorName(k, targetOp.name)) nextPaused[k] = v;
        }
        try {
          await updateDoc(doc(db, 'arizalar', f.id), {
            pausedOperators: nextPaused,
            updatedAt: serverTimestamp(),
          });
          recordFirestoreWrites(1);
        } catch {
          // Proceed to unlock operator document
        }
      }
    }
  }

  if (targetOp) {
    await releaseOperatorLocksByName(targetOp, allOperators);
  } else {
    await setOperatorLock(opId, {
      activeFaultId: null,
      activeFaultMachine: null,
      activeRole: null,
      activeJobKind: null,
    });
  }
}

export async function setOperatorQrBypass(
  opId: string,
  preset: QrBypassPreset,
): Promise<string | null> {
  const value = computeQrBypassUntilValue(preset);
  const path = `bakimOplari/${opId}`;
  try {
    await updateDoc(doc(db, 'bakimOplari', opId), {
      qrBypassUntil: value,
      updatedAt: serverTimestamp(),
    });
    updateOperatorsCacheAndNotify((prev) =>
      prev.map((op) => (op.id === opId ? { ...op, qrBypassUntil: value } : op)),
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
  return value;
}

export async function setAllOperatorsQrBypass(
  operators: MaintenanceOperator[],
  preset: QrBypassPreset,
): Promise<number> {
  const value = computeQrBypassUntilValue(preset);
  const targets = operators.filter((op) => op.role !== 'admin' && op.discipline !== 'Admin');
  let count = 0;
  const updatedIds = new Set<string>();
  for (const op of targets) {
    const path = `bakimOplari/${op.id}`;
    try {
      await updateDoc(doc(db, 'bakimOplari', op.id), {
        qrBypassUntil: value,
        updatedAt: serverTimestamp(),
      });
      count += 1;
      updatedIds.add(op.id);
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, path);
    }
  }
  if (updatedIds.size > 0) {
    updateOperatorsCacheAndNotify((prev) => {
      const base = prev.length > 0 ? prev : operators;
      return base.map((op) => (updatedIds.has(op.id) ? { ...op, qrBypassUntil: value } : op));
    });
  }
  return count;
}

export async function assignFaultTeamByAdmin(
  faultId: string,
  operatorNames: string[],
  adminName: string,
): Promise<string[]> {
  const seen = new Set<string>();
  const cleanedTeam: string[] = [];
  for (const name of operatorNames) {
    const trimmed = (name || '').trim();
    const key = normalizeOperatorName(trimmed);
    if (trimmed && key && !seen.has(key)) {
      seen.add(key);
      cleanedTeam.push(trimmed);
    }
  }
  const path = `arizalar/${faultId}`;
  try {
    await updateDoc(doc(db, 'arizalar', faultId), {
      preAssignedTo: cleanedTeam[0] ?? null,
      preAssignedTeam: cleanedTeam,
      assignedByAdmin: cleanedTeam.length > 0 ? adminName : null,
      updatedAt: serverTimestamp(),
    });
    recordFirestoreWrites(1);
    return cleanedTeam;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
    throw error;
  }
}

export async function assignFaultByAdmin(
  faultId: string,
  operatorName: string | null,
  adminName: string,
): Promise<void> {
  await assignFaultTeamByAdmin(faultId, operatorName ? [operatorName] : [], adminName);
}

/**
 * Initiates a multi-operator close approval request:
 * - Freezes working timers immediately (saves active primary & helper segments with pendingPerformanceLog: true)
 * - Closes & day-splits any open breaks
 * - Unlocks all operators atomically so requester & team can handle other urgent work while waiting
 * - Auto-approves requester; sets all other required team members to 'pending'
 */
export async function requestCloseApproval(
  fault: FaultRecord,
  requester: MaintenanceOperator,
  allOperators: MaintenanceOperator[],
  input: CloseFaultInput,
): Promise<{
  requiredOperators: string[];
  closeApproval: CloseApprovalRequest;
}> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  const liveSnap = await getDoc(doc(db, 'arizalar', fault.id));
  recordFirestoreReads(1, 'arizalar', false);
  if (!liveSnap.exists()) {
    await releaseOperatorLocksByName(requester, allOperators);
    throw new Error('Bu arıza daha önce kapatılmış veya silinmiş; iş kilidiniz temizlendi.');
  }
  const liveFault = normalizeFaultDoc(liveSnap.id, liveSnap.data() as Record<string, unknown>);
  if (liveFault.status === 'Kapandı') {
    await releaseOperatorLocksByName(requester, allOperators);
    throw new Error('Bu arıza zaten kapatılmış; iş kilidiniz temizlendi.');
  }
  if (liveFault.status === 'Kapatma Onayı Bekliyor') {
    throw new Error('Bu arıza için zaten bekleyen bir kapatma onayı bulunuyor.');
  }
  const isAdminOp = requester.role === 'admin' || requester.discipline === 'Admin';
  if (!isAdminOp && !sameOperatorName(liveFault.assignedTo, requester.name)) {
    await releaseOperatorLocksByName(requester, allOperators);
    throw new Error('Bu arıza artık başka bir operatör üzerinde görünüyor; işlem iptal edildi.');
  }

  const team = getEffectiveAssignedTeam(liveFault);
  if (team.length < 2) {
    throw new Error('Çoklu kapatma onayı yalnızca 2 veya daha fazla görevli atandığında gerekir.');
  }

  const now = new Date();
  const nowIso = now.toISOString();

  // Build requiredOperators list (include requester if not already present so approvals map is consistent)
  const requiredOperators: string[] = [...team];
  if (!requiredOperators.some((n) => sameOperatorName(n, requester.name))) {
    requiredOperators.push(requester.name);
  }

  // Freeze active primary & helper segments with pendingPerformanceLog: true (approval wait time never counted)
  const newSegments: InterventionEntry[] = [];
  const isPrimaryPaused = liveFault.assignedTo
    ? isOperatorBreakPausedOnFault(liveFault, liveFault.assignedTo)
    : true;
  if (liveFault.assignedTo && !isPrimaryPaused) {
    const primaryStart = liveFault.activeStartedAt ?? liveFault.startedAt ?? now;
    const elapsedMs = Math.max(0, now.getTime() - primaryStart.getTime());
    if (elapsedMs > 0) {
      newSegments.push({
        operator: liveFault.assignedTo,
        role: 'Ana Operatör',
        action: 'KAPATMA ONAYI BEKLENİYOR',
        minutes: Math.round(elapsedMs / 60000),
        startedAt: primaryStart.toISOString(),
        endedAt: nowIso,
        pendingPerformanceLog: true,
      });
    }
  }
  for (const helperName of liveFault.helpers) {
    if (isOperatorBreakPausedOnFault(liveFault, helperName)) continue;
    const joinedAt = resolveHelperJoinedAt(liveFault.helperJoinedAt, helperName) ?? now;
    const elapsedMs = Math.max(0, now.getTime() - joinedAt.getTime());
    if (elapsedMs > 0) {
      newSegments.push({
        operator: helperName,
        role: 'Yardımcı',
        action: 'YARDIMCI OLDU',
        minutes: Math.round(elapsedMs / 60000),
        startedAt: joinedAt.toISOString(),
        endedAt: nowIso,
        pendingPerformanceLog: true,
      });
    }
  }

  // Close open breaks cleanly so break timers stop immediately
  const closedBreakWrites: { operator: string; reason: string; startedAt: string; minutes: number }[] = [];
  const loggedBreakOpKeys = new Set<string>();
  const nextBreakLogs = liveFault.breakLogs.map((b) => {
    if (b.resumedAt) return b;
    const mins = diffMinutes(toDateOrNull(b.startedAt), now);
    if (mins > 0) {
      if (b.operator) {
        const key = normalizeOperatorName(b.operator);
        if (key) loggedBreakOpKeys.add(key);
        closedBreakWrites.push({
          operator: b.operator,
          reason: b.reason,
          startedAt: b.startedAt,
          minutes: mins,
        });
      } else {
        const participants = [liveFault.assignedTo, ...liveFault.helpers].filter(
          (n): n is string => Boolean(n && n.trim()),
        );
        for (const p of participants) {
          if (hasHelperExitedBreak(b.helperExitedAt, p)) continue;
          const key = normalizeOperatorName(p);
          if (key) loggedBreakOpKeys.add(key);
          closedBreakWrites.push({
            operator: p,
            reason: b.reason,
            startedAt: b.startedAt,
            minutes: mins,
          });
        }
      }
    }
    return {
      ...b,
      resumedAt: nowIso,
      minutes: mins,
    };
  });
  for (const [pausedOpName, info] of Object.entries(liveFault.pausedOperators ?? {})) {
    const key = normalizeOperatorName(pausedOpName);
    if (!key || loggedBreakOpKeys.has(key)) continue;
    const mins = diffMinutes(toDateOrNull(info.startedAt), now);
    if (mins > 0) {
      loggedBreakOpKeys.add(key);
      closedBreakWrites.push({
        operator: pausedOpName,
        reason: info.reason,
        startedAt: info.startedAt,
        minutes: mins,
      });
    }
  }

  const nextInterventions = [...liveFault.interventions, ...newSegments];
  const nextSummary = computeOperatorSummary(nextInterventions);

  const approvals: Record<string, CloseApprovalEntry> = {};
  for (const opName of requiredOperators) {
    const isRequester = sameOperatorName(opName, requester.name);
    approvals[normalizeOperatorName(opName)] = {
      name: opName,
      status: isRequester ? 'approved' : 'pending',
      respondedAt: isRequester ? nowIso : null,
    };
  }

  const closeApproval: CloseApprovalRequest = {
    requestedBy: requester.name,
    requestedAt: nowIso,
    faultReason: input.faultReason,
    downtimeReason: input.downtimeReason,
    workDone: input.workDone.trim(),
    replacedParts: input.replacedParts.trim(),
    requiredOperators,
    approvals,
    closingBy: null,
  };

  // Unlock all participating operators atomically so they can take urgent jobs while waiting
  const knownOperatorIds = new Set(allOperators.map((op) => op.id));
  const unlockIds = new Set<string>();
  if (requester.id && knownOperatorIds.has(requester.id)) unlockIds.add(requester.id);
  for (const op of allOperators) {
    if (
      op.id === requester.id ||
      sameOperatorName(op.name, requester.name) ||
      sameOperatorName(op.name, liveFault.assignedTo) ||
      op.activeFaultId === liveFault.id ||
      liveFault.helpers.some((h) => sameOperatorName(h, op.name))
    ) {
      unlockIds.add(op.id);
    }
  }
  const clearedLock = {
    activeFaultId: null,
    activeFaultMachine: null,
    activeRole: null,
    activeJobKind: null,
  };

  const batch = writeBatch(db);
  let writes = 0;

  batch.update(doc(db, 'arizalar', liveFault.id), {
    status: 'Kapatma Onayı Bekliyor',
    assignedTo: null,
    activeStartedAt: null,
    breakPausedAt: null,
    breakReason: null,
    pausedOperators: {},
    helpers: [],
    helperJoinedAt: {},
    breakLogs: nextBreakLogs,
    interventions: nextInterventions,
    operatorDurationSummary: nextSummary,
    closeApproval,
    updatedAt: serverTimestamp(),
  });
  writes += 1;

  for (const cbw of closedBreakWrites) {
    const actionLabel = cbw.reason.toLocaleUpperCase('tr-TR').includes('YEMEK')
      ? 'YEMEK MOLASI'
      : 'ÇAY MOLASI';
    const breakSlices = splitBreakDurationByDay(toDateOrNull(cbw.startedAt), now, cbw.minutes);
    for (const slice of breakSlices) {
      const breakRef = doc(collection(db, 'performansLoglari'));
      batch.set(breakRef, {
        operator: cbw.operator,
        role: 'Mola',
        minutes: slice.minutes,
        machine: liveFault.machine,
        costCenter: liveFault.costCenter,
        jobType: liveFault.jobType,
        action: actionLabel,
        shift: liveFault.shift,
        faultId: liveFault.id,
        jobCount: 0,
        sheetSynced: false,
        createdAt: slice.isHistorical ? Timestamp.fromDate(slice.endedAt) : serverTimestamp(),
      });
      writes += 1;
    }
  }

  for (const opId of unlockIds) {
    batch.update(doc(db, 'bakimOplari', opId), {
      ...clearedLock,
      updatedAt: serverTimestamp(),
    });
    writes += 1;
  }

  try {
    await batch.commit();
    recordFirestoreWrites(writes);
    if (unlockIds.size > 0) {
      updateOperatorsCacheAndNotify((prev) =>
        prev.map((op) => (unlockIds.has(op.id) ? { ...op, ...clearedLock } : op)),
      );
    }
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    handleFirestoreError(error, OperationType.UPDATE, `arizalar/${liveFault.id}`);
  }

  invalidateLogsCache();
  return { requiredOperators, closeApproval };
}

/**
 * Responds to a pending multi-operator close approval request (NO QR required).
 * - Supports approving/rejecting on behalf of another operator (Admin only).
 * - Supports Admin Force-Close (`adminForceClose: true`).
 * - Reject requires a note and automatically posts to Ekip Mesajları (`mesajlar`).
 * - Final approval atomically claims closure via runTransaction and archives using the frozen request timestamp.
 */
export async function respondCloseApproval(input: {
  fault: FaultRecord;
  actor: MaintenanceOperator;
  allOperators: MaintenanceOperator[];
  decision: 'approve' | 'reject';
  note?: string;
  targetOperatorName?: string;
  adminForceClose?: boolean;
  sheetsWebhookUrl?: string | null;
  logSettings?: LogDurationSettings;
}): Promise<{
  outcome: 'closed' | 'approved-waiting' | 'rejected' | 'already-closed' | 'cancelled';
  pendingOperators?: string[];
  sheetSynced?: boolean;
  sheetError?: string;
}> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  const { fault, actor, allOperators, decision } = input;
  const isAdmin = actor.role === 'admin' || actor.discipline === 'Admin';
  const targetName = (input.targetOperatorName || actor.name).trim();
  const isOnBehalf = isAdmin && !sameOperatorName(targetName, actor.name);
  const cleanNote = (input.note ?? '').trim().replace(/\s+/g, ' ').slice(0, 300);

  if (decision === 'reject' && cleanNote.length < 3) {
    throw new Error('Reddetme nedeni için en az 3 karakter açıklama yazın.');
  }

  const nowIso = new Date().toISOString();
  const faultRef = doc(db, 'arizalar', fault.id);

  let txResult: {
    outcome: 'close-now' | 'approved-waiting' | 'rejected' | 'already-closed' | 'cancelled';
    pendingOperators: string[];
    liveFault?: FaultRecord;
    approval?: CloseApprovalRequest;
  };

  try {
    txResult = await runTransaction(db, async (tx) => {
      const snap = await tx.get(faultRef);
      if (!snap.exists()) {
        return { outcome: 'already-closed' as const, pendingOperators: [] };
      }
      const liveFault = normalizeFaultDoc(snap.id, snap.data() as Record<string, unknown>);
      if (liveFault.status === 'Kapandı') {
        return { outcome: 'already-closed' as const, pendingOperators: [] };
      }
      if (liveFault.status !== 'Kapatma Onayı Bekliyor' || !liveFault.closeApproval) {
        return { outcome: 'cancelled' as const, pendingOperators: [] };
      }
      const approval = liveFault.closeApproval;
      if (approval.closingBy) {
        return { outcome: 'already-closed' as const, pendingOperators: [] };
      }

      if (!isAdmin && !approval.requiredOperators.some((n) => sameOperatorName(n, actor.name))) {
        throw new Error('Bu arızanın kapatma onay listesinde yer almıyorsunuz.');
      }

      if (decision === 'reject') {
        const actorLabel = isOnBehalf
          ? `${formatShortOperatorName(targetName)} (Admin: ${formatShortOperatorName(actor.name)})`
          : formatShortOperatorName(actor.name);
        tx.update(faultRef, {
          status: 'Arıza Devri',
          closeApproval: null,
          handoverNote: `${actorLabel} kapatma onayını reddetti: ${cleanNote}`,
          updatedAt: serverTimestamp(),
        });
        return {
          outcome: 'rejected' as const,
          pendingOperators: [],
          liveFault,
          approval,
        };
      }

      const nextApprovals: Record<string, CloseApprovalEntry> = { ...approval.approvals };
      if (input.adminForceClose && isAdmin) {
        for (const opName of approval.requiredOperators) {
          const key = normalizeOperatorName(opName);
          if (nextApprovals[key]?.status !== 'approved') {
            nextApprovals[key] = {
              name: opName,
              status: 'approved',
              respondedAt: nowIso,
              note: `Admin (${formatShortOperatorName(actor.name)}) tarafından onaylandı`,
            };
          }
        }
      } else {
        const targetKey = normalizeOperatorName(targetName);
        nextApprovals[targetKey] = {
          name: targetName,
          status: 'approved',
          respondedAt: nowIso,
          ...(isOnBehalf ? { note: `Admin (${formatShortOperatorName(actor.name)}) yerine onayladı` } : {}),
        };
      }

      const pendingOperators = approval.requiredOperators.filter(
        (opName) => nextApprovals[normalizeOperatorName(opName)]?.status !== 'approved',
      );

      if (pendingOperators.length > 0) {
        tx.update(faultRef, {
          closeApproval: {
            ...approval,
            approvals: nextApprovals,
          },
          updatedAt: serverTimestamp(),
        });
        return {
          outcome: 'approved-waiting' as const,
          pendingOperators,
          liveFault,
          approval: { ...approval, approvals: nextApprovals },
        };
      }

      // All required operators approved! Claim atomic closure inside transaction.
      tx.update(faultRef, {
        closeApproval: {
          ...approval,
          approvals: nextApprovals,
          closingBy: actor.name,
        },
        updatedAt: serverTimestamp(),
      });

      return {
        outcome: 'close-now' as const,
        pendingOperators: [],
        liveFault: {
          ...liveFault,
          closeApproval: {
            ...approval,
            approvals: nextApprovals,
            closingBy: actor.name,
          },
        },
        approval: {
          ...approval,
          approvals: nextApprovals,
          closingBy: actor.name,
        },
      };
    });
  } catch (error) {
    if (isOfflineOrNetworkError(error)) {
      throw new Error(OFFLINE_ACTION_ERROR);
    }
    throw error;
  }

  if (txResult.outcome === 'rejected' && txResult.liveFault) {
    const msgPrefix = isOnBehalf
      ? `${formatShortOperatorName(targetName)} adına (${formatShortOperatorName(actor.name)})`
      : formatShortOperatorName(actor.name);
    const msgText = `${msgPrefix} "${txResult.liveFault.machine}" arızasının kapatılmasına HAYIR dedi: ${cleanNote}`;
    try {
      await sendTeamMessage({
        senderName: actor.name,
        senderDiscipline: actor.discipline,
        senderUid: actor.id,
        text: msgText,
        machine: txResult.liveFault.machine,
        faultId: txResult.liveFault.id,
      });
    } catch {
      // Non-fatal if chat log write fails
    }
    return { outcome: 'rejected' };
  }

  if (txResult.outcome === 'approved-waiting') {
    return { outcome: 'approved-waiting', pendingOperators: txResult.pendingOperators };
  }

  if (txResult.outcome === 'already-closed') {
    return { outcome: 'already-closed' };
  }

  if (txResult.outcome === 'cancelled') {
    return { outcome: 'cancelled' };
  }

  // Final approval won closure claim: archive & delete using the frozen requestedAt timestamp
  const approval = txResult.approval!;
  const liveFault = txResult.liveFault!;
  const requesterOp =
    allOperators.find((op) => sameOperatorName(op.name, approval.requestedBy)) ?? actor;
  const frozenDate = toDateOrNull(approval.requestedAt) ?? new Date();

  const closeRes = await closeFaultArchiveToSheetsAndDelete(
    liveFault,
    requesterOp,
    allOperators,
    {
      faultReason: approval.faultReason,
      downtimeReason: approval.downtimeReason,
      workDone: approval.workDone,
      replacedParts: approval.replacedParts,
    },
    input.sheetsWebhookUrl ?? null,
    input.logSettings ?? DEFAULT_LOG_DURATION_SETTINGS,
    {
      skipOwnerCheck: true,
      frozenAt: frozenDate,
      flushAllPendingPrimary: true,
    },
  );

  return {
    outcome: 'closed',
    sheetSynced: closeRes.sheetSynced,
    sheetError: closeRes.sheetError,
  };
}

/**
 * Admin ("Süreci Sonlandır") or original requester cancels a pending close approval request.
 * Frozen work segments remain intact and the fault returns to 'Arıza Devri'.
 */
export async function cancelCloseApprovalRequest(
  fault: FaultRecord,
  actor: MaintenanceOperator,
): Promise<void> {
  if (isDeviceOffline()) {
    throw new Error(OFFLINE_ACTION_ERROR);
  }
  const isAdmin = actor.role === 'admin' || actor.discipline === 'Admin';
  const faultRef = doc(db, 'arizalar', fault.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(faultRef);
    if (!snap.exists()) return;
    const liveFault = normalizeFaultDoc(snap.id, snap.data() as Record<string, unknown>);
    if (liveFault.status !== 'Kapatma Onayı Bekliyor' || !liveFault.closeApproval) return;
    if (!isAdmin && !sameOperatorName(liveFault.closeApproval.requestedBy, actor.name)) {
      throw new Error('Bu onay sürecini yalnızca kapatma isteyen kişi veya Admin sonlandırabilir.');
    }
    tx.update(faultRef, {
      status: 'Arıza Devri',
      closeApproval: null,
      handoverNote: `${formatShortOperatorName(actor.name)} kapatma onayı sürecini sonlandırdı.`,
      updatedAt: serverTimestamp(),
    });
  });
}

export async function deleteFaultByAdmin(
  fault: FaultRecord,
  allOperators: MaintenanceOperator[],
): Promise<void> {
  const liveFault = (await fetchLiveFaultOrFallback(fault)) ?? fault;

  // Release any operators currently locked to this fault (active OR break-paused) so nobody stays stuck
  const isLockedFaultStatus =
    liveFault.status === 'Müdahalede' || liveFault.status === 'Duraklatıldı';
  const opsToUnlock = allOperators.filter(
    (op) =>
      op.activeFaultId === liveFault.id ||
      (isLockedFaultStatus &&
        (sameOperatorName(op.name, liveFault.assignedTo) ||
          liveFault.helpers.some((h) => sameOperatorName(h, op.name)))),
  );
  for (const op of opsToUnlock) {
    await setOperatorLock(op.id, {
      activeFaultId: null,
      activeFaultMachine: null,
      activeRole: null,
      activeJobKind: null,
    });
  }

  const path = `arizalar/${liveFault.id}`;
  try {
    await deleteDoc(doc(db, 'arizalar', liveFault.id));
  } catch (error) {
    if (!isFirestoreNotFoundError(error)) {
      handleFirestoreError(error, OperationType.DELETE, path);
    }
  }
}

// ==================== PLANNED MAINTENANCE ====================

export async function createPlannedOrderByAdmin(input: {
  machine: string;
  costCenter: string;
  title: string;
  period: PlannedMaintenanceOrder['period'];
  dueDate: string;
  preAssignedTo: string | null;
  assignedByAdmin: string;
  checklistLabels: string[];
  notes?: string;
}): Promise<void> {
  const path = 'planliBakimlar';
  const checklist: ChecklistItem[] = input.checklistLabels
    .map((l) => l.trim())
    .filter(Boolean)
    .map((label, idx) => ({
      id: `chk-${Date.now()}-${idx}`,
      label,
      done: false,
    }));

  try {
    await addDoc(collection(db, path), {
      machine: input.machine.trim(),
      costCenter: input.costCenter.trim(),
      title: input.title.trim(),
      period: input.period,
      jobType: 'PLANLI BAKIM',
      status: 'Planlı Bakım',
      preAssignedTo: input.preAssignedTo,
      assignedByAdmin: input.preAssignedTo ? input.assignedByAdmin : null,
      assignedTo: null,
      startedAt: null,
      dueDate: input.dueDate,
      nextPlannedDate: '',
      notes: input.notes?.trim() ?? '',
      checklist,
      interventions: [],
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function assignPlannedOrderByAdmin(
  orderId: string,
  operatorName: string | null,
  adminName: string,
): Promise<void> {
  const path = `planliBakimlar/${orderId}`;
  try {
    await updateDoc(doc(db, 'planliBakimlar', orderId), {
      preAssignedTo: operatorName,
      assignedByAdmin: operatorName ? adminName : null,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function startPlannedOrderWithQr(
  order: PlannedMaintenanceOrder,
  operator: MaintenanceOperator,
): Promise<void> {
  if (operator.activeFaultId && operator.activeFaultId !== order.id) {
    throw new Error(
      `Tek Aktif İş Kilidi: Şu an "${operator.activeFaultMachine ?? 'başka bir iş'}" üzerinde aktif göreviniz var.`,
    );
  }
  const path = `planliBakimlar/${order.id}`;
  try {
    await updateDoc(doc(db, 'planliBakimlar', order.id), {
      status: 'Müdahalede',
      assignedTo: operator.name,
      startedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await setOperatorLock(operator.id, {
    activeFaultId: order.id,
    activeFaultMachine: `${order.machine} (Planlı)`,
    activeRole: 'primary',
    activeJobKind: 'planned',
  });
}

export async function togglePlannedChecklistItem(
  order: PlannedMaintenanceOrder,
  itemId: string,
): Promise<void> {
  const nextChecklist = order.checklist.map((item) =>
    item.id === itemId ? { ...item, done: !item.done } : item,
  );
  const path = `planliBakimlar/${order.id}`;
  try {
    await updateDoc(doc(db, 'planliBakimlar', order.id), {
      checklist: nextChecklist,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function pausePlannedOrderForUrgent(
  order: PlannedMaintenanceOrder,
  operator: MaintenanceOperator,
): Promise<void> {
  const now = new Date();
  const mins = diffMinutes(order.startedAt, now);
  const entry: InterventionEntry = {
    operator: operator.name,
    role: 'Ana Operatör',
    action: 'PLANLI BAKIM DURAKLATILDI (ACİL ARIZA)',
    minutes: mins,
    ...(order.startedAt ? { startedAt: order.startedAt.toISOString() } : {}),
    endedAt: now.toISOString(),
  };

  const path = `planliBakimlar/${order.id}`;
  try {
    await updateDoc(doc(db, 'planliBakimlar', order.id), {
      status: 'Duraklatıldı',
      assignedTo: null,
      startedAt: null,
      interventions: [...order.interventions, entry],
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await setOperatorLock(operator.id, {
    activeFaultId: null,
    activeFaultMachine: null,
    activeRole: null,
    activeJobKind: null,
  });

  await recordPerformanceEntries([entry], {
    machine: order.machine,
    costCenter: order.costCenter,
    jobType: 'PLANLI BAKIM',
    shift: '',
    faultId: order.id,
  });
}

function computeNextDueDate(period: PlannedMaintenanceOrder['period']): string {
  const next = new Date();
  if (period === 'Haftalık') next.setDate(next.getDate() + 7);
  else if (period === 'Aylık') next.setMonth(next.getMonth() + 1);
  else if (period === '3 Aylık') next.setMonth(next.getMonth() + 3);
  else next.setFullYear(next.getFullYear() + 1);
  return next.toISOString().slice(0, 10);
}

export async function completePlannedOrder(
  order: PlannedMaintenanceOrder,
  operator: MaintenanceOperator,
  notes: string,
): Promise<void> {
  const now = new Date();
  const mins = diffMinutes(order.startedAt, now);
  const entry: InterventionEntry = {
    operator: operator.name,
    role: 'Ana Operatör',
    action: 'PLANLI BAKIMI TAMAMLADI',
    minutes: mins,
    ...(order.startedAt ? { startedAt: order.startedAt.toISOString() } : {}),
    endedAt: now.toISOString(),
  };

  const path = `planliBakimlar/${order.id}`;
  try {
    await updateDoc(doc(db, 'planliBakimlar', order.id), {
      status: 'Tamamlandı',
      assignedTo: null,
      startedAt: null,
      notes: notes.trim() || order.notes,
      nextPlannedDate: computeNextDueDate(order.period),
      interventions: [...order.interventions, entry],
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }

  await setOperatorLock(operator.id, {
    activeFaultId: null,
    activeFaultMachine: null,
    activeRole: null,
    activeJobKind: null,
  });

  await recordPerformanceEntries([entry], {
    machine: order.machine,
    costCenter: order.costCenter,
    jobType: 'PLANLI BAKIM',
    shift: '',
    faultId: order.id,
  });
}

export async function deletePlannedOrderByAdmin(orderId: string): Promise<void> {
  const path = `planliBakimlar/${orderId}`;
  try {
    await deleteDoc(doc(db, 'planliBakimlar', orderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================== TEAM MESSAGING ====================

export async function sendTeamMessage(input: {
  senderName: string;
  senderDiscipline: string;
  senderUid: string;
  text: string;
  machine?: string | null;
  faultId?: string | null;
}): Promise<string> {
  const path = 'mesajlar';
  try {
    const docRef = await addDoc(collection(db, path), {
      senderName: input.senderName,
      senderDiscipline: input.senderDiscipline,
      senderUid: input.senderUid,
      text: input.text.trim(),
      machine: input.machine || null,
      faultId: input.faultId || null,
      createdAt: serverTimestamp(),
    });
    return docRef.id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteTeamMessageByAdmin(messageId: string): Promise<void> {
  const path = `mesajlar/${messageId}`;
  try {
    await deleteDoc(doc(db, 'mesajlar', messageId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function deleteAllTeamMessagesByAdmin(): Promise<number> {
  const path = 'mesajlar';
  const deletedIds = new Set<string>();
  const timestampFields = ['createdAt', 'timestamp'] as const;
  try {
    // Delete in batches of 300 for both internal (createdAt) and external field (timestamp) messages
    for (const field of timestampFields) {
      for (let round = 0; round < 20; round += 1) {
        const snap = await getDocs(
          query(
            collection(db, path),
            where(field, '>=', Timestamp.fromMillis(0)),
            orderBy(field, 'desc'),
            limit(300),
          ),
        );
        recordFirestoreReads(Math.max(1, snap.size), 'mesajlar', false);
        if (snap.empty) break;
        let deletedInBatch = 0;
        for (const d of snap.docs) {
          if (deletedIds.has(d.id)) continue;
          await deleteDoc(doc(db, path, d.id));
          deletedIds.add(d.id);
          deletedInBatch += 1;
        }
        if (snap.size < 300 || deletedInBatch === 0) break;
      }
    }
    return deletedIds.size;
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ==================== QUOTA-FRIENDLY TTL CACHE HELPERS ====================

function readLocalTtlCache<T>(key: string, ttlMs: number): T | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { ts?: number; data?: T };
    if (typeof parsed?.ts === 'number' && Date.now() - parsed.ts < ttlMs && 'data' in parsed) {
      return parsed.data as T;
    }
    return null;
  } catch {
    return null;
  }
}

function writeLocalTtlCache<T>(key: string, data: T): void {
  try {
    localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data }));
  } catch {
    // Ignore quota errors
  }
}

const CONFIG_CACHE_TTL_MS = 30 * 60 * 1000; // 30 min
const FACTORY_MACHINES_CACHE_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours

const webhookSubscribers = new Set<(url: string) => void>();
let lastKnownSheetsWebhookUrl = '';
const logConfigSubscribers = new Set<(settings: LogDurationSettings) => void>();
const pushConfigSubscribers = new Set<(settings: { vapidKey: string; enabled: boolean }) => void>();
const manualQrSubscribers = new Set<(mappings: MachineQrMapping[]) => void>();
let cachedManualQrsInMemory: MachineQrMapping[] | null = null;

// ==================== SHEETS WEBHOOK & ARCHIVE BACKUP ====================

export function subscribeSheetsWebhookUrl(onData: (url: string) => void) {
  webhookSubscribers.add(onData);
  const cacheKey = 'bakim_cache_sheets_webhook_v1';
  const cached = readLocalTtlCache<string>(cacheKey, CONFIG_CACHE_TTL_MS);
  if (cached !== null) {
    lastKnownSheetsWebhookUrl = cached.trim();
    onData(cached);
  } else {
    void getDoc(doc(db, 'ayarlar', 'sheetsConfig'))
      .then((snap) => {
        recordFirestoreReads(1, 'ayarlar', false);
        const data = snap.data() as { sheetsWebhookUrl?: string } | undefined;
        const url = typeof data?.sheetsWebhookUrl === 'string' ? data.sheetsWebhookUrl : '';
        lastKnownSheetsWebhookUrl = url.trim();
        writeLocalTtlCache(cacheKey, url);
        onData(url);
      })
      .catch((err) => {
        recordFirestoreErrorIfQuota(err);
        onData('');
      });
  }
  return () => {
    webhookSubscribers.delete(onData);
  };
}

export async function saveSheetsWebhookUrl(webhookUrl: string): Promise<void> {
  const cleaned = webhookUrl.trim();
  const path = 'ayarlar/sheetsConfig';
  try {
    await setDoc(doc(db, 'ayarlar', 'sheetsConfig'), {
      sheetsWebhookUrl: cleaned || null,
      updatedAt: serverTimestamp(),
    });
    lastKnownSheetsWebhookUrl = cleaned;
    writeLocalTtlCache('bakim_cache_sheets_webhook_v1', cleaned);
    for (const cb of webhookSubscribers) cb(cleaned);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeLogDurationSettings(
  onData: (settings: LogDurationSettings) => void,
) {
  logConfigSubscribers.add(onData);
  const cacheKey = 'bakim_cache_log_config_v1';
  const cached = readLocalTtlCache<LogDurationSettings>(cacheKey, CONFIG_CACHE_TTL_MS);
  if (cached !== null) {
    onData(cached);
  } else {
    void getDoc(doc(db, 'ayarlar', 'logConfig'))
      .then((snap) => {
        recordFirestoreReads(1, 'ayarlar', false);
        const data = snap.data() as
          | { helperMinLogMinutes?: unknown; primaryMinLogMinutes?: unknown }
          | undefined;
        const helperRaw =
          typeof data?.helperMinLogMinutes === 'number' && !Number.isNaN(data.helperMinLogMinutes)
            ? Math.max(0, Math.min(1440, Math.round(data.helperMinLogMinutes)))
            : DEFAULT_LOG_DURATION_SETTINGS.helperMinLogMinutes;
        const primaryRaw =
          typeof data?.primaryMinLogMinutes === 'number' && !Number.isNaN(data.primaryMinLogMinutes)
            ? Math.max(0, Math.min(1440, Math.round(data.primaryMinLogMinutes)))
            : DEFAULT_LOG_DURATION_SETTINGS.primaryMinLogMinutes;
        const resolved = {
          helperMinLogMinutes: helperRaw,
          primaryMinLogMinutes: primaryRaw,
        };
        writeLocalTtlCache(cacheKey, resolved);
        onData(resolved);
      })
      .catch((err) => {
        recordFirestoreErrorIfQuota(err);
        onData({ ...DEFAULT_LOG_DURATION_SETTINGS });
      });
  }
  return () => {
    logConfigSubscribers.delete(onData);
  };
}

export async function saveLogDurationSettings(
  settings: LogDurationSettings,
): Promise<LogDurationSettings> {
  const normalized: LogDurationSettings = {
    helperMinLogMinutes: Math.max(
      0,
      Math.min(1440, Math.round(Number(settings.helperMinLogMinutes) || 0)),
    ),
    primaryMinLogMinutes: Math.max(
      0,
      Math.min(1440, Math.round(Number(settings.primaryMinLogMinutes) || 0)),
    ),
  };
  const path = 'ayarlar/logConfig';
  try {
    await setDoc(doc(db, 'ayarlar', 'logConfig'), {
      helperMinLogMinutes: normalized.helperMinLogMinutes,
      primaryMinLogMinutes: normalized.primaryMinLogMinutes,
      updatedAt: serverTimestamp(),
    });
    writeLocalTtlCache('bakim_cache_log_config_v1', normalized);
    for (const cb of logConfigSubscribers) cb(normalized);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return normalized;
}

export const DEFAULT_PUSH_SETTINGS = {
  vapidKey: '',
  enabled: true,
};

export function subscribePushSettings(
  onData: (settings: { vapidKey: string; enabled: boolean }) => void,
) {
  pushConfigSubscribers.add(onData);
  const cacheKey = 'bakim_cache_push_config_v1';
  const cached = readLocalTtlCache<{ vapidKey: string; enabled: boolean }>(
    cacheKey,
    CONFIG_CACHE_TTL_MS,
  );
  if (cached !== null) {
    onData(cached);
  } else {
    void getDoc(doc(db, 'ayarlar', 'pushConfig'))
      .then((snap) => {
        recordFirestoreReads(1, 'ayarlar', false);
        const data = snap.data() as { vapidKey?: unknown; enabled?: unknown } | undefined;
        const resolved = {
          vapidKey: typeof data?.vapidKey === 'string' ? data.vapidKey.trim() : '',
          enabled: typeof data?.enabled === 'boolean' ? data.enabled : true,
        };
        writeLocalTtlCache(cacheKey, resolved);
        onData(resolved);
      })
      .catch((err) => {
        recordFirestoreErrorIfQuota(err);
        onData({ ...DEFAULT_PUSH_SETTINGS });
      });
  }
  return () => {
    pushConfigSubscribers.delete(onData);
  };
}

export async function savePushSettings(settings: {
  vapidKey: string;
  enabled: boolean;
}): Promise<{ vapidKey: string; enabled: boolean }> {
  const normalized = {
    vapidKey: settings.vapidKey.trim(),
    enabled: Boolean(settings.enabled),
  };
  const path = 'ayarlar/pushConfig';
  try {
    await setDoc(doc(db, 'ayarlar', 'pushConfig'), {
      vapidKey: normalized.vapidKey || null,
      enabled: normalized.enabled,
      updatedAt: serverTimestamp(),
    });
    writeLocalTtlCache('bakim_cache_push_config_v1', normalized);
    for (const cb of pushConfigSubscribers) cb(normalized);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return normalized;
}

export function subscribeShiftWorkloadConfig(
  onData: (config: ShiftWorkloadConfig) => void,
) {
  const ref = doc(db, 'ayarlar', 'shiftWorkloadConfig');
  return onSnapshot(
    ref,
    (snap) => {
      recordFirestoreReads(1, 'ayarlar', snap.metadata.fromCache);
      const d = snap.data() as Partial<ShiftWorkloadConfig> | undefined;
      const overtimeEntries: OvertimeOperatorEntry[] = Array.isArray(d?.overtimeEntries)
        ? d.overtimeEntries.filter(
            (e): e is OvertimeOperatorEntry =>
              Boolean(e && typeof e.operatorId === 'string' && typeof e.operatorName === 'string'),
          )
        : [];
      const manualOvertimeShiftKeys = Array.isArray(d?.manualOvertimeShiftKeys)
        ? d.manualOvertimeShiftKeys.filter((k): k is string => typeof k === 'string')
        : [];
      const manualNormalShiftKeys = Array.isArray(d?.manualNormalShiftKeys)
        ? d.manualNormalShiftKeys.filter((k): k is string => typeof k === 'string')
        : [];
      onData({
        sheetName:
          typeof d?.sheetName === 'string' && d.sheetName.trim()
            ? d.sheetName.trim()
            : 'bakım op iş yükü',
        lastResetAt: typeof d?.lastResetAt === 'string' ? d.lastResetAt : null,
        lastClosedShiftKey: typeof d?.lastClosedShiftKey === 'string' ? d.lastClosedShiftKey : null,
        lastManualExportAt: typeof d?.lastManualExportAt === 'string' ? d.lastManualExportAt : null,
        lastWarningAt: typeof d?.lastWarningAt === 'string' ? d.lastWarningAt : null,
        lastWarningShiftKey: typeof d?.lastWarningShiftKey === 'string' ? d.lastWarningShiftKey : null,
        lastWarningBy: typeof d?.lastWarningBy === 'string' ? d.lastWarningBy : null,
        autoTwoMinWarning:
          typeof d?.autoTwoMinWarning === 'boolean' ? d.autoTwoMinWarning : true,
        overtimeEntries,
        manualOvertimeShiftKeys,
        manualNormalShiftKeys,
      });
    },
    () => {
      onData({
        sheetName: 'bakım op iş yükü',
        lastResetAt: null,
        lastClosedShiftKey: null,
        lastManualExportAt: null,
        lastWarningAt: null,
        lastWarningShiftKey: null,
        lastWarningBy: null,
        autoTwoMinWarning: true,
        overtimeEntries: [],
        manualOvertimeShiftKeys: [],
        manualNormalShiftKeys: [],
      });
    },
  );
}

export async function saveShiftWorkloadConfig(
  config: ShiftWorkloadConfig,
): Promise<ShiftWorkloadConfig> {
  // Keep only recent 4 days of manual shift keys so config stays compact
  const cutoffIso = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const pruneShiftKeys = (keys: string[] | undefined): string[] => {
    if (!Array.isArray(keys)) return [];
    return Array.from(
      new Set(
        keys.filter((k) => {
          if (typeof k !== 'string' || !k.includes('::')) return false;
          const datePart = k.slice(0, 10);
          return datePart >= cutoffIso;
        }),
      ),
    );
  };

  const normalized: ShiftWorkloadConfig = {
    sheetName: config.sheetName.trim() || 'bakım op iş yükü',
    lastResetAt: config.lastResetAt ?? null,
    lastClosedShiftKey: config.lastClosedShiftKey ?? null,
    lastManualExportAt: config.lastManualExportAt ?? null,
    lastWarningAt: config.lastWarningAt ?? null,
    lastWarningShiftKey: config.lastWarningShiftKey ?? null,
    lastWarningBy: config.lastWarningBy ?? null,
    autoTwoMinWarning: Boolean(config.autoTwoMinWarning),
    overtimeEntries: Array.isArray(config.overtimeEntries) ? config.overtimeEntries : [],
    manualOvertimeShiftKeys: pruneShiftKeys(config.manualOvertimeShiftKeys),
    manualNormalShiftKeys: pruneShiftKeys(config.manualNormalShiftKeys),
  };
  const path = 'ayarlar/shiftWorkloadConfig';
  try {
    await setDoc(doc(db, 'ayarlar', 'shiftWorkloadConfig'), {
      ...normalized,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return normalized;
}

const VALID_SHIFT_SLOTS = new Set<ShiftSlotCode>(['v1', 'v2', 'v3', 'g0818', 'off']);
const VALID_OVERTIME_SHIFTS = new Set<'v1' | 'v2' | 'v3' | 'g0818'>(['v1', 'v2', 'v3', 'g0818']);
const VALID_SCHEDULE_DAYS = new Set<ScheduleDayCode>([
  'mon',
  'tue',
  'wed',
  'thu',
  'fri',
  'sat',
  'sun',
]);
const VALID_DISCIPLINES = new Set<Discipline>(['Teknisyen', 'Mekanik', 'Elektrik', 'Admin']);

function sanitizeShiftScheduleConfig(
  raw: Partial<ShiftScheduleConfig> | undefined,
): ShiftScheduleConfig {
  const weeks: Record<string, WeeklyShiftPlan> = {};
  if (raw?.weeks && typeof raw.weeks === 'object') {
    for (const [weekKey, planRaw] of Object.entries(raw.weeks)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(weekKey) || !planRaw || typeof planRaw !== 'object') {
        continue;
      }
      const assignments: Record<string, ShiftSlotCode> = {};
      if (planRaw.assignments && typeof planRaw.assignments === 'object') {
        for (const [opId, slot] of Object.entries(planRaw.assignments)) {
          if (typeof opId === 'string' && opId.trim() && VALID_SHIFT_SLOTS.has(slot as ShiftSlotCode)) {
            assignments[opId.trim()] = slot as ShiftSlotCode;
          }
        }
      }
      const overtime: WeekendOvertimeEntry[] = Array.isArray(planRaw.overtime)
        ? planRaw.overtime
            .filter(
              (e): e is WeekendOvertimeEntry =>
                Boolean(
                  e &&
                    typeof e.id === 'string' &&
                    typeof e.operatorId === 'string' &&
                    typeof e.operatorName === 'string' &&
                    typeof e.dateIso === 'string' &&
                    /^\d{4}-\d{2}-\d{2}$/.test(e.dateIso) &&
                    VALID_SCHEDULE_DAYS.has(e.day) &&
                    VALID_OVERTIME_SHIFTS.has(e.shift),
                ),
            )
            .slice(0, 60)
            .map((e) => ({
              id: e.id.trim().slice(0, 80),
              operatorId: e.operatorId.trim().slice(0, 120),
              operatorName: e.operatorName.trim().slice(0, 120),
              discipline: VALID_DISCIPLINES.has(e.discipline) ? e.discipline : 'Teknisyen',
              day: e.day,
              dateIso: e.dateIso,
              shift: e.shift,
              note: typeof e.note === 'string' ? e.note.trim().slice(0, 160) : '',
            }))
        : [];

      weeks[weekKey] = {
        weekStartIso: weekKey,
        assignments,
        overtime,
        note: typeof planRaw.note === 'string' ? planRaw.note.trim().slice(0, 300) : '',
      };
    }
  }

  const savedEmails = Array.isArray(raw?.savedEmails)
    ? Array.from(
        new Set(
          raw.savedEmails
            .filter((e): e is string => typeof e === 'string')
            .map((e) => e.trim().toLowerCase())
            .filter((e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e) && e.length <= 160),
        ),
      ).slice(0, 20)
    : [];

  const lastUsedEmail =
    typeof raw?.lastUsedEmail === 'string' && raw.lastUsedEmail.trim().length <= 160
      ? raw.lastUsedEmail.trim().toLowerCase()
      : savedEmails[0] ?? null;

  return {
    weeks,
    savedEmails,
    lastUsedEmail,
    updatedBy:
      typeof raw?.updatedBy === 'string' && raw.updatedBy.trim()
        ? raw.updatedBy.trim().slice(0, 120)
        : null,
  };
}

const SHIFT_SCHEDULE_CACHE_KEY = 'bakim_cache_shift_schedule_v1';
const SHIFT_SCHEDULE_CACHE_TTL_MS = 60 * 60 * 1000; // 60 min (invalidated on admin save)
const shiftScheduleSubscribers = new Set<(config: ShiftScheduleConfig) => void>();
let cachedShiftScheduleInMemory: ShiftScheduleConfig | null = null;
let shiftScheduleFetchInFlight: Promise<ShiftScheduleConfig> | null = null;

export function subscribeShiftScheduleConfig(
  onData: (config: ShiftScheduleConfig) => void,
) {
  shiftScheduleSubscribers.add(onData);
  const cached =
    cachedShiftScheduleInMemory ??
    readLocalTtlCache<ShiftScheduleConfig>(
      SHIFT_SCHEDULE_CACHE_KEY,
      SHIFT_SCHEDULE_CACHE_TTL_MS,
    );
  if (cached !== null) {
    const sanitized = sanitizeShiftScheduleConfig(cached);
    cachedShiftScheduleInMemory = sanitized;
    onData(sanitized);
    return () => {
      shiftScheduleSubscribers.delete(onData);
    };
  }

  let cancelled = false;
  if (!shiftScheduleFetchInFlight) {
    shiftScheduleFetchInFlight = getDoc(doc(db, 'ayarlar', 'shiftScheduleConfig'))
      .then((snap) => {
        recordFirestoreReads(1, 'ayarlar', false);
        const d = snap.data() as Partial<ShiftScheduleConfig> | undefined;
        const sanitized = sanitizeShiftScheduleConfig(d);
        cachedShiftScheduleInMemory = sanitized;
        writeLocalTtlCache(SHIFT_SCHEDULE_CACHE_KEY, sanitized);
        for (const cb of shiftScheduleSubscribers) {
          try {
            cb(sanitized);
          } catch {
            // Ignore subscriber errors
          }
        }
        return sanitized;
      })
      .catch((err) => {
        recordFirestoreErrorIfQuota(err);
        return {
          weeks: {},
          savedEmails: [],
          lastUsedEmail: null,
          updatedBy: null,
        } satisfies ShiftScheduleConfig;
      })
      .finally(() => {
        shiftScheduleFetchInFlight = null;
      });
  }

  void shiftScheduleFetchInFlight.then((cfg) => {
    if (!cancelled) onData(cfg);
  });

  return () => {
    cancelled = true;
    shiftScheduleSubscribers.delete(onData);
  };
}

export async function saveShiftScheduleConfig(
  config: ShiftScheduleConfig,
): Promise<ShiftScheduleConfig> {
  const sanitized = sanitizeShiftScheduleConfig(config);
  // Keep rolling window of up to 8 recent/upcoming weeks so doc stays compact and within Firestore limits
  const cutoffDate = new Date();
  cutoffDate.setDate(cutoffDate.getDate() - 21);
  const cutoffIso = `${cutoffDate.getFullYear()}-${String(cutoffDate.getMonth() + 1).padStart(
    2,
    '0',
  )}-${String(cutoffDate.getDate()).padStart(2, '0')}`;

  const keptWeekEntries = Object.entries(sanitized.weeks)
    .filter(([weekKey]) => weekKey >= cutoffIso)
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-8);

  const normalized: ShiftScheduleConfig = {
    weeks: Object.fromEntries(keptWeekEntries),
    savedEmails: sanitized.savedEmails.slice(0, 20),
    lastUsedEmail: sanitized.lastUsedEmail,
    updatedBy: sanitized.updatedBy ?? null,
  };

  const path = 'ayarlar/shiftScheduleConfig';
  try {
    await setDoc(doc(db, 'ayarlar', 'shiftScheduleConfig'), {
      ...normalized,
      updatedAt: serverTimestamp(),
    });
    cachedShiftScheduleInMemory = normalized;
    writeLocalTtlCache(SHIFT_SCHEDULE_CACHE_KEY, normalized);
    for (const cb of shiftScheduleSubscribers) {
      try {
        cb(normalized);
      } catch {
        // Ignore subscriber errors
      }
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return normalized;
}

export async function adminResolveShiftOperatorJob(input: {
  fault: FaultRecord;
  operator: MaintenanceOperator;
  role: 'Ana Operatör' | 'Yardımcı';
  allOperators: MaintenanceOperator[];
  action: 'shift' | 'urgent' | 'part';
  adminName: string;
  logSettings: LogDurationSettings;
  sheetsWebhookUrl?: string | null;
}): Promise<void> {
  if (input.role === 'Yardımcı') {
    await leaveFaultAsHelper(
      input.fault,
      input.operator,
      input.logSettings,
      input.allOperators,
      input.sheetsWebhookUrl,
    );
    return;
  }

  const noteMap: Record<'shift' | 'urgent' | 'part', string> = {
    shift: `${input.adminName} tarafından vardiya sonu devri yapıldı`,
    urgent: `${input.adminName} tarafından vardiya sonunda durduruldu`,
    part: `${input.adminName} tarafından vardiya sonunda parça bekliyor olarak durduruldu`,
  };

  await applyFaultPauseVariation(
    input.fault,
    input.operator,
    input.allOperators,
    input.action,
    noteMap[input.action],
    input.logSettings,
    input.sheetsWebhookUrl,
  );
}

export async function saveOperatorPushToken(input: {
  operatorId: string;
  operatorName: string;
  discipline: string;
  role: string;
  token: string;
  platform: string;
}): Promise<void> {
  const cleanToken = input.token.trim();
  if (!cleanToken) return;
  // Deterministic safe doc ID per operator+token suffix
  const safeOp = input.operatorId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 48);
  const tokenTail = cleanToken.replace(/[^a-zA-Z0-9_-]/g, '').slice(-32);
  const docId = `${safeOp}_${tokenTail || 'dev'}`;
  try {
    await setDoc(
      doc(db, 'bildirimTokenlari', docId),
      {
        operatorId: input.operatorId,
        operatorName: input.operatorName,
        discipline: input.discipline,
        role: input.role,
        token: cleanToken,
        platform: input.platform,
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );
  } catch {
    // Fail-soft: Apps Script push-tokens sheet also stores tokens for Option B
  }
}

export async function fetchOperatorPushTokens(): Promise<
  {
    operatorId: string;
    operatorName: string;
    discipline: string;
    role: string;
    token: string;
    platform: string;
    updatedAt?: string;
    source: 'firestore';
  }[]
> {
  try {
    const snap = await getDocs(query(collection(db, 'bildirimTokenlari'), limit(200)));
    return snap.docs
      .map((d) => {
        const data = d.data() as Record<string, unknown>;
        const token = typeof data.token === 'string' ? data.token.trim() : '';
        if (!token) return null;
        const ts = data.updatedAt as { toDate?: () => Date } | undefined;
        let updatedAt: string | undefined;
        if (ts && typeof ts.toDate === 'function') {
          try {
            updatedAt = ts.toDate().toISOString();
          } catch {
            updatedAt = undefined;
          }
        }
        return {
          operatorId: typeof data.operatorId === 'string' ? data.operatorId : '',
          operatorName: typeof data.operatorName === 'string' ? data.operatorName : '',
          discipline: typeof data.discipline === 'string' ? data.discipline : 'Teknisyen',
          role: typeof data.role === 'string' ? data.role : 'operator',
          token,
          platform: typeof data.platform === 'string' ? data.platform : 'web',
          updatedAt,
          source: 'firestore' as const,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  } catch {
    return [];
  }
}

// ==================== FULL FACTORY MACHINE CATALOG (ayarlar/machineMap + ayarlar/machines) ====================

export function subscribeFactoryMachines(
  onData: (machines: { machine: string; costCenter: string }[]) => void,
) {
  const cacheKey = 'bakim_cache_factory_machines_v1';
  const cached = readLocalTtlCache<{ machine: string; costCenter: string }[]>(
    cacheKey,
    FACTORY_MACHINES_CACHE_TTL_MS,
  );
  if (cached !== null) {
    onData(cached);
    return () => {};
  }

  let cancelled = false;
  void Promise.all([
    getDoc(doc(db, 'ayarlar', 'machineMap'))
      .then((snap) => {
        recordFirestoreReads(1, 'ayarlar', false);
        return snap;
      })
      .catch((err) => {
        recordFirestoreErrorIfQuota(err);
        return null;
      }),
    getDoc(doc(db, 'ayarlar', 'machines'))
      .then((snap) => {
        recordFirestoreReads(1, 'ayarlar', false);
        return snap;
      })
      .catch((err) => {
        recordFirestoreErrorIfQuota(err);
        return null;
      }),
  ]).then(([mapSnap, listSnap]) => {
    if (cancelled) return;
    const byKey = new Map<string, { machine: string; costCenter: string }>();

    const mapData = mapSnap?.data() as Record<string, unknown> | undefined;
    if (mapData) {
      for (const [costCenter, rawVal] of Object.entries(mapData)) {
        if (!Array.isArray(rawVal)) continue;
        for (const entry of rawVal) {
          if (typeof entry === 'string' && entry.trim()) {
            const m = entry.trim();
            const c = costCenter.trim();
            const key = m.toLocaleUpperCase('tr-TR');
            if (!byKey.has(key) || (!byKey.get(key)!.costCenter && c)) {
              byKey.set(key, { machine: m, costCenter: c });
            }
          }
        }
      }
    }

    const listData = listSnap?.data() as { list?: unknown } | undefined;
    const listEntries = Array.isArray(listData?.list)
      ? listData.list.filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      : [];
    for (const rawName of listEntries) {
      const m = rawName.trim();
      if (!m) continue;
      const key = m.toLocaleUpperCase('tr-TR');
      if (!byKey.has(key)) {
        byKey.set(key, { machine: m, costCenter: '' });
      }
    }

    const sorted = Array.from(byKey.values()).sort((a, b) =>
      a.machine.localeCompare(b.machine, 'tr'),
    );
    if (sorted.length > 0) {
      writeLocalTtlCache(cacheKey, sorted);
    }
    onData(sorted);
  });

  return () => {
    cancelled = true;
  };
}

// ==================== MACHINE PHYSICAL QR STICKER REGISTRY ====================

const MANUAL_QR_CACHE_KEY = 'bakim_cache_manual_qrs_v1';

export function subscribeMachineQrMappings(
  onData: (mappings: MachineQrMapping[]) => void,
) {
  manualQrSubscribers.add(onData);
  const cached =
    cachedManualQrsInMemory ??
    readLocalTtlCache<MachineQrMapping[]>(MANUAL_QR_CACHE_KEY, CONFIG_CACHE_TTL_MS);
  if (cached !== null) {
    cachedManualQrsInMemory = cached;
    onData(cached);
    return () => {
      manualQrSubscribers.delete(onData);
    };
  }

  let cancelled = false;
  // Quota-optimized: official 261 ETİKET machines are bundled + synced from Google Sheets (0 Firestore reads).
  // Only fetch manual Firestore overrides (mqr-*) once per TTL instead of reading all 289 docs on every app load!
  const q = query(
    collection(db, 'makineQrKodlari'),
    where(documentId(), '>=', 'mqr-'),
    where(documentId(), '<=', 'mqr-\uf8ff'),
    limit(100),
  );
  void getDocs(q)
    .then((snapshot) => {
      recordFirestoreReads(Math.max(1, snapshot.size), 'diger', false);
      if (cancelled) return;
      const list: MachineQrMapping[] = snapshot.docs.map((d) => {
        const data = d.data() as Record<string, unknown>;
        const qrCode = String(data.qrCode ?? '');
        const qrToken = String(data.qrToken ?? '') || extractQrToken(qrCode);
        return {
          id: d.id,
          machine: String(data.machine ?? ''),
          costCenter: String(data.costCenter ?? ''),
          qrCode,
          qrToken,
          pairedBy: typeof data.pairedBy === 'string' ? data.pairedBy : undefined,
        };
      });
      cachedManualQrsInMemory = list;
      writeLocalTtlCache(MANUAL_QR_CACHE_KEY, list);
      onData(list);
    })
    .catch((err) => {
      recordFirestoreErrorIfQuota(err);
      if (!cancelled) onData([]);
    });

  return () => {
    cancelled = true;
    manualQrSubscribers.delete(onData);
  };
}

export async function saveMachineQrMapping(input: {
  machine: string;
  costCenter?: string;
  qrCode: string;
  pairedBy?: string;
}): Promise<MachineQrMapping> {
  const machine = input.machine.trim().slice(0, 200);
  const qrCode = input.qrCode.trim().slice(0, 500);
  const qrToken = extractQrToken(qrCode).slice(0, 200);
  if (!machine || !qrCode || !qrToken) {
    throw new Error('Makine adı ve QR kodu boş olamaz.');
  }
  const id = makeMachineQrDocId(machine);
  const costCenter = (input.costCenter ?? '').trim().slice(0, 200);
  const pairedBy = (input.pairedBy ?? '').trim().slice(0, 120);
  const path = `makineQrKodlari/${id}`;
  const saved: MachineQrMapping = {
    id,
    machine,
    costCenter,
    qrCode,
    qrToken,
    pairedBy: pairedBy || 'Sistem',
  };
  try {
    await setDoc(doc(db, 'makineQrKodlari', id), {
      machine,
      costCenter,
      qrCode,
      qrToken,
      pairedBy: pairedBy || 'Sistem',
      updatedAt: serverTimestamp(),
    });
    const nextList = [
      ...(cachedManualQrsInMemory ?? []).filter((m) => m.id !== id),
      saved,
    ];
    cachedManualQrsInMemory = nextList;
    writeLocalTtlCache(MANUAL_QR_CACHE_KEY, nextList);
    for (const cb of manualQrSubscribers) cb(nextList);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
  return saved;
}

export async function deleteMachineQrMapping(id: string): Promise<void> {
  const path = `makineQrKodlari/${id}`;
  try {
    await deleteDoc(doc(db, 'makineQrKodlari', id));
    const nextList = (cachedManualQrsInMemory ?? []).filter((m) => m.id !== id);
    cachedManualQrsInMemory = nextList;
    writeLocalTtlCache(MANUAL_QR_CACHE_KEY, nextList);
    for (const cb of manualQrSubscribers) cb(nextList);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function bulkImportMachineQrMappings(
  rawLines: string,
  pairedBy: string,
): Promise<number> {
  const lines = rawLines
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  let saved = 0;
  for (const line of lines) {
    // Support Tab (Excel/Sheets copy-paste), semicolon, pipe, or comma separation
    const parts = line.includes('\t')
      ? line.split('\t')
      : line.includes(';')
        ? line.split(';')
        : line.includes('|')
          ? line.split('|')
          : line.split(',');
    if (parts.length < 2) continue;
    const col0 = parts[0].trim();
    const col1 = parts[1].trim();
    const col2 = parts[2]?.trim() ?? '';

    // Auto-detect column order: if col0 looks like a URL or 8-char hex row ID and col1 looks like a machine name, swap!
    const col0IsQr =
      col0.toLowerCase().includes('appsheet.com') ||
      /^[0-9a-f]{8}$/i.test(col0) ||
      col0.toLowerCase().includes('row=');
    const machine = col0IsQr ? col1 : col0;
    const qrCode = col0IsQr ? col0 : col1;
    const costCenter = col2;

    if (!machine || !qrCode) continue;
    // Skip header row
    const upperM = machine.toLocaleUpperCase('tr-TR');
    if (upperM.includes('MAKİNE') || upperM.includes('MAKINE') || upperM === 'ROW ID') {
      continue;
    }

    await saveMachineQrMapping({ machine, costCenter, qrCode, pairedBy });
    saved += 1;
  }
  return saved;
}

export function subscribeArchivedFaults(onData: (records: ArchivedFaultRecord[]) => void) {
  let cancelled = false;
  void fetchArchivedFaultsCached()
    .then((list) => {
      if (!cancelled) onData(list);
    })
    .catch(() => {
      if (!cancelled) onData([]);
    });
  return () => {
    cancelled = true;
  };
}

async function getDocsFresh(q: ReturnType<typeof query>, source: QuotaReadSource) {
  try {
    const snap = await getDocsFromServer(q);
    recordFirestoreReads(Math.max(1, snap.size), source, false);
    return snap;
  } catch (serverErr) {
    recordFirestoreErrorIfQuota(serverErr);
    const snap = await getDocs(q);
    recordFirestoreReads(Math.max(1, snap.size), source, false);
    return snap;
  }
}

export async function manualRefreshAllData(options?: {
  scope?: 'faults' | 'logs' | 'admin';
}): Promise<{
  faults?: FaultRecord[];
  operators?: MaintenanceOperator[];
  performanceLogs?: PerformanceLogRecord[];
  archivedFaults?: ArchivedFaultRecord[];
  liveVeri?: Awaited<ReturnType<typeof fetchLiveVeriSheet>>;
}> {
  const scope = options?.scope ?? 'faults';
  const includeOperators = scope === 'admin';
  const includeLogsAndArchives = scope === 'logs' || scope === 'admin';

  const [faultsRes, opsRes, perfRes, archRes, veriRes] = await Promise.allSettled([
    getDocsFresh(
      query(collection(db, 'arizalar'), where('machine', '>=', ''), limit(200)),
      'arizalar',
    ),
    includeOperators
      ? getDocsFresh(
          query(collection(db, 'bakimOplari'), where('name', '>=', ''), limit(100)),
          'bakimOplari',
        )
      : Promise.resolve(null),
    includeLogsAndArchives
      ? getDocsFresh(
          query(
            collection(db, 'performansLoglari'),
            where('createdAt', '>=', Timestamp.fromMillis(Date.now() - PERF_LOGS_LOOKBACK_MS)),
            orderBy('createdAt', 'desc'),
            limit(300),
          ),
          'loglar',
        )
      : Promise.resolve(null),
    includeLogsAndArchives
      ? getDocsFresh(
          query(collection(db, 'kapananArizalar'), where('machine', '>=', ''), limit(150)),
          'arsiv',
        )
      : Promise.resolve(null),
    fetchLiveVeriSheet(DEFAULT_SPREADSHEET_ID),
  ]);

  const result: {
    faults?: FaultRecord[];
    operators?: MaintenanceOperator[];
    performanceLogs?: PerformanceLogRecord[];
    archivedFaults?: ArchivedFaultRecord[];
    liveVeri?: Awaited<ReturnType<typeof fetchLiveVeriSheet>>;
  } = {};

  if (faultsRes.status === 'fulfilled') {
    result.faults = faultsRes.value.docs
      .map((d) => normalizeFaultDoc(d.id, d.data() as Record<string, unknown>))
      .filter((f) => f.status !== 'Kapandı')
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
  }

  if (opsRes.status === 'fulfilled' && opsRes.value) {
    const freshOps = opsRes.value.docs.map((d) =>
      mapOperatorDoc(d.id, d.data() as Record<string, unknown>),
    );
    result.operators = setOperatorsCacheAndNotify(freshOps);
  }

  if (perfRes.status === 'fulfilled' && perfRes.value) {
    const freshPerf = perfRes.value.docs
      .map((d) => mapPerformanceLogDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0));
    cachedPerfLogsEntry = { ts: Date.now(), data: freshPerf };
    result.performanceLogs = freshPerf;
  }

  if (archRes.status === 'fulfilled' && archRes.value) {
    const freshArch = archRes.value.docs
      .map((d) => mapArchivedFaultDoc(d.id, d.data() as Record<string, unknown>))
      .sort((a, b) => (b.closedAt?.getTime() ?? 0) - (a.closedAt?.getTime() ?? 0));
    cachedArchivedFaultsEntry = { ts: Date.now(), data: freshArch };
    result.archivedFaults = freshArch;
  }

  if (veriRes.status === 'fulfilled') {
    result.liveVeri = veriRes.value;
  }

  return result;
}

export async function syncPendingArchivesToWebhook(
  webhookUrl: string,
  archives: ArchivedFaultRecord[],
): Promise<number> {
  // Send in chronological order (oldest first) so rows append cleanly in time order
  const pending = archives
    .filter((a) => !a.sheetSynced && a.row.length > 0)
    .sort((a, b) => (a.closedAt?.getTime() ?? 0) - (b.closedAt?.getTime() ?? 0));
  if (pending.length === 0) return 0;

  const res = await sendRowsToSheetsWebhook(
    webhookUrl,
    pending.map((p) => p.row),
    pending.map((p) => p.faultId || p.id),
  );
  if (!res.ok) {
    throw new Error(
      res.error || 'Google Sheets Web App adresine bağlanılamadı. Adresi kontrol edin.',
    );
  }

  for (const item of pending) {
    await updateDoc(doc(db, 'kapananArizalar', item.id), { sheetSynced: true });
  }
  invalidateLogsCache();
  return pending.length;
}

export async function syncPendingOperatorLogsToWebhook(
  webhookUrl: string,
  performanceLogs: PerformanceLogRecord[],
  allOperators?: MaintenanceOperator[],
): Promise<number> {
  const cleanUrl = webhookUrl.trim();
  if (!cleanUrl) return 0;

  // Send only unsynced non-break logs in chronological order (deduplicated on Sheets side by logId)
  const pending = performanceLogs
    .filter((log) => log.sheetSynced === false && String(log.role) !== 'Mola')
    .sort((a, b) => (a.createdAt?.getTime() ?? 0) - (b.createdAt?.getTime() ?? 0));
  if (pending.length === 0) return 0;

  const payloads: OperatorLogSheetPayload[] = pending.map((log) => {
    const effectiveDate = log.createdAt ?? new Date();
    const effectiveJobCount =
      typeof log.jobCount === 'number' && Number.isFinite(log.jobCount)
        ? log.jobCount
        : resolvePerformanceJobCount(log.action, log.role);
    return {
      date: formatTrDate(effectiveDate),
      time: formatTrTime(effectiveDate),
      shift: resolveIstanbulShiftLabel(effectiveDate),
      operator: log.operator,
      role: log.role,
      discipline: resolveOperatorDiscipline(log.operator, allOperators),
      machine: log.machine || '-',
      jobType: log.jobType || '-',
      action: log.action || '-',
      minutes: Number(log.minutes) || 0,
      jobCount: effectiveJobCount,
      faultId: log.faultId || '-',
      logId: log.id,
    };
  });

  const res = await sendOperatorLogsToWebhook(cleanUrl, payloads);
  if (!res.ok) {
    throw new Error(
      res.error || 'Google Sheets operator_logs sekmesine bağlanılamadı. Adresi kontrol edin.',
    );
  }

  for (let i = 0; i < pending.length; i += 400) {
    const chunk = pending.slice(i, i + 400);
    const batch = writeBatch(db);
    for (const item of chunk) {
      batch.update(doc(db, 'performansLoglari', item.id), { sheetSynced: true });
    }
    await batch.commit();
    recordFirestoreWrites(chunk.length);
  }
  invalidateLogsCache();
  return pending.length;
}

export async function requestFaultMachineChange(input: {
  fault: FaultRecord;
  requestedMachine: string;
  requestedCostCenter?: string;
  operator: MaintenanceOperator;
  note?: string;
}): Promise<void> {
  const nextMachine = input.requestedMachine.trim();
  const nextCostCenter = (input.requestedCostCenter ?? '').trim();
  const trimmedNote = (input.note ?? '').trim();

  if (!nextMachine) {
    throw new Error('Olması gereken makineyi seçin.');
  }

  const requestPayload: MachineChangeRequest = {
    currentMachine: input.fault.machine,
    currentCostCenter: input.fault.costCenter,
    requestedMachine: nextMachine,
    requestedCostCenter: nextCostCenter,
    requestedBy: input.operator.name,
    requestedAt: new Date().toISOString(),
    ...(trimmedNote ? { note: trimmedNote } : {}),
  };

  try {
    await updateDoc(doc(db, 'arizalar', input.fault.id), {
      machineChangeRequest: requestPayload,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `arizalar/${input.fault.id}`);
  }

  // Notify admin & team immediately via team messages
  try {
    const notePart = trimmedNote ? ` · Not: ${trimmedNote}` : '';
    await sendTeamMessage({
      senderName: input.operator.name,
      senderDiscipline: input.operator.discipline,
      senderUid: input.operator.id,
      text: `YANLIŞ MAKİNE TALEBİ: "${input.fault.machine}" yerine "${nextMachine}" olmalı.${notePart}`,
      machine: input.fault.machine,
      faultId: input.fault.id,
    });
  } catch {
    // Request is already persisted on the fault document
  }
}

export async function changeFaultMachineByAdmin(input: {
  fault: FaultRecord;
  newMachine: string;
  newCostCenter?: string;
  admin: MaintenanceOperator;
  operators?: MaintenanceOperator[];
}): Promise<void> {
  const nextMachine = input.newMachine.trim();
  const nextCostCenter = (input.newCostCenter ?? '').trim();

  if (!nextMachine) {
    throw new Error('Yeni makine adı boş olamaz.');
  }

  const oldMachine = input.fault.machine;
  const updatePayload: Record<string, unknown> = {
    machine: nextMachine,
    machineChangeRequest: null,
  };
  if (nextCostCenter) {
    updatePayload.costCenter = nextCostCenter;
  }

  try {
    await updateDoc(doc(db, 'arizalar', input.fault.id), updatePayload);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `arizalar/${input.fault.id}`);
  }

  // Keep any operator lock banner synced if someone is currently working on this fault
  if (input.operators && input.operators.length > 0) {
    const lockedOps = input.operators.filter((op) => op.activeFaultId === input.fault.id);
    for (const op of lockedOps) {
      try {
        await updateDoc(doc(db, 'bakimOplari', op.id), {
          activeFaultMachine: nextMachine,
        });
      } catch {
        // Non-blocking lock label sync
      }
    }
  }

  // Send confirmation message so the reporting operator sees the update
  try {
    await sendTeamMessage({
      senderName: input.admin.name,
      senderDiscipline: input.admin.discipline,
      senderUid: input.admin.id,
      text: `MAKİNE GÜNCELLENDİ (OK): "${oldMachine}" → "${nextMachine}" olarak değiştirildi.`,
      machine: nextMachine,
      faultId: input.fault.id,
    });
  } catch {
    // Non-blocking confirmation message
  }
}

export async function rejectFaultMachineChangeByAdmin(faultId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'arizalar', faultId), {
      machineChangeRequest: null,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `arizalar/${faultId}`);
  }
}

export async function clearFaultDescriptionByAdmin(faultId: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'arizalar', faultId), {
      description: '',
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `arizalar/${faultId}`);
  }
}

export async function clearAllFaultDescriptionsByAdmin(faultIds: string[]): Promise<number> {
  let cleared = 0;
  for (const id of faultIds) {
    try {
      await updateDoc(doc(db, 'arizalar', id), { description: '' });
      cleared += 1;
    } catch {
      // Continue clearing remaining fault messages
    }
  }
  return cleared;
}

// ==================== AUTOMATIC DAILY FIRESTORE CLEANUP ====================

export interface DailyCleanupStatus {
  lastRunDate: string | null;
  lastDeletedCount: number;
}

export interface DailyCleanupStepError {
  step: 'stateRead' | 'kapananArizalar' | 'performansLoglari' | 'arizalar' | 'stateWrite';
  code: string;
  message: string;
}

export interface DailyCleanupResult {
  skipped: boolean;
  deletedArchives: number;
  deletedPerformanceLogs: number;
  deletedMessages: number;
  deletedClosedFaults: number;
  totalDeleted: number;
  errors: DailyCleanupStepError[];
}

function extractFirestoreErrorInfo(error: unknown): { code: string; message: string } {
  const errObj = error as { code?: unknown; message?: unknown } | null | undefined;
  const code =
    typeof errObj?.code === 'string' && errObj.code.trim()
      ? errObj.code.trim()
      : 'unknown';
  const message =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : String(error);
  return { code, message };
}

function getLocalDateKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getStartOfTodayMs(now: Date = new Date()): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0).getTime();
}

export function subscribeDailyCleanupStatus(
  onData: (status: DailyCleanupStatus) => void,
) {
  const cacheKey = 'bakim_cache_daily_cleanup_v1';
  const cached = readLocalTtlCache<DailyCleanupStatus>(cacheKey, CONFIG_CACHE_TTL_MS);
  if (cached !== null) {
    onData(cached);
    return () => {};
  }
  let cancelled = false;
  void getDoc(doc(db, 'ayarlar', 'dailyCleanup'))
    .then((snap) => {
      recordFirestoreReads(1, 'ayarlar', false);
      if (cancelled) return;
      const data = snap.data() as
        | { lastRunDate?: unknown; lastDeletedCount?: unknown }
        | undefined;
      const resolved: DailyCleanupStatus = {
        lastRunDate: typeof data?.lastRunDate === 'string' ? data.lastRunDate : null,
        lastDeletedCount:
          typeof data?.lastDeletedCount === 'number' && !Number.isNaN(data.lastDeletedCount)
            ? data.lastDeletedCount
            : 0,
      };
      writeLocalTtlCache(cacheKey, resolved);
      onData(resolved);
    })
    .catch((error) => {
      recordFirestoreErrorIfQuota(error);
      console.warn('[dailyCleanup] Durum okunamadı:', extractFirestoreErrorInfo(error));
      if (!cancelled) onData({ lastRunDate: null, lastDeletedCount: 0 });
    });
  return () => {
    cancelled = true;
  };
}

/**
 * Automatically purges closed archives older than 7 days (ONLY when sheetSynced === true),
 * performance logs older than 7 days (strictly >168h), and any stray closed faults
 * so Firestore retains the last 7 full days of history without premature deletion.
 * Team chat messages (mesajlar) are intentionally preserved and only deleted manually by Admin.
 */
export async function runDailyFirestoreCleanup(options?: {
  force?: boolean;
  sheetsWebhookUrl?: string;
}): Promise<DailyCleanupResult> {
  const now = new Date();
  const todayKey = getLocalDateKey(now);
  const startOfTodayMs = getStartOfTodayMs(now);
  // Keep 7 full days of history; only purge records strictly older than 7 days (168 hours)
  const retentionMs = 7 * 24 * 60 * 60 * 1000;
  const retentionCutoffMs = startOfTodayMs - retentionMs;
  // Also enforce strict >168h + 60s skew margin to match firestore.rules delete guard on performansLoglari
  const perfDeleteCutoffMs = Math.min(retentionCutoffMs, now.getTime() - retentionMs - 60_000);
  const force = Boolean(options?.force);
  const webhookUrl = (options?.sheetsWebhookUrl ?? '').trim();
  const localDoneKey = 'bakim_daily_cleanup_done_date_v1';
  const errors: DailyCleanupStepError[] = [];

  const recordStepError = (step: DailyCleanupStepError['step'], error: unknown) => {
    recordFirestoreErrorIfQuota(error);
    const { code, message } = extractFirestoreErrorInfo(error);
    console.warn(`[dailyCleanup:${step}] ${code}: ${message}`, error);
    if (!errors.some((e) => e.step === step && e.code === code)) {
      errors.push({ step, code, message });
    }
  };

  if (!force) {
    try {
      if (localStorage.getItem(localDoneKey) === todayKey) {
        return {
          skipped: true,
          deletedArchives: 0,
          deletedPerformanceLogs: 0,
          deletedMessages: 0,
          deletedClosedFaults: 0,
          totalDeleted: 0,
          errors,
        };
      }
    } catch {
      // Ignore storage access errors
    }
  }

  const stateRef = doc(db, 'ayarlar', 'dailyCleanup');

  if (!force) {
    try {
      const stateSnap = await getDoc(stateRef);
      recordFirestoreReads(1, 'ayarlar', false);
      const stateData = stateSnap.data() as { lastRunDate?: unknown } | undefined;
      if (stateData?.lastRunDate === todayKey) {
        try {
          localStorage.setItem(localDoneKey, todayKey);
        } catch {
          // Ignore storage access errors
        }
        return {
          skipped: true,
          deletedArchives: 0,
          deletedPerformanceLogs: 0,
          deletedMessages: 0,
          deletedClosedFaults: 0,
          totalDeleted: 0,
          errors,
        };
      }
    } catch (error) {
      recordStepError('stateRead', error);
      return {
        skipped: true,
        deletedArchives: 0,
        deletedPerformanceLogs: 0,
        deletedMessages: 0,
        deletedClosedFaults: 0,
        totalDeleted: 0,
        errors,
      };
    }
  }

  let deletedArchives = 0;
  let deletedPerformanceLogs = 0;
  let deletedMessages = 0;
  let deletedClosedFaults = 0;

  // 1. Clean closed fault archives (kapananArizalar) older than 7 days — ONLY delete sheetSynced: true records
  try {
    const archiveSnap = await getDocs(
      query(collection(db, 'kapananArizalar'), where('machine', '>=', ''), limit(300)),
    );
    recordFirestoreReads(Math.max(1, archiveSnap.size), 'arsiv', false);
    const unsyncedOlder: { id: string; faultId: string; row: string[] }[] = [];
    const safeToDeleteIds: string[] = [];

    for (const d of archiveSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      const closedAt = toDateOrNull(data.closedAt);
      if (!closedAt || closedAt.getTime() >= retentionCutoffMs) continue;

      const sheetSynced = data.sheetSynced === true;
      const row = Array.isArray(data.row) ? data.row.map((c) => String(c ?? '')) : [];

      if (sheetSynced) {
        safeToDeleteIds.push(d.id);
      } else if (webhookUrl && row.length > 0) {
        const faultId =
          typeof data.faultId === 'string' && data.faultId.trim() ? data.faultId.trim() : d.id;
        unsyncedOlder.push({ id: d.id, faultId, row });
      }
    }

    // If a Sheets webhook is configured and 7+ day old closed records are still unsynced, sync them first;
    // ONLY delete once confirmed synced (never delete unsynced records).
    if (webhookUrl && unsyncedOlder.length > 0) {
      try {
        const res = await sendRowsToSheetsWebhook(
          webhookUrl,
          unsyncedOlder.map((item) => item.row),
          unsyncedOlder.map((item) => item.faultId),
        );
        if (res.ok) {
          for (const item of unsyncedOlder) {
            safeToDeleteIds.push(item.id);
          }
        }
      } catch (error) {
        console.warn('[dailyCleanup:kapananArizalar] Sheets aktarımı tamamlanamadı, kayıtlar korundu:', error);
      }
    }

    for (const id of safeToDeleteIds) {
      try {
        await deleteDoc(doc(db, 'kapananArizalar', id));
        deletedArchives += 1;
      } catch (error) {
        recordStepError('kapananArizalar', error);
      }
    }
  } catch (error) {
    recordStepError('kapananArizalar', error);
  }

  // 2. Clean performance logs older than 7 days (single-field createdAt index, strictly >168h)
  try {
    const perfSnap = await getDocs(
      query(
        collection(db, 'performansLoglari'),
        where('createdAt', '>=', Timestamp.fromMillis(0)),
        where('createdAt', '<', Timestamp.fromMillis(perfDeleteCutoffMs)),
        orderBy('createdAt', 'asc'),
        limit(500),
      ),
    );
    recordFirestoreReads(Math.max(1, perfSnap.size), 'loglar', false);
    for (const d of perfSnap.docs) {
      try {
        await deleteDoc(doc(db, 'performansLoglari', d.id));
        deletedPerformanceLogs += 1;
      } catch (error) {
        recordStepError('performansLoglari', error);
      }
    }
  } catch (error) {
    recordStepError('performansLoglari', error);
  }

  // 3. Team chat messages (mesajlar) are NOT auto-deleted; only Admin can delete them manually.

  // 4. Clean any stray closed faults left in arizalar collection — rules-compliant single-field query (where machine >= '')
  try {
    const faultsSnap = await getDocs(
      query(collection(db, 'arizalar'), where('machine', '>=', ''), limit(200)),
    );
    recordFirestoreReads(Math.max(1, faultsSnap.size), 'arizalar', false);
    for (const d of faultsSnap.docs) {
      const data = d.data() as Record<string, unknown>;
      if (String(data.status ?? '').trim() !== 'Kapandı') continue;
      try {
        await deleteDoc(doc(db, 'arizalar', d.id));
        deletedClosedFaults += 1;
      } catch (error) {
        recordStepError('arizalar', error);
      }
    }
  } catch (error) {
    recordStepError('arizalar', error);
  }

  if (deletedArchives > 0 || deletedPerformanceLogs > 0) {
    invalidateLogsCache();
  }

  const totalDeleted =
    deletedArchives + deletedPerformanceLogs + deletedMessages + deletedClosedFaults;

  // Only record daily cleanup completion marker if all cleanup steps succeeded without errors
  if (errors.length === 0) {
    try {
      await setDoc(stateRef, {
        lastRunDate: todayKey,
        lastRunAt: serverTimestamp(),
        lastDeletedCount: totalDeleted,
      });
      try {
        localStorage.setItem(localDoneKey, todayKey);
        writeLocalTtlCache('bakim_cache_daily_cleanup_v1', {
          lastRunDate: todayKey,
          lastDeletedCount: totalDeleted,
        });
      } catch {
        // Ignore storage access errors
      }
    } catch (error) {
      recordStepError('stateWrite', error);
    }
  }

  return {
    skipped: false,
    deletedArchives,
    deletedPerformanceLogs,
    deletedMessages,
    deletedClosedFaults,
    totalDeleted,
    errors,
  };
}

// ==================== ADMIN PRIVATE FOLLOW-UP WARNINGS ON ASSIGNED FAULTS ====================

export function getFaultFollowUpSummary(fault: FaultRecord): {
  total: number;
  activeCount: number;
  pendingOpsCount: number;
  repliedCount: number;
} {
  const list = fault.adminFollowUps ?? [];
  let activeCount = 0;
  let pendingOpsCount = 0;
  let repliedCount = 0;
  for (const entry of list) {
    const ops = entry.targetOperators ?? [];
    const entryReplies = ops.filter((op) => Boolean(entry.replies[normalizeOperatorName(op)])).length;
    repliedCount += entryReplies;
    if (!entry.stopped) {
      const rem = ops.length - entryReplies;
      if (rem > 0) {
        activeCount += 1;
        pendingOpsCount += rem;
      }
    }
  }
  return { total: list.length, activeCount, pendingOpsCount, repliedCount };
}

export function getPendingFollowUpsForOperator(
  faults: FaultRecord[],
  operatorName: string,
): { fault: FaultRecord; entry: AdminFollowUpEntry }[] {
  const myKey = normalizeOperatorName(operatorName);
  if (!myKey) return [];
  const items: { fault: FaultRecord; entry: AdminFollowUpEntry }[] = [];
  for (const fault of faults) {
    const list = fault.adminFollowUps ?? [];
    for (const entry of list) {
      if (entry.stopped) continue;
      const isTargeted = (entry.targetOperators ?? []).some(
        (n) => normalizeOperatorName(n) === myKey,
      );
      if (!isTargeted) continue;
      if (entry.replies[myKey]) continue;
      items.push({ fault, entry });
    }
  }
  return items.sort((a, b) => (a.entry.createdAt || '').localeCompare(b.entry.createdAt || ''));
}

export async function sendFaultAdminFollowUp(input: {
  faultId: string;
  message: string;
  targetOperators: string[];
  adminName: string;
}): Promise<AdminFollowUpEntry> {
  const cleanMsg = input.message.trim().slice(0, 400);
  if (cleanMsg.length < 4) {
    throw new Error('Lütfen en az 4 karakterlik bir uyarı mesajı yazın.');
  }
  const uniqueTargets: string[] = [];
  const seen = new Set<string>();
  for (const raw of input.targetOperators) {
    const name = raw.trim();
    if (!name) continue;
    const key = normalizeOperatorName(name);
    if (seen.has(key)) continue;
    seen.add(key);
    uniqueTargets.push(name);
  }
  if (uniqueTargets.length === 0) {
    throw new Error('En az 1 görevli operatör seçilmelidir.');
  }

  const newEntry: AdminFollowUpEntry = {
    id: `fu_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    message: cleanMsg,
    createdBy: input.adminName.trim() || 'Admin',
    createdAt: new Date().toISOString(),
    targetOperators: uniqueTargets,
    replies: {},
    stopped: false,
    stoppedAt: null,
    stoppedBy: null,
  };

  const ref = doc(db, 'arizalar', input.faultId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Arıza kaydı bulunamadı.');
    const data = snap.data() as Record<string, unknown>;
    const existing = Array.isArray(data.adminFollowUps)
      ? (data.adminFollowUps as AdminFollowUpEntry[])
      : [];
    const next = [...existing.slice(-19), newEntry];
    tx.update(ref, { adminFollowUps: next });
  });

  return newEntry;
}

export async function replyToFaultAdminFollowUp(input: {
  faultId: string;
  followUpId: string;
  operatorName: string;
  text: string;
}): Promise<void> {
  const cleanText = input.text.trim().slice(0, 400);
  if (cleanText.length < 5) {
    throw new Error('Lütfen en az 5 karakterlik bir cevap yazın.');
  }
  const opKey = normalizeOperatorName(input.operatorName);
  if (!opKey) throw new Error('Operatör kimliği bulunamadı.');

  const ref = doc(db, 'arizalar', input.faultId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Arıza kaydı bulunamadı.');
    const data = snap.data() as Record<string, unknown>;
    const existing = Array.isArray(data.adminFollowUps)
      ? (data.adminFollowUps as AdminFollowUpEntry[])
      : [];
    const next = existing.map((entry) => {
      if (!entry || entry.id !== input.followUpId) return entry;
      const replies = entry.replies && typeof entry.replies === 'object' ? { ...entry.replies } : {};
      replies[opKey] = {
        operatorName: input.operatorName.trim(),
        text: cleanText,
        repliedAt: new Date().toISOString(),
      };
      return { ...entry, replies };
    });
    tx.update(ref, { adminFollowUps: next });
  });
}

export async function stopFaultAdminFollowUp(input: {
  faultId: string;
  followUpId?: string;
  adminName: string;
}): Promise<void> {
  const ref = doc(db, 'arizalar', input.faultId);
  const nowIso = new Date().toISOString();
  const byName = input.adminName.trim() || 'Admin';
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) throw new Error('Arıza kaydı bulunamadı.');
    const data = snap.data() as Record<string, unknown>;
    const existing = Array.isArray(data.adminFollowUps)
      ? (data.adminFollowUps as AdminFollowUpEntry[])
      : [];
    const next = existing.map((entry) => {
      if (!entry) return entry;
      if (input.followUpId && entry.id !== input.followUpId) return entry;
      if (entry.stopped) return entry;
      return {
        ...entry,
        stopped: true,
        stoppedAt: nowIso,
        stoppedBy: byName,
      };
    });
    tx.update(ref, { adminFollowUps: next });
  });
}

export async function deleteFaultAdminFollowUp(input: {
  faultId: string;
  followUpId?: string;
}): Promise<void> {
  const ref = doc(db, 'arizalar', input.faultId);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(ref);
    if (!snap.exists()) return;
    if (!input.followUpId) {
      tx.update(ref, { adminFollowUps: [] });
      return;
    }
    const data = snap.data() as Record<string, unknown>;
    const existing = Array.isArray(data.adminFollowUps)
      ? (data.adminFollowUps as AdminFollowUpEntry[])
      : [];
    const next = existing.filter((entry) => entry && entry.id !== input.followUpId);
    tx.update(ref, { adminFollowUps: next });
  });
}
