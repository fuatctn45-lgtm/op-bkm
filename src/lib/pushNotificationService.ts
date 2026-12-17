import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { app } from './firebase';
import { formatShortOperatorName, saveOperatorPushToken } from './maintenanceService';
import type { FaultRecord, MaintenanceOperator } from '../types/app';

export type PushPermissionState = 'granted' | 'denied' | 'default' | 'unsupported';

const LAST_TOKEN_STORAGE_KEY = 'bakim_takip_fcm_token_v1';

export function isNativeCapacitorApp(): boolean {
  if (typeof window === 'undefined') return false;
  return Boolean(
    (
      window as unknown as {
        Capacitor?: { isNativePlatform?: () => boolean };
      }
    ).Capacitor?.isNativePlatform?.(),
  );
}

export function getNotificationPermissionState(): PushPermissionState {
  if (typeof window === 'undefined' || typeof Notification === 'undefined') {
    return 'unsupported';
  }
  const perm = Notification.permission;
  if (perm === 'granted' || perm === 'denied' || perm === 'default') {
    return perm;
  }
  return 'unsupported';
}

export function playFaultAlertTone(): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const schedulePulse = (startOffset: number, freqA: number, freqB: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freqA, now + startOffset);
      osc.frequency.setValueAtTime(freqB, now + startOffset + 0.12);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.linearRampToValueAtTime(0.16, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + 0.28);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + 0.3);
    };

    schedulePulse(0, 880, 1318.5);
    schedulePulse(0.32, 880, 1318.5);

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore autoplay restrictions
  }
}

export function vibrateFaultAlert(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([250, 100, 250, 100, 400]);
    }
  } catch {
    // Ignore unsupported vibration APIs
  }
}

export function formatNewFaultPushMessage(fault: Pick<FaultRecord, 'machine' | 'costCenter' | 'jobType' | 'description' | 'userName'>): {
  title: string;
  body: string;
} {
  const unitTag = fault.jobType ? ` (${fault.jobType})` : '';
  const title = `🚨 YENİ ARIZA • ${fault.machine}${unitTag}`;
  const parts: string[] = [];
  if (fault.costCenter) parts.push(`Bölüm: ${fault.costCenter}`);
  if (fault.description) parts.push(fault.description);
  if (fault.userName) parts.push(`Bildiren: ${fault.userName}`);
  const body =
    parts.length > 0
      ? `${parts.join(' | ')} — Müdahale için dokunun.`
      : 'Yeni makine arızası açıldı. Müdahale için dokunun.';
  return { title, body };
}

export function formatAssignmentPushMessage(
  fault: Pick<FaultRecord, 'machine' | 'description' | 'costCenter'>,
  operatorName: string,
): { title: string; body: string } {
  const shortName = formatShortOperatorName(operatorName);
  const title = `🔧 GÖREV ATANDI • ${fault.machine}`;
  const desc = fault.description ? ` (${fault.description})` : '';
  const body = `${shortName}, ${fault.machine} arızası size atandı${desc}. Başlamak için QR okutun.`;
  return { title, body };
}

export function formatTeamChatPushMessage(input: {
  senderName: string;
  text: string;
  machine?: string | null;
}): { title: string; body: string } {
  const shortSender = formatShortOperatorName(input.senderName);
  const title = '💬 Ekip Sohbeti • Yeni Mesaj';
  const cleaned = input.text.trim().replace(/\s+/g, ' ');
  const preview = cleaned.length > 120 ? `${cleaned.slice(0, 117)}...` : cleaned;
  const machinePrefix = input.machine ? `[${input.machine}] ` : '';
  const body = `${shortSender}: ${machinePrefix}${preview || 'Yeni ekip mesajı var.'}`;
  return { title, body };
}

export async function showLocalFaultNotification(
  title: string,
  body: string,
  tag?: string,
): Promise<boolean> {
  if (getNotificationPermissionState() !== 'granted') return false;
  const baseUrl = import.meta.env.BASE_URL || './';
  const icon = `${baseUrl}pwa-192x192.png`;

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      const activeReg = regs.find((r) => r.active);
      if (activeReg && typeof activeReg.showNotification === 'function') {
        await activeReg.showNotification(title, {
          body,
          icon,
          badge: icon,
          tag: tag || 'bakim-takip-ariza',
          requireInteraction: true,
        });
        return true;
      }
    }
  } catch {
    // Fallback to window Notification below
  }

  try {
    const n = new Notification(title, {
      body,
      icon,
      tag: tag || 'bakim-takip-ariza',
    });
    n.onclick = () => {
      window.focus();
      n.close();
    };
    return true;
  } catch {
    return false;
  }
}

