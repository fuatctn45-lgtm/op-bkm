import { getMessaging, getToken, isSupported, onMessage, type MessagePayload } from 'firebase/messaging';
import { app } from './firebase';
import { getClientBridgeSecret } from './googleSheets';
import { getJobTypePushStyle } from './jobTypeColors';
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

export function formatNewFaultPushMessage(
  fault?: Pick<FaultRecord, 'machine' | 'costCenter' | 'jobType' | 'description' | 'userName'>,
): {
  title: string;
  body: string;
  colorHex: string;
} {
  const machine = (fault?.machine || '').trim().toLocaleUpperCase('tr-TR');
  const jobType = (fault?.jobType || '').trim().toLocaleUpperCase('tr-TR');
  const style = getJobTypePushStyle(fault?.jobType);
  return {
    title: machine ? `${style.dot} ${machine}` : 'Arıza Bildirimi',
    body: jobType || 'Yeni arıza geldi.',
    colorHex: style.colorHex,
  };
}

export function formatAssignmentPushMessage(
  fault: Pick<FaultRecord, 'machine' | 'description' | 'costCenter'>,
  operatorName: string,
): { title: string; body: string } {
  const shortName = formatShortOperatorName(operatorName);
  const title = `Arıza Bildirimi • ${fault.machine}`;
  const desc = fault.description ? ` (${fault.description})` : '';
  const body = `${shortName}, ${fault.machine} arızası size atandı${desc}. Başlamak için QR okutun.`;
  return { title, body };
}

export function formatTeamChatPushMessage(): { title: string; body: string } {
  return {
    title: 'Sistem Mesajı',
    body: 'Sistem mesajı geldi.',
  };
}

