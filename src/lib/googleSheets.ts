import { DEFAULT_ETIKET_QR_CATALOG } from '../data/defaultEtiketCatalog';
import { DOWNTIME_REASONS, FAULT_REASONS } from '../data/defaultPlan';
import type {
  Discipline,
  FaultRecord,
  InterventionEntry,
  MachineQrMapping,
  OperatorRole,
  ReferenceLists,
  SheetOperatorSeed,
} from '../types/app';

export const DEFAULT_SPREADSHEET_ID = '17SimRKvaSCkCSTQcW8rQzn-xgJX9lpYE0t6FME_qANA';
export const ARCHIVE_SHEET_NAME = 'ariza-giris';
export const OPERATOR_LOGS_SHEET_NAME = 'operator_logs';
export const REFERENCE_SHEET_NAME = 'veri';
export const ETIKET_SPREADSHEET_ID = '13pjcli1vFeM_DuHk7y5HV1DBpqXE_IlaQtdhMsvf_6U';
export const ETIKET_BATKOD_GID = '1078561341';
const ETIKET_CACHE_STORAGE_KEY = 'bakim_takip_etiket_qr_cache_v1';
const FACTORY_APPSHEET_BASE_URL =
  'https://www.appsheet.com/start/40b79839-494a-418a-a67f-8f1c8e84d57f#view=batkod_Detail&row=';

// Security hardening: never embed plaintext operator PINs in client bundle.
// Live PIN verification uses the Google Sheets "veri" tab when online and Firestore bakimOplari SHA-256 pinHash records when offline.
export const DEFAULT_VERI_OPERATORS: SheetOperatorSeed[] = [];

export const ARIZA_GIRIS_HEADERS = [
  'TARİH',
  'İŞ İSTEK AÇAN',
  'maliyet merkezi',
  'İŞ İSTEK MAKİNE',
  'VARDİYA',
  'İŞ TÜRÜ',
  'YAPILMASI İSTENEN İŞİN AÇIKLAMASI',
  'FOTO',
  'BAKIM LOGU',
  'BİT TARİH',
  'SAAT',
  'SÜRE',
  'DURUŞ NEDENİ',
  'YAPILAN BAKIM',
  'ACIKLAMA',
  'DEĞİŞEN PARÇA',
] as const;

export const OPERATOR_LOGS_HEADERS = [
  'TARİH',
  'SAAT',
  'VARDİYA',
  'OPERATÖR',
  'ROL',
  'BÖLÜM',
  'MAKİNE',
  'İŞ TÜRÜ',
  'İŞLEM',
  'SÜRE (DK)',
  'İŞ ADEDİ',
  'ARIZA ID',
  'LOG ID',
] as const;

export interface OperatorLogSheetPayload {
  date: string;
  time: string;
  shift: string;
  operator: string;
  role: string;
  discipline: string;
  machine: string;
  jobType: string;
  action: string;
  minutes: number;
  jobCount: number;
  faultId: string;
  logId: string;
}

