import { DOWNTIME_REASONS, FAULT_REASONS } from '../data/defaultPlan';
import type {
  Discipline,
  FaultRecord,
  InterventionEntry,
  OperatorRole,
  ReferenceLists,
  SheetOperatorSeed,
} from '../types/app';

export const DEFAULT_SPREADSHEET_ID = '17SimRKvaSCkCSTQcW8rQzn-xgJX9lpYE0t6FME_qANA';
export const ARCHIVE_SHEET_NAME = 'ariza-giris';
export const REFERENCE_SHEET_NAME = 'veri';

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

export const APPS_SCRIPT_BRIDGE_CODE = `function findNextEmptyRow(sheet) {
  var lastRow = Math.max(sheet.getLastRow(), 1);
  var colA = sheet.getRange(1, 1, lastRow, 1).getValues();
  for (var i = colA.length - 1; i >= 0; i--) {
    if (String(colA[i][0] || '').trim() !== '') {
      return i + 2;
    }
  }
  return 2;
}

function getTargetSheet(sheetName) {
  var ss = SpreadsheetApp.openById('${DEFAULT_SPREADSHEET_ID}');
  return ss.getSheetByName(sheetName || '${ARCHIVE_SHEET_NAME}') || ss.getSheets()[0];
}

function doGet(e) {
  try {
    var sheet = getTargetSheet((e && e.parameter && e.parameter.sheet) || '${ARCHIVE_SHEET_NAME}');
    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, sheet: sheet.getName(), nextRow: findNextEmptyRow(sheet) })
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
    var sheet = getTargetSheet(data.sheet || '${ARCHIVE_SHEET_NAME}');
    var rows = Array.isArray(data.rows) ? data.rows : (Array.isArray(data.row) ? [data.row] : []);
    var nextRow = findNextEmptyRow(sheet);
    rows.forEach(function(r) {
      if (Array.isArray(r) && r.length > 0) {
        sheet.getRange(nextRow, 1, 1, r.length).setValues([r]);
        nextRow++;
      }
    });
    return ContentService.createTextOutput(
      JSON.stringify({ ok: true, written: rows.length, nextRow: nextRow })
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