function getDevicePlatformLabel(): string {
  if (typeof navigator === 'undefined') return 'web';
  const ua = navigator.userAgent.toLowerCase();
  if (/android/.test(ua)) return 'android';
  if (/iphone|ipad|ipod/.test(ua)) return 'ios';
  return 'desktop';
}

export async function postToPushWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  tokensCount?: number;
  skipped?: boolean;
  error?: string;
}> {
  const cleaned = webhookUrl.trim();
  if (!cleaned) {
    return { ok: false, error: 'Apps Script Web App adresi tanımlı değil.' };
  }

  const body = JSON.stringify(payload);
  try {
    const res = await fetch(cleaned, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body,
    });
    const text = await res.text();
    try {
      const parsed = JSON.parse(text) as {
        ok?: boolean;
        sent?: number;
        failed?: number;
        tokensCount?: number;
        skipped?: boolean;
        error?: string;
      };
      if (parsed.ok) {
        return {
          ok: true,
          sent: parsed.sent,
          failed: parsed.failed,
          tokensCount: parsed.tokensCount,
          skipped: parsed.skipped,
        };
      }
      return { ok: false, error: parsed.error || 'Push köprüsü hata döndürdü.' };
    } catch {
      return res.ok
        ? { ok: true }
        : { ok: false, error: `HTTP ${res.status} — Apps Script yanıtı okunamadı.` };
    }
  } catch {
    // Fallback fire-and-forget no-cors for restricted factory networks
    try {
      await fetch(cleaned, {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body,
      });
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Push köprüsüne ulaşılamadı.',
      };
    }
  }
}

export interface RegisterPushResult {
  ok: boolean;
  permission: PushPermissionState;
  mode: 'fcm' | 'local-only' | 'none';
  token?: string;
  message: string;
}

export async function registerPushForOperator(options: {
  operator: MaintenanceOperator;
  vapidKey: string;
  sheetsWebhookUrl: string;
  interactive: boolean;
}): Promise<RegisterPushResult> {
  const { operator, vapidKey, sheetsWebhookUrl, interactive } = options;

  let permission = getNotificationPermissionState();
  if (permission === 'unsupported') {
    return {
      ok: false,
      permission,
      mode: 'none',
      message:
        'Bu tarayıcı bildirimleri desteklemiyor. iPhone kullanıyorsanız Safari’den "Ana Ekrana Ekle" ile açın.',
    };
  }

  if (permission === 'default') {
    if (!interactive) {
      return {
        ok: false,
        permission,
        mode: 'none',
        message: 'Bildirim izni henüz verilmedi.',
      };
    }
    try {
      const asked = await Notification.requestPermission();
      permission = asked === 'granted' || asked === 'denied' ? asked : 'default';
    } catch {
      return {
        ok: false,
        permission: 'denied',
        mode: 'none',
        message: 'Bildirim izni alınamadı.',
      };
    }
  }

  if (permission !== 'granted') {
    return {
      ok: false,
      permission,
      mode: 'none',
      message: 'Bildirim izni engellenmiş. Tarayıcı site ayarlarından bildirimlere izin verin.',
    };
  }

  const cleanedVapid = vapidKey.trim();
  if (!cleanedVapid || isNativeCapacitorApp()) {
    return {
      ok: true,
      permission: 'granted',
      mode: 'local-only',
      message: cleanedVapid
        ? 'Cihaz içi sesli ve anlık bildirimler açıldı.'
        : 'Anlık tarayıcı bildirimleri açıldı (Kilit ekranı push için Admin panelinden VAPID anahtarı girilmelidir).',
    };
  }

  try {
    const supported = await isSupported();
    if (!supported || !('serviceWorker' in navigator)) {
      return {
        ok: true,
        permission: 'granted',
        mode: 'local-only',
        message: 'Anlık tarayıcı bildirimleri açıldı (Arka plan FCM bu tarayıcıda desteklenmiyor).',
      };
    }

    const baseUrl = import.meta.env.BASE_URL || '/';
    const swUrl = `${baseUrl}firebase-messaging-sw.js`;
    const swScope = `${baseUrl}firebase-cloud-messaging-push-scope/`;
    const registration = await navigator.serviceWorker.register(swUrl, { scope: swScope });
    await navigator.serviceWorker.ready;

    const messaging = getMessaging(app);
    const token = await getToken(messaging, {
      vapidKey: cleanedVapid,
      serviceWorkerRegistration: registration,
    });

    if (!token) {
      return {
        ok: true,
        permission: 'granted',
        mode: 'local-only',
        message: 'Anlık bildirimler açıldı ancak FCM cihaz kimliği alınamadı. VAPID anahtarını kontrol edin.',
      };
    }

    try {
      localStorage.setItem(LAST_TOKEN_STORAGE_KEY, token);
    } catch {
      // Ignore storage errors
    }

    const platform = getDevicePlatformLabel();

    // Save token to both Firestore (best-effort) and Apps Script Sheet (Option B primary)
    await Promise.allSettled([
      saveOperatorPushToken({
        operatorId: operator.id,
        operatorName: operator.name,
        discipline: operator.discipline,
        role: operator.role,
        token,
        platform,
      }),
      sheetsWebhookUrl.trim()
        ? postToPushWebhook(sheetsWebhookUrl, {
            action: 'register_push_token',
            operatorId: operator.id,
            operatorName: operator.name,
            discipline: operator.discipline,
            role: operator.role,
            token,
            platform,
          })
        : Promise.resolve({ ok: true }),
    ]);

    return {
      ok: true,
      permission: 'granted',
      mode: 'fcm',
      token,
      message: 'Kilit ekranı arıza bildirimleri (FCM) bu cihaz için aktif edildi!',
    };
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    return {
      ok: true,
      permission: 'granted',
      mode: 'local-only',
      message: `Anlık bildirimler açıldı; kilit ekranı FCM kaydı yapılamadı (${detail}).`,
    };
  }
}

