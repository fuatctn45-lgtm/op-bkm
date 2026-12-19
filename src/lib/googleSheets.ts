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
export const REFERENCE_SHEET_NAME = 'veri';
export const ETIKET_SPREADSHEET_ID = '13pjcli1vFeM_DuHk7y5HV1DBpqXE_IlaQtdhMsvf_6U';
export const ETIKET_BATKOD_GID = '1078561341';
const ETIKET_CACHE_STORAGE_KEY = 'bakim_takip_etiket_qr_cache_v1';
const FACTORY_APPSHEET_BASE_URL =
  'https://www.appsheet.com/start/40b79839-494a-418a-a67f-8f1c8e84d57f#view=batkod_Detail&row=';

// Exact operator roster fallback from ariza-takip-sistemi -> veri (A: OP İSİLERİ, B: şifre, C: YETKİ, D: FOTO)
export const DEFAULT_VERI_OPERATORS: SheetOperatorSeed[] = [
  { name: 'ENGİN VARDAR', pin: '1111', role: 'operator', discipline: 'Teknisyen' },
  { name: 'MUAMMER ACAR', pin: '2222', role: 'operator', discipline: 'Teknisyen' },
  { name: 'HÜSEYİN YAVUZ', pin: '3333', role: 'operator', discipline: 'Teknisyen' },
  { name: 'HARUN ÖĞÜT', pin: '4444', role: 'operator', discipline: 'Teknisyen' },
  { name: 'İNANÇ ŞEN', pin: '5555', role: 'operator', discipline: 'Teknisyen' },
  { name: 'YUNUS ÖZTÜRK', pin: '6666', role: 'operator', discipline: 'Teknisyen' },
  { name: 'AVNİ YÜKLÜ', pin: '7777', role: 'operator', discipline: 'Teknisyen' },
  { name: 'AYKUT ÖZ', pin: '8888', role: 'admin', discipline: 'Admin' },
  { name: 'FUAT ÇETİN', pin: '9999', role: 'admin', discipline: 'Admin' },
];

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