export const APPS_SCRIPT_BRIDGE_CODE = `var SPREADSHEET_ID = '${DEFAULT_SPREADSHEET_ID}';
var ARCHIVE_SHEET = '${ARCHIVE_SHEET_NAME}';
var OPERATOR_LOGS_SHEET = '${OPERATOR_LOGS_SHEET_NAME}';
var PUSH_TOKENS_SHEET = 'push-tokens';
var FIREBASE_PROJECT_ID = 'arizabildirim-89dfa';
var TRIGGER_INTERVAL_MINUTES = 5;

var ARIZA_GIRIS_HEADERS_ARR = [
  'TARİH',
  'İŞ İSTEK AÇAN',
  'maliyet merkezi',
  'İŞ İSTEK MAKİNE',
  'VARDİYA',
  'İŞ TÜRÜ',
  'YAPILMASI İSTENEN İŞİN AÇIKLAMASI',
  'FOTO',
  'BAKIM LOGU',
  'BİT TARİH',
  'SAAT',
  'SÜRE',
  'DURUŞ NEDENİ',
  'YAPILAN BAKIM',
  'ACIKLAMA',
  'DEĞİŞEN PARÇA'
];

var OPERATOR_LOGS_HEADERS_ARR = [
  'TARİH',
  'SAAT',
  'VARDİYA',
  'OPERATÖR',
  'ROL',
  'BÖLÜM',
  'MAKİNE',
  'İŞ TÜRÜ',
  'İŞLEM',
  'SÜRE (DK)',
  'İŞ ADEDİ',
  'ARIZA ID',
  'LOG ID'
];

/**
 * Apps Script editöründe "Çalıştır" butonuna bastığınızda bu fonksiyon güvenle çalışır:
 * Google E-Tablo + E-Posta (MailApp) izinlerini onaylatır ve bağlantı durumunu yazar.
 */
function yetkilendirVeKontrolEt() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var mailQuota = MailApp.getRemainingDailyQuota();
  var triggers = ScriptApp.getProjectTriggers();
  Logger.log('E-Tablo bağlantısı başarılı: ' + ss.getName());
  Logger.log('E-Posta (MailApp) izni aktif. Kalan günlük mail hakkı: ' + mailQuota);
  Logger.log('Kurulu tetikleyici sayısı: ' + triggers.length);
  Logger.log('Hazır! Şimdi sağ üstten Dağıt -> Dağıtımları yönet -> Yeni sürüm (veya Yeni dağıtım) yapabilirsiniz.');
}

function findNextEmptyRow(sheet) {
  if (!sheet) {
    sheet = getTargetSheet(ARCHIVE_SHEET);
  }
  var lastRow = Math.max(sheet.getLastRow(), 1);
  var colA = sheet.getRange(1, 1, lastRow, 1).getValues();
  for (var i = colA.length - 1; i >= 0; i--) {
    if (String(colA[i][0] || '').trim() !== '') {
      return i + 2;
    }
  }
  return 2;
}

function resolveDefaultHeadersForSheet_(cleanName, providedHeaders) {
  if (Array.isArray(providedHeaders) && providedHeaders.length > 0) {
    return providedHeaders;
  }
  var lower = String(cleanName || '').trim().toLowerCase();
  if (lower === ARCHIVE_SHEET.toLowerCase()) {
    return ARIZA_GIRIS_HEADERS_ARR;
  }
  if (lower === OPERATOR_LOGS_SHEET.toLowerCase()) {
    return OPERATOR_LOGS_HEADERS_ARR;
  }
  if (lower === SHIFT_WORKLOAD_DEFAULT_SHEET.toLowerCase()) {
    return SHIFT_WORKLOAD_HEADERS_ARR;
  }
  return [];
}

function getTargetSheet(sheetName, headers) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var cleanName = String(sheetName || ARCHIVE_SHEET).trim() || ARCHIVE_SHEET;
  var effectiveHeaders = resolveDefaultHeadersForSheet_(cleanName, headers);
  var sheet = ss.getSheetByName(cleanName);
  if (!sheet) {
    // Case-insensitive match before creating a new sheet tab
    var all = ss.getSheets();
    var targetNorm = cleanName.toLowerCase();
    for (var i = 0; i < all.length; i++) {
      if (all[i].getName().trim().toLowerCase() === targetNorm) {
        sheet = all[i];
        break;
      }
    }
  }
  if (!sheet) {
    // Never fall back to ss.getSheets()[0] (prevents corrupting unrelated sheets)
    sheet = ss.insertSheet(cleanName);
    if (effectiveHeaders.length > 0) {
      sheet.getRange(1, 1, 1, effectiveHeaders.length).setValues([effectiveHeaders]);
      sheet.setFrozenRows(1);
    }
  } else if (effectiveHeaders.length > 0) {
    var maxCols = sheet.getMaxColumns();
    if (maxCols < effectiveHeaders.length) {
      sheet.insertColumnsAfter(maxCols, effectiveHeaders.length - maxCols);
    }
    var headerRowVals = sheet.getRange(1, 1, 1, effectiveHeaders.length).getValues()[0];
    var firstCell = String(headerRowVals[0] || '').trim();
    if (!firstCell) {
      sheet.getRange(1, 1, 1, effectiveHeaders.length).setValues([effectiveHeaders]);
      sheet.setFrozenRows(1);
    } else {
      for (var hIdx = 0; hIdx < effectiveHeaders.length; hIdx++) {
        var existingHeader = String(headerRowVals[hIdx] || '').trim();
        var nextHeader = String(effectiveHeaders[hIdx] || '').trim();
        if (!existingHeader && nextHeader) {
          sheet.getRange(1, hIdx + 1).setValue(nextHeader);
        }
      }
    }
  }
  return sheet;
}

function getPushTokensSheet() {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var sheet = ss.getSheetByName(PUSH_TOKENS_SHEET);
  if (!sheet) {
    sheet = ss.insertSheet(PUSH_TOKENS_SHEET);
    sheet.getRange(1, 1, 1, 7).setValues([
      ['OPERATOR_ID', 'OPERATOR_NAME', 'DISCIPLINE', 'ROLE', 'TOKEN', 'PLATFORM', 'UPDATED_AT']
    ]);
  }
  return sheet;
}

function normTr(str) {
  return String(str || '').trim().toUpperCase()
    .replace(/İ/g, 'I').replace(/İ/g, 'I')
    .replace(/Ş/g, 'S').replace(/Ğ/g, 'G')
    .replace(/Ü/g, 'U').replace(/Ö/g, 'O').replace(/Ç/g, 'C')
    .replace(/\\s+/g, ' ');
}

function matchesDiscipline(opDiscipline, opRole, jobType) {
  var disc = normTr(opDiscipline);
  var role = normTr(opRole);
  if (role === 'ADMIN' || disc === 'ADMIN' || disc === 'TEKNISYEN' || !disc) return true;
  var jt = normTr(jobType);
  if (!jt) return true;
  var isElk = jt.indexOf('ELEKTRIK') !== -1 || jt.indexOf('OTOMASYON') !== -1 || jt.indexOf('PLC') !== -1;
  var isMek = jt.indexOf('MEKANIK') !== -1 || jt.indexOf('HIDROLIK') !== -1 || jt.indexOf('PNOMATIK') !== -1;
  if (!isElk && !isMek) return true;
  if (disc === 'ELEKTRIK') return isElk;
  if (disc === 'MEKANIK') return isMek;
  return true;
}

function getServiceAccountConfig() {
  var props = PropertiesService.getScriptProperties();
  var rawJson = props.getProperty('FIREBASE_SERVICE_ACCOUNT_JSON');
  if (rawJson) {
    try {
      var parsed = JSON.parse(rawJson);
      if (parsed.client_email && parsed.private_key) {
        return {
          clientEmail: String(parsed.client_email).trim(),
          privateKey: String(parsed.private_key).replace(/\\\\n/g, '\\n'),
          projectId: String(parsed.project_id || FIREBASE_PROJECT_ID).trim()
        };
      }
    } catch (e) {}
  }
  var email = props.getProperty('FIREBASE_CLIENT_EMAIL');
  var key = props.getProperty('FIREBASE_PRIVATE_KEY');
  if (email && key) {
    return {
      clientEmail: String(email).trim(),
      privateKey: String(key).replace(/\\\\n/g, '\\n'),
      projectId: FIREBASE_PROJECT_ID
    };
  }
  return null;
}

function base64UrlEncode(input) {
  var encoded = typeof input === 'string'
    ? Utilities.base64EncodeWebSafe(input, Utilities.Charset.UTF_8)
    : Utilities.base64EncodeWebSafe(input);
  return encoded.replace(/=+$/, '');
}

function getFirebaseAccessToken() {
  var cache = CacheService.getScriptCache();
  var cached = cache.get('fcm_oauth_token');
  if (cached) return cached;

  var sa = getServiceAccountConfig();
  if (!sa) {
    throw new Error('Script Properties icinde FIREBASE_SERVICE_ACCOUNT_JSON tanimli degil.');
  }

  var nowSec = Math.floor(Date.now() / 1000);
  var header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  var claim = base64UrlEncode(JSON.stringify({
    iss: sa.clientEmail,
    scope: 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600
  }));

  var signingInput = header + '.' + claim;
  var sigBytes = Utilities.computeRsaSha256Signature(signingInput, sa.privateKey);
  var jwt = signingInput + '.' + base64UrlEncode(sigBytes);

  var resp = UrlFetchApp.fetch('https://oauth2.googleapis.com/token', {
    method: 'post',
    contentType: 'application/x-www-form-urlencoded',
    payload: {
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: jwt
    },
    muteHttpExceptions: true
  });

  var json = JSON.parse(resp.getContentText() || '{}');
  if (!json.access_token) {
    throw new Error('OAuth token alinamadi: ' + resp.getContentText());
  }
  cache.put('fcm_oauth_token', json.access_token, 3000);
  return json.access_token;
}

function upsertPushToken(data) {
  var token = String(data.token || '').trim();
  if (!token) return { ok: false, error: 'Token bos' };
  var rawAppUrl = String(data.appUrl || '').trim();
  if (rawAppUrl.indexOf('https://') === 0) {
    var normalizedAppUrl = rawAppUrl.charAt(rawAppUrl.length - 1) === '/' ? rawAppUrl : (rawAppUrl + '/');
    try {
      PropertiesService.getScriptProperties().setProperty('APP_BASE_URL', normalizedAppUrl);
    } catch (e) {}
  }
  var sheet = getPushTokensSheet();
  var values = sheet.getDataRange().getValues();
  var nowStr = new Date().toISOString();
  var rowVals = [
    String(data.operatorId || ''),
    String(data.operatorName || ''),
    String(data.discipline || 'Teknisyen'),
    String(data.role || 'operator'),
    token,
    String(data.platform || 'web'),
    nowStr
  ];
  for (var i = 1; i < values.length; i++) {
    if (String(values[i][4] || '').trim() === token) {
      sheet.getRange(i + 1, 1, 1, 7).setValues([rowVals]);
      return { ok: true, updated: true };
    }
  }
  sheet.appendRow(rowVals);
  return { ok: true, created: true };
}

function readAllTokenRecords() {
  var sheet = getPushTokensSheet();
  var values = sheet.getDataRange().getValues();
  var list = [];
  for (var i = 1; i < values.length; i++) {
    var tok = String(values[i][4] || '').trim();
    if (!tok) continue;
    list.push({
      rowIndex: i + 1,
      operatorId: String(values[i][0] || ''),
      operatorName: String(values[i][1] || ''),
      discipline: String(values[i][2] || 'Teknisyen'),
      role: String(values[i][3] || 'operator'),
      token: tok,
      platform: String(values[i][5] || 'web'),
      updatedAt: values[i][6] ? String(values[i][6]) : ''
    });
  }
  return list;
}

function removeDeadTokens(deadTokenSet) {
  var keys = Object.keys(deadTokenSet);
  if (!keys.length) return;
  var sheet = getPushTokensSheet();
  var values = sheet.getDataRange().getValues();
  for (var i = values.length - 1; i >= 1; i--) {
    var tok = String(values[i][4] || '').trim();
    if (deadTokenSet[tok]) {
      sheet.deleteRow(i + 1);
    }
  }
}

function getJobTypePushMeta_(jobType) {
  var norm = normTr(jobType || '');
  if (norm.indexOf('ELEKTRIK') !== -1) {
    return { dot: '🟡', colorHex: '#D4C94E' };
  }
  if (norm.indexOf('MEKANIK') !== -1) {
    return { dot: '🔵', colorHex: '#4CB8C4' };
  }
  if (norm.indexOf('GUVENL') !== -1 || norm.indexOf('ISG') !== -1) {
    return { dot: '🔴', colorHex: '#C84343' };
  }
  if (norm.indexOf('PLANLI') !== -1) {
    return { dot: '🟠', colorHex: '#D49342' };
  }
  if (norm.indexOf('TEKRAR') !== -1 || norm.indexOf('EKRAR') !== -1) {
    return { dot: '🟣', colorHex: '#C47BC4' };
  }
  if (norm.indexOf('HAKKINDA') !== -1 || norm.indexOf('BAKIM HAK') !== -1) {
    return { dot: '⚪', colorHex: '#B5BCC4' };
  }
  return { dot: '🔵', colorHex: '#4CAEC0' };
}

function sendFcmPushToRecords(records, title, body, extraData) {
  if (!records.length) {
    return { ok: true, sent: 0, failed: 0, tokensCount: 0 };
  }
  var sa = getServiceAccountConfig();
  var projectId = (sa && sa.projectId) || FIREBASE_PROJECT_ID;
  var accessToken = getFirebaseAccessToken();
  var endpoint = 'https://fcm.googleapis.com/v1/projects/' + projectId + '/messages:send';
  var appBaseUrl = '';
  try {
    var storedUrl = String(PropertiesService.getScriptProperties().getProperty('APP_BASE_URL') || '').trim();
    if (storedUrl.indexOf('https://') === 0) {
      appBaseUrl = storedUrl.charAt(storedUrl.length - 1) === '/' ? storedUrl : (storedUrl + '/');
    }
  } catch (e) {}

  var extraTab = String((extraData && extraData.tab) || '');
  var extraType = String((extraData && extraData.type) || '');
  var extraFaultId = String((extraData && extraData.faultId) || '');
  var extraTag = String((extraData && extraData.tag) || 'bakim-takip-ariza');
  var extraMachine = String((extraData && extraData.machine) || '');
  var extraJobType = String((extraData && extraData.jobType) || '');
  var extraColor = String((extraData && extraData.color) || '');
  var targetLink = appBaseUrl
    ? (extraTab ? appBaseUrl + '?tab=' + encodeURIComponent(extraTab) : appBaseUrl)
    : '';
  var iconUrl = appBaseUrl ? (appBaseUrl + 'notification-icon.png?v=akg4') : 'notification-icon.png?v=akg4';
  var badgeUrl = appBaseUrl ? (appBaseUrl + 'notification-badge.png?v=akg3') : 'notification-badge.png?v=akg3';

  var sent = 0;
  var failed = 0;
  var deadTokens = {};
  var seenTokens = {};

  for (var i = 0; i < records.length; i++) {
    var tok = records[i].token;
    if (!tok || seenTokens[tok]) continue;
    seenTokens[tok] = true;

    var webpushConfig = {
      headers: {
        Urgency: 'high',
        TTL: '300'
      },
      notification: {
        title: String(title || 'Arıza Bildirimi'),
        body: String(body || ''),
        icon: iconUrl,
        badge: badgeUrl,
        tag: extraTag,
        renotify: true,
        requireInteraction: true,
        data: {
          url: targetLink,
          faultId: extraFaultId,
          type: extraType,
          tab: extraTab,
          machine: extraMachine,
          jobType: extraJobType
        }
      }
    };
    if (targetLink) {
      webpushConfig.fcm_options = { link: targetLink };
    }

    var androidNotification = {
      sound: 'default'
    };
    if (extraColor) {
      androidNotification.color = extraColor;
    }

    var payload = {
      message: {
        token: tok,
        notification: {
          title: String(title || 'Arıza Bildirimi'),
          body: String(body || '')
        },
        data: {
          title: String(title || 'Arıza Bildirimi'),
          body: String(body || ''),
          faultId: extraFaultId,
          tag: extraTag,
          type: extraType,
          tab: extraTab,
          url: targetLink,
          machine: extraMachine,
          jobType: extraJobType
        },
        android: {
          priority: 'HIGH',
          notification: androidNotification
        },
        webpush: webpushConfig
      }
    };

    var res = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      headers: { Authorization: 'Bearer ' + accessToken },
      payload: JSON.stringify(payload),
      muteHttpExceptions: true
    });

    var code = res.getResponseCode();
    if (code >= 200 && code < 300) {
      sent++;
    } else {
      failed++;
      var txt = res.getContentText() || '';
      if (code === 404 || txt.indexOf('UNREGISTERED') !== -1 || txt.indexOf('NOT_FOUND') !== -1) {
        deadTokens[tok] = true;
      }
    }
  }

  removeDeadTokens(deadTokens);
  return { ok: true, sent: sent, failed: failed, tokensCount: Object.keys(seenTokens).length };
}

function claimFaultNotificationOnce(faultId) {
  if (!faultId) return true;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty('NOTIFIED_FAULT_IDS') || '[]';
    var ids = [];
    try { ids = JSON.parse(raw); } catch (e) { ids = []; }
    if (ids.indexOf(faultId) !== -1) {
      return false;
    }
    ids.push(faultId);
    if (ids.length > 300) ids = ids.slice(ids.length - 300);
    props.setProperty('NOTIFIED_FAULT_IDS', JSON.stringify(ids));
    return true;
  } finally {
    lock.releaseLock();
  }
}

function claimChatNotificationOnce(messageId) {
  if (!messageId) return true;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    var raw = props.getProperty('NOTIFIED_CHAT_IDS') || '[]';
    var ids = [];
    try { ids = JSON.parse(raw); } catch (e) { ids = []; }
    if (ids.indexOf(messageId) !== -1) {
      return false;
    }
    ids.push(messageId);
    if (ids.length > 300) ids = ids.slice(ids.length - 300);
    props.setProperty('NOTIFIED_CHAT_IDS', JSON.stringify(ids));
    return true;
  } finally {
    lock.releaseLock();
  }
}

function readFsStr(fields, keys) {
  if (!fields) return '';
  for (var i = 0; i < keys.length; i++) {
    var f = fields[keys[i]];
    if (f && typeof f.stringValue === 'string' && f.stringValue.trim()) {
      return f.stringValue.trim();
    }
  }
  return '';
}

function getPacificDateKey_() {
  return Utilities.formatDate(new Date(), 'America/Los_Angeles', 'yyyy-MM-dd');
}

function trackAppsScriptQuota_(readsDelta, errText) {
  try {
    var props = PropertiesService.getScriptProperties();
    var today = getPacificDateKey_();
    var savedDate = props.getProperty('QUOTA_DATE') || '';
    var reads = 0;
    var runs = 0;
    if (savedDate === today) {
      reads = Number(props.getProperty('QUOTA_READS') || '0') || 0;
      runs = Number(props.getProperty('QUOTA_RUNS') || '0') || 0;
    } else {
      props.deleteProperty('QUOTA_LAST_ERROR');
      props.deleteProperty('QUOTA_LAST_ERROR_AT');
    }
    reads += Math.max(0, Number(readsDelta || 0));
    runs += 1;
    var updates = {
      QUOTA_DATE: today,
      QUOTA_READS: String(reads),
      QUOTA_RUNS: String(runs),
      QUOTA_LAST_RUN_AT: new Date().toISOString()
    };
    if (errText) {
      updates.QUOTA_LAST_ERROR = String(errText).slice(0, 180);
      updates.QUOTA_LAST_ERROR_AT = new Date().toISOString();
    } else {
      props.deleteProperty('QUOTA_LAST_ERROR');
      props.deleteProperty('QUOTA_LAST_ERROR_AT');
    }
    props.setProperties(updates, false);
  } catch (e) {}
}

function getAppsScriptQuotaSummary_() {
  var props = PropertiesService.getScriptProperties();
  var today = getPacificDateKey_();
  var sameDay = (props.getProperty('QUOTA_DATE') || '') === today;
  var triggerActive = false;
  try {
    var triggers = ScriptApp.getProjectTriggers();
    for (var i = 0; i < triggers.length; i++) {
      if (triggers[i].getHandlerFunction() === 'checkNewFaultsAndPush') {
        triggerActive = true;
        break;
      }
    }
  } catch (e) {}
  return {
    date: today,
    reads: sameDay ? (Number(props.getProperty('QUOTA_READS') || '0') || 0) : 0,
    runs: sameDay ? (Number(props.getProperty('QUOTA_RUNS') || '0') || 0) : 0,
    lastRunAt: sameDay ? (props.getProperty('QUOTA_LAST_RUN_AT') || null) : null,
    lastError: sameDay ? (props.getProperty('QUOTA_LAST_ERROR') || null) : null,
    lastErrorAt: sameDay ? (props.getProperty('QUOTA_LAST_ERROR_AT') || null) : null,
    intervalMin: TRIGGER_INTERVAL_MINUTES,
    triggerActive: triggerActive
  };
}

function checkNewFaultsAndPush() {
  var pollProps = PropertiesService.getScriptProperties();
  var nowPollMs = Date.now();
  var lastPollMs = Number(pollProps.getProperty('LAST_POLL_MS') || '0') || 0;
  var minIntervalMs = (TRIGGER_INTERVAL_MINUTES * 60000) - 15000;
  if (lastPollMs > 0 && (nowPollMs - lastPollMs) < minIntervalMs) {
    return;
  }
  pollProps.setProperty('LAST_POLL_MS', String(nowPollMs));

  var sa = getServiceAccountConfig();
  if (!sa) return;
  var projectId = sa.projectId || FIREBASE_PROJECT_ID;
  var accessToken = getFirebaseAccessToken();
  // Ultra quota-safe: read only the 5 newest faults every 5 min (max 1,440/day out of 50,000 free cap)
  var url = 'https://firestore.googleapis.com/v1/projects/' + projectId + '/databases/(default)/documents:runQuery';
  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: 'arizalar' }],
        orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
        limit: 5
      }
    }),
    muteHttpExceptions: true
  });
  var code = res.getResponseCode();
  if (code !== 200) {
    trackAppsScriptQuota_(0, 'HTTP ' + code + ' ' + String(res.getContentText() || '').slice(0, 120));
    return;
  }

  var rows = JSON.parse(res.getContentText() || '[]');
  var docs = [];
  if (Array.isArray(rows)) {
    for (var r = 0; r < rows.length; r++) {
      if (rows[r] && rows[r].document) docs.push(rows[r].document);
    }
  }
  trackAppsScriptQuota_(Math.max(1, docs.length), '');

  var props = PropertiesService.getScriptProperties();
  var initialized = props.getProperty('NOTIFIED_INITIALIZED') === '1';
  if (!initialized) {
    var seedIds = [];
    for (var s = 0; s < docs.length; s++) {
      var parts0 = String(docs[s].name || '').split('/');
      var id0 = parts0[parts0.length - 1];
      if (id0) seedIds.push(id0);
    }
    props.setProperty('NOTIFIED_FAULT_IDS', JSON.stringify(seedIds.slice(-300)));
    props.setProperty('NOTIFIED_INITIALIZED', '1');
    return;
  }

  var tokens = readAllTokenRecords();
  if (!tokens.length) return;

  for (var i = 0; i < docs.length; i++) {
    var d = docs[i];
    var parts = String(d.name || '').split('/');
    var faultId = parts[parts.length - 1];
    if (!faultId) continue;

    var f = d.fields || {};
    var status = readFsStr(f, ['status', 'durum']);
    var normStatus = normTr(status);
    if (normStatus && normStatus !== 'ACIK') continue;

    if (!claimFaultNotificationOnce(faultId)) continue;

    var machine = readFsStr(f, ['machine', 'makine', 'makineAdi', 'equipment']);
    var jobType = readFsStr(f, ['jobType', 'isTuru', 'tur']);
    var pushMeta = getJobTypePushMeta_(jobType);

    var title = machine ? (pushMeta.dot + ' ' + machine.toLocaleUpperCase('tr-TR')) : 'Arıza Bildirimi';
    var body = jobType ? jobType.toLocaleUpperCase('tr-TR') : 'Yeni arıza geldi.';

    var targets = tokens.filter(function(r) {
      return matchesDiscipline(r.discipline, r.role, jobType);
    });
    if (targets.length) {
      sendFcmPushToRecords(targets, title, body, {
        faultId: faultId,
        tag: 'ariza-' + faultId,
        machine: machine,
        jobType: jobType,
        color: pushMeta.colorHex
      });
    }
  }

  // Run autonomous 24/7 3-shift warning (07:58 / 15:58 / 23:58) & shift-end auto export/reset (08:00 / 16:00 / 00:00)
  try {
    checkAndRunAutoShiftAutomation_(projectId, accessToken, tokens);
  } catch (shiftErr) {
    Logger.log('Auto shift automation error: ' + shiftErr);
  }
}

var SHIFT_WORKLOAD_DEFAULT_SHEET = 'bakım op iş yükü';
var SHIFT_WORKLOAD_HEADERS_ARR = [
  'TARİH',
  'VARDİYA',
  'OPERATÖR',
  'BÖLÜM',
  'TOPLAM SÜRE (DK)',
  'KAPATILAN İŞ',
  'KAPATILAN MAKİNELER',
  'DİĞER HAREKETLER',
  'KAYIT TÜRÜ',
  'GÖNDERİM ZAMANI',
  'VARDİYA AKIŞ LOGU'
];

function upsertRowsToSheet_(sheet, rows, upsertKeyCols) {
  var updated = 0;
  var inserted = 0;
  var upsertLock = LockService.getScriptLock();
  upsertLock.waitLock(10000);
  try {
    var maxKeyCol = 1;
    for (var k = 0; k < upsertKeyCols.length; k++) {
      var colIdx = Number(upsertKeyCols[k]);
      if (colIdx + 1 > maxKeyCol) maxKeyCol = colIdx + 1;
    }
    var buildKey = function(arr) {
      var parts = [];
      for (var c = 0; c < upsertKeyCols.length; c++) {
        parts.push(normTr(arr[Number(upsertKeyCols[c])] || ''));
      }
      return parts.join('||');
    };

    var lastRow = sheet.getLastRow();
    var existingByKey = {};
    if (lastRow >= 2) {
      var existingVals = sheet.getRange(2, 1, lastRow - 1, maxKeyCol).getDisplayValues();
      for (var e = 0; e < existingVals.length; e++) {
        var ek = buildKey(existingVals[e]);
        if (!ek.replace(/\\|/g, '')) continue;
        if (!existingByKey[ek]) existingByKey[ek] = [];
        existingByKey[ek].push(e + 2);
      }
    }

    var isWorkloadSheet = normTr(sheet.getName()) === normTr(SHIFT_WORKLOAD_DEFAULT_SHEET);
    var duplicateRowsToDelete = [];
    rows.forEach(function(r) {
      if (!Array.isArray(r) || r.length === 0) return;
      var preparedRow = r.slice();
      if (isWorkloadSheet && preparedRow.length > 4) {
        var rawDur = String(preparedRow[4] !== undefined && preparedRow[4] !== null ? preparedRow[4] : '').trim();
        var numDur = Number(rawDur.replace(',', '.'));
        if (rawDur !== '' && !isNaN(numDur)) {
          preparedRow[4] = numDur;
        }
      }
      var curMaxCols = sheet.getMaxColumns();
      if (curMaxCols < preparedRow.length) {
        sheet.insertColumnsAfter(curMaxCols, preparedRow.length - curMaxCols);
      }
      var key = buildKey(preparedRow);
      var matches = existingByKey[key];
      if (matches && matches.length > 0) {
        var targetRow = matches[0];
        sheet.getRange(targetRow, 1, 1, preparedRow.length).setValues([preparedRow]);
        updated++;
        for (var d = 1; d < matches.length; d++) {
          duplicateRowsToDelete.push(matches[d]);
        }
        existingByKey[key] = [targetRow];
      } else {
        var appendRow = findNextEmptyRow(sheet);
        sheet.getRange(appendRow, 1, 1, preparedRow.length).setValues([preparedRow]);
        existingByKey[key] = [appendRow];
        inserted++;
      }
    });

    if (duplicateRowsToDelete.length > 0) {
      duplicateRowsToDelete.sort(function(a, b) { return b - a; });
      var seenDel = {};
      for (var x = 0; x < duplicateRowsToDelete.length; x++) {
        var rNum = duplicateRowsToDelete[x];
        if (seenDel[rNum]) continue;
        seenDel[rNum] = true;
        sheet.deleteRow(rNum);
      }
    }
  } finally {
    upsertLock.releaseLock();
  }
  return {
    written: updated + inserted,
    updated: updated,
    inserted: inserted,
    nextRow: findNextEmptyRow(sheet)
  };
}

function buildArchiveRowFingerprint_(row) {
  if (!Array.isArray(row) || row.length < 4) return '';
  var p0 = normTr(row[0] || '');
  var p3 = normTr(row[3] || '');
  var p9 = normTr(row[9] || '');
  var p10 = normTr(row[10] || '');
  if (!p3 || (!p9 && !p10)) return '';
  return p0 + '||' + p3 + '||' + p9 + '||' + p10;
}

function appendArizaGirisRowsDedup_(sheet, rows, faultIds) {
  var written = 0;
  var skipped = 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var props = PropertiesService.getScriptProperties();
    var writtenIdsList = [];
    try {
      var rawIds = JSON.parse(props.getProperty('WRITTEN_ARCHIVE_FAULT_IDS') || '[]');
      if (Array.isArray(rawIds)) writtenIdsList = rawIds;
    } catch (e) {
      writtenIdsList = [];
    }
    var writtenIdsMap = {};
    for (var wi = 0; wi < writtenIdsList.length; wi++) {
      var idStr = String(writtenIdsList[wi] || '').trim();
      if (idStr) writtenIdsMap[idStr] = true;
    }

    var existingFpMap = {};
    var lastRow = sheet.getLastRow();
    if (lastRow >= 2) {
      var scanStart = Math.max(2, lastRow - 79);
      var scanCount = lastRow - scanStart + 1;
      var readCols = Math.min(Math.max(sheet.getLastColumn(), 11), 16);
      var existingVals = sheet.getRange(scanStart, 1, scanCount, readCols).getDisplayValues();
      for (var ei = 0; ei < existingVals.length; ei++) {
        var fp = buildArchiveRowFingerprint_(existingVals[ei]);
        if (fp) existingFpMap[fp] = true;
      }
    }

    var idsChanged = false;
    var nextRow = findNextEmptyRow(sheet);
    for (var i = 0; i < rows.length; i++) {
      var r = rows[i];
      if (!Array.isArray(r) || r.length === 0) continue;
      var fid = (Array.isArray(faultIds) && faultIds[i]) ? String(faultIds[i]).trim() : '';
      if (fid && writtenIdsMap[fid]) {
        skipped++;
        continue;
      }
      var rowFp = buildArchiveRowFingerprint_(r);
      if (rowFp && existingFpMap[rowFp]) {
        skipped++;
        if (fid && !writtenIdsMap[fid]) {
          writtenIdsMap[fid] = true;
          writtenIdsList.push(fid);
          idsChanged = true;
        }
        continue;
      }

      var curMaxCols = sheet.getMaxColumns();
      if (curMaxCols < r.length) {
        sheet.insertColumnsAfter(curMaxCols, r.length - curMaxCols);
      }
      sheet.getRange(nextRow, 1, 1, r.length).setValues([r]);
      nextRow++;
      written++;

      if (rowFp) existingFpMap[rowFp] = true;
      if (fid) {
        writtenIdsMap[fid] = true;
        writtenIdsList.push(fid);
        idsChanged = true;
      }
    }

    if (idsChanged) {
      props.setProperty('WRITTEN_ARCHIVE_FAULT_IDS', JSON.stringify(writtenIdsList.slice(-500)));
    }
  } finally {
    lock.releaseLock();
  }
  return {
    written: written,
    skipped: skipped,
    nextRow: findNextEmptyRow(sheet)
  };
}

function appendOperatorLogsDedup_(sheet, logs) {
  var written = 0;
  var skipped = 0;
  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var existingLogIds = {};
    var lastRow = sheet.getLastRow();
    if (lastRow >= 2 && sheet.getMaxColumns() >= 13) {
      var idVals = sheet.getRange(2, 13, lastRow - 1, 1).getDisplayValues();
      for (var i = 0; i < idVals.length; i++) {
        var existingId = String(idVals[i][0] || '').trim();
        if (existingId) existingLogIds[existingId] = true;
      }
    }

    var rowsToWrite = [];
    for (var j = 0; j < logs.length; j++) {
      var item = logs[j];
      if (!item) continue;
      var row;
      var logId = '';
      if (Array.isArray(item)) {
        if (item.length === 0) continue;
        logId = String(item[12] || '').trim();
        if (logId && existingLogIds[logId]) {
          skipped++;
          continue;
        }
        var minsNumArr = Number(String(item[9] !== undefined ? item[9] : '0').replace(',', '.'));
        var countNumArr = Number(String(item[10] !== undefined ? item[10] : '1').replace(',', '.'));
        row = [
          String(item[0] || '-'),
          String(item[1] || '-'),
          String(item[2] || '-'),
          String(item[3] || '-'),
          String(item[4] || '-'),
          String(item[5] || '-'),
          String(item[6] || '-'),
          String(item[7] || '-'),
          String(item[8] || '-'),
          isNaN(minsNumArr) ? 0 : minsNumArr,
          isNaN(countNumArr) ? 1 : countNumArr,
          String(item[11] || '-'),
          logId
        ];
      } else {
        logId = String(item.logId || '').trim();
        if (logId && existingLogIds[logId]) {
          skipped++;
          continue;
        }
        var minsNum = Number(item.minutes);
        var countNum = Number(item.jobCount !== undefined && item.jobCount !== null ? item.jobCount : 1);
        row = [
          String(item.date || '-'),
          String(item.time || '-'),
          String(item.shift || '-'),
          String(item.operator || '-'),
          String(item.role || '-'),
          String(item.discipline || '-'),
          String(item.machine || '-'),
          String(item.jobType || '-'),
          String(item.action || '-'),
          isNaN(minsNum) ? 0 : minsNum,
          isNaN(countNum) ? 1 : countNum,
          String(item.faultId || '-'),
          logId
        ];
      }
      if (logId) existingLogIds[logId] = true;
      rowsToWrite.push(row);
    }

    if (rowsToWrite.length > 0) {
      var curMaxCols = sheet.getMaxColumns();
      if (curMaxCols < 13) {
        sheet.insertColumnsAfter(curMaxCols, 13 - curMaxCols);
      }
      var startRow = findNextEmptyRow(sheet);
      sheet.getRange(startRow, 1, rowsToWrite.length, 13).setValues(rowsToWrite);
      written = rowsToWrite.length;
    }
  } finally {
    lock.releaseLock();
  }
  return {
    written: written,
    skipped: skipped,
    nextRow: findNextEmptyRow(sheet)
  };
}

function readFsNum_(field) {
  if (!field) return 0;
  if (typeof field.integerValue !== 'undefined') return Number(field.integerValue) || 0;
  if (typeof field.doubleValue !== 'undefined') return Number(field.doubleValue) || 0;
  if (typeof field.stringValue === 'string') return Number(field.stringValue) || 0;
  return 0;
}

function readFsTsMs_(field) {
  if (!field) return 0;
  var raw = field.timestampValue || field.stringValue || '';
  if (!raw) return 0;
  var ms = new Date(raw).getTime();
  return isNaN(ms) ? 0 : ms;
}

function firestoreGetDoc_(projectId, accessToken, docPath) {
  var url = 'https://firestore.googleapis.com/v1/projects/' + projectId + '/databases/(default)/documents/' + docPath;
  var res = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: { Authorization: 'Bearer ' + accessToken },
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return null;
  try { return JSON.parse(res.getContentText() || '{}'); } catch (e) { return null; }
}

function firestorePatchDoc_(projectId, accessToken, docPath, fieldsObj) {
  var keys = Object.keys(fieldsObj);
  var mask = keys.map(function(k) { return 'updateMask.fieldPaths=' + encodeURIComponent(k); }).join('&');
  var url = 'https://firestore.googleapis.com/v1/projects/' + projectId + '/databases/(default)/documents/' + docPath + '?' + mask;
  return UrlFetchApp.fetch(url, {
    method: 'patch',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({ fields: fieldsObj }),
    muteHttpExceptions: true
  });
}

function firestoreCreateDoc_(projectId, accessToken, collectionName, fieldsObj) {
  var url = 'https://firestore.googleapis.com/v1/projects/' + projectId + '/databases/(default)/documents/' + collectionName;
  UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({ fields: fieldsObj }),
    muteHttpExceptions: true
  });
}

function firestoreRunQuery_(projectId, accessToken, structuredQuery) {
  var url = 'https://firestore.googleapis.com/v1/projects/' + projectId + '/databases/(default)/documents:runQuery';
  var res = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: 'Bearer ' + accessToken },
    payload: JSON.stringify({ structuredQuery: structuredQuery }),
    muteHttpExceptions: true
  });
  if (res.getResponseCode() !== 200) return [];
  var rows = [];
  try { rows = JSON.parse(res.getContentText() || '[]'); } catch (e) { rows = []; }
  var out = [];
  if (Array.isArray(rows)) {
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].document) out.push(rows[i].document);
    }
  }
  return out;
}

function isClosureActionTr_(action) {
  var up = normTr(action || '');
  return up.indexOf('KAPAT') !== -1 || up.indexOf('TAMAMLA') !== -1 || up.indexOf('ARIZAYI GIDERDI') !== -1;
}

function classifyMovementTr_(action) {
  var up = normTr(action || '');
  if (up.indexOf('VARDIYA') !== -1) return 'Vardiya Devri';
  if (up.indexOf('ARIZA DEVRI') !== -1 || up.indexOf('DEVRETTI') !== -1) return 'Arıza Devri';
  if (up.indexOf('PARCA') !== -1) return 'Parça Bekliyor';
  if (up.indexOf('DIS SERVIS') !== -1) return 'Dış Servis';
  if (up.indexOf('ACIL') !== -1) return 'Acil Geçiş';
  if (up.indexOf('YARDIMCI') !== -1) return 'Yardımcı Destek';
  if (up.indexOf('MOLA') !== -1) return 'Mola';
  if (up.indexOf('PLANLI') !== -1) return 'Planlı Bakım';
  return String(action || '').trim() || 'Müdahale';
}

function formatFlowActionLabelTr_(action, isHelper, isLive) {
  if (isLive) return 'Müdahalede';
  var up = normTr(action || '');
  if (up.indexOf('ACIL') !== -1) return 'Acil Geçiş';
  if (up.indexOf('KAPAT') !== -1 || up.indexOf('TAMAMLA') !== -1 || up.indexOf('ARIZAYI GIDERDI') !== -1) {
    return 'Arızayı Kapattı';
  }
  if (up.indexOf('PARCA') !== -1) return 'Parça Bekliyor';
  if (up.indexOf('DIS SERVIS') !== -1) return 'Dış Servis';
  if (up.indexOf('VARDIYA') !== -1) return 'Vardiya Devri';
  if (up.indexOf('DEVRET') !== -1 || up.indexOf('ARIZA DEVR') !== -1) return 'Arıza Devri';
  if (up.indexOf('YEMEK') !== -1) return 'Yemek Molası';
  if (up.indexOf('CAY') !== -1 || up.indexOf('MOLA') !== -1) return 'Çay Molası';
  if (isHelper || up.indexOf('YARDIMCI') !== -1) return 'Yardım Bitti';
  return 'Müdahalede';
}

function extractHelperActionNoteTr_(action, explicitNote) {
  var n = String(explicitNote || '').replace(/\\s+/g, ' ').trim();
  if (n) return n;
  var raw = String(action || '').replace(/\\s+/g, ' ').trim();
  var m = /^YARDIMCI\\s+OLDU\\s*[:\\-–—]\\s*(.+)$/i.exec(raw);
  return m && m[1] ? String(m[1]).trim() : '';
}

function splitCombinedPerfWorkAroundBreaksTr_(rawEvents) {
  var allBreaks = [];
  var perfWorkEvents = [];
  for (var i = 0; i < rawEvents.length; i++) {
    var ev = rawEvents[i];
    if ((ev.kind === 'break-tea' || ev.kind === 'break-meal') && ev.startMs > 0 && ev.endMs > ev.startMs) {
      allBreaks.push(ev);
    } else if (ev.source === 'perf-work' && ev.startMs > 0 && ev.endMs > 0 && ev.minutes > 0) {
      perfWorkEvents.push(ev);
    }
  }
  if (allBreaks.length === 0 || perfWorkEvents.length === 0) return rawEvents;

  allBreaks.sort(function(a, b) { return a.startMs - b.startMs; });
  perfWorkEvents.sort(function(a, b) { return a.endMs - b.endMs; });

  var usedBreakIds = {};
  var prevEndByMachine = {};
  var replacements = {};
  var hasReplacement = false;

  for (var pi = 0; pi < perfWorkEvents.length; pi++) {
    var pev = perfWorkEvents[pi];
    var machineNorm = normTr(pev.machine || '');
    var endMs = pev.endMs;
    var workMs = pev.minutes * 60000;
    var prevMachineEndMs = typeof prevEndByMachine[machineNorm] === 'number' ? prevEndByMachine[machineNorm] : -Infinity;
    prevEndByMachine[machineNorm] = Math.max(prevMachineEndMs, endMs);

    var spanStartMs = endMs - workMs;
    var matchedBreaks = [];
    var foundMore = true;
    while (foundMore) {
      foundMore = false;
      for (var bi = allBreaks.length - 1; bi >= 0; bi--) {
        var br = allBreaks[bi];
        if (usedBreakIds[br.id]) continue;
        var brMachineNorm = normTr(br.machine || '');
        if (brMachineNorm && brMachineNorm !== machineNorm) continue;
        if (br.endMs > endMs + 90000) continue;
        if (br.startMs < prevMachineEndMs - 90000) continue;
        if (br.endMs <= spanStartMs - 60000) continue;

        matchedBreaks.push(br);
        usedBreakIds[br.id] = true;
        spanStartMs -= (br.endMs - br.startMs);
        foundMore = true;
        break;
      }
    }

    if (matchedBreaks.length === 0) continue;
    matchedBreaks.sort(function(a, b) { return a.startMs - b.startMs; });

    var rawSlices = [];
    var cursorMs = spanStartMs;
    for (var mi = 0; mi < matchedBreaks.length; mi++) {
      var mbr = matchedBreaks[mi];
      var brStartMs = Math.max(cursorMs, Math.min(mbr.startMs, endMs));
      var brEndMs = Math.max(brStartMs, Math.min(mbr.endMs, endMs));
      if (brStartMs - cursorMs >= 30000) {
        rawSlices.push({
          startMs: cursorMs,
          endMs: brStartMs,
          pauseAction: mbr.kind === 'break-meal' ? 'YEMEK MOLASI DURAKLATILDI' : 'ÇAY MOLASI DURAKLATILDI'
        });
      }
      cursorMs = Math.max(cursorMs, brEndMs);
    }
    if (endMs - cursorMs >= 30000) {
      rawSlices.push({
        startMs: cursorMs,
        endMs: endMs,
        pauseAction: null
      });
    }
    if (rawSlices.length === 0) continue;

    var sliceMins = [];
    var totalSliceMins = 0;
    for (var si = 0; si < rawSlices.length; si++) {
      var sm = Math.max(1, Math.round((rawSlices[si].endMs - rawSlices[si].startMs) / 60000));
      sliceMins.push(sm);
      totalSliceMins += sm;
    }
    var diff = pev.minutes - totalSliceMins;
    if (diff !== 0) {
      var longestIdx = 0;
      for (var li2 = 1; li2 < sliceMins.length; li2++) {
        if (sliceMins[li2] > sliceMins[longestIdx]) longestIdx = li2;
      }
      sliceMins[longestIdx] = Math.max(1, sliceMins[longestIdx] + diff);
    }

    var splitEvents = [];
    for (var ri = 0; ri < rawSlices.length; ri++) {
      var isLast = ri === rawSlices.length - 1;
      splitEvents.push({
        id: pev.id + '::part-' + ri,
        source: pev.source,
        kind: pev.kind,
        machine: pev.machine,
        action: isLast ? pev.action : (rawSlices[ri].pauseAction || pev.action),
        minutes: sliceMins[ri],
        startMs: rawSlices[ri].startMs,
        endMs: rawSlices[ri].endMs,
        isLive: false
      });
    }
    replacements[pev.id] = splitEvents;
    hasReplacement = true;
  }

  if (!hasReplacement) return rawEvents;
  var out = [];
  for (var oi2 = 0; oi2 < rawEvents.length; oi2++) {
    var orig = rawEvents[oi2];
    var repl = replacements[orig.id];
    if (repl) {
      for (var rj = 0; rj < repl.length; rj++) out.push(repl[rj]);
    } else {
      out.push(orig);
    }
  }
  return out;
}

function trimBreaksAgainstOperatorWorkTr_(events, refNowMs) {
  if (!Array.isArray(events) || events.length === 0) return events;
  var workWindows = [];
  for (var i = 0; i < events.length; i++) {
    var ev = events[i];
    if (!ev || (ev.kind !== 'work-primary' && ev.kind !== 'work-helper')) continue;
    var wStart = ev.startMs;
    var wEnd = ev.endMs || (ev.isLive ? refNowMs : 0);
    if (!wStart && wEnd) wStart = wEnd - Math.max(0, ev.minutes || 0) * 60000;
    if (!wEnd && wStart) wEnd = wStart + Math.max(0, ev.minutes || 0) * 60000;
    if (!wStart || !wEnd) continue;
    if (wEnd < wStart) wEnd = wStart;
    workWindows.push({ startMs: wStart, endMs: wEnd, isLive: Boolean(ev.isLive) });
  }
  if (workWindows.length === 0) return events;

  var out = [];
  for (var j = 0; j < events.length; j++) {
    var item = events[j];
    if (!item || (item.kind !== 'break-tea' && item.kind !== 'break-meal')) {
      out.push(item);
      continue;
    }
    var bStart = item.startMs;
    var bEnd = item.endMs || (item.isLive ? refNowMs : 0);
    if (!bStart && bEnd) bStart = bEnd - Math.max(0, item.minutes || 0) * 60000;
    if (!bEnd && bStart) bEnd = bStart + Math.max(0, item.minutes || 0) * 60000;
    if (!bStart || !bEnd) {
      out.push(item);
      continue;
    }
    if (bEnd < bStart) bEnd = bStart;

    var trimmed = false;
    var dropped = false;
    for (var wIdx = 0; wIdx < workWindows.length; wIdx++) {
      var w = workWindows[wIdx];
      var bCheckEnd = (item.isLive && bEnd === bStart) ? (bStart + 60000) : bEnd;
      var wCheckEnd = (w.isLive && w.endMs === w.startMs) ? (w.startMs + 60000) : w.endMs;
      if (w.startMs < bCheckEnd && wCheckEnd > bStart) {
        if (w.startMs > bStart) {
          if (w.startMs < bEnd || item.isLive) {
            bEnd = Math.min(bEnd, w.startMs);
            trimmed = true;
          }
        } else {
          if (w.isLive || (wCheckEnd - bStart) > 45000) {
            dropped = true;
            break;
          }
        }
      }
    }

    if (dropped) continue;
    if (trimmed) {
      var newMins = Math.round((bEnd - bStart) / 60000);
      if (newMins <= 0) continue;
      out.push({
        id: item.id,
        source: item.source,
        kind: item.kind,
        machine: item.machine,
        action: item.action,
        minutes: newMins,
        startMs: bStart,
        endMs: bEnd,
        isLive: false
      });
    } else {
      out.push(item);
    }
  }
  return out;
}

function buildOperatorShiftFlowLogTr_(rawEvents, winStartMs, winEndMs, tz, earlyGraceMs) {
  if (!Array.isArray(rawEvents) || rawEvents.length === 0) return '-';
  var graceMs = (typeof earlyGraceMs === 'number' && earlyGraceMs >= 0) ? earlyGraceMs : (15 * 60 * 1000);
  var splitResolved = splitCombinedPerfWorkAroundBreaksTr_(rawEvents);
  var resolved = trimBreaksAgainstOperatorWorkTr_(splitResolved, winEndMs);
  var clipped = [];

  for (var i = 0; i < resolved.length; i++) {
    var ev = resolved[i];
    var sMs = ev.startMs;
    var eMs = ev.endMs;
    if (!sMs && eMs) sMs = eMs - Math.max(1, ev.minutes || 1) * 60000;
    if (!eMs && sMs) eMs = sMs + Math.max(1, ev.minutes || 1) * 60000;
    if (!sMs || !eMs) continue;
    if (eMs < sMs) eMs = sMs;
    var effEndMs = (eMs === sMs && (ev.isLive || ev.kind === 'work-helper'))
      ? (sMs + (ev.isLive ? 60000 : 1000))
      : eMs;
    var isWorkEv = ev.kind === 'work-primary' || ev.kind === 'work-helper';

    // Do not split early-start work (started within 15 min of shift end and crossing into next shift) into ending shift flow log
    if (isWorkEv && graceMs > 0 && sMs >= (winEndMs - graceMs) && sMs < winEndMs && (effEndMs >= winEndMs || ev.isLive)) {
      continue;
    }

    // Include up to 15 min early start right before this shift began (e.g. 07:55-08:30 -> full 35 dk in 2. Vardiya)
    var evWinStartMs = (isWorkEv && graceMs > 0 && sMs >= (winStartMs - graceMs) && sMs < winStartMs && effEndMs >= winStartMs)
      ? sMs
      : winStartMs;

    if (effEndMs <= evWinStartMs || sMs >= winEndMs) continue;

    var cStart = Math.max(sMs, evWinStartMs);
    var cEnd = Math.min(effEndMs, winEndMs);
    if (cEnd <= cStart) continue;

    var clippedFromStart = sMs < evWinStartMs;
    var clippedFromEnd = effEndMs > winEndMs;
    var cMins = (clippedFromStart || clippedFromEnd)
      ? Math.max(1, Math.round((cEnd - cStart) / 60000))
      : (ev.isLive
        ? Math.max(1, Math.round(ev.minutes || ((cEnd - cStart) / 60000)))
        : Math.max(0, Math.round(ev.minutes || ((cEnd - cStart) / 60000))));

    clipped.push({
      kind: ev.kind,
      machine: ev.machine,
      action: ev.action,
      note: ev.note || '',
      isLive: Boolean(ev.isLive),
      boundaryCut: Boolean(ev.boundaryCut),
      isContinuationFromPrev: Boolean(
        isWorkEv &&
        (ev.isContinuationFromPrevShift || (sMs < (winStartMs - graceMs) && effEndMs > winStartMs))
      ),
      clippedFromEnd: clippedFromEnd,
      clipStartMs: cStart,
      clipEndMs: cEnd,
      fullEndMs: effEndMs,
      clippedMinutes: cMins
    });
  }

  if (clipped.length === 0) return '-';
  clipped.sort(function(a, b) {
    return (a.clipStartMs - b.clipStartMs) || (a.clipEndMs - b.clipEndMs);
  });

  var lines = [];
  for (var k = 0; k < clipped.length; k++) {
    var item = clipped[k];
    var startTxt = Utilities.formatDate(new Date(item.clipStartMs), tz, 'HH:mm');
    var endTxt = (item.isLive && !item.clippedFromEnd && !item.boundaryCut)
      ? 'Devam'
      : Utilities.formatDate(new Date(item.clipEndMs), tz, 'HH:mm');
    var mins = Math.max(0, Math.round(item.clippedMinutes));

    if (item.kind === 'break-tea') {
      lines.push(startTxt + ' - ' + endTxt + ' | ÇAY MOLASI (' + mins + ' dk)');
    } else if (item.kind === 'break-meal') {
      lines.push(startTxt + ' - ' + endTxt + ' | YEMEK MOLASI (' + mins + ' dk)');
    } else {
      var macName = String(item.machine || 'Makine').trim() || 'Makine';
      var isHelper = item.kind === 'work-helper';
      var roleTag = isHelper ? ' [Yardımcı]' : '';
      var otTag = item.isContinuationFromPrev ? ' [MESAİ]' : '';
      var actLabel = item.boundaryCut
        ? 'Vardiya Sınırı'
        : formatFlowActionLabelTr_(item.action, isHelper, item.isLive);
      if (isHelper) {
        var helperNote = (!item.isLive && !item.boundaryCut) ? extractHelperActionNoteTr_(item.action, item.note) : '';
        var noteSuffix = helperNote ? (' (' + helperNote.slice(0, 80) + ')') : '';
        var durTxt = (mins <= 0 && !item.isLive) ? '<1 dk' : (mins + ' dk');
        lines.push(startTxt + ' - ' + endTxt + ' | ' + macName + ' (' + durTxt + ')' + roleTag + otTag + ' - ' + actLabel + noteSuffix);
      } else {
        lines.push(startTxt + ' - ' + endTxt + ' | ' + macName + ' (' + mins + ' dk)' + otTag + ' - ' + actLabel);
      }
    }
  }

  return lines.length > 0 ? lines.join('\\n') : '-';
}

function checkAndRunAutoShiftAutomation_(projectId, accessToken, tokens) {
  var now = new Date();
  var tz = 'Europe/Istanbul';
  var hour = Number(Utilities.formatDate(now, tz, 'H'));
  var minute = Number(Utilities.formatDate(now, tz, 'm'));
  var todayIso = Utilities.formatDate(now, tz, 'yyyy-MM-dd');
  var todayTr = Utilities.formatDate(now, tz, 'dd.MM.yyyy');
  var nowTrFull = Utilities.formatDate(now, tz, 'dd.MM.yyyy HH:mm:ss');
  var nowIso = now.toISOString();
  var props = PropertiesService.getScriptProperties();

  // 1) AUTOMATIC PRE-SHIFT WARNING (07:54-07:59, 15:54-15:59, 23:54-23:59 Turkey time — 6-min window guarantees hit on 5-min trigger)
  var isWarnMinute = (minute >= 54 && minute <= 59) && (hour === 7 || hour === 15 || hour === 23);
  if (isWarnMinute) {
    var warnShiftId = hour === 7 ? 'v1' : (hour === 15 ? 'v2' : 'v3');
    var warnShiftLabel = hour === 7 ? '1. Vardiya (00:00 - 08:00)' : (hour === 15 ? '2. Vardiya (08:00 - 16:00)' : '3. Vardiya (16:00 - 24:00)');
    var warnShiftKey = todayIso + '_' + warnShiftId;
    var remWarnMins = Math.max(1, 60 - minute);

    var warnLock = LockService.getScriptLock();
    warnLock.waitLock(10000);
    var shouldWarn = false;
    try {
      if (props.getProperty('AUTO_SHIFT_WARN_KEY') !== warnShiftKey) {
        props.setProperty('AUTO_SHIFT_WARN_KEY', warnShiftKey);
        shouldWarn = true;
      }
    } finally {
      warnLock.releaseLock();
    }

    if (shouldWarn) {
      var warnMsg = 'VARDİYA SONU UYARISI (' + warnShiftLabel + '): Vardiya sonu raporu çıkartılacak — lütfen ' + remWarnMins + ' dk içinde vardiyanızı devredin veya işinizi kapatın.';
      if (tokens && tokens.length) {
        sendFcmPushToRecords(
          tokens,
          'Vardiya Sonu Uyarısı',
          warnShiftLabel + ': Vardiya sonu raporu çıkartılacak — lütfen ' + remWarnMins + ' dk içinde vardiyanızı devredin veya işinizi kapatın.',
          { faultId: '', tag: 'vardiya-sonu-uyari-' + warnShiftKey, type: 'shift_warning', tab: 'active' }
        );
      }
      firestoreCreateDoc_(projectId, accessToken, 'mesajlar', {
        senderName: { stringValue: 'SİSTEM' },
        senderDiscipline: { stringValue: 'Admin' },
        senderUid: { stringValue: 'system-auto-shift' },
        text: { stringValue: warnMsg },
        machine: { nullValue: null },
        faultId: { nullValue: null },
        createdAt: { timestampValue: nowIso }
      });
      firestorePatchDoc_(projectId, accessToken, 'ayarlar/shiftWorkloadConfig', {
        lastWarningAt: { stringValue: nowIso },
        lastWarningShiftKey: { stringValue: warnShiftKey },
        lastWarningBy: { stringValue: 'Sistem (Otomatik)' },
        updatedAt: { timestampValue: nowIso }
      });
    }
    return;
  }

  // 2) AUTOMATIC SHIFT-END REPORT EXPORT & RESET (08:00-08:07, 16:00-16:07, 00:00-00:07 Turkey time — 8-min window guarantees hit on 5-min trigger)
  var isEndWindow = (minute >= 0 && minute <= 7) && (hour === 8 || hour === 16 || hour === 0);
  if (!isEndWindow) return;

  var endedRefDate = hour === 0 ? new Date(now.getTime() - 2 * 60 * 60 * 1000) : now;
  var endedDateIso = Utilities.formatDate(endedRefDate, tz, 'yyyy-MM-dd');
  var endedDateTr = Utilities.formatDate(endedRefDate, tz, 'dd.MM.yyyy');
  var endedShiftId = hour === 8 ? 'v1' : (hour === 16 ? 'v2' : 'v3');
  var endedShiftLabel = hour === 8 ? '1. Vardiya (00:00 - 08:00)' : (hour === 16 ? '2. Vardiya (08:00 - 16:00)' : '3. Vardiya (16:00 - 24:00)');
  var endedShiftKey = endedDateIso + '_' + endedShiftId;

  var exportLock = LockService.getScriptLock();
  exportLock.waitLock(10000);
  var shouldExport = false;
  try {
    if (props.getProperty('AUTO_SHIFT_EXPORT_KEY') !== endedShiftKey) {
      props.setProperty('AUTO_SHIFT_EXPORT_KEY', endedShiftKey);
      shouldExport = true;
    }
  } finally {
    exportLock.releaseLock();
  }
  if (!shouldExport) return;

  try {
  var cfgDoc = firestoreGetDoc_(projectId, accessToken, 'ayarlar/shiftWorkloadConfig');
  var cfgFields = (cfgDoc && cfgDoc.fields) || {};
  var alreadyClosedKey = readFsStr(cfgFields, ['lastClosedShiftKey']);
  if (alreadyClosedKey === endedShiftKey) return;

  var sheetName = readFsStr(cfgFields, ['sheetName']) || SHIFT_WORKLOAD_DEFAULT_SHEET;
  // Ended shift window is exactly the 8 hours ending at current boundary (08:00 / 16:00 / 00:00)
  var EARLY_SHIFT_GRACE_MS = 15 * 60 * 1000;
  var endedShiftEndMs = now.getTime() - minute * 60 * 1000 - now.getSeconds() * 1000 - now.getMilliseconds();
  var endedShiftStartMs = endedShiftEndMs - 8 * 60 * 60 * 1000;
  var earlyGraceStartMs = endedShiftStartMs - EARLY_SHIFT_GRACE_MS;
  var earlyGraceEndCutoffMs = endedShiftEndMs - EARLY_SHIFT_GRACE_MS;
  var multiShiftLookbackStartMs = endedShiftStartMs - 18 * 60 * 60 * 1000;

  var overtimeByName = {};
  var otArr = cfgFields.overtimeEntries && cfgFields.overtimeEntries.arrayValue && cfgFields.overtimeEntries.arrayValue.values;
  if (Array.isArray(otArr)) {
    for (var oi = 0; oi < otArr.length; oi++) {
      var otMap = otArr[oi] && otArr[oi].mapValue && otArr[oi].mapValue.fields;
      if (otMap) {
        var otName = normTr(readFsStr(otMap, ['operatorName']));
        var otShiftKey = readFsStr(otMap, ['shiftKey']);
        if (otName && (!otShiftKey || otShiftKey === endedShiftKey)) {
          overtimeByName[otName] = true;
        }
      }
    }
  }

  var manualOvertimeOpIds = {};
  var moArr = cfgFields.manualOvertimeShiftKeys && cfgFields.manualOvertimeShiftKeys.arrayValue && cfgFields.manualOvertimeShiftKeys.arrayValue.values;
  if (Array.isArray(moArr)) {
    for (var mi = 0; mi < moArr.length; mi++) {
      var mVal = String((moArr[mi] && moArr[mi].stringValue) || '');
      if (mVal.indexOf(endedShiftKey + '::') === 0) {
        manualOvertimeOpIds[mVal.slice((endedShiftKey + '::').length)] = true;
      }
    }
  }

  var manualNormalOpIds = {};
  var mnArr = cfgFields.manualNormalShiftKeys && cfgFields.manualNormalShiftKeys.arrayValue && cfgFields.manualNormalShiftKeys.arrayValue.values;
  if (Array.isArray(mnArr)) {
    for (var ni = 0; ni < mnArr.length; ni++) {
      var nVal = String((mnArr[ni] && mnArr[ni].stringValue) || '');
      if (nVal.indexOf(endedShiftKey + '::') === 0) {
        manualNormalOpIds[nVal.slice((endedShiftKey + '::').length)] = true;
      }
    }
  }

  var opDocs = firestoreRunQuery_(projectId, accessToken, { from: [{ collectionId: 'bakimOplari' }], limit: 60 });
  var faultDocs = firestoreRunQuery_(projectId, accessToken, { from: [{ collectionId: 'arizalar' }], limit: 100 });
  var logDocs = firestoreRunQuery_(projectId, accessToken, {
    from: [{ collectionId: 'performansLoglari' }],
    orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
    limit: 450
  });
  var schedDoc = firestoreGetDoc_(projectId, accessToken, 'ayarlar/shiftScheduleConfig');
  trackAppsScriptQuota_(opDocs.length + faultDocs.length + logDocs.length + 2, '');

  // Resolve planned shift / weekend overtime map for ended, next, and previous shifts from ayarlar/shiftScheduleConfig
  var nextShiftId = endedShiftId === 'v1' ? 'v2' : (endedShiftId === 'v2' ? 'v3' : 'v1');
  var prevShiftId = endedShiftId === 'v1' ? 'v3' : (endedShiftId === 'v2' ? 'v1' : 'v2');

  function loadShiftScheduleMaps_(refDateObj, targetShiftId) {
    var dIso = Utilities.formatDate(refDateObj, tz, 'yyyy-MM-dd');
    var dow = Number(Utilities.formatDate(refDateObj, tz, 'u')); // 1=Mon ... 7=Sun
    var isWknd = dow === 6 || dow === 7;
    var monObj = new Date(refDateObj.getTime() - (dow - 1) * 24 * 60 * 60 * 1000);
    var monIso = Utilities.formatDate(monObj, tz, 'yyyy-MM-dd');
    var assignMap = {};
    var otMap = {};
    var hasSched = false;
    var wkFields = schedWeeksFields && schedWeeksFields[monIso] && schedWeeksFields[monIso].mapValue && schedWeeksFields[monIso].mapValue.fields;
    if (wkFields) {
      var aMapFields = wkFields.assignments && wkFields.assignments.mapValue && wkFields.assignments.mapValue.fields;
      if (aMapFields) {
        var aKeys = Object.keys(aMapFields);
        for (var ai = 0; ai < aKeys.length; ai++) {
          var sVal = String((aMapFields[aKeys[ai]] && aMapFields[aKeys[ai]].stringValue) || '').trim();
          if (sVal) {
            assignMap[aKeys[ai]] = sVal;
            hasSched = true;
          }
        }
      }
      var otVals = wkFields.overtime && wkFields.overtime.arrayValue && wkFields.overtime.arrayValue.values;
      if (Array.isArray(otVals)) {
        for (var woi = 0; woi < otVals.length; woi++) {
          var wOtFields = otVals[woi] && otVals[woi].mapValue && otVals[woi].mapValue.fields;
          if (!wOtFields) continue;
          var otDate = readFsStr(wOtFields, ['dateIso']);
          var otShift = readFsStr(wOtFields, ['shift']);
          var otOpId = readFsStr(wOtFields, ['operatorId']);
          var shiftMatches = otShift === targetShiftId || (otShift === 'g0818' && targetShiftId === 'v2');
          if (otOpId && otDate === dIso && shiftMatches) {
            otMap[otOpId] = true;
            hasSched = true;
          }
        }
      }
    }
    return { assignMap: assignMap, otMap: otMap, isWeekend: isWknd, hasSchedule: hasSched };
  }

  var schedWeeksFields = schedDoc && schedDoc.fields && schedDoc.fields.weeks && schedDoc.fields.weeks.mapValue && schedDoc.fields.weeks.mapValue.fields;
  var endedSched = loadShiftScheduleMaps_(new Date(endedShiftStartMs + 60 * 60 * 1000), endedShiftId);
  var nextSched = loadShiftScheduleMaps_(new Date(endedShiftEndMs + 60 * 60 * 1000), nextShiftId);
  var prevSched = loadShiftScheduleMaps_(new Date(endedShiftStartMs - 7 * 60 * 60 * 1000), prevShiftId);

  var isEndedWeekend = endedSched.isWeekend;
  var plannedAssignByOpId = endedSched.assignMap;
  var plannedOvertimeOpIds = endedSched.otMap;
  var hasWeekSchedule = endedSched.hasSchedule;

  function isSlotCompatibleWithShift_(slotVal, targetShiftId) {
    if (!slotVal) return false;
    return slotVal === targetShiftId || (slotVal === 'g0818' && targetShiftId === 'v2');
  }
  function isOpPlannedForSched_(opId, schedObj, targetShiftId) {
    if (!opId) return false;
    if (schedObj.otMap[opId]) return true;
    if (schedObj.isWeekend) return false;
    return isSlotCompatibleWithShift_(schedObj.assignMap[opId], targetShiftId);
  }

  // Track operators who still hold an active/paused job at shift end (WITHOUT blocking the rest of the team!)
  // Exclude jobs started within the last 15 min before shift end (early start for incoming shift) or after shift end.
  var unhandedList = [];
  var unhandedMachineByOpKey = {};
  for (var fi = 0; fi < faultDocs.length; fi++) {
    var ff = faultDocs[fi].fields || {};
    var fStatus = normTr(readFsStr(ff, ['status', 'durum']));
    if (fStatus !== 'MUDAHALEDE' && fStatus !== 'DURAKLATILDI') continue;
    var fMachine = readFsStr(ff, ['machine', 'makine']) || 'Makine';
    var primaryStartMs = readFsTsMs_(ff.activeStartedAt) || readFsTsMs_(ff.startedAt) || readFsTsMs_(ff.createdAt);
    var assigned = readFsStr(ff, ['assignedTo']);
    if (assigned) {
      var aKey = normTr(assigned);
      var isPrimaryEarlyOrNew = primaryStartMs && primaryStartMs >= earlyGraceEndCutoffMs;
      if (!overtimeByName[aKey] && !isPrimaryEarlyOrNew) {
        unhandedList.push(assigned + ' (' + fMachine + ')');
        unhandedMachineByOpKey[aKey] = fMachine;
      }
    }
    var hjFieldsU = ff.helperJoinedAt && ff.helperJoinedAt.mapValue && ff.helperJoinedAt.mapValue.fields;
    var helperVals = ff.helpers && ff.helpers.arrayValue && ff.helpers.arrayValue.values;
    if (Array.isArray(helperVals)) {
      for (var hi = 0; hi < helperVals.length; hi++) {
        var hName = String((helperVals[hi] && helperVals[hi].stringValue) || '').trim();
        if (hName) {
          var hKey = normTr(hName);
          var hStartMs = 0;
          if (hjFieldsU) {
            var hjKeysU = Object.keys(hjFieldsU);
            for (var hju = 0; hju < hjKeysU.length; hju++) {
              if (normTr(hjKeysU[hju]) === hKey) {
                hStartMs = readFsTsMs_(hjFieldsU[hjKeysU[hju]]);
                break;
              }
            }
          }
          if (!hStartMs) hStartMs = primaryStartMs;
          var isHelperEarlyOrNew = hStartMs && hStartMs >= earlyGraceEndCutoffMs;
          if (!overtimeByName[hKey] && !isHelperEarlyOrNew) {
            unhandedList.push(hName + ' (' + fMachine + ')');
            unhandedMachineByOpKey[hKey] = fMachine;
          }
        }
      }
    }
  }

  // Always notify Admin AND post to team chat (mesajlar) if anyone left an active job at shift end, while STILL exporting the shift cleanly
  if (unhandedList.length > 0) {
    var unhandedSummaryText = unhandedList.slice(0, 6).join(', ') + (unhandedList.length > 6 ? (' +' + (unhandedList.length - 6) + ' kişi') : '');
    var adminWarnText = 'VARDİYA SONU KONTROL (' + endedShiftLabel + '): ' + unhandedSummaryText + ' vardiya sonunda işini açık bıraktı — normal süre vardiya sonuna kadar kaydedildi, devam eden süre mesai sayılacak. Admin → İş Yükü’nden kontrol edebilirsiniz.';
    var adminTokens = (tokens || []).filter(function(r) {
      return normTr(r.role) === 'ADMIN' || normTr(r.discipline) === 'ADMIN';
    });
    var notifyTargets = adminTokens.length ? adminTokens : (tokens || []);
    if (notifyTargets.length) {
      sendFcmPushToRecords(
        notifyTargets,
        'Vardiya Sonu Kontrol Gerekli',
        unhandedSummaryText + ' vardiya sonunda işini açık bıraktı — normal süre kaydedildi, devamı mesai sayılacak.',
        { faultId: '', tag: 'vardiya-kontrol-' + endedShiftKey, type: 'shift_warning', tab: 'admin' }
      );
    }
    firestoreCreateDoc_(projectId, accessToken, 'mesajlar', {
      senderName: { stringValue: 'SİSTEM' },
      senderDiscipline: { stringValue: 'Admin' },
      senderUid: { stringValue: 'system-auto-shift' },
      text: { stringValue: adminWarnText },
      machine: { nullValue: null },
      faultId: { nullValue: null },
      createdAt: { timestampValue: nowIso }
    });
  }

  function getTrShiftIdFromMs_(ms) {
    var h = Number(Utilities.formatDate(new Date(ms), tz, 'H'));
    if (h < 8) return 'v1';
    if (h < 16) return 'v2';
    return 'v3';
  }

  var opSummary = {};
  for (var iOp = 0; iOp < opDocs.length; iOp++) {
    var opDocPath = String(opDocs[iOp].name || '');
    var opDocId = opDocPath ? opDocPath.split('/').pop() : '';
    var of = opDocs[iOp].fields || {};
    var opName = readFsStr(of, ['name', 'ad']);
    if (!opName) continue;
    var key = normTr(opName);
    opSummary[key] = {
      id: opDocId,
      name: opName,
      discipline: readFsStr(of, ['discipline', 'brans']) || 'Teknisyen',
      minutes: 0,
      closedCount: 0,
      closedMachines: {},
      movements: {},
      workedOtherShiftRecently: false,
      isShiftBoundaryOvertime: false
    };
  }

  function overlapShiftMins_(segStart, segEnd, winStart, winEnd) {
    var s = Math.max(segStart, winStart);
    var e = Math.min(segEnd, winEnd);
    if (e <= s) return 0;
    return Math.max(0, Math.round((e - s) / 60000));
  }

  // Collect chronological flow events per operator from ALREADY-FETCHED faultDocs & logDocs (0 extra Firestore reads)
  var opFlowEvents = {};
  var openWorkSigs = {};
  var openBreakSigs = {};
  var flowLookbackMs = endedShiftStartMs - 12 * 60 * 60 * 1000;
  var flowLookaheadMs = endedShiftEndMs + 4 * 60 * 60 * 1000;

  function pushOpFlowEvent_(opKey, ev) {
    if (!opKey) return;
    if (!opFlowEvents[opKey]) opFlowEvents[opKey] = [];
    opFlowEvents[opKey].push(ev);
  }
  function pushOpenWorkSig_(opKey, sig) {
    if (!opKey) return;
    if (!openWorkSigs[opKey]) openWorkSigs[opKey] = [];
    openWorkSigs[opKey].push(sig);
  }
  function pushOpenBreakSig_(opKey, sig) {
    if (!opKey) return;
    if (!openBreakSigs[opKey]) openBreakSigs[opKey] = [];
    openBreakSigs[opKey].push(sig);
  }
  function hasMatchingBreakSig_(opKey, machineNorm, isMeal, refMs) {
    var sigs = openBreakSigs[opKey];
    if (!sigs) return false;
    for (var sIdx = 0; sIdx < sigs.length; sIdx++) {
      var sg = sigs[sIdx];
      if (sg.machineNorm === machineNorm && sg.isMeal === isMeal && Math.abs(sg.refMs - refMs) <= 180000) {
        return true;
      }
    }
    return false;
  }
  function hasMatchingWorkSig_(opKey, machineNorm, isHelper, endMs) {
    var sigs = openWorkSigs[opKey];
    if (!sigs) return false;
    for (var sIdx = 0; sIdx < sigs.length; sIdx++) {
      var sg = sigs[sIdx];
      if (sg.machineNorm === machineNorm && sg.isHelper === isHelper && Math.abs(sg.endMs - endMs) <= 240000) {
        return true;
      }
    }
    return false;
  }

  // Step A: Open faults (exact interventions segments, breakLogs, and active MUDAHALEDE live work — paused = 0 dk)
  for (var ffIdx = 0; ffIdx < faultDocs.length; ffIdx++) {
    var fFields = faultDocs[ffIdx].fields || {};
    var fStNorm = normTr(readFsStr(fFields, ['status', 'durum']));
    if (fStNorm === 'KAPANDI') continue;
    var fMac = readFsStr(fFields, ['machine', 'makine']) || 'Makine';
    var fMacNorm = normTr(fMac);
    var fAssigned = readFsStr(fFields, ['assignedTo']);
    var fAssignedKey = normTr(fAssigned);
    var fHelperNames = [];
    var fHelperKeys = {};
    var fHelperVals = fFields.helpers && fFields.helpers.arrayValue && fFields.helpers.arrayValue.values;
    if (Array.isArray(fHelperVals)) {
      for (var fhi = 0; fhi < fHelperVals.length; fhi++) {
        var fhn = String((fHelperVals[fhi] && fHelperVals[fhi].stringValue) || '').trim();
        if (fhn) {
          fHelperNames.push(fhn);
          fHelperKeys[normTr(fhn)] = true;
        }
      }
    }

    var pausedOpsByKey = {};
    var pausedOpFields = fFields.pausedOperators && fFields.pausedOperators.mapValue && fFields.pausedOperators.mapValue.fields;
    if (pausedOpFields && typeof pausedOpFields === 'object') {
      var poKeys = Object.keys(pausedOpFields);
      for (var poi = 0; poi < poKeys.length; poi++) {
        var poRawKey = poKeys[poi];
        var poNormKey = normTr(poRawKey);
        var poMap = pausedOpFields[poRawKey] && pausedOpFields[poRawKey].mapValue && pausedOpFields[poRawKey].mapValue.fields;
        if (poNormKey && poMap) {
          pausedOpsByKey[poNormKey] = {
            reason: readFsStr(poMap, ['reason']) || 'Çay Molası',
            startMs: readFsTsMs_(poMap.startedAt)
          };
        }
      }
    }

    var parsedSegs = [];
    var fIntVals = fFields.interventions && fFields.interventions.arrayValue && fFields.interventions.arrayValue.values;
    if (Array.isArray(fIntVals)) {
      for (var fii = 0; fii < fIntVals.length; fii++) {
        var segMap = fIntVals[fii] && fIntVals[fii].mapValue && fIntVals[fii].mapValue.fields;
        if (!segMap) continue;
        var sOpName = readFsStr(segMap, ['operator']);
        var sOpKey = normTr(sOpName);
        if (!sOpKey) continue;
        var sStartMs = readFsTsMs_(segMap.startedAt);
        var sEndMs = readFsTsMs_(segMap.endedAt);
        var sRawMins = Math.max(0, Math.round(readFsNum_(segMap.minutes)));
        if (!sStartMs && sEndMs && sRawMins > 0) sStartMs = sEndMs - sRawMins * 60000;
        if (!sEndMs && sStartMs && sRawMins > 0) sEndMs = sStartMs + sRawMins * 60000;
        var sCalcMins = (sStartMs && sEndMs && sEndMs > sStartMs)
          ? Math.max(0, Math.round((sEndMs - sStartMs) / 60000))
          : sRawMins;
        parsedSegs.push({ opKey: sOpKey, startMs: sStartMs, endMs: sEndMs });
        var sAction = readFsStr(segMap, ['action']);
        var sNote = readFsStr(segMap, ['note']);
        var sIsHelper = normTr(readFsStr(segMap, ['role'])) === 'YARDIMCI';
        var sHasHelperNote = sIsHelper && Boolean(extractHelperActionNoteTr_(sAction, sNote));
        if ((!sHasHelperNote && sCalcMins <= 0) || !sStartMs || !sEndMs) continue;
        if (sEndMs < flowLookbackMs || sStartMs > flowLookaheadMs) continue;

        pushOpenWorkSig_(sOpKey, { machineNorm: fMacNorm, isHelper: sIsHelper, endMs: sEndMs });
        pushOpFlowEvent_(sOpKey, {
          id: 'open-seg::' + ffIdx + '::' + fii,
          source: 'open-seg',
          kind: sIsHelper ? 'work-helper' : 'work-primary',
          machine: fMac,
          action: sAction,
          note: sNote,
          minutes: sCalcMins,
          startMs: sStartMs,
          endMs: sEndMs,
          isLive: false
        });
      }
    }

    // Open fault breakLogs
    var fBreakVals = fFields.breakLogs && fFields.breakLogs.arrayValue && fFields.breakLogs.arrayValue.values;
    if (Array.isArray(fBreakVals)) {
      for (var fbi = 0; fbi < fBreakVals.length; fbi++) {
        var bMap = fBreakVals[fbi] && fBreakVals[fbi].mapValue && fBreakVals[fbi].mapValue.fields;
        if (!bMap) continue;
        var bStartMs = readFsTsMs_(bMap.startedAt);
        if (!bStartMs) continue;
        var bEndMs = readFsTsMs_(bMap.resumedAt);
        var bOpKey = normTr(readFsStr(bMap, ['operator']));
        var bIsLive = !bEndMs && (bOpKey ? Boolean(pausedOpsByKey[bOpKey] || fStNorm === 'DURAKLATILDI') : (fStNorm === 'DURAKLATILDI'));
        var bRawMins = Math.max(0, Math.round(readFsNum_(bMap.minutes)));
        var bEffEndMs = bEndMs || (bIsLive ? endedShiftEndMs : (bRawMins > 0 ? (bStartMs + bRawMins * 60000) : bStartMs));
        if (bEffEndMs < flowLookbackMs || bStartMs > flowLookaheadMs) continue;

        var bReason = readFsStr(bMap, ['reason']) || 'Mola';
        var bIsMeal = normTr(bReason).indexOf('YEMEK') !== -1;
        var bPausedByKey = normTr(readFsStr(bMap, ['pausedBy']));
        var bMins = bEndMs
          ? (bRawMins > 0 ? bRawMins : Math.max(1, Math.round((bEndMs - bStartMs) / 60000)))
          : (bIsLive ? Math.max(1, Math.round((bEffEndMs - bStartMs) / 60000)) : bRawMins);

        var bTargets = {};
        var bHelperExitedMsByKey = {};
        if (bOpKey) {
          bTargets[bOpKey] = true;
        } else {
          if (bPausedByKey) bTargets[bPausedByKey] = true;
          if (bIsLive) {
            if (fAssignedKey) bTargets[fAssignedKey] = true;
            var fhKeysList = Object.keys(fHelperKeys);
            for (var fhk = 0; fhk < fhKeysList.length; fhk++) bTargets[fhKeysList[fhk]] = true;
          }
          var bHelperExitFields = bMap.helperExitedAt && bMap.helperExitedAt.mapValue && bMap.helperExitedAt.mapValue.fields;
          if (bHelperExitFields && typeof bHelperExitFields === 'object') {
            var bHexKeys = Object.keys(bHelperExitFields);
            for (var bhe = 0; bhe < bHexKeys.length; bhe++) {
              var bHexRaw = bHexKeys[bhe];
              var bHexNorm = normTr(bHexRaw);
              var bHexMs = readFsTsMs_(bHelperExitFields[bHexRaw]);
              if (bHexNorm && bHexMs) {
                bHelperExitedMsByKey[bHexNorm] = bHexMs;
                bTargets[bHexNorm] = true;
              }
            }
          }
          for (var ps = 0; ps < parsedSegs.length; ps++) {
            var pSeg = parsedSegs[ps];
            if (pSeg.endMs && Math.abs(pSeg.endMs - bStartMs) <= 20000) {
              bTargets[pSeg.opKey] = true;
            } else if (bEndMs && pSeg.startMs && Math.abs(pSeg.startMs - bEndMs) <= 20000) {
              bTargets[pSeg.opKey] = true;
            }
          }
        }

        var bTargetKeys = Object.keys(bTargets);
        for (var btk = 0; btk < bTargetKeys.length; btk++) {
          var tOpKey = bTargetKeys[btk];
          var tHelperExitMs = bHelperExitedMsByKey[tOpKey] || 0;
          var tEndMs = bEndMs;
          var tIsLive = bIsLive;
          var tEffEndMs = bEffEndMs;
          var tMins = bMins;
          if (tHelperExitMs && tHelperExitMs < bEffEndMs) {
            tEndMs = tHelperExitMs;
            tIsLive = false;
            tEffEndMs = tHelperExitMs;
            tMins = Math.max(0, Math.round((tHelperExitMs - bStartMs) / 60000));
            if (tMins <= 0) continue;
          }
          var bRefMs = tEndMs || bStartMs;
          if (hasMatchingBreakSig_(tOpKey, fMacNorm, bIsMeal, bRefMs)) continue;
          pushOpenBreakSig_(tOpKey, { machineNorm: fMacNorm, isMeal: bIsMeal, refMs: bRefMs });
          pushOpFlowEvent_(tOpKey, {
            id: 'open-break::' + ffIdx + '::' + fbi + '::' + tOpKey,
            source: 'open-break',
            kind: bIsMeal ? 'break-meal' : 'break-tea',
            machine: fMac,
            action: bIsMeal ? 'YEMEK MOLASI' : 'ÇAY MOLASI',
            minutes: tMins,
            startMs: bStartMs,
            endMs: tEffEndMs,
            isLive: tIsLive
          });
        }
      }
    }

    // Currently active live MUDAHALEDE work (paused operator = 0 dk work, handled by breakLogs above).
    // At shift end, record exact minutes up to endedShiftEndMs into opSummary.minutes for BOTH primary and helper
    // operators WITHOUT closing or modifying the fault, and close the flow line cleanly as "Vardiya Sınırı".
    // Skip jobs started within 15 min before shift end (early start for incoming shift) or abandoned > 12h before shift start.
    var liveStaleCutoffMs = endedShiftStartMs - 12 * 60 * 60 * 1000;
    if (fStNorm === 'MUDAHALEDE') {
      var livePrimaryStartMs = readFsTsMs_(fFields.activeStartedAt) || readFsTsMs_(fFields.startedAt) || readFsTsMs_(fFields.createdAt);
      if (fAssignedKey && !pausedOpsByKey[fAssignedKey] && livePrimaryStartMs && livePrimaryStartMs >= liveStaleCutoffMs && livePrimaryStartMs < earlyGraceEndCutoffMs) {
        var lpWinStart = (livePrimaryStartMs >= earlyGraceStartMs && livePrimaryStartMs < endedShiftStartMs)
          ? livePrimaryStartMs
          : endedShiftStartMs;
        var lpMins = Math.max(1, Math.round((endedShiftEndMs - Math.max(livePrimaryStartMs, lpWinStart)) / 60000));
        var lpContFromPrev = livePrimaryStartMs < earlyGraceStartMs;
        if (!opSummary[fAssignedKey]) {
          opSummary[fAssignedKey] = { id: '', name: fAssigned, discipline: 'Teknisyen', minutes: 0, closedCount: 0, closedMachines: {}, movements: {}, workedOtherShiftRecently: false, isShiftBoundaryOvertime: false };
        }
        opSummary[fAssignedKey].minutes += lpMins;
        if (lpContFromPrev) {
          opSummary[fAssignedKey].isShiftBoundaryOvertime = true;
        }
        pushOpFlowEvent_(fAssignedKey, {
          id: 'live-primary::' + ffIdx,
          source: 'live',
          kind: 'work-primary',
          machine: fMac,
          action: 'CANLI MÜDAHALEDE',
          minutes: lpMins,
          startMs: livePrimaryStartMs,
          endMs: endedShiftEndMs,
          isLive: true,
          boundaryCut: true,
          isContinuationFromPrevShift: lpContFromPrev
        });
      }
      var hjFields = fFields.helperJoinedAt && fFields.helperJoinedAt.mapValue && fFields.helperJoinedAt.mapValue.fields;
      for (var lh = 0; lh < fHelperNames.length; lh++) {
        var lhName = fHelperNames[lh];
        var lhKey = normTr(lhName);
        if (!lhKey || pausedOpsByKey[lhKey]) continue;
        var lhStartMs = 0;
        if (hjFields) {
          var hjKeys = Object.keys(hjFields);
          for (var hjk = 0; hjk < hjKeys.length; hjk++) {
            if (normTr(hjKeys[hjk]) === lhKey) {
              lhStartMs = readFsTsMs_(hjFields[hjKeys[hjk]]);
              break;
            }
          }
        }
        if (!lhStartMs) lhStartMs = livePrimaryStartMs;
        if (lhStartMs && lhStartMs >= liveStaleCutoffMs && lhStartMs < earlyGraceEndCutoffMs) {
          var lhWinStart = (lhStartMs >= earlyGraceStartMs && lhStartMs < endedShiftStartMs)
            ? lhStartMs
            : endedShiftStartMs;
          var lhMins = Math.max(1, Math.round((endedShiftEndMs - Math.max(lhStartMs, lhWinStart)) / 60000));
          var lhContFromPrev = lhStartMs < earlyGraceStartMs;
          if (!opSummary[lhKey]) {
            opSummary[lhKey] = { id: '', name: lhName, discipline: 'Teknisyen', minutes: 0, closedCount: 0, closedMachines: {}, movements: {}, workedOtherShiftRecently: false, isShiftBoundaryOvertime: false };
          }
          opSummary[lhKey].minutes += lhMins;
          if (lhContFromPrev) {
            opSummary[lhKey].isShiftBoundaryOvertime = true;
          }
          pushOpFlowEvent_(lhKey, {
            id: 'live-helper::' + ffIdx + '::' + lh,
            source: 'live',
            kind: 'work-helper',
            machine: fMac,
            action: 'CANLI YARDIMCI',
            minutes: lhMins,
            startMs: lhStartMs,
            endMs: endedShiftEndMs,
            isLive: true,
            boundaryCut: true,
            isContinuationFromPrevShift: lhContFromPrev
          });
        }
      }
    }
  }

  for (var li = 0; li < logDocs.length; li++) {
    var lf = logDocs[li].fields || {};
    var lRoleNorm = normTr(readFsStr(lf, ['role']));
    var logMs = readFsTsMs_(lf.createdAt);
    if (!logMs) continue;
    var lOp = readFsStr(lf, ['operator']);
    var lKey = normTr(lOp);
    if (!lKey) continue;
    var rawMins = Math.max(0, Math.round(readFsNum_(lf.minutes)));
    var act = readFsStr(lf, ['action']);
    var mac = readFsStr(lf, ['machine']);
    var macNorm = normTr(mac);

    // Role 'Mola': excluded from work minutes, but included in chronological VARDİYA AKIŞ LOGU
    if (lRoleNorm === 'MOLA') {
      if (rawMins > 0 && logMs >= flowLookbackMs && logMs <= flowLookaheadMs) {
        var mIsMeal = normTr(act).indexOf('YEMEK') !== -1;
        if (!hasMatchingBreakSig_(lKey, macNorm, mIsMeal, logMs)) {
          pushOpenBreakSig_(lKey, { machineNorm: macNorm, isMeal: mIsMeal, refMs: logMs });
          pushOpFlowEvent_(lKey, {
            id: 'perf-break::' + li,
            source: 'perf-break',
            kind: mIsMeal ? 'break-meal' : 'break-tea',
            machine: mac,
            action: mIsMeal ? 'YEMEK MOLASI' : 'ÇAY MOLASI',
            minutes: rawMins,
            startMs: logMs - rawMins * 60000,
            endMs: logMs,
            isLive: false
          });
        }
      }
      continue;
    }

    if (!opSummary[lKey]) {
      opSummary[lKey] = { id: '', name: lOp, discipline: 'Teknisyen', minutes: 0, closedCount: 0, closedMachines: {}, movements: {}, workedOtherShiftRecently: false, isShiftBoundaryOvertime: false };
    }

    var segStartMs = logMs - rawMins * 60000;
    var lOpId = opSummary[lKey].id || '';
    var lPlannedEnded = isOpPlannedForSched_(lOpId, endedSched, endedShiftId);
    var lPlannedNext = isOpPlannedForSched_(lOpId, nextSched, nextShiftId);
    var lPlannedPrev = isOpPlannedForSched_(lOpId, prevSched, prevShiftId);

    // Auto multi-shift overtime detection (ignore 15-min early starts right before this shift began)
    if (logMs >= multiShiftLookbackStartMs && logMs < endedShiftStartMs && rawMins > 0) {
      if (segStartMs < earlyGraceStartMs && getTrShiftIdFromMs_(logMs) !== endedShiftId) {
        opSummary[lKey].workedOtherShiftRecently = true;
      }
    }

    var lEarlyForNext =
      segStartMs >= earlyGraceEndCutoffMs &&
      segStartMs < endedShiftEndMs &&
      (logMs >= endedShiftEndMs || (lPlannedNext && !lPlannedEnded));

    var lEarlyForEnded =
      segStartMs >= earlyGraceStartMs &&
      segStartMs < endedShiftStartMs &&
      (logMs >= endedShiftStartMs || (lPlannedEnded && !lPlannedPrev));

    var lIsHelper = lRoleNorm === 'YARDIMCI';
    var lHasHelperNote = lIsHelper && Boolean(extractHelperActionNoteTr_(act, ''));
    if (!lEarlyForNext && (rawMins > 0 || lHasHelperNote) && logMs >= flowLookbackMs && segStartMs <= flowLookaheadMs) {
      if (!hasMatchingWorkSig_(lKey, macNorm, lIsHelper, logMs)) {
        pushOpFlowEvent_(lKey, {
          id: 'perf-work::' + li,
          source: 'perf-work',
          kind: lIsHelper ? 'work-helper' : 'work-primary',
          machine: mac,
          action: act,
          minutes: rawMins,
          startMs: segStartMs,
          endMs: logMs,
          isLive: false
        });
      }
    }

    if (lEarlyForNext) continue;

    var effLogWinStart = lEarlyForEnded ? Math.max(segStartMs, earlyGraceStartMs) : endedShiftStartMs;
    var mins = rawMins > 0 ? overlapShiftMins_(segStartMs, logMs, effLogWinStart, endedShiftEndMs) : 0;
    var endedInWindow = (logMs >= endedShiftStartMs && logMs < endedShiftEndMs) || (lEarlyForEnded && logMs < endedShiftStartMs);
    if (!endedInWindow && mins <= 0) continue;
    opSummary[lKey].minutes += mins;
    if (mins > 0 && segStartMs < earlyGraceStartMs && logMs > endedShiftStartMs) {
      opSummary[lKey].isShiftBoundaryOvertime = true;
    }
    if (endedInWindow) {
      if (isClosureActionTr_(act)) {
        opSummary[lKey].closedCount += 1;
        if (mac) opSummary[lKey].closedMachines[mac] = true;
      } else {
        var mLab = classifyMovementTr_(act);
        opSummary[lKey].movements[mLab] = (opSummary[lKey].movements[mLab] || 0) + 1;
      }
    }
  }

  for (var fi2 = 0; fi2 < faultDocs.length; fi2++) {
    var ff2 = faultDocs[fi2].fields || {};
    var intVals = ff2.interventions && ff2.interventions.arrayValue && ff2.interventions.arrayValue.values;
    if (!Array.isArray(intVals)) continue;
    for (var ii = 0; ii < intVals.length; ii++) {
      var im = intVals[ii] && intVals[ii].mapValue && intVals[ii].mapValue.fields;
      if (!im || !(im.pendingPerformanceLog && im.pendingPerformanceLog.booleanValue === true)) continue;
      var endMs = readFsTsMs_(im.endedAt) || readFsTsMs_(im.startedAt);
      if (!endMs) continue;
      var iOpName = readFsStr(im, ['operator']);
      var iKey = normTr(iOpName);
      if (!iKey) continue;
      if (!opSummary[iKey]) {
        opSummary[iKey] = { id: '', name: iOpName, discipline: 'Teknisyen', minutes: 0, closedCount: 0, closedMachines: {}, movements: {}, workedOtherShiftRecently: false, isShiftBoundaryOvertime: false };
      }
      var iRawMins = Math.max(0, Math.round(readFsNum_(im.minutes)));
      var iStartMs = readFsTsMs_(im.startedAt) || (endMs - iRawMins * 60000);
      var iOpId = opSummary[iKey].id || '';
      var iPlannedEnded = isOpPlannedForSched_(iOpId, endedSched, endedShiftId);
      var iPlannedNext = isOpPlannedForSched_(iOpId, nextSched, nextShiftId);
      var iPlannedPrev = isOpPlannedForSched_(iOpId, prevSched, prevShiftId);

      if (endMs >= multiShiftLookbackStartMs && endMs < endedShiftStartMs && iRawMins > 0) {
        if (iStartMs < earlyGraceStartMs && getTrShiftIdFromMs_(endMs) !== endedShiftId) {
          opSummary[iKey].workedOtherShiftRecently = true;
        }
      }

      var iEarlyForNext =
        iStartMs >= earlyGraceEndCutoffMs &&
        iStartMs < endedShiftEndMs &&
        (endMs >= endedShiftEndMs || (iPlannedNext && !iPlannedEnded));
      if (iEarlyForNext) continue;

      var iEarlyForEnded =
        iStartMs >= earlyGraceStartMs &&
        iStartMs < endedShiftStartMs &&
        (endMs >= endedShiftStartMs || (iPlannedEnded && !iPlannedPrev));

      var effPendWinStart = iEarlyForEnded ? Math.max(iStartMs, earlyGraceStartMs) : endedShiftStartMs;
      var iMins = iRawMins > 0 ? overlapShiftMins_(iStartMs, endMs, effPendWinStart, endedShiftEndMs) : 0;
      var iEndedInWindow = (endMs >= endedShiftStartMs && endMs < endedShiftEndMs) || (iEarlyForEnded && endMs < endedShiftStartMs);
      if (!iEndedInWindow && iMins <= 0) continue;
      opSummary[iKey].minutes += iMins;
      if (iMins > 0 && iStartMs < earlyGraceStartMs && endMs > endedShiftStartMs) {
        opSummary[iKey].isShiftBoundaryOvertime = true;
      }
      if (iEndedInWindow) {
        var iLab = classifyMovementTr_(readFsStr(im, ['action']));
        opSummary[iKey].movements[iLab] = (opSummary[iKey].movements[iLab] || 0) + 1;
      }
    }
  }

  var sheetRows = [];
  var summaryKeys = Object.keys(opSummary);
  for (var sk = 0; sk < summaryKeys.length; sk++) {
    var opKey = summaryKeys[sk];
    var s = opSummary[opKey];
    var movKeys = Object.keys(s.movements);
    var forgottenMachine = unhandedMachineByOpKey[opKey] || '';
    if (s.minutes <= 0 && s.closedCount <= 0 && movKeys.length === 0 && !forgottenMachine) continue;

    var closedMachinesStr = Object.keys(s.closedMachines).join(', ') || '-';
    var movArr = movKeys.map(function(m) {
      return s.movements[m] > 1 ? (m + ' (' + s.movements[m] + ')') : m;
    });
    if (forgottenMachine) {
      movArr.push('Açık Unutuldu: ' + forgottenMachine);
    }
    var movStr = movArr.join(', ') || '-';

    var isForcedNormal = Boolean(s.id && manualNormalOpIds[s.id]);
    var isScheduledOvertime = Boolean(s.id && plannedOvertimeOpIds[s.id]);
    var isOffPlannedShift = false;
    if (hasWeekSchedule && s.id && !isScheduledOvertime) {
      if (isEndedWeekend) {
        isOffPlannedShift = true;
      } else if (
        plannedAssignByOpId[s.id] &&
        plannedAssignByOpId[s.id] !== endedShiftId &&
        !(plannedAssignByOpId[s.id] === 'g0818' && endedShiftId === 'v2')
      ) {
        isOffPlannedShift = true;
      }
    }
    var isOvertime = !isForcedNormal && (
      Boolean(overtimeByName[opKey]) ||
      Boolean(s.id && manualOvertimeOpIds[s.id]) ||
      Boolean(s.isShiftBoundaryOvertime) ||
      isScheduledOvertime ||
      isOffPlannedShift ||
      Boolean(s.workedOtherShiftRecently)
    );

    var rowType = 'Vardiya Sonu (Otomatik)';
    if (isOvertime) {
      rowType = 'Mesai';
    } else if (forgottenMachine) {
      rowType = 'Kontrol Gerekli (Açık Unutuldu)';
    }

    var flowLogText = buildOperatorShiftFlowLogTr_(
      opFlowEvents[opKey] || [],
      endedShiftStartMs,
      endedShiftEndMs,
      tz,
      EARLY_SHIFT_GRACE_MS
    );

    sheetRows.push([
      endedDateTr,
      endedShiftLabel,
      s.name,
      s.discipline,
      Number(s.minutes) || 0,
      s.closedCount > 0 ? ('Kapatılan İş (' + s.closedCount + ')') : '-',
      closedMachinesStr,
      movStr,
      rowType,
      nowTrFull,
      flowLogText
    ]);
  }

  if (sheetRows.length > 0) {
    var targetSheet = getTargetSheet(sheetName, SHIFT_WORKLOAD_HEADERS_ARR);
    upsertRowsToSheet_(targetSheet, sheetRows, [0, 1, 2]);
  }

  var patchRes = firestorePatchDoc_(projectId, accessToken, 'ayarlar/shiftWorkloadConfig', {
    lastResetAt: { stringValue: nowIso },
    lastClosedShiftKey: { stringValue: endedShiftKey },
    updatedAt: { timestampValue: nowIso }
  });
  if (patchRes && patchRes.getResponseCode() >= 400) {
    throw new Error('shiftWorkloadConfig guncellenemedi: HTTP ' + patchRes.getResponseCode());
  }
  } catch (autoExportErr) {
    // Allow automatic retry within the 5-minute shift-end window if Sheets/Firestore failed transiently
    var releaseLock = LockService.getScriptLock();
    try {
      releaseLock.waitLock(10000);
      if (props.getProperty('AUTO_SHIFT_EXPORT_KEY') === endedShiftKey) {
        props.deleteProperty('AUTO_SHIFT_EXPORT_KEY');
      }
    } catch (e) {} finally {
      try { releaseLock.releaseLock(); } catch (e) {}
    }
    throw autoExportErr;
  }
}

function kurulumBildirimTetikleyici() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'checkNewFaultsAndPush') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  // Google Apps Script everyMinutes() yalnızca 1, 5, 10, 15, 30 değerlerini kabul eder;
  // 1 dk saat tetikleyicisi kurulup checkNewFaultsAndPush başında 5 dk (TRIGGER_INTERVAL_MINUTES) kotası uygulanır.
  ScriptApp.newTrigger('checkNewFaultsAndPush')
    .timeBased()
    .everyMinutes(1)
    .create();
  PropertiesService.getScriptProperties().deleteProperty('LAST_POLL_MS');
  checkNewFaultsAndPush();
  Logger.log(TRIGGER_INTERVAL_MINUTES + ' dakikalik kota-dostu (max 5 kayit) kapali-ekran ariza + otomatik vardiya sonu tetikleyicisi kuruldu.');
}

function getBridgeSecret_() {
  return String(PropertiesService.getScriptProperties().getProperty('BRIDGE_SECRET') || '').trim();
}

function verifyBridgeSecret_(provided) {
  var expected = getBridgeSecret_();
  if (!expected) {
    return { configured: false, ok: true };
  }
  var candidate = String(provided || '').trim();
  if (!candidate || candidate.length !== expected.length) {
    return { configured: true, ok: false };
  }
  var diff = 0;
  for (var i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ candidate.charCodeAt(i);
  }
  return { configured: true, ok: diff === 0 };
}

function doGet(e) {
  try {
    var sheet = getTargetSheet((e && e.parameter && e.parameter.sheet) || ARCHIVE_SHEET);
    var pushConfigured = Boolean(getServiceAccountConfig());
    var tokensCount = readAllTokenRecords().length;
    var bridgeSecretConfigured = Boolean(getBridgeSecret_());
    var mailAuthorized = false;
    var mailQuota = null;
    var mailError = null;
    try {
      mailQuota = MailApp.getRemainingDailyQuota();
      mailAuthorized = true;
    } catch (mErr) {
      mailAuthorized = false;
      mailError = String(mErr);
    }
    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        sheet: sheet.getName(),
        nextRow: findNextEmptyRow(sheet),
        pushConfigured: pushConfigured,
        tokensCount: tokensCount,
        mailSupported: true,
        mailAuthorized: mailAuthorized,
        mailQuota: mailQuota,
        mailError: mailError,
        bridgeSecretConfigured: bridgeSecretConfigured,
        securityWarning: bridgeSecretConfigured
          ? null
          : 'BRIDGE_SECRET ayarlı değil — Apps Script Proje Ayarları → Komut Dosyası Özellikleri bölümüne BRIDGE_SECRET eklemeniz önerilir.',
        quota: getAppsScriptQuotaSummary_()
      })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) ? e.postData.contents : '{}';
    var data = JSON.parse(raw);
    var providedSecret = String(
      data.bridgeSecret ||
      data.secret ||
      (e && e.parameter && e.parameter.secret) ||
      ''
    ).trim();
    var secretCheck = verifyBridgeSecret_(providedSecret);
    if (!secretCheck.ok) {
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: false,
          unauthorized: true,
          error: 'Yetkisiz istek: Geçersiz veya eksik BRIDGE_SECRET anahtarı.'
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }
    var action = String(data.action || '').trim();

    if (action === 'register_push_token') {
      return ContentService.createTextOutput(
        JSON.stringify(upsertPushToken(data))
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'list_push_tokens') {
      var listedTokens = readAllTokenRecords().map(function(r) {
        return {
          operatorId: r.operatorId,
          operatorName: r.operatorName,
          discipline: r.discipline,
          role: r.role,
          token: r.token,
          platform: String(r.platform || ''),
          updatedAt: r.updatedAt || ''
        };
      });
      return ContentService.createTextOutput(
        JSON.stringify({ ok: true, tokens: listedTokens, tokensCount: listedTokens.length })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'send_targeted_push') {
      var allRecs = readAllTokenRecords();
      var mode = String(data.mode || 'operator').trim();
      var titleStr = String(data.title || 'Admin Bildirimi').trim().slice(0, 80) || 'Admin Bildirimi';
      var bodyStr = String(data.body || '').trim().slice(0, 240);
      if (!bodyStr) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: false, error: 'Bildirim mesajı boş olamaz.' })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var targetTab = String(data.tab || 'active').trim();
      var matched = [];
      if (mode === 'device') {
        var exactTok = String(data.targetToken || '').trim();
        matched = exactTok
          ? allRecs.filter(function(r) { return r.token === exactTok; })
          : [];
      } else if (mode === 'operator') {
        var targetOpId = String(data.targetOperatorId || '').trim();
        var targetOpNorm = normTr(data.targetOperatorName || '');
        matched = allRecs.filter(function(r) {
          if (targetOpId && r.operatorId && r.operatorId === targetOpId) return true;
          return Boolean(targetOpNorm && normTr(r.operatorName) === targetOpNorm);
        });
      } else if (mode === 'discipline') {
        var discNorm = normTr(data.targetDiscipline || '');
        matched = allRecs.filter(function(r) {
          var rd = normTr(r.discipline || '');
          if (discNorm.indexOf('ELEKTRIK') !== -1) return rd.indexOf('ELEKTRIK') !== -1;
          if (discNorm.indexOf('MEKANIK') !== -1) return rd.indexOf('MEKANIK') !== -1;
          return rd === discNorm;
        });
      } else if (mode === 'all') {
        matched = allRecs;
      }
      if (!matched.length) {
        return ContentService.createTextOutput(
          JSON.stringify({
            ok: false,
            matchedCount: 0,
            sent: 0,
            failed: 0,
            error: 'Seçilen hedefe ait kayıtlı cihaz bulunamadı.'
          })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var resTargeted = sendFcmPushToRecords(
        matched,
        titleStr,
        bodyStr,
        {
          faultId: '',
          tag: 'admin-msg-' + Date.now(),
          type: 'admin_targeted',
          tab: targetTab
        }
      );
      resTargeted.matchedCount = matched.length;
      return ContentService.createTextOutput(JSON.stringify(resTargeted)).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'notify_new_fault') {
      if (!claimFaultNotificationOnce(String(data.faultId || ''))) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: true, skipped: true, sent: 0 })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var allTokens = readAllTokenRecords();
      var faultMachine = String(data.machine || '').trim();
      var faultJobType = String(data.jobType || '').trim();
      var faultPushMeta = getJobTypePushMeta_(faultJobType);
      var fallbackTitle = faultMachine
        ? (faultPushMeta.dot + ' ' + faultMachine.toLocaleUpperCase('tr-TR'))
        : 'Arıza Bildirimi';
      var fallbackBody = faultJobType
        ? faultJobType.toLocaleUpperCase('tr-TR')
        : 'Yeni arıza geldi.';
      var targets = allTokens.filter(function(r) {
        return matchesDiscipline(r.discipline, r.role, faultJobType);
      });
      var resNew = sendFcmPushToRecords(
        targets,
        String(data.title || fallbackTitle),
        String(data.body || fallbackBody),
        {
          faultId: data.faultId || '',
          tag: 'ariza-' + (data.faultId || 'yeni'),
          machine: faultMachine,
          jobType: faultJobType,
          color: String(data.color || faultPushMeta.colorHex)
        }
      );
      return ContentService.createTextOutput(JSON.stringify(resNew)).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'notify_assignment') {
      // Görev atama push bildirimi kapalı.
      return ContentService.createTextOutput(
        JSON.stringify({ ok: true, skipped: true, disabled: true, sent: 0 })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'notify_team_chat') {
      // İçerik göstermeden genel "Sistem mesajı geldi." uyarısı gönderir (0 Firestore okuması).
      // Yalnızca gönderen tek cihaz (senderToken) hariç tutulur; aynı hesabın diğer cihazlarına da gider.
      var msgId = String(data.messageId || '').trim();
      if (msgId && !claimChatNotificationOnce(msgId)) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: true, skipped: true, sent: 0 })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var senderToken = String(data.senderToken || '').trim();
      var chatTargets = readAllTokenRecords().filter(function(r) {
        return !senderToken || r.token !== senderToken;
      });
      var resChat = sendFcmPushToRecords(
        chatTargets,
        String(data.title || 'Sistem Mesajı'),
        String(data.body || 'Sistem mesajı geldi.'),
        { faultId: '', tag: 'ekip-sohbeti-' + (msgId || Date.now()), type: 'team_chat', tab: 'chat' }
      );
      return ContentService.createTextOutput(JSON.stringify(resChat)).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'test_push') {
      var testTokens = readAllTokenRecords();
      if (data.targetOperatorName) {
        var normTarget = normTr(data.targetOperatorName);
        var mine = testTokens.filter(function(r) { return normTr(r.operatorName) === normTarget; });
        if (mine.length) {
          testTokens = mine;
        } else if (data.strictTarget) {
          testTokens = [];
        }
      }
      var resTest = sendFcmPushToRecords(
        testTokens,
        data.title || 'Arıza Bildirimi • Test',
        data.body || 'Arıza Bildirimi sistemi aktif!',
        { faultId: 'test', tag: 'bakim-test' }
      );
      return ContentService.createTextOutput(JSON.stringify(resTest)).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'notify_shift_warning') {
      var warnTokens = readAllTokenRecords();
      var resWarn = sendFcmPushToRecords(
        warnTokens,
        String(data.title || 'Vardiya Sonu Uyarısı'),
        String(data.body || 'Vardiya sonu raporu çıkartılacak — 2 dk içinde vardiyanızı devredin.'),
        { faultId: '', tag: 'vardiya-sonu-uyari-' + Date.now(), type: 'shift_warning', tab: 'active' }
      );
      return ContentService.createTextOutput(JSON.stringify(resWarn)).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'send_shift_schedule_email') {
      var rawTo = String(data.to || '').trim();
      var emailParts = rawTo.split(/[,;\\s]+/).map(function(s) { return s.trim(); }).filter(Boolean);
      var validEmails = [];
      for (var ei = 0; ei < emailParts.length && validEmails.length < 10; ei++) {
        if (/^[^\\s@]+@[^\\s@]+\\.[^\\s@]{2,}$/.test(emailParts[ei])) {
          validEmails.push(emailParts[ei]);
        }
      }
      if (validEmails.length === 0) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: false, error: 'Geçerli bir alıcı e-posta adresi girilmedi.' })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var quotaBefore = 0;
      try {
        quotaBefore = MailApp.getRemainingDailyQuota();
      } catch (qErr) {
        return ContentService.createTextOutput(
          JSON.stringify({
            ok: false,
            error: 'Apps Script e-posta (MailApp) izni eksik: ' + String(qErr) + ' — Editörde yetkilendirVeKontrolEt çalıştırıp Yeni Sürüm dağıtın.'
          })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      if (quotaBefore <= 0) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: false, error: 'Günlük Google Apps Script e-posta kotası (100/gün) doldu.' })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var subject = String(data.subject || 'Bakım Vardiya ve Mesai Planı').trim().slice(0, 200);
      var plainBody = String(data.body || '').slice(0, 40000);
      var htmlBody = String(data.htmlBody || '').slice(0, 120000);
      var mailOptions = {
        to: validEmails.join(','),
        subject: subject,
        body: plainBody || 'Vardiya ve mesai planı ektedir.',
        name: 'Bakım Takip'
      };
      if (htmlBody) {
        mailOptions.htmlBody = htmlBody;
      }
      try {
        MailApp.sendEmail(mailOptions);
      } catch (mailErr) {
        return ContentService.createTextOutput(
          JSON.stringify({
            ok: false,
            error: 'Google MailApp gönderim hatası: ' + String(mailErr)
          })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          sentTo: validEmails,
          remainingDailyQuota: MailApp.getRemainingDailyQuota()
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'append_operator_log') {
      var opLogSheet = getTargetSheet(
        data.sheet || OPERATOR_LOGS_SHEET,
        Array.isArray(data.headers) && data.headers.length > 0 ? data.headers : OPERATOR_LOGS_HEADERS_ARR
      );
      var opLogItems = Array.isArray(data.logs)
        ? data.logs
        : (Array.isArray(data.rows) ? data.rows : (data.log ? [data.log] : []));
      var opLogRes = appendOperatorLogsDedup_(opLogSheet, opLogItems);
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          sheet: opLogSheet.getName(),
          written: opLogRes.written,
          skipped: opLogRes.skipped,
          nextRow: opLogRes.nextRow
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (action && action !== 'append_rows' && action !== 'upsert_rows') {
      return ContentService.createTextOutput(
        JSON.stringify({ ok: false, error: 'Bilinmeyen action: ' + action })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var sheet = getTargetSheet(data.sheet || ARCHIVE_SHEET, data.headers);
    var rows = Array.isArray(data.rows) ? data.rows : (Array.isArray(data.row) ? [data.row] : []);
    var upsertKeyCols = Array.isArray(data.upsertKeyCols) ? data.upsertKeyCols : [];

    if (upsertKeyCols.length > 0 && rows.length > 0) {
      var upsertRes = upsertRowsToSheet_(sheet, rows, upsertKeyCols);
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          sheet: sheet.getName(),
          written: upsertRes.written,
          updated: upsertRes.updated,
          inserted: upsertRes.inserted,
          nextRow: upsertRes.nextRow
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var isArchiveTarget =
      normTr(sheet.getName()) === normTr(ARCHIVE_SHEET) ||
      (Array.isArray(data.faultIds) && data.faultIds.length > 0);
    if (isArchiveTarget) {
      var archiveRes = appendArizaGirisRowsDedup_(sheet, rows, data.faultIds);
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          sheet: sheet.getName(),
          written: archiveRes.written,
          skipped: archiveRes.skipped,
          nextRow: archiveRes.nextRow
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var appendLock = LockService.getScriptLock();
    appendLock.waitLock(10000);
    var nextRow;
    var writtenCount = 0;
    try {
      nextRow = findNextEmptyRow(sheet);
      rows.forEach(function(r) {
        if (Array.isArray(r) && r.length > 0) {
          var curCols = sheet.getMaxColumns();
          if (curCols < r.length) {
            sheet.insertColumnsAfter(curCols, r.length - curCols);
          }
          sheet.getRange(nextRow, 1, 1, r.length).setValues([r]);
          nextRow++;
          writtenCount++;
        }
      });
    } finally {
      appendLock.releaseLock();
    }
    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, sheet: sheet.getName(), written: writtenCount, nextRow: nextRow })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}`;