export async function subscribeForegroundPushMessages(
  onPayload: (payload: {
    title: string;
    body: string;
    faultId?: string;
    type?: string;
    tab?: string;
  }) => void,
): Promise<() => void> {
  if (isNativeCapacitorApp()) return () => {};
  try {
    const supported = await isSupported();
    if (!supported) return () => {};
    const messaging = getMessaging(app);
    return onMessage(messaging, (payload: MessagePayload) => {
      const title = payload.notification?.title || payload.data?.title || 'Yeni Arıza Bildirimi';
      const body = payload.notification?.body || payload.data?.body || '';
      const faultId = payload.data?.faultId;
      const type = payload.data?.type;
      const tab = payload.data?.tab;
      onPayload({ title, body, faultId, type, tab });
    });
  } catch {
    return () => {};
  }
}

export async function triggerNewFaultPushViaWebhook(
  sheetsWebhookUrl: string,
  fault: FaultRecord,
): Promise<void> {
  if (!sheetsWebhookUrl.trim()) return;
  const { title, body } = formatNewFaultPushMessage(fault);
  await postToPushWebhook(sheetsWebhookUrl, {
    action: 'notify_new_fault',
    faultId: fault.id,
    machine: fault.machine,
    costCenter: fault.costCenter,
    jobType: fault.jobType,
    description: fault.description,
    userName: fault.userName,
    title,
    body,
  });
}

export async function triggerAssignmentPushViaWebhook(
  sheetsWebhookUrl: string,
  fault: FaultRecord,
  operatorName: string,
): Promise<void> {
  if (!sheetsWebhookUrl.trim() || !operatorName.trim()) return;
  const { title, body } = formatAssignmentPushMessage(fault, operatorName);
  await postToPushWebhook(sheetsWebhookUrl, {
    action: 'notify_assignment',
    faultId: fault.id,
    targetOperatorName: operatorName,
    machine: fault.machine,
    title,
    body,
  });
}

export async function triggerTeamChatPushViaWebhook(
  sheetsWebhookUrl: string,
  input: {
    messageId: string;
    senderName: string;
    senderDiscipline?: string;
    text: string;
    machine?: string | null;
  },
): Promise<void> {
  if (!sheetsWebhookUrl.trim()) return;
  const { title, body } = formatTeamChatPushMessage(input);
  await postToPushWebhook(sheetsWebhookUrl, {
    action: 'notify_team_chat',
    messageId: input.messageId,
    senderName: input.senderName,
    senderDiscipline: input.senderDiscipline || '',
    machine: input.machine || '',
    title,
    body,
  });
}

export async function sendTestPushViaWebhook(
  sheetsWebhookUrl: string,
  operatorName: string,
): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  tokensCount?: number;
  error?: string;
}> {
  return postToPushWebhook(sheetsWebhookUrl, {
    action: 'test_push',
    targetOperatorName: operatorName,
    title: '🔔 Bakım Takip • Test Bildirimi',
    body: `${formatShortOperatorName(operatorName)}, arıza bildirim sistemi başarıyla çalışıyor!`,
  });
}
