import { doc, getDocFromServer } from 'firebase/firestore';
import { db } from './firebase';

export const SPARK_DAILY_READ_LIMIT = 50_000;
export const SPARK_DAILY_WRITE_LIMIT = 20_000;
export const SPARK_DAILY_DELETE_LIMIT = 20_000;

export const FIREBASE_USAGE_CONSOLE_URL =
  'https://console.firebase.google.com/project/arizabildirim-89dfa/firestore/databases/(default)/usage';

const STORAGE_KEY = 'bakim_firestore_quota_stats_v1';

export type QuotaReadSource =
  | 'arizalar'
  | 'bakimOplari'
  | 'mesajlar'
  | 'loglar'
  | 'arsiv'
  | 'ayarlar'
  | 'diger';

export interface ClientQuotaStats {
  dayKey: string;
  serverReads: number;
  cacheHits: number;
  writes: number;
  deletes: number;
  bySource: Record<QuotaReadSource, number>;
  lastQuotaErrorAt: string | null;
  lastQuotaErrorMsg: string | null;
  updatedAt: string;
}

export interface QuotaResetInfo {
  dayKey: string;
  elapsedMinutesToday: number;
  remainingMinutes: number;
  resetInHours: number;
  resetInMinutes: number;
  resetAtTrLabel: string;
}

export interface AppsScriptQuotaSnapshot {
  date: string;
  reads: number;
  runs: number;
  lastRunAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  intervalMin: number;
  triggerActive: boolean;
}

export interface LiveQuotaCheckResult {
  checkedAt: string;
  firestoreStatus: 'ok' | 'quota-exceeded' | 'offline-or-error';
  firestoreMessage: string;
  bridgeReachable: boolean;
  bridgeHasQuotaTelemetry: boolean;
  bridgeSecretConfigured: boolean;
  bridgeSecurityWarning: string | null;
  pushConfigured: boolean;
  tokensCount: number;
  appsScriptQuota: AppsScriptQuotaSnapshot | null;
}

function getPacificParts(now: Date): {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
} {
  try {
    const fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = fmt.formatToParts(now);
    const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? '0');
    const hourRaw = get('hour');
    return {
      year: get('year'),
      month: get('month'),
      day: get('day'),
      hour: hourRaw === 24 ? 0 : hourRaw,
      minute: get('minute'),
    };
  } catch {
    // Fallback: UTC-8 (PST)
    const shifted = new Date(now.getTime() - 8 * 60 * 60 * 1000);
    return {
      year: shifted.getUTCFullYear(),
      month: shifted.getUTCMonth() + 1,
      day: shifted.getUTCDate(),
      hour: shifted.getUTCHours(),
      minute: shifted.getUTCMinutes(),
    };
  }
}

export function getPacificQuotaDayKey(now = new Date()): string {
  const p = getPacificParts(now);
  const mm = String(p.month).padStart(2, '0');
  const dd = String(p.day).padStart(2, '0');
  return `${p.year}-${mm}-${dd}`;
}