const ISTANBUL_TIMEZONE = 'Europe/Istanbul';
const istanbulPartsFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: ISTANBUL_TIMEZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});

function getIstanbulDateParts(date: Date): {
  day: string;
  month: string;
  year: string;
  hour: string;
  minute: string;
  second: string;
} {
  const parts = istanbulPartsFormatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value ?? '00';
  const rawHour = pick('hour');
  const hour = rawHour === '24' ? '00' : rawHour.padStart(2, '0');
  return {
    day: pick('day').padStart(2, '0'),
    month: pick('month').padStart(2, '0'),
    year: pick('year'),
    hour,
    minute: pick('minute').padStart(2, '0'),
    second: pick('second').padStart(2, '0'),
  };
}

export function formatTrDateTime(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) {
    return '-';
  }
  const p = getIstanbulDateParts(date);
  return `${p.day}.${p.month}.${p.year} ${p.hour}:${p.minute}:${p.second}`;
}

export function formatTrDate(date: Date): string {
  if (!date || Number.isNaN(date.getTime())) {
    return '-';
  }
  const p = getIstanbulDateParts(date);
  return `${p.day}.${p.month}.${p.year}`;
}

export function formatTrTime(date: Date): string {
  if (!date || Number.isNaN(date.getTime())) {
    return '-';
  }
  const p = getIstanbulDateParts(date);
  return `${p.hour}:${p.minute}`;
}