export function getSavedPushToken(): string {
  try {
    return localStorage.getItem(LAST_TOKEN_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

function resolveAppBaseUrl(): string {
  const baseUrl = import.meta.env.BASE_URL || '/';
  try {
    const resolved = new URL(baseUrl, window.location.origin).href;
    return resolved.endsWith('/') ? resolved : `${resolved}/`;
  } catch {
    return `${window.location.origin}/`;
  }
}

export async function showLocalFaultNotification(
  title: string,
  body: string,
  tag?: string,
  meta?: { tab?: string; faultId?: string; type?: string },
): Promise<boolean> {
  if (getNotificationPermissionState() !== 'granted') return false;
  const appBaseUrl = resolveAppBaseUrl();
  const icon = `${appBaseUrl}notification-icon.png?v=akg4`;
  const badge = `${appBaseUrl}notification-badge.png?v=akg3`;
  const targetTab = meta?.tab || (meta?.type === 'team_chat' ? 'chat' : '');
  const targetUrl = targetTab
    ? `${appBaseUrl}?tab=${encodeURIComponent(targetTab)}`
    : appBaseUrl;

  try {
    if ('serviceWorker' in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      const fcmReg = regs.find(
        (r) =>
          r.active &&
          (r.scope.includes('firebase-cloud-messaging-push-scope') ||
            r.active.scriptURL.includes('firebase-messaging-sw.js')),
      );
      const activeReg = fcmReg || regs.find((r) => r.active);
      if (activeReg && typeof activeReg.showNotification === 'function') {
        const swOptions: NotificationOptions & { renotify?: boolean } = {
          body,
          icon,
          badge,
          tag: tag || 'bakim-takip-ariza',
          renotify: true,
          requireInteraction: true,
          data: {
            url: targetUrl,
            tab: targetTab,
            faultId: meta?.faultId || '',
            type: meta?.type || '',
          },
        };
        await activeReg.showNotification(title, swOptions);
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

export interface PushDeviceRecord {
  operatorId: string;
  operatorName: string;
  discipline: string;
  role: string;
  token: string;
  platform: string;
  updatedAt?: string;
  source?: 'sheet' | 'firestore';
}

export type PushTargetMode = 'operator' | 'device' | 'discipline' | 'all';

export async function postToPushWebhook(
  webhookUrl: string,
  payload: Record<string, unknown>,
): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  tokensCount?: number;
  matchedCount?: number;
  tokens?: PushDeviceRecord[];
  skipped?: boolean;
  error?: string;
}> {
  const cleaned = webhookUrl.trim();
  if (!cleaned) {
    return { ok: false, error: 'Apps Script Web App adresi tanımlı değil.' };
  }

  const bridgeSecret = getClientBridgeSecret();
  const body = JSON.stringify(
    bridgeSecret ? { ...payload, bridgeSecret } : payload,
  );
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
        matchedCount?: number;
        tokens?: PushDeviceRecord[];
        skipped?: boolean;
        error?: string;
      };
      if (parsed.ok) {
        return {
          ok: true,
          sent: parsed.sent,
          failed: parsed.failed,
          tokensCount: parsed.tokensCount,
          matchedCount: parsed.matchedCount,
          tokens: Array.isArray(parsed.tokens) ? parsed.tokens : undefined,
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
    const registration = await navigator.serviceWorker.register(swUrl, {
      scope: swScope,
      updateViaCache: 'none',
    });
    void registration.update().catch(() => {});

    // Wait for THIS FCM registration (not page-scope navigator.serviceWorker.ready) to become active
    if (!registration.active) {
      await new Promise<void>((resolve) => {
        const worker = registration.installing || registration.waiting;
        if (!worker) {
          resolve();
          return;
        }
        const timer = window.setTimeout(resolve, 8000);
        const handleState = () => {
          if (worker.state === 'activated' || worker.state === 'redundant' || registration.active) {
            window.clearTimeout(timer);
            worker.removeEventListener('statechange', handleState);
            resolve();
          }
        };
        worker.addEventListener('statechange', handleState);
      });
    }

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
    const appUrl = resolveAppBaseUrl();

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
            appUrl,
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
    tag?: string;
    type?: string;
    tab?: string;
    machine?: string;
    jobType?: string;
  }) => void,
): Promise<() => void> {
  if (isNativeCapacitorApp()) return () => {};
  try {
    const supported = await isSupported();
    if (!supported) return () => {};
    const messaging = getMessaging(app);
    return onMessage(messaging, (payload: MessagePayload) => {
      const type = payload.data?.type;
      const tab = payload.data?.tab;
      const machine = payload.data?.machine;
      const jobType = payload.data?.jobType;
      const isChat = type === 'team_chat' || tab === 'chat';
      const fallbackFaultMsg = !isChat
        ? formatNewFaultPushMessage({
            machine: machine || '',
            jobType: jobType || '',
            costCenter: '',
            description: '',
            userName: '',
          })
        : null;
      const title =
        payload.notification?.title ||
        payload.data?.title ||
        (isChat ? 'Sistem Mesajı' : fallbackFaultMsg?.title || 'Arıza Bildirimi');
      const body =
        payload.notification?.body ||
        payload.data?.body ||
        (isChat ? 'Sistem mesajı geldi.' : fallbackFaultMsg?.body || 'Arıza geldi.');
      const faultId = payload.data?.faultId;
      const tag = payload.data?.tag;
      onPayload({ title, body, faultId, tag, type, tab, machine, jobType });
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
  const { title, body, colorHex } = formatNewFaultPushMessage(fault);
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
    color: colorHex,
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
    senderToken?: string;
  },
): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  tokensCount?: number;
  skipped?: boolean;
  error?: string;
}> {
  if (!sheetsWebhookUrl.trim()) return { ok: false, error: 'Webhook tanımlı değil.' };
  const { title, body } = formatTeamChatPushMessage();
  const senderToken = (input.senderToken ?? getSavedPushToken()).trim();
  return postToPushWebhook(sheetsWebhookUrl, {
    action: 'notify_team_chat',
    messageId: input.messageId,
    senderName: input.senderName,
    senderToken,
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
    title: 'Arıza Bildirimi • Test',
    body: `${formatShortOperatorName(operatorName)}, Arıza Bildirimi sistemi başarıyla çalışıyor!`,
  });
}

export async function triggerShiftEndWarningPushViaWebhook(
  sheetsWebhookUrl: string,
  input: {
    shiftLabel: string;
    messageId?: string;
  },
): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  tokensCount?: number;
  error?: string;
}> {
  if (!sheetsWebhookUrl.trim()) return { ok: false, error: 'Webhook tanımlı değil.' };
  const title = 'Vardiya Sonu Uyarısı';
  const body = `${input.shiftLabel}: Vardiya sonu raporu çıkartılacak — lütfen 2 dk içinde vardiyanızı devredin veya işinizi kapatın.`;

  const res = await postToPushWebhook(sheetsWebhookUrl, {
    action: 'notify_shift_warning',
    title,
    body,
  });

  // If the deployed Apps Script hasn't been updated with notify_shift_warning yet,
  // it falls through to sheet writer (sent === undefined). Fallback to notify_team_chat
  // with empty senderToken so all registered devices still receive the push immediately.
  if (res.ok && typeof res.sent === 'number') {
    return res;
  }

  return postToPushWebhook(sheetsWebhookUrl, {
    action: 'notify_team_chat',
    messageId: input.messageId || `shift-warn-${Date.now()}`,
    senderName: '',
    senderToken: '',
    title,
    body,
  });
}

export async function listPushTokensViaWebhook(
  sheetsWebhookUrl: string,
): Promise<{
  ok: boolean;
  tokens: PushDeviceRecord[];
  needsScriptUpdate?: boolean;
  error?: string;
}> {
  if (!sheetsWebhookUrl.trim()) {
    return { ok: false, tokens: [], error: 'Apps Script Web App adresi tanımlı değil.' };
  }
  const res = await postToPushWebhook(sheetsWebhookUrl, {
    action: 'list_push_tokens',
  });
  if (!res.ok) {
    return { ok: false, tokens: [], error: res.error };
  }
  if (!Array.isArray(res.tokens)) {
    return { ok: false, tokens: [], needsScriptUpdate: true };
  }
  return {
    ok: true,
    tokens: res.tokens
      .filter((t) => t && typeof t.token === 'string' && t.token.trim().length > 0)
      .map((t) => ({
        ...t,
        source: 'sheet' as const,
      })),
  };
}

export async function sendTargetedPushViaWebhook(
  sheetsWebhookUrl: string,
  input: {
    mode: PushTargetMode;
    targetOperatorId?: string;
    targetOperatorName?: string;
    targetToken?: string;
    targetDiscipline?: 'Elektrik' | 'Mekanik';
    title: string;
    body: string;
    tab?: 'active' | 'chat' | 'performance' | 'logs';
  },
): Promise<{
  ok: boolean;
  sent?: number;
  failed?: number;
  matchedCount?: number;
  tokensCount?: number;
  needsScriptUpdate?: boolean;
  error?: string;
}> {
  const cleanedTitle = input.title.trim().slice(0, 80) || 'Admin Bildirimi';
  const cleanedBody = input.body.trim().slice(0, 240);
  if (!cleanedBody) {
    return { ok: false, error: 'Lütfen bildirim mesajını yazın.' };
  }
  const res = await postToPushWebhook(sheetsWebhookUrl, {
    action: 'send_targeted_push',
    mode: input.mode,
    targetOperatorId: input.targetOperatorId || '',
    targetOperatorName: input.targetOperatorName || '',
    targetToken: input.targetToken || '',
    targetDiscipline: input.targetDiscipline || '',
    title: cleanedTitle,
    body: cleanedBody,
    tab: input.tab || 'active',
  });
  if (!res.ok) return res;
  // If deployed Apps Script doesn't have send_targeted_push yet, it falls through
  // to the generic sheet writer returning { ok: true } without sent/tokensCount.
  if (typeof res.sent !== 'number' && typeof res.matchedCount !== 'number') {
    return {
      ok: false,
      needsScriptUpdate: true,
      error:
        'Hedefli gönderim için yukarıdaki güncel Apps Script kodunu Google Sheets → Apps Script içine yapıştırıp Yeni sürüm olarak dağıtın.',
    };
  }
  return res;
}