export const APPS_SCRIPT_BRIDGE_CODE = `var SPREADSHEET_ID = '${DEFAULT_SPREADSHEET_ID}';
var ARCHIVE_SHEET = '${ARCHIVE_SHEET_NAME}';
var PUSH_TOKENS_SHEET = 'push-tokens';
var FIREBASE_PROJECT_ID = 'arizabildirim-89dfa';

function findNextEmptyRow(sheet) {
  var lastRow = Math.max(sheet.getLastRow(), 1);
  var colA = sheet.getRange(1, 1, lastRow, 1).getValues();
  for (var i = colA.length - 1; i >= 0; i--) {
    if (String(colA[i][0] || '').trim() !== '') {
      return i + 2;
    }
  }
  return 2;
}

function getTargetSheet(sheetName, headers) {
  var ss = SpreadsheetApp.openById(SPREADSHEET_ID);
  var cleanName = String(sheetName || ARCHIVE_SHEET).trim() || ARCHIVE_SHEET;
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
    if (cleanName !== ARCHIVE_SHEET && Array.isArray(headers) && headers.length > 0) {
      sheet = ss.insertSheet(cleanName);
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
    } else {
      sheet = ss.getSheets()[0];
    }
  } else if (Array.isArray(headers) && headers.length > 0) {
    var firstCell = String(sheet.getRange(1, 1).getValue() || '').trim();
    if (!firstCell) {
      sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
      sheet.setFrozenRows(1);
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
      token: tok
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

function sendFcmPushToRecords(records, title, body, extraData) {
  if (!records.length) {
    return { ok: true, sent: 0, failed: 0, tokensCount: 0 };
  }
  var sa = getServiceAccountConfig();
  var projectId = (sa && sa.projectId) || FIREBASE_PROJECT_ID;
  var accessToken = getFirebaseAccessToken();
  var endpoint = 'https://fcm.googleapis.com/v1/projects/' + projectId + '/messages:send';

  var sent = 0;
  var failed = 0;
  var deadTokens = {};
  var seenTokens = {};

  for (var i = 0; i < records.length; i++) {
    var tok = records[i].token;
    if (!tok || seenTokens[tok]) continue;
    seenTokens[tok] = true;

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
          faultId: String((extraData && extraData.faultId) || ''),
          tag: String((extraData && extraData.tag) || 'bakim-takip-ariza'),
          type: String((extraData && extraData.type) || ''),
          tab: String((extraData && extraData.tab) || '')
        },
        android: {
          priority: 'HIGH',
          notification: {
            sound: 'default'
          }
        },
        webpush: {
          headers: {
            Urgency: 'high',
            TTL: '300'
          },
          notification: {
            title: String(title || 'Arıza Bildirimi'),
            body: String(body || ''),
            icon: 'notification-icon.png?v=akg3',
            badge: 'notification-badge.png?v=akg3',
            tag: String((extraData && extraData.tag) || 'bakim-takip-ariza'),
            renotify: true,
            requireInteraction: true
          }
        }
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
    intervalMin: 1,
    triggerActive: triggerActive
  };
}

function checkNewFaultsAndPush() {
  var sa = getServiceAccountConfig();
  if (!sa) return;
  var projectId = sa.projectId || FIREBASE_PROJECT_ID;
  var accessToken = getFirebaseAccessToken();
  // Ultra quota-safe + fast: read only the 5 newest faults (max 5 reads/min = 7,200/day out of 50,000 free cap)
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

    var jobType = readFsStr(f, ['jobType', 'isTuru', 'tur']);

    var title = 'Arıza Bildirimi';
    var body = 'Arıza geldi.';

    var targets = tokens.filter(function(r) {
      return matchesDiscipline(r.discipline, r.role, jobType);
    });
    if (targets.length) {
      sendFcmPushToRecords(targets, title, body, { faultId: faultId, tag: 'ariza-' + faultId });
    }
  }
}

function kurulumBildirimTetikleyici() {
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === 'checkNewFaultsAndPush') {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }
  ScriptApp.newTrigger('checkNewFaultsAndPush')
    .timeBased()
    .everyMinutes(1)
    .create();
  checkNewFaultsAndPush();
  Logger.log('1 dakikalik kota-dostu (max 5 kayit) kapali-ekran ariza bildirim tetikleyicisi kuruldu.');
}

function doGet(e) {
  try {
    var sheet = getTargetSheet((e && e.parameter && e.parameter.sheet) || ARCHIVE_SHEET);
    var pushConfigured = Boolean(getServiceAccountConfig());
    var tokensCount = readAllTokenRecords().length;
    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        sheet: sheet.getName(),
        nextRow: findNextEmptyRow(sheet),
        pushConfigured: pushConfigured,
        tokensCount: tokensCount,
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
    var action = String(data.action || '').trim();

    if (action === 'register_push_token') {
      return ContentService.createTextOutput(
        JSON.stringify(upsertPushToken(data))
      ).setMimeType(ContentService.MimeType.JSON);
    }

    if (action === 'notify_new_fault') {
      if (!claimFaultNotificationOnce(String(data.faultId || ''))) {
        return ContentService.createTextOutput(
          JSON.stringify({ ok: true, skipped: true, sent: 0 })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var allTokens = readAllTokenRecords();
      var targets = allTokens.filter(function(r) {
        return matchesDiscipline(r.discipline, r.role, data.jobType || '');
      });
      var resNew = sendFcmPushToRecords(
        targets,
        String(data.title || 'Arıza Bildirimi'),
        String(data.body || 'Arıza geldi.'),
        { faultId: data.faultId || '', tag: 'ariza-' + (data.faultId || 'yeni') }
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
        if (mine.length) testTokens = mine;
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

    var sheet = getTargetSheet(data.sheet || ARCHIVE_SHEET, data.headers);
    var rows = Array.isArray(data.rows) ? data.rows : (Array.isArray(data.row) ? [data.row] : []);
    var upsertKeyCols = Array.isArray(data.upsertKeyCols) ? data.upsertKeyCols : [];

    if (upsertKeyCols.length > 0 && rows.length > 0) {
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

        var duplicateRowsToDelete = [];
        rows.forEach(function(r) {
          if (!Array.isArray(r) || r.length === 0) return;
          var key = buildKey(r);
          var matches = existingByKey[key];
          if (matches && matches.length > 0) {
            var targetRow = matches[0];
            sheet.getRange(targetRow, 1, 1, r.length).setValues([r]);
            updated++;
            for (var d = 1; d < matches.length; d++) {
              duplicateRowsToDelete.push(matches[d]);
            }
            existingByKey[key] = [targetRow];
          } else {
            var appendRow = findNextEmptyRow(sheet);
            sheet.getRange(appendRow, 1, 1, r.length).setValues([r]);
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
      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          sheet: sheet.getName(),
          written: updated + inserted,
          updated: updated,
          inserted: inserted,
          nextRow: findNextEmptyRow(sheet)
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var nextRow = findNextEmptyRow(sheet);
    rows.forEach(function(r) {
      if (Array.isArray(r) && r.length > 0) {
        sheet.getRange(nextRow, 1, 1, r.length).setValues([r]);
        nextRow++;
      }
    });
    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, sheet: sheet.getName(), written: rows.length, nextRow: nextRow })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}`;

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function formatTrDateTime(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) {
    return formatTrDateTime(new Date());
  }
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()} ${pad2(
    date.getHours(),
  )}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
}