export function formatTrTimeWithSeconds(date: Date): string {
  if (!date || Number.isNaN(date.getTime())) {
    return '-';
  }
  const p = getIstanbulDateParts(date);
  return `${p.hour}:${p.minute}:${p.second}`;
}

export function formatTrDateAndTime(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) {
    return '-';
  }
  return `${formatTrDate(date)} ${formatTrTime(date)}`;
}

export function formatTrDuration(totalMinutes: number): string {
  const mins = Math.max(0, Math.round(totalMinutes));
  if (mins < 60) {
    return `${mins} dk`;
  }
  const hours = Math.floor(mins / 60);
  const rem = mins % 60;
  return rem === 0 ? `${hours} saat` : `${hours} saat ${rem} dk`;
}

const ENTRY_ONLY_LOG_ACTIONS = new Set([
  'ARIZAYA GERİ DÖNDÜ',
  'ANA BAKIMCI OLARAK DEVRALDI',
]);

function getInterventionDurationMs(entry: InterventionEntry): number {
  if (entry.startedAt && entry.endedAt) {
    const startMs = Date.parse(entry.startedAt);
    const endMs = Date.parse(entry.endedAt);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
      return endMs - startMs;
    }
  }
  return Math.max(0, entry.minutes) * 60000;
}

export function buildBakimLoguText(interventions: InterventionEntry[]): string {
  const byOperator = new Map<
    string,
    {
      name: string;
      totalMs: number;
      closedFault: boolean;
      wasPrimary: boolean;
      lastPrimaryAction: string;
    }
  >();

  for (const entry of interventions) {
    const upperName = entry.operator
      .trim()
      .toLocaleUpperCase('tr-TR')
      .replace(/\s+/g, ' ');
    if (!upperName) continue;

    const upperAction = entry.action.trim().toLocaleUpperCase('tr-TR');
    const durationMs = getInterventionDurationMs(entry);

    // Skip pure entry/join markers that do not represent completed work duration
    if (ENTRY_ONLY_LOG_ACTIONS.has(upperAction)) continue;
    if (upperAction === 'YARDIMCI OLDU' && durationMs === 0 && !entry.endedAt) continue;

    const existing = byOperator.get(upperName) ?? {
      name: upperName,
      totalMs: 0,
      closedFault: false,
      wasPrimary: false,
      lastPrimaryAction: 'MÜDAHALE ETTİ',
    };

    existing.totalMs += durationMs;

    if (upperAction === 'ARIZAYI KAPATTI') {
      existing.closedFault = true;
      existing.wasPrimary = true;
    } else if (entry.role === 'Ana Operatör') {
      existing.wasPrimary = true;
      if (upperAction) {
        existing.lastPrimaryAction = upperAction;
      }
    }

    byOperator.set(upperName, existing);
  }

  return Array.from(byOperator.values())
    .map((item) => ({
      ...item,
      totalMinutes: Math.max(0, Math.round(item.totalMs / 60000)),
    }))
    .filter((item) => item.closedFault || item.totalMinutes > 0)
    .sort((a, b) => {
      if (a.closedFault !== b.closedFault) return a.closedFault ? -1 : 1;
      if (a.wasPrimary !== b.wasPrimary) return a.wasPrimary ? -1 : 1;
      return b.totalMinutes - a.totalMinutes;
    })
    .map((item) => {
      const actionLabel = item.closedFault
        ? 'ARIZAYI KAPATTI'
        : item.wasPrimary
          ? item.lastPrimaryAction
          : 'YARDIMCI OLDU';
      return `${item.name} - ${actionLabel} (${item.totalMinutes} dk)`;
    })
    .join('\n');
}