export function getFirebaseQuotaResetInfo(now = new Date()): QuotaResetInfo {
  const p = getPacificParts(now);
  const dayKey = `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  const elapsedMinutesToday = Math.max(0, Math.min(1440, p.hour * 60 + p.minute));
  const remainingMinutes = Math.max(1, 1440 - elapsedMinutesToday);
  const resetInHours = Math.floor(remainingMinutes / 60);
  const resetInMinutes = remainingMinutes % 60;

  const nextResetDate = new Date(now.getTime() + remainingMinutes * 60 * 1000);
  let resetAtTrLabel = '11:00';
  try {
    resetAtTrLabel = new Intl.DateTimeFormat('tr-TR', {
      timeZone: 'Europe/Istanbul',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).format(nextResetDate);
  } catch {
    resetAtTrLabel = '11:00';
  }

  return {
    dayKey,
    elapsedMinutesToday,
    remainingMinutes,
    resetInHours,
    resetInMinutes,
    resetAtTrLabel,
  };
}

function createEmptyStats(dayKey: string): ClientQuotaStats {
  return {
    dayKey,
    serverReads: 0,
    cacheHits: 0,
    writes: 0,
    deletes: 0,
    bySource: {
      arizalar: 0,
      bakimOplari: 0,
      mesajlar: 0,
      loglar: 0,
      arsiv: 0,
      ayarlar: 0,
      diger: 0,
    },
    lastQuotaErrorAt: null,
    lastQuotaErrorMsg: null,
    updatedAt: new Date().toISOString(),
  };
}

const listeners = new Set<(stats: ClientQuotaStats) => void>();

function notifyListeners(stats: ClientQuotaStats) {
  listeners.forEach((fn) => {
    try {
      fn(stats);
    } catch {
      // Ignore subscriber errors
    }
  });
}

export function getClientQuotaStats(): ClientQuotaStats {
  const todayKey = getPacificQuotaDayKey();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createEmptyStats(todayKey);
    const parsed = JSON.parse(raw) as Partial<ClientQuotaStats>;
    if (parsed.dayKey !== todayKey) {
      const fresh = createEmptyStats(todayKey);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(fresh));
      return fresh;
    }
    return {
      dayKey: todayKey,
      serverReads: Number(parsed.serverReads ?? 0) || 0,
      cacheHits: Number(parsed.cacheHits ?? 0) || 0,
      writes: Number(parsed.writes ?? 0) || 0,
      deletes: Number(parsed.deletes ?? 0) || 0,
      bySource: {
        arizalar: Number(parsed.bySource?.arizalar ?? 0) || 0,
        bakimOplari: Number(parsed.bySource?.bakimOplari ?? 0) || 0,
        mesajlar: Number(parsed.bySource?.mesajlar ?? 0) || 0,
        loglar: Number(parsed.bySource?.loglar ?? 0) || 0,
        arsiv: Number(parsed.bySource?.arsiv ?? 0) || 0,
        ayarlar: Number(parsed.bySource?.ayarlar ?? 0) || 0,
        diger: Number(parsed.bySource?.diger ?? 0) || 0,
      },
      lastQuotaErrorAt: typeof parsed.lastQuotaErrorAt === 'string' ? parsed.lastQuotaErrorAt : null,
      lastQuotaErrorMsg:
        typeof parsed.lastQuotaErrorMsg === 'string' ? parsed.lastQuotaErrorMsg : null,
      updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : new Date().toISOString(),
    };
  } catch {
    return createEmptyStats(todayKey);
  }
}

function saveStats(next: ClientQuotaStats) {
  next.updatedAt = new Date().toISOString();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage failures
  }
  notifyListeners(next);
}

export function recordFirestoreReads(
  count: number,
  source: QuotaReadSource,
  fromCache = false,
): void {
  if (count <= 0) return;
  const stats = getClientQuotaStats();
  if (fromCache) {
    stats.cacheHits += count;
  } else {
    stats.serverReads += count;
    stats.bySource[source] = (stats.bySource[source] ?? 0) + count;
  }
  saveStats(stats);
}

export function recordFirestoreWrites(count = 1): void {
  if (count <= 0) return;
  const stats = getClientQuotaStats();
  stats.writes += count;
  saveStats(stats);
}

export function recordFirestoreDeletes(count = 1): void {
  if (count <= 0) return;
  const stats = getClientQuotaStats();
  stats.deletes += count;
  saveStats(stats);
}

export function isQuotaExceededError(err: unknown): boolean {
  if (!err) return false;
  const code =
    typeof err === 'object' && 'code' in err ? String((err as { code?: unknown }).code ?? '') : '';
  const msg = err instanceof Error ? err.message : String(err);
  const combined = `${code} ${msg}`.toLowerCase();
  return (
    combined.includes('resource-exhausted') ||
    combined.includes('quota exceeded') ||
    combined.includes('kota')
  );
}

export function recordFirestoreErrorIfQuota(err: unknown): void {
  if (!isQuotaExceededError(err)) return;
  const stats = getClientQuotaStats();
  stats.lastQuotaErrorAt = new Date().toISOString();
  stats.lastQuotaErrorMsg = err instanceof Error ? err.message : String(err);
  saveStats(stats);
}

export function clearRecordedQuotaError(): void {
  const stats = getClientQuotaStats();
  if (!stats.lastQuotaErrorAt && !stats.lastQuotaErrorMsg) return;
  stats.lastQuotaErrorAt = null;
  stats.lastQuotaErrorMsg = null;
  saveStats(stats);
}

export function resetClientQuotaStats(): ClientQuotaStats {
  const fresh = createEmptyStats(getPacificQuotaDayKey());
  saveStats(fresh);
  return fresh;
}

export function subscribeClientQuotaStats(
  listener: (stats: ClientQuotaStats) => void,
): () => void {
  listeners.add(listener);
  listener(getClientQuotaStats());
  return () => {
    listeners.delete(listener);
  };
}

export async function checkLiveQuotaStatus(
  sheetsWebhookUrl: string,
): Promise<LiveQuotaCheckResult> {
  const checkedAt = new Date().toISOString();

  // 1. Live single-doc Firestore server probe (1 read) to verify whether quota is open or exhausted
  let firestoreStatus: LiveQuotaCheckResult['firestoreStatus'] = 'ok';
  let firestoreMessage = 'Firestore sunucusu aktif ve okuma kotası açık.';
  try {
    await getDocFromServer(doc(db, 'ayarlar', 'pushConfig'));
    recordFirestoreReads(1, 'ayarlar', false);
    clearRecordedQuotaError();
  } catch (err) {
    if (isQuotaExceededError(err)) {
      firestoreStatus = 'quota-exceeded';
      firestoreMessage =
        'Firestore günlük ücretsiz okuma kotası (50.000) şu an dolu görünüyor (resource-exhausted).';
      recordFirestoreErrorIfQuota(err);
    } else {
      firestoreStatus = 'offline-or-error';
      firestoreMessage =
        err instanceof Error
          ? `Bağlantı kontrol edilemedi: ${err.message}`
          : 'Firestore sunucusuna şu an ulaşılamıyor.';
    }
  }

  // 2. Fetch Apps Script bridge telemetry (0 Firestore reads)
  let bridgeReachable = false;
  let bridgeHasQuotaTelemetry = false;
  let pushConfigured = false;
  let tokensCount = 0;
  let bridgeSecretConfigured = false;
  let bridgeSecurityWarning: string | null = null;
  let appsScriptQuota: AppsScriptQuotaSnapshot | null = null;

  const cleanedUrl = sheetsWebhookUrl.trim();
  if (cleanedUrl) {
    try {
      const res = await fetch(cleanedUrl, { method: 'GET', cache: 'no-store' });
      const text = await res.text();
      const parsed = JSON.parse(text) as {
        ok?: boolean;
        pushConfigured?: boolean;
        tokensCount?: number;
        bridgeSecretConfigured?: boolean;
        securityWarning?: string | null;
        quota?: Partial<AppsScriptQuotaSnapshot>;
      };
      if (parsed && parsed.ok) {
        bridgeReachable = true;
        pushConfigured = Boolean(parsed.pushConfigured);
        tokensCount = Number(parsed.tokensCount ?? 0) || 0;
        bridgeSecretConfigured = Boolean(parsed.bridgeSecretConfigured);
        bridgeSecurityWarning =
          typeof parsed.securityWarning === 'string'
            ? parsed.securityWarning
            : bridgeSecretConfigured
              ? null
              : 'BRIDGE_SECRET ayarlı değil — Apps Script Proje Ayarları → Komut Dosyası Özellikleri bölümüne BRIDGE_SECRET eklemeniz önerilir.';
        if (parsed.quota && typeof parsed.quota === 'object') {
          bridgeHasQuotaTelemetry = true;
          appsScriptQuota = {
            date: String(parsed.quota.date ?? getPacificQuotaDayKey()),
            reads: Number(parsed.quota.reads ?? 0) || 0,
            runs: Number(parsed.quota.runs ?? 0) || 0,
            lastRunAt: typeof parsed.quota.lastRunAt === 'string' ? parsed.quota.lastRunAt : null,
            lastError: typeof parsed.quota.lastError === 'string' ? parsed.quota.lastError : null,
            lastErrorAt:
              typeof parsed.quota.lastErrorAt === 'string' ? parsed.quota.lastErrorAt : null,
            intervalMin: Number(parsed.quota.intervalMin ?? 1) || 1,
            triggerActive: Boolean(parsed.quota.triggerActive),
          };
          if (
            appsScriptQuota.lastError &&
            appsScriptQuota.lastError.toLowerCase().includes('429') &&
            firestoreStatus === 'ok'
          ) {
            firestoreMessage = 'Firestore açık ancak arka plan köprüsünde önceki kota uyarısı kaydı var.';
          }
        }
      }
    } catch {
      bridgeReachable = false;
    }
  }

  return {
    checkedAt,
    firestoreStatus,
    firestoreMessage,
    bridgeReachable,
    bridgeHasQuotaTelemetry,
    pushConfigured,
    tokensCount,
    bridgeSecretConfigured,
    bridgeSecurityWarning,
    appsScriptQuota,
  };
}