export function formatTrDate(date: Date): string {
  return `${pad2(date.getDate())}.${pad2(date.getMonth() + 1)}.${date.getFullYear()}`;
}

export function formatTrTime(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function formatTrTimeWithSeconds(date: Date): string {
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}:${pad2(date.getSeconds())}`;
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
  return [
    formatTrDateTime(fault.createdAt), // A: TARİH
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

export interface SheetsWebhookResult {
  ok: boolean;
  error?: string;
  sheet?: string;
  nextRow?: number;
  written?: number;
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
      };
      if (json.ok === false) {
        return { ok: false, error: json.error || 'Apps Script hata döndürdü.' };
      }
      return { ok: true, sheet: json.sheet, nextRow: json.nextRow };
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
): Promise<SheetsWebhookResult> {
  const { cleaned, error } = validateAppsScriptUrl(webhookUrl);
  if (error) return { ok: false, error };

  const body = JSON.stringify({
    sheet: ARCHIVE_SHEET_NAME,
    rows,
  });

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
        written?: number;
        nextRow?: number;
      };
      if (json.ok === false) {
        return { ok: false, error: json.error || 'Apps Script yazma hatası döndürdü.' };
      }
      return { ok: true, written: json.written ?? rows.length, nextRow: json.nextRow };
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
  const body = JSON.stringify({
    sheet: cleanSheet,
    headers: headers ? Array.from(headers) : undefined,
    upsertKeyCols: upsertKeyCols && upsertKeyCols.length > 0 ? upsertKeyCols : undefined,
    rows,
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

  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(
      spreadsheetId,
    )}/gviz/tq?tqx=out:csv&sheet=${encodeURIComponent(REFERENCE_SHEET_NAME)}&_t=${Date.now()}`;
    const res = await fetch(csvUrl, { cache: 'no-store' });
    if (!res.ok) return fallback;
    const text = await res.text();
    if (!text || text.trim().startsWith('<!DOCTYPE') || text.trim().startsWith('<html')) {
      return fallback;
    }
    const rows = parseCsvRows(text);
    return parseVeriMatrix(rows, fallback);
  } catch {
    return fallback;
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