export interface SheetClosePayload {
  faultReason: string;
  downtimeReason: string;
  workDone: string;
  replacedParts: string;
  closedAt: Date;
  finalInterventions: InterventionEntry[];
  totalMinutes: number;
}

export function buildArizaGirisRow(fault: FaultRecord, payload: SheetClosePayload): string[] {
  const startBase = fault.startedAt ?? fault.createdAt ?? payload.closedAt;
  const saatRange = `${formatTrTime(startBase)} - ${formatTrTime(payload.closedAt)}`;
  const bakimLogu = buildBakimLoguText(payload.finalInterventions);

  // Exact 16-column mapping A -> P matching ariza-takip-sistemi / ariza-giris
  const createdAtCell =
    fault.createdAt && !Number.isNaN(fault.createdAt.getTime())
      ? formatTrDateTime(fault.createdAt)
      : '-';
  return [
    createdAtCell, // A: TARİH
    fault.userName || '-', // B: İŞ İSTEK AÇAN
    fault.costCenter || '-', // C: maliyet merkezi
    fault.machine || '-', // D: İŞ İSTEK MAKİNE
    fault.shift || '-', // E: VARDİYA
    fault.jobType || '-', // F: İŞ TÜRÜ
    fault.description || '-', // G: YAPILMASI İSTENEN İŞİN AÇIKLAMASI
    fault.photoUrl && fault.photoUrl.trim() ? fault.photoUrl.trim() : 'Yok', // H: FOTO
    bakimLogu || '-', // I: BAKIM LOGU
    formatTrDate(payload.closedAt), // J: BİT TARİH
    saatRange, // K: SAAT
    formatTrDuration(payload.totalMinutes), // L: SÜRE
    payload.downtimeReason, // M: DURUŞ NEDENİ
    payload.faultReason, // N: YAPILAN BAKIM (ARIZA NEDENİ)
    payload.workDone.trim(), // O: ACIKLAMA
    payload.replacedParts.trim() || '-', // P: DEĞİŞEN PARÇA
  ];
}

export const BRIDGE_SECRET_STORAGE_KEY = 'bakim_bridge_secret_v1';

export function getClientBridgeSecret(): string {
  try {
    const stored =
      typeof window !== 'undefined'
        ? window.localStorage.getItem(BRIDGE_SECRET_STORAGE_KEY)
        : null;
    if (stored && stored.trim()) return stored.trim();
  } catch {
    // localStorage may be unavailable
  }
  const envVal = (import.meta as unknown as { env?: Record<string, string | undefined> }).env
    ?.VITE_BRIDGE_SECRET;
  return typeof envVal === 'string' ? envVal.trim() : '';
}

export function setClientBridgeSecret(secret: string): void {
  try {
    if (typeof window === 'undefined') return;
    const cleaned = secret.trim();
    if (!cleaned) {
      window.localStorage.removeItem(BRIDGE_SECRET_STORAGE_KEY);
    } else {
      window.localStorage.setItem(BRIDGE_SECRET_STORAGE_KEY, cleaned);
    }
  } catch {
    // Ignore storage write errors
  }
}

export interface SheetsWebhookResult {
  ok: boolean;
  error?: string;
  unauthorized?: boolean;
  sheet?: string;
  nextRow?: number;
  written?: number;
  skipped?: number;
  bridgeSecretConfigured?: boolean;
  securityWarning?: string | null;
}

function validateAppsScriptUrl(webhookUrl: string): { cleaned: string; error?: string } {
  const cleaned = webhookUrl.trim();
  if (!cleaned) {
    return { cleaned: '', error: 'Web Uygulaması adresi boş.' };
  }
  if (!cleaned.startsWith('https://script.google.com/macros/s/')) {
    return {
      cleaned,
      error: 'Geçersiz adres. Adres "https://script.google.com/macros/s/..." ile başlamalıdır.',
    };
  }
  if (!cleaned.endsWith('/exec')) {
    return {
      cleaned,
      error:
        'Adres "/exec" ile bitmelidir. Apps Script’te "Dağıt → Yeni dağıtım → Web uygulaması" adresini kopyalayın.',
    };
  }
  return { cleaned };
}

export async function testSheetsWebhook(webhookUrl: string): Promise<SheetsWebhookResult> {
  const { cleaned, error } = validateAppsScriptUrl(webhookUrl);
  if (error) return { ok: false, error };

  try {
    const res = await fetch(
      `${cleaned}?sheet=${encodeURIComponent(ARCHIVE_SHEET_NAME)}&_t=${Date.now()}`,
      {
        method: 'GET',
        redirect: 'follow',
      },
    );
    if (!res.ok) {
      return { ok: false, error: `Google Apps Script HTTP ${res.status} hatası döndürdü.` };
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text) as {
        ok?: boolean;
        error?: string;
        sheet?: string;
        nextRow?: number;
        bridgeSecretConfigured?: boolean;
        securityWarning?: string | null;
      };
      if (json.ok === false) {
        return { ok: false, error: json.error || 'Apps Script hata döndürdü.' };
      }
      return {
        ok: true,
        sheet: json.sheet,
        nextRow: json.nextRow,
        bridgeSecretConfigured: Boolean(json.bridgeSecretConfigured),
        securityWarning:
          typeof json.securityWarning === 'string' && json.securityWarning.trim()
            ? json.securityWarning.trim()
            : null,
      };
    } catch {
      return {
        ok: false,
        error:
          'Google giriş sayfası döndü. Apps Script dağıtımında "Erişim sahibi: Herkes" seçili olduğundan emin olun.',
      };
    }
  } catch {
    return {
      ok: false,
      error:
        'Bağlantı engellendi. Apps Script’te "Dağıt → Yeni dağıtım → Web uygulaması → Erişim sahibi: Herkes" seçip yeni /exec adresini yapıştırın.',
    };
  }
}

export async function sendRowsToSheetsWebhook(
  webhookUrl: string,
  rows: string[][],
  faultIds?: string[],
): Promise<SheetsWebhookResult> {
  const { cleaned, error } = validateAppsScriptUrl(webhookUrl);
  if (error) return { ok: false, error };

  const secret = getClientBridgeSecret();
  const payload: Record<string, unknown> = {
    sheet: ARCHIVE_SHEET_NAME,
    headers: Array.from(ARIZA_GIRIS_HEADERS),
    rows,
  };
  if (Array.isArray(faultIds) && faultIds.length > 0) {
    payload.faultIds = faultIds;
  }
  if (secret) payload.bridgeSecret = secret;
  const body = JSON.stringify(payload);

  try {
    // text/plain avoids CORS preflight (OPTIONS) on Google Apps Script Web Apps
    const res = await fetch(cleaned, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
    });
    if (!res.ok) {
      return { ok: false, error: `Apps Script HTTP ${res.status} hatası döndürdü.` };
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text) as {
        ok?: boolean;
        error?: string;
        unauthorized?: boolean;
        written?: number;
        skipped?: number;
        nextRow?: number;
      };
      if (json.ok === false) {
        return {
          ok: false,
          unauthorized: Boolean(json.unauthorized),
          error: json.error || 'Apps Script yazma hatası döndürdü.',
        };
      }
      return {
        ok: true,
        written: json.written ?? rows.length,
        skipped: json.skipped,
        nextRow: json.nextRow,
      };
    } catch {
      return {
        ok: false,
        error:
          'Apps Script JSON yanıtı vermedi. Dağıtım ayarında "Erişim sahibi: Herkes" seçilip yeni sürüm olarak dağıtıldığından emin olun.',
      };
    }
  } catch {
    return {
      ok: false,
      error:
        'Google Sheets Web Uygulamasına ulaşılamadı. Apps Script’te "Erişim sahibi: Herkes" olarak yeni dağıtım yapın.',
    };
  }
}

export async function sendOperatorLogsToWebhook(
  webhookUrl: string,
  logs: OperatorLogSheetPayload[],
): Promise<SheetsWebhookResult> {
  const { cleaned, error } = validateAppsScriptUrl(webhookUrl);
  if (error) return { ok: false, error };
  if (logs.length === 0) return { ok: true, written: 0, skipped: 0 };

  const secret = getClientBridgeSecret();
  const payload: Record<string, unknown> = {
    action: 'append_operator_log',
    sheet: OPERATOR_LOGS_SHEET_NAME,
    headers: Array.from(OPERATOR_LOGS_HEADERS),
    logs,
  };
  if (secret) payload.bridgeSecret = secret;

  try {
    const res = await fetch(cleaned, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      return { ok: false, error: `Apps Script HTTP ${res.status} hatası döndürdü.` };
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text) as {
        ok?: boolean;
        error?: string;
        unauthorized?: boolean;
        sheet?: string;
        written?: number;
        skipped?: number;
        nextRow?: number;
      };
      if (json.ok === false) {
        return {
          ok: false,
          unauthorized: Boolean(json.unauthorized),
          error: json.error || 'Apps Script operator_logs yazma hatası döndürdü.',
        };
      }
      return {
        ok: true,
        sheet: json.sheet ?? OPERATOR_LOGS_SHEET_NAME,
        written: json.written ?? logs.length,
        skipped: json.skipped,
        nextRow: json.nextRow,
      };
    } catch {
      return {
        ok: false,
        error: 'Apps Script operator_logs için geçerli JSON yanıtı döndürmedi.',
      };
    }
  } catch {
    return {
      ok: false,
      error: 'Google Sheets operator_logs bağlantısı kurulamadı.',
    };
  }
}

export async function appendRowsToCustomSheet(
  webhookUrl: string,
  sheetName: string,
  rows: string[][],
  headers?: readonly string[],
  upsertKeyCols?: number[],
): Promise<SheetsWebhookResult & { sheet?: string; updated?: number; inserted?: number }> {
  const { cleaned, error } = validateAppsScriptUrl(webhookUrl);
  if (error) return { ok: false, error };
  if (rows.length === 0) return { ok: true, written: 0, updated: 0, inserted: 0 };

  const cleanSheet = sheetName.trim() || 'bakım op iş yükü';
  const bridgeSecret = getClientBridgeSecret();
  const body = JSON.stringify({
    sheet: cleanSheet,
    headers: headers ? Array.from(headers) : undefined,
    upsertKeyCols: upsertKeyCols && upsertKeyCols.length > 0 ? upsertKeyCols : undefined,
    rows,
    ...(bridgeSecret ? { bridgeSecret } : {}),
  });

  try {
    const res = await fetch(cleaned, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
    });
    if (!res.ok) {
      return { ok: false, error: `Apps Script HTTP ${res.status} hatası döndürdü.` };
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text) as {
        ok?: boolean;
        error?: string;
        written?: number;
        updated?: number;
        inserted?: number;
        nextRow?: number;
        sheet?: string;
      };
      if (json.ok === false) {
        return { ok: false, error: json.error || 'Apps Script yazma hatası döndürdü.' };
      }
      return {
        ok: true,
        written: json.written ?? rows.length,
        updated: json.updated,
        inserted: json.inserted,
        nextRow: json.nextRow,
        sheet: json.sheet ?? cleanSheet,
      };
    } catch {
      return {
        ok: false,
        error:
          'Apps Script JSON yanıtı vermedi. Dağıtım ayarında "Erişim sahibi: Herkes" seçilip yeni sürüm olarak dağıtıldığından emin olun.',
      };
    }
  } catch {
    return {
      ok: false,
      error:
        'Google Sheets Web Uygulamasına ulaşılamadı. Apps Script bağlantısını kontrol edin.',
    };
  }
}

export async function sendShiftScheduleEmailViaWebhook(
  webhookUrl: string,
  payload: {
    to: string;
    subject: string;
    body: string;
    htmlBody: string;
  },
): Promise<{
  ok: boolean;
  sentTo?: string[];
  remainingDailyQuota?: number;
  error?: string;
}> {
  const { cleaned, error } = validateAppsScriptUrl(webhookUrl);
  if (error) return { ok: false, error };

  const bridgeSecret = getClientBridgeSecret();
  const body = JSON.stringify({
    action: 'send_shift_schedule_email',
    to: payload.to.trim(),
    subject: payload.subject.trim(),
    body: payload.body,
    htmlBody: payload.htmlBody,
    ...(bridgeSecret ? { bridgeSecret } : {}),
  });

  try {
    const res = await fetch(cleaned, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body,
    });
    if (!res.ok) {
      return { ok: false, error: `Apps Script HTTP ${res.status} hatası döndürdü.` };
    }
    const text = await res.text();
    try {
      const json = JSON.parse(text) as {
        ok?: boolean;
        sentTo?: string[];
        remainingDailyQuota?: number;
        error?: string;
      };
      if (json.ok === false) {
        return {
          ok: false,
          error: json.error || 'E-posta gönderilemedi.',
        };
      }
      if (!Array.isArray(json.sentTo)) {
        return {
          ok: false,
          error:
            'Bağlı Apps Script adresi hâlâ eski sürümde çalışıyor (mail komutu tanınmadı). Apps Script’te Dağıt → Dağıtımları yönet → Düzenle (kalem) → Sürüm: "Yeni sürüm" → Dağıt yapın; "Yeni dağıtım" açtıysanız oluşan yeni /exec adresini Mesaj & Sheets sekmesine yapıştırın.',
        };
      }
      return {
        ok: true,
        sentTo: json.sentTo,
        remainingDailyQuota: json.remainingDailyQuota,
      };
    } catch {
      const looksLikeHtml = /<html|<!doctype/i.test(text);
      return {
        ok: false,
        error: looksLikeHtml
          ? 'Apps Script JSON yerine HTML sayfası döndürdü (yetki veya dağıtım sorunu). Dağıtım ayarında "Erişim sahibi: Herkes" seçilip yeni sürüm olarak dağıtıldığından ve yetkilendirVeKontrolEt ile mail izni onaylandığından emin olun.'
          : 'Apps Script geçerli yanıt vermedi. Yeni sürüm dağıtımında e-posta (MailApp) iznini onayladığınızdan emin olun.',
      };
    }
  } catch {
    return {
      ok: false,
      error: 'Apps Script köprüsüne ulaşılamadı. İnternet ve köprü bağlantısını kontrol edin.',
    };
  }
}

export function exportArchivedRowsToCsv(rows: string[][]) {
  const escapeCell = (val: string) => `"${String(val ?? '').replace(/"/g, '""')}"`;
  const lines = [
    ARIZA_GIRIS_HEADERS.map(escapeCell).join(','),
    ...rows.map((r) => r.map(escapeCell).join(',')),
  ];
  const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `ariza-giris-arsiv-${formatTrDate(new Date())}.csv`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function parseSheetRoleAndDiscipline(rawRole: string): {
  role: OperatorRole;
  discipline: Discipline;
} {
  const norm = rawRole.trim().toLocaleLowerCase('tr-TR');
  if (norm.includes('admin') || norm.includes('yönetici') || norm.includes('yonetici')) {
    return { role: 'admin', discipline: 'Admin' };
  }
  if (norm.includes('elektrik')) {
    return { role: 'operator', discipline: 'Elektrik' };
  }
  if (norm.includes('mekanik')) {
    return { role: 'operator', discipline: 'Mekanik' };
  }
  return { role: 'operator', discipline: 'Teknisyen' };
}

function parseCsvRows(csvText: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csvText.length; i++) {
    const ch = csvText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csvText[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      // Ignore CR; handle newline on LF
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

function parseVeriMatrix(rows: string[][], fallback: ReferenceLists): ReferenceLists {
  if (rows.length < 2) return fallback;

  const headers = rows[0].map((h) => (h ?? '').trim().toLocaleUpperCase('tr-TR'));
  const findCol = (patterns: string[]) =>
    headers.findIndex((h) => patterns.some((p) => h.includes(p)));

  const opNameCol = findCol(['OP İSİ', 'OP ISI', 'OPERATÖR', 'OPERATOR', 'OP AD']);
  const opPinCol = findCol(['ŞİFRE', 'SIFRE', 'PIN']);
  const opRoleCol = findCol(['YETKİ', 'YETKI', 'ROL']);
  const opPhotoCol = findCol(['FOTO']);
  const faultCol = findCol(['ARIZA NEDEN', 'YAPILAN BAKIM']);
  const downtimeCol = findCol(['DURUŞ NEDEN', 'DURUS NEDEN']);
  const machineCol = findCol(['MAKİNE', 'MAKINE', 'TEZGAH', 'EKİPMAN', 'EKIPMAN']);
  const costCol = findCol(['MALİYET', 'MALIYET']);

  const dedupe = (colIdx: number) => {
    if (colIdx < 0) return [];
    const set = new Set<string>();
    for (let i = 1; i < rows.length; i++) {
      const val = (rows[i]?.[colIdx] ?? '').trim();
      if (val) set.add(val);
    }
    return Array.from(set);
  };

  const faultReasons = dedupe(faultCol);
  const downtimeReasons = dedupe(downtimeCol);

  const sheetOperators: SheetOperatorSeed[] = [];
  if (opNameCol >= 0 && opPinCol >= 0) {
    const seenNames = new Set<string>();
    for (let i = 1; i < rows.length; i++) {
      const name = (rows[i]?.[opNameCol] ?? '').trim();
      const pin = (rows[i]?.[opPinCol] ?? '').trim();
      if (!name || pin.length < 1) continue;
      const key = name.toLocaleUpperCase('tr-TR');
      if (seenNames.has(key)) continue;
      seenNames.add(key);

      const rawRole = opRoleCol >= 0 ? (rows[i]?.[opRoleCol] ?? '') : 'teknisyen';
      const { role, discipline } = parseSheetRoleAndDiscipline(rawRole);
      const photoUrl = opPhotoCol >= 0 ? (rows[i]?.[opPhotoCol] ?? '').trim() : '';

      sheetOperators.push({
        name,
        pin,
        role,
        discipline,
        ...(photoUrl ? { photoUrl } : {}),
      });
    }
  }

  const machines: { machine: string; costCenter: string }[] = [];
  if (machineCol >= 0) {
    const seen = new Set<string>();
    for (let i = 1; i < rows.length; i++) {
      const m = (rows[i]?.[machineCol] ?? '').trim();
      const c = costCol >= 0 ? (rows[i]?.[costCol] ?? '').trim() : '';
      const key = `${m}|${c}`;
      if (m && !seen.has(key)) {
        seen.add(key);
        machines.push({ machine: m, costCenter: c });
      }
    }
  }

  return {
    faultReasons: faultReasons.length > 0 ? faultReasons : fallback.faultReasons,
    downtimeReasons: downtimeReasons.length > 0 ? downtimeReasons : fallback.downtimeReasons,
    machines,
    sheetOperators: sheetOperators.length > 0 ? sheetOperators : fallback.sheetOperators,
    source: 'sheets',
  };
}

export async function fetchLiveVeriSheet(
  spreadsheetId: string = DEFAULT_SPREADSHEET_ID,
): Promise<ReferenceLists> {
  const fallback: ReferenceLists = {
    faultReasons: [...FAULT_REASONS],
    downtimeReasons: [...DOWNTIME_REASONS],
    machines: [],
    sheetOperators: [...DEFAULT_VERI_OPERATORS],
    source: 'default',
  };

  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return fallback;
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timeoutId =
    controller !== null ? setTimeout(() => controller.abort(), 4000) : null;

  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      spreadsheetId,
    )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(REFERENCE_SHEET_NAME)}&_t=${Date.now()}`;
    const res = await fetch(csvUrl, {
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
    });
    if (!res.ok) return fallback;
    const text = await res.text();
    if (!text || text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
      return fallback;
    }
    const rows = parseCsvRows(text);
    return parseVeriMatrix(rows, fallback);
  } catch {
    return fallback;
  } finally {
    if (timeoutId !== null) clearTimeout(timeoutId);
  }
}

function cleanSheetCell(value: string | undefined): string {
  const trimmed = (value ?? '').trim();
  if (!trimmed || /^#(N\/A|REF!|VALUE!|NAME\?|DIV\/0!)/i.test(trimmed)) {
    return '';
  }
  return trimmed;
}

export function loadCachedEtiketQrMappings(): MachineQrMapping[] {
  try {
    const raw = localStorage.getItem(ETIKET_CACHE_STORAGE_KEY);
    if (!raw) return DEFAULT_ETIKET_QR_CATALOG;
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed) || parsed.length === 0) return DEFAULT_ETIKET_QR_CATALOG;
    const list = parsed.filter(
      (item): item is MachineQrMapping =>
        Boolean(
          item &&
            typeof item === 'object' &&
            typeof (item as MachineQrMapping).id === 'string' &&
            typeof (item as MachineQrMapping).machine === 'string' &&
            typeof (item as MachineQrMapping).qrToken === 'string',
        ),
    );
    if (list.length < DEFAULT_ETIKET_QR_CATALOG.length) {
      const mergedMap = new Map<string, MachineQrMapping>();
      for (const item of DEFAULT_ETIKET_QR_CATALOG) mergedMap.set(item.id, item);
      for (const item of list) mergedMap.set(item.id, item);
      const combined = Array.from(mergedMap.values());
      try {
        localStorage.setItem(ETIKET_CACHE_STORAGE_KEY, JSON.stringify(combined));
      } catch {
        // Ignore storage quota
      }
      return combined;
    }
    return list;
  } catch {
    return DEFAULT_ETIKET_QR_CATALOG;
  }
}

export async function fetchLiveEtiketQrMappings(
  spreadsheetId: string = ETIKET_SPREADSHEET_ID,
  gid: string = ETIKET_BATKOD_GID,
): Promise<MachineQrMapping[]> {
  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      spreadsheetId,
    )}/gviz/tq?tqx=out:csv&gid=${encodeURIComponent(gid)}&_t=${Date.now()}`;
    const res = await fetch(csvUrl, { cache: 'no-store' });
    if (!res.ok) return loadCachedEtiketQrMappings();
    const text = await res.text();
    if (!text || text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
      return loadCachedEtiketQrMappings();
    }
    const rows = parseCsvRows(text);
    if (rows.length < 2) return loadCachedEtiketQrMappings();

    const headers = rows[0].map((h) => h.trim().toLocaleUpperCase('tr-TR'));
    const findCol = (patterns: string[], fallbackIdx: number) => {
      const idx = headers.findIndex((h) => patterns.some((p) => h.includes(p)));
      return idx >= 0 ? idx : fallbackIdx;
    };

    const idCol = findCol(['ID', 'İD', 'ID', 'NO'], 0);
    const machineCol = findCol(['MAKİNE', 'MAKINE', 'TEZGAH', 'ADI'], 1);
    const costCol = findCol(['MALİYET', 'MALIYET', 'MERKEZ', 'BÖLÜM', 'BOLUM'], 2);
    const urlCol = findCol(['URL', 'LINK', 'QR', 'PRODUCT'], 3);

    const mappings: MachineQrMapping[] = [];
    const seenTokens = new Set<string>();

    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      const rawId = cleanSheetCell(row[idCol]);
      const machine = cleanSheetCell(row[machineCol]);
      if (!rawId || !machine) continue;

      const costCenter = cleanSheetCell(row[costCol]);
      const rawUrl = cleanSheetCell(row[urlCol]);
      const rowMatch = rawUrl.match(/(?:[&#?]|^)row=([^&#\s]+)/i);
      const tokenRaw = (rowMatch?.[1] || rawId).trim();
      const qrToken = tokenRaw.toUpperCase();
      if (!qrToken || seenTokens.has(qrToken)) continue;
      seenTokens.add(qrToken);

      mappings.push({
        id: `etiket-${tokenRaw.toLowerCase()}`,
        machine,
        costCenter,
        qrCode: rawUrl || `${FACTORY_APPSHEET_BASE_URL}${encodeURIComponent(tokenRaw)}`,
        qrToken,
        pairedBy: 'ETİKET Tablosu',
      });
    }

    if (mappings.length > 0) {
      const mergedMap = new Map<string, MachineQrMapping>();
      for (const item of DEFAULT_ETIKET_QR_CATALOG) mergedMap.set(item.id, item);
      for (const item of mappings) mergedMap.set(item.id, item);
      const combined = Array.from(mergedMap.values());
      try {
        localStorage.setItem(ETIKET_CACHE_STORAGE_KEY, JSON.stringify(combined));
      } catch {
        // Ignore storage quota errors
      }
      return combined;
    }

    return loadCachedEtiketQrMappings();
  } catch {
    return loadCachedEtiketQrMappings();
  }
}
