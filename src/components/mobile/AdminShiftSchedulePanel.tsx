import {
  AlertTriangle,
  BookmarkPlus,
  CalendarDays,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Eye,
  EyeOff,
  Mail,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { sendShiftScheduleEmailViaWebhook } from '../../lib/googleSheets';
import { formatShortOperatorName } from '../../lib/maintenanceService';
import {
  buildShiftScheduleReport,
  formatIsoToShortTrDate,
  formatIsoToTrDate,
  formatWeekdayRangeTr,
  formatWeekRangeTr,
  getAllScheduledOvertimeEntries,
  getDateIsoForWeekDay,
  getScheduleDayCodeForIso,
  getWeeklyPlanOrEmpty,
  getWeekMondayIso,
  isValidEmailAddress,
  parseLocalIsoDate,
  rotateShiftSlot,
  SCHEDULE_DAY_MAP,
  SHIFT_SLOT_META,
  sortOvertimeEntries,
  toLocalIsoDate,
  type ScheduleReportScope,
} from '../../lib/shiftSchedule';
import type { PlantShiftId } from '../../lib/shiftWorkload';
import type {
  Discipline,
  MaintenanceOperator,
  ShiftScheduleConfig,
  ShiftSlotCode,
  WeekendOvertimeEntry,
  WeeklyShiftPlan,
} from '../../types/app';

interface AdminShiftSchedulePanelProps {
  currentAdmin: MaintenanceOperator;
  operators: MaintenanceOperator[];
  sheetsWebhookUrl: string;
  config: ShiftScheduleConfig;
  onSaveConfig: (next: ShiftScheduleConfig) => Promise<void>;
  onOpenSheetsSetup?: () => void;
}

const DISCIPLINE_FILTERS: { id: 'ALL' | Discipline; label: string }[] = [
  { id: 'ALL', label: 'Tümü' },
  { id: 'Mekanik', label: 'Mekanik' },
  { id: 'Elektrik', label: 'Elektrik' },
  { id: 'Teknisyen', label: 'Teknisyen' },
  { id: 'Admin', label: 'Yönetici' },
];

const SHIFT_BUTTONS: {
  code: ShiftSlotCode;
  short: string;
  hours: string;
  activeClass: string;
}[] = [
  {
    code: 'v1',
    short: '1. Vrd',
    hours: '00-08',
    activeClass: 'border-indigo-400/70 bg-indigo-500/25 text-indigo-100',
  },
  {
    code: 'v2',
    short: '2. Vrd',
    hours: '08-16',
    activeClass: 'border-[#22D3EE]/70 bg-[#22D3EE]/20 text-[#22D3EE]',
  },
  {
    code: 'v3',
    short: '3. Vrd',
    hours: '16-24',
    activeClass: 'border-amber-400/70 bg-amber-500/20 text-amber-200',
  },
  {
    code: 'g0818',
    short: '08-18',
    hours: 'Sabit',
    activeClass: 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200',
  },
  {
    code: 'off',
    short: 'İzin',
    hours: 'Yok',
    activeClass: 'border-zinc-400/50 bg-zinc-700/60 text-zinc-100',
  },
];

const OVERTIME_SHIFT_BUTTONS: { code: PlantShiftId | 'g0818'; label: string; hours: string }[] = [
  { code: 'v1', label: '1. Vardiya', hours: '00:00–08:00' },
  { code: 'v2', label: '2. Vardiya', hours: '08:00–16:00' },
  { code: 'v3', label: '3. Vardiya', hours: '16:00–24:00' },
  { code: 'g0818', label: 'Gündüz', hours: '08:00–18:00' },
];

function isAdminOperator(op: MaintenanceOperator): boolean {
  return op.role === 'admin' || op.discipline === 'Admin';
}

function getDefaultAdminShiftSlot(op: MaintenanceOperator): ShiftSlotCode | undefined {
  if (!isAdminOperator(op)) return undefined;
  const upperName = op.name.toLocaleUpperCase('tr-TR');
  if (upperName.includes('FUAT')) return 'g0818';
  if (upperName.includes('AYKUT')) return 'v2';
  return undefined;
}

function applyAdminShiftDefaults(
  baseConfig: ShiftScheduleConfig,
  operators: MaintenanceOperator[],
  weekIsos: string[],
): ShiftScheduleConfig {
  const adminDefaults: { id: string; slot: ShiftSlotCode }[] = [];
  for (const op of operators) {
    const defSlot = getDefaultAdminShiftSlot(op);
    if (defSlot) {
      adminDefaults.push({ id: op.id, slot: defSlot });
    }
  }
  if (adminDefaults.length === 0) return baseConfig;

  let changed = false;
  const nextWeeks: Record<string, WeeklyShiftPlan> = { ...(baseConfig.weeks || {}) };

  for (const weekIso of weekIsos) {
    const currentPlan = getWeeklyPlanOrEmpty(baseConfig, weekIso);
    let weekChanged = false;
    const nextAssignments: Record<string, ShiftSlotCode> = { ...currentPlan.assignments };
    for (const def of adminDefaults) {
      if (!nextAssignments[def.id]) {
        nextAssignments[def.id] = def.slot;
        weekChanged = true;
      }
    }
    if (weekChanged) {
      nextWeeks[weekIso] = {
        ...currentPlan,
        assignments: nextAssignments,
      };
      changed = true;
    }
  }

  return changed ? { ...baseConfig, weeks: nextWeeks } : baseConfig;
}

function parseEmailList(raw: string): string[] {
  const parts = raw
    .split(/[\s,;]+/)
    .map((p) => p.trim().toLowerCase())
    .filter(Boolean);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const email of parts) {
    if (!seen.has(email)) {
      seen.add(email);
      out.push(email);
    }
  }
  return out;
}

export function AdminShiftSchedulePanel({
  currentAdmin,
  operators,
  sheetsWebhookUrl,
  config,
  onSaveConfig,
  onOpenSheetsSetup,
}: AdminShiftSchedulePanelProps) {
  const now = useMemo(() => new Date(), []);
  const thisWeekIso = useMemo(() => getWeekMondayIso(now, 0), [now]);
  const nextWeekIso = useMemo(() => getWeekMondayIso(now, 1), [now]);

  const [activeWeekTab, setActiveWeekTab] = useState<'this' | 'next'>('this');
  const [disciplineFilter, setDisciplineFilter] = useState<'ALL' | Discipline>('ALL');
  const [draftConfig, setDraftConfig] = useState<ShiftScheduleConfig>(() =>
    applyAdminShiftDefaults(config, operators, [thisWeekIso, nextWeekIso]),
  );
  const [isDirty, setIsDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    null,
  );

  // Overtime form controls — free date picker + quick buttons for this & next weekend
  const thisWeekSatIso = useMemo(() => getDateIsoForWeekDay(thisWeekIso, 'sat'), [thisWeekIso]);
  const thisWeekSunIso = useMemo(() => getDateIsoForWeekDay(thisWeekIso, 'sun'), [thisWeekIso]);
  const nextWeekSatIso = useMemo(() => getDateIsoForWeekDay(nextWeekIso, 'sat'), [nextWeekIso]);
  const nextWeekSunIso = useMemo(() => getDateIsoForWeekDay(nextWeekIso, 'sun'), [nextWeekIso]);

  const [otOperatorId, setOtOperatorId] = useState('');
  const [otDateIso, setOtDateIso] = useState<string>(() => getDateIsoForWeekDay(getWeekMondayIso(new Date(), 0), 'sat'));
  const [otShift, setOtShift] = useState<PlantShiftId | 'g0818'>('v2');
  const [otNote, setOtNote] = useState('');

  // Report & Email controls
  const [reportScope, setReportScope] = useState<ScheduleReportScope>('this_week');
  const [includeCurrentWeekendInNextWeek, setIncludeCurrentWeekendInNextWeek] = useState(true);
  const [showReportPreview, setShowReportPreview] = useState(false);
  const [copiedText, setCopiedText] = useState(false);
  const [emailInput, setEmailInput] = useState(config.lastUsedEmail || '');
  const [sendingEmail, setSendingEmail] = useState(false);
  const [savingEmail, setSavingEmail] = useState(false);
  const [mailFeedback, setMailFeedback] = useState<{
    kind: 'success' | 'error';
    text: string;
  } | null>(null);

  // Sync incoming Firestore config when user does not have unsaved local edits
  useEffect(() => {
    if (!isDirty) {
      setDraftConfig(applyAdminShiftDefaults(config, operators, [thisWeekIso, nextWeekIso]));
    }
  }, [config, operators, isDirty, thisWeekIso, nextWeekIso]);

  useEffect(() => {
    if (!emailInput && config.lastUsedEmail) {
      setEmailInput(config.lastUsedEmail);
    }
  }, [config.lastUsedEmail, emailInput]);

  const fieldOperators = useMemo(() => {
    const discOrder: Record<Discipline, number> = {
      Mekanik: 0,
      Elektrik: 1,
      Teknisyen: 2,
      Admin: 3,
    };
    return [...operators].sort((a, b) => {
      const d = (discOrder[a.discipline] ?? 9) - (discOrder[b.discipline] ?? 9);
      if (d !== 0) return d;
      return a.name.localeCompare(b.name, 'tr');
    });
  }, [operators]);

  useEffect(() => {
    if (!otOperatorId && fieldOperators.length > 0) {
      setOtOperatorId(fieldOperators[0].id);
    }
  }, [fieldOperators, otOperatorId]);

  const activeWeekIso = activeWeekTab === 'this' ? thisWeekIso : nextWeekIso;
  const activePlan = useMemo(
    () => getWeeklyPlanOrEmpty(draftConfig, activeWeekIso),
    [draftConfig, activeWeekIso],
  );

  const visibleOperators = useMemo(() => {
    if (disciplineFilter === 'ALL') return fieldOperators;
    if (disciplineFilter === 'Admin') {
      return fieldOperators.filter(isAdminOperator);
    }
    return fieldOperators.filter((op) => op.discipline === disciplineFilter);
  }, [fieldOperators, disciplineFilter]);

  const weekSummary = useMemo(() => {
    let v1 = 0;
    let v2 = 0;
    let v3 = 0;
    let g0818 = 0;
    let off = 0;
    let unassigned = 0;
    for (const op of fieldOperators) {
      const slot = activePlan.assignments[op.id];
      if (slot === 'v1') v1 += 1;
      else if (slot === 'v2') v2 += 1;
      else if (slot === 'v3') v3 += 1;
      else if (slot === 'g0818') g0818 += 1;
      else if (slot === 'off') off += 1;
      else unassigned += 1;
    }
    return { v1, v2, v3, g0818, off, unassigned, overtimeCount: activePlan.overtime.length };
  }, [fieldOperators, activePlan]);

  const allScheduledOvertime = useMemo(
    () => getAllScheduledOvertimeEntries(draftConfig, thisWeekIso),
    [draftConfig, thisWeekIso],
  );

  const builtReport = useMemo(
    () =>
      buildShiftScheduleReport({
        config: draftConfig,
        operators,
        scope: reportScope,
        includeCurrentWeekendOvertime: includeCurrentWeekendInNextWeek,
        now,
        preparedBy: formatShortOperatorName(currentAdmin.name),
      }),
    [
      draftConfig,
      operators,
      reportScope,
      includeCurrentWeekendInNextWeek,
      now,
      currentAdmin.name,
    ],
  );

  const updateWeekPlanByIso = (
    targetWeekIso: string,
    updater: (prev: WeeklyShiftPlan) => WeeklyShiftPlan,
  ) => {
    setDraftConfig((prev) => {
      const current = getWeeklyPlanOrEmpty(prev, targetWeekIso);
      const updated = updater(current);
      return {
        ...prev,
        weeks: {
          ...prev.weeks,
          [targetWeekIso]: updated,
        },
        updatedBy: currentAdmin.name,
      };
    });
    setIsDirty(true);
    setFeedback(null);
  };

  const updateActiveWeekPlan = (updater: (prev: WeeklyShiftPlan) => WeeklyShiftPlan) => {
    updateWeekPlanByIso(activeWeekIso, updater);
  };

  const handleAssignSlot = (operatorId: string, slot: ShiftSlotCode) => {
    updateActiveWeekPlan((plan) => {
      const nextAssignments = { ...plan.assignments };
      if (nextAssignments[operatorId] === slot) {
        delete nextAssignments[operatorId];
      } else {
        nextAssignments[operatorId] = slot;
      }
      return { ...plan, assignments: nextAssignments };
    });
  };

  const handleCopyFromThisWeek = (rotate: boolean) => {
    const sourcePlan = getWeeklyPlanOrEmpty(draftConfig, thisWeekIso);
    const sourceEntries = Object.entries(sourcePlan.assignments);
    if (sourceEntries.length === 0) {
      setFeedback({
        kind: 'error',
        text: 'Önce "Bu Hafta" vardiyalarını ayarlayın, ardından önümüzdeki haftaya aktarabilirsiniz.',
      });
      return;
    }
    const adminIds = new Set(operators.filter(isAdminOperator).map((op) => op.id));
    const nextAssignments: Record<string, ShiftSlotCode> = {};
    for (const [opId, slot] of sourceEntries) {
      const keepFixed = !rotate || slot === 'g0818' || adminIds.has(opId);
      nextAssignments[opId] = keepFixed ? slot : rotateShiftSlot(slot);
    }
    updateActiveWeekPlan((plan) => ({
      ...plan,
      assignments: nextAssignments,
    }));
    setFeedback({
      kind: 'success',
      text: rotate
        ? 'Bu haftanın saha vardiyaları 1 adım döndürülerek (1→2→3) önümüzdeki haftaya aktarıldı; sabit gündüz (08-18) ve yönetici saatleri korundu. Kaydetmeyi unutmayın.'
        : 'Bu haftanın vardiyaları önümüzdeki haftaya kopyalandı. Kaydetmeyi unutmayın.',
    });
  };

  const handleAddOvertime = () => {
    const operator = fieldOperators.find((o) => o.id === otOperatorId);
    if (!operator) {
      setFeedback({ kind: 'error', text: 'Mesai eklemek için bir operatör seçin.' });
      return;
    }
    const cleanDateIso = otDateIso.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(cleanDateIso)) {
      setFeedback({ kind: 'error', text: 'Geçerli bir mesai tarihi seçin.' });
      return;
    }
    const dayCode = getScheduleDayCodeForIso(cleanDateIso);
    const targetWeekIso = getWeekMondayIso(parseLocalIsoDate(cleanDateIso), 0);
    const entryId = `${cleanDateIso}_${otShift}_${operator.id}`;
    const newEntry: WeekendOvertimeEntry = {
      id: entryId,
      operatorId: operator.id,
      operatorName: operator.name,
      discipline: operator.discipline,
      day: dayCode,
      dateIso: cleanDateIso,
      shift: otShift,
      note: otNote.trim() || undefined,
    };

    updateWeekPlanByIso(targetWeekIso, (plan) => {
      const filtered = plan.overtime.filter((item) => item.id !== entryId);
      return {
        ...plan,
        overtime: sortOvertimeEntries([...filtered, newEntry]),
      };
    });
    setOtNote('');
    setFeedback({
      kind: 'success',
      text: `${formatShortOperatorName(operator.name)} · ${formatIsoToTrDate(cleanDateIso)} (${SCHEDULE_DAY_MAP[dayCode].label}) ${SHIFT_SLOT_META[otShift].shortLabel} mesaisi listeye eklendi.`,
    });
  };

  const handleRemoveOvertime = (targetWeekIso: string, entryId: string) => {
    updateWeekPlanByIso(targetWeekIso, (plan) => ({
      ...plan,
      overtime: plan.overtime.filter((item) => item.id !== entryId),
    }));
  };

  const handleSaveSchedule = async (overrideConfig?: ShiftScheduleConfig): Promise<ShiftScheduleConfig | null> => {
    const payload: ShiftScheduleConfig = {
      ...(overrideConfig ?? draftConfig),
      updatedBy: currentAdmin.name,
    };
    setSaving(true);
    setFeedback(null);
    try {
      await onSaveConfig(payload);
      setDraftConfig(payload);
      setIsDirty(false);
      if (!overrideConfig) {
        setFeedback({
          kind: 'success',
          text: '2 haftalık vardiya ve mesai planı kaydedildi. İş Yükü ve Görev Atama ekranları bu planı kullanır.',
        });
      }
      return payload;
    } catch (err) {
      setFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Vardiya planı kaydedilemedi.',
      });
      return null;
    } finally {
      setSaving(false);
    }
  };

  const mergeSavedEmails = (base: ShiftScheduleConfig, emails: string[]): ShiftScheduleConfig => {
    const merged = [...base.savedEmails];
    for (const email of emails) {
      if (!merged.includes(email)) {
        merged.unshift(email);
      }
    }
    return {
      ...base,
      savedEmails: merged.slice(0, 20),
      lastUsedEmail: emails[0] ?? base.lastUsedEmail ?? null,
      updatedBy: currentAdmin.name,
    };
  };

  const handleSaveEmailOnly = async () => {
    const emails = parseEmailList(emailInput);
    if (emails.length === 0 || !emails.every(isValidEmailAddress)) {
      setMailFeedback({
        kind: 'error',
        text: 'Geçerli bir e-posta adresi yazın (ör. ad.soyad@firma.com).',
      });
      return;
    }
    setSavingEmail(true);
    setMailFeedback(null);
    try {
      const nextCfg = mergeSavedEmails(draftConfig, emails);
      await onSaveConfig(nextCfg);
      setDraftConfig(nextCfg);
      setIsDirty(false);
      setMailFeedback({
        kind: 'success',
        text: `${emails.join(', ')} sisteme kaydedildi.`,
      });
    } catch (err) {
      setMailFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'E-posta adresi kaydedilemedi.',
      });
    } finally {
      setSavingEmail(false);
    }
  };

  const handleDeleteSavedEmail = async (emailToRemove: string) => {
    const nextEmails = draftConfig.savedEmails.filter((e) => e !== emailToRemove);
    const nextCfg: ShiftScheduleConfig = {
      ...draftConfig,
      savedEmails: nextEmails,
      lastUsedEmail:
        draftConfig.lastUsedEmail === emailToRemove
          ? (nextEmails[0] ?? null)
          : draftConfig.lastUsedEmail,
      updatedBy: currentAdmin.name,
    };
    setDraftConfig(nextCfg);
    try {
      await onSaveConfig(nextCfg);
      setIsDirty(false);
    } catch (err) {
      setMailFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Kayıtlı e-posta silinemedi.',
      });
    }
  };

  const handlePickSavedEmail = (savedEmail: string) => {
    const currentList = parseEmailList(emailInput);
    if (currentList.includes(savedEmail)) {
      setEmailInput(savedEmail);
      return;
    }
    if (currentList.length === 0) {
      setEmailInput(savedEmail);
    } else {
      setEmailInput([...currentList, savedEmail].join(', '));
    }
  };

  const handleSendReportEmail = async () => {
    const emails = parseEmailList(emailInput);
    if (emails.length === 0 || !emails.every(isValidEmailAddress)) {
      setMailFeedback({
        kind: 'error',
        text: 'Geçerli bir alıcı e-posta adresi girin (birden fazla için virgülle ayırın).',
      });
      return;
    }
    if (!sheetsWebhookUrl) {
      setMailFeedback({
        kind: 'error',
        text: 'Mail göndermek için önce "Mesaj & Sheets" sekmesinden Apps Script bağlantısını kurun.',
      });
      return;
    }

    setSendingEmail(true);
    setMailFeedback(null);
    try {
      // Save entered email(s) + any pending schedule edits to Firestore first
      const nextCfg = mergeSavedEmails(draftConfig, emails);
      await onSaveConfig(nextCfg);
      setDraftConfig(nextCfg);
      setIsDirty(false);

      const reportToSend = buildShiftScheduleReport({
        config: nextCfg,
        operators,
        scope: reportScope,
        includeCurrentWeekendOvertime: includeCurrentWeekendInNextWeek,
        now,
        preparedBy: formatShortOperatorName(currentAdmin.name),
      });

      const res = await sendShiftScheduleEmailViaWebhook(sheetsWebhookUrl, {
        to: emails.join(', '),
        subject: reportToSend.subject,
        body: reportToSend.plainText,
        htmlBody: reportToSend.htmlBody,
      });

      if (!res.ok) {
        setMailFeedback({
          kind: 'error',
          text:
            res.error ||
            'Mail gönderilemedi. Apps Script kodunu güncelleyip yeni sürüm olarak dağıttığınızdan emin olun.',
        });
        return;
      }

      const quotaText =
        typeof res.remainingDailyQuota === 'number'
          ? ` (Kalan günlük Gmail kotası: ${res.remainingDailyQuota})`
          : '';
      setMailFeedback({
        kind: 'success',
        text: `Vardiya raporu ${emails.join(', ')} adresine gönderildi${quotaText}. Gelen kutusunda görünmüyorsa Spam / Tanıtımlar klasörünü kontrol edin.`,
      });
    } catch (err) {
      setMailFeedback({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Mail gönderimi sırasında hata oluştu.',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  const handlePrintReport = () => {
    window.print();
  };

  const handleCopyPlainText = async () => {
    try {
      await navigator.clipboard.writeText(builtReport.plainText);
      setCopiedText(true);
      window.setTimeout(() => setCopiedText(false), 2000);
    } catch {
      setFeedback({ kind: 'error', text: 'Metin panoya kopyalanamadı.' });
    }
  };

  const selectedOtDayCode = getScheduleDayCodeForIso(otDateIso);
  const selectedOtDayLabel = SCHEDULE_DAY_MAP[selectedOtDayCode]?.label ?? '';
  const quickWeekendButtons = [
    { label: 'Bu Cmt', iso: thisWeekSatIso },
    { label: 'Bu Paz', iso: thisWeekSunIso },
    { label: 'Gelecek Cmt', iso: nextWeekSatIso },
    { label: 'Gelecek Paz', iso: nextWeekSunIso },
  ];

  return (
    <div className="space-y-4">
      {/* INTERACTIVE SCREEN UI (hidden during print) */}
      <div className="space-y-4 print:hidden">
        {/* 1. WEEK SELECTOR & COVERAGE SUMMARY */}
        <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-bold text-white">
                <CalendarDays className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                <span>2 Haftalık Vardiya ve Mesai Planı</span>
              </h3>
              <p className="mt-0.5 text-xs text-zinc-400">
                Sistem (İş Yükü, Otomatik Mesai ve Görev Atama) operatörlerin hangi vardiyada olduğunu buradaki plandan alır.
              </p>
            </div>

            <button
              type="button"
              disabled={saving || !isDirty}
              onClick={() => void handleSaveSchedule()}
              className={`inline-flex min-h-[42px] items-center gap-2 rounded-lg px-4 text-xs font-bold transition-colors ${
                isDirty
                  ? 'bg-[#22D3EE] text-[#070A0D] hover:bg-[#38E1FA]'
                  : 'border border-white/10 bg-[#0D1013] text-zinc-400'
              } disabled:opacity-60`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>
                {saving
                  ? 'Kaydediliyor...'
                  : isDirty
                    ? 'Planı Kaydet'
                    : 'Plan Güncel'}
              </span>
            </button>
          </div>

          {/* 2-Week Switcher */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {(
              [
                {
                  id: 'this' as const,
                  title: 'Bu Hafta',
                  iso: thisWeekIso,
                  range: formatWeekRangeTr(thisWeekIso),
                },
                {
                  id: 'next' as const,
                  title: 'Önümüzdeki Hafta',
                  iso: nextWeekIso,
                  range: formatWeekRangeTr(nextWeekIso),
                },
              ]
            ).map((wk) => {
              const plan = getWeeklyPlanOrEmpty(draftConfig, wk.iso);
              const assignedCount = Object.values(plan.assignments).filter(
                (v) => v === 'v1' || v === 'v2' || v === 'v3' || v === 'g0818',
              ).length;
              const otCount = plan.overtime.length;
              const isActive = activeWeekTab === wk.id;
              return (
                <button
                  key={wk.id}
                  type="button"
                  onClick={() => {
                    setActiveWeekTab(wk.id);
                    setReportScope(wk.id === 'this' ? 'this_week' : 'next_week');
                  }}
                  className={`flex min-h-[58px] items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-left transition-colors ${
                    isActive
                      ? 'border-[#22D3EE]/70 bg-[#22D3EE]/12'
                      : 'border-white/10 bg-[#0D1013] hover:border-white/25'
                  }`}
                >
                  <div className="min-w-0">
                    <div
                      className={`text-sm font-bold ${
                        isActive ? 'text-[#22D3EE]' : 'text-white'
                      }`}
                    >
                      {wk.title}
                    </div>
                    <div className="font-mono text-[11px] tabular-nums text-zinc-400">
                      {wk.range}
                    </div>
                  </div>
                  <div className="shrink-0 text-right font-mono text-[11px] tabular-nums">
                    <div className="font-bold text-zinc-100">{assignedCount} kişi</div>
                    <div className={otCount > 0 ? 'text-amber-300' : 'text-zinc-500'}>
                      {otCount} mesai
                    </div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Week Headcount KPI Strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div className="rounded-lg border border-indigo-400/25 bg-[#0D1013] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-300">
                1. Vardiya (00–08)
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-white">
                {weekSummary.v1} <span className="text-xs font-normal text-zinc-500">kişi</span>
              </div>
            </div>
            <div className="rounded-lg border border-[#22D3EE]/25 bg-[#0D1013] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-[#22D3EE]">
                2. Vardiya (08–16)
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-white">
                {weekSummary.v2} <span className="text-xs font-normal text-zinc-500">kişi</span>
              </div>
            </div>
            <div className="rounded-lg border border-amber-400/25 bg-[#0D1013] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-amber-300">
                3. Vardiya (16–24)
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-white">
                {weekSummary.v3} <span className="text-xs font-normal text-zinc-500">kişi</span>
              </div>
            </div>
            <div className="rounded-lg border border-emerald-400/25 bg-[#0D1013] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-300">
                Gündüz (08–18)
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-white">
                {weekSummary.g0818} <span className="text-xs font-normal text-zinc-500">kişi</span>
              </div>
            </div>
            <div className="col-span-2 sm:col-span-1 rounded-lg border border-fuchsia-400/25 bg-[#0D1013] px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-fuchsia-300">
                Planlı Mesai
              </div>
              <div className="mt-0.5 font-mono text-lg font-bold tabular-nums text-white">
                {weekSummary.overtimeCount}{' '}
                <span className="text-xs font-normal text-zinc-500">kayıt</span>
              </div>
            </div>
          </div>

          {/* Quick Populate Buttons for Next Week */}
          {activeWeekTab === 'next' && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-[#0D1013] px-3 py-2.5">
              <span className="text-xs text-zinc-400">
                Hızlı doldurma: Bu haftanın vardiyalarını önümüzdeki haftaya aktar
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleCopyFromThisWeek(true)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/12 px-3 text-xs font-bold text-[#22D3EE] hover:bg-[#22D3EE]/20"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Vardiyayı Döndür (1→2→3)</span>
                </button>
                <button
                  type="button"
                  onClick={() => handleCopyFromThisWeek(false)}
                  className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-white/15 bg-white/5 px-3 text-xs font-semibold text-zinc-200 hover:bg-white/10"
                >
                  <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Aynen Kopyala</span>
                </button>
              </div>
            </div>
          )}

          {feedback && (
            <div
              className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                feedback.kind === 'success'
                  ? 'border-emerald-500/35 bg-emerald-950/40 text-emerald-200'
                  : 'border-red-500/40 bg-red-950/40 text-red-200'
              }`}
            >
              {feedback.kind === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              )}
              <span className="flex-1">{feedback.text}</span>
              <button
                type="button"
                onClick={() => setFeedback(null)}
                aria-label="Bildirimi kapat"
                className="text-zinc-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </section>

        {/* 2. UNIFIED FORM: WEEKDAY SHIFTS + WEEKEND / EXTRA OVERTIME */}
        <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-5">
          {/* PART A: WEEKDAY SHIFTS */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="flex items-center gap-2 text-sm font-bold text-white">
                  <Users className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                  <span>
                    Hafta İçi Vardiya Dağılımı ({formatWeekdayRangeTr(activeWeekIso)})
                  </span>
                </h4>
                <p className="text-[11px] text-zinc-400">
                  Her operatör için hafta içi (Pzt–Cum) çalışacağı vardiyayı seçin.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-white/10 bg-[#0D1013] p-1">
                {DISCIPLINE_FILTERS.map((df) => (
                  <button
                    key={df.id}
                    type="button"
                    onClick={() => setDisciplineFilter(df.id)}
                    className={`min-h-[32px] rounded-md px-2.5 text-[11px] font-semibold transition-colors ${
                      disciplineFilter === df.id
                        ? 'bg-[#22D3EE] text-[#070A0D]'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {df.label}
                  </button>
                ))}
              </div>
            </div>

            {visibleOperators.length === 0 ? (
              <div className="rounded-lg border border-white/8 bg-[#0D1013] py-6 text-center text-xs text-zinc-400">
                Bu bölümde listelenecek bakım operatörü bulunamadı.
              </div>
            ) : (
              <div className="divide-y divide-white/8 rounded-xl border border-white/10 bg-[#0D1013] overflow-hidden">
                {visibleOperators.map((op) => {
                  const selectedSlot = activePlan.assignments[op.id];
                  const isAdminRow = isAdminOperator(op);
                  return (
                    <div
                      key={op.id}
                      className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-bold text-white">
                            {formatShortOperatorName(op.name)}
                          </span>
                          {isAdminRow ? (
                            <span className="inline-flex shrink-0 items-center rounded border border-amber-400/50 bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wide text-amber-300">
                              YÖNETİCİ
                            </span>
                          ) : (
                            <span className="font-mono text-[10px] uppercase text-zinc-400">
                              {op.discipline}
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 sm:w-[410px] shrink-0">
                        {SHIFT_BUTTONS.map((btn) => {
                          const isSelected = selectedSlot === btn.code;
                          return (
                            <button
                              key={btn.code}
                              type="button"
                              onClick={() => handleAssignSlot(op.id, btn.code)}
                              className={`flex min-h-[40px] flex-col items-center justify-center rounded-lg border px-1.5 py-1 text-center transition-colors ${
                                isSelected
                                  ? btn.activeClass
                                  : 'border-white/10 bg-[#14171A] text-zinc-400 hover:border-white/25 hover:text-zinc-100'
                              }`}
                            >
                              <span className="text-[11px] font-bold leading-tight">
                                {btn.short}
                              </span>
                              <span className="font-mono text-[9px] leading-tight opacity-75">
                                {btn.hours}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* PART B: WEEKEND & EXTRA OVERTIME (FREE DATE PICKER + BOTH WEEKENDS) */}
          <div className="border-t border-white/10 pt-5 space-y-3.5">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-white">
                <Clock className="h-4 w-4 text-amber-400" aria-hidden="true" />
                <span>Hafta Sonu &amp; Ek Mesai Planı (Serbest Tarih)</span>
              </h4>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Hangi hafta sekmesinde olursanız olun, bu hafta sonu, gelecek hafta sonu veya takvimden seçtiğiniz herhangi bir tarih için mesai ekleyebilirsiniz.
              </p>
            </div>

            <div className="rounded-xl border border-amber-400/25 bg-[#0D1013] p-3.5 space-y-3">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Operator Picker */}
                <div>
                  <label
                    htmlFor="ot-operator-select"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Mesai Yapacak Operatör
                  </label>
                  <select
                    id="ot-operator-select"
                    value={otOperatorId}
                    onChange={(e) => setOtOperatorId(e.target.value)}
                    className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#14171A] px-3 text-sm text-white focus:border-[#22D3EE] focus:outline-none"
                  >
                    {fieldOperators.map((op) => {
                      const slot = activePlan.assignments[op.id];
                      const slotHint = slot ? ` · ${SHIFT_SLOT_META[slot].shortLabel}` : '';
                      return (
                        <option key={op.id} value={op.id}>
                          {op.name} ({op.discipline}){slotHint}
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Free Date Picker + 4 Quick Weekend Buttons */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label
                      htmlFor="ot-date-input"
                      className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                    >
                      Mesai Tarihi &amp; Günü
                    </label>
                    <span className="font-mono text-[11px] font-bold text-amber-300">
                      {formatIsoToTrDate(otDateIso)} · {selectedOtDayLabel}
                    </span>
                  </div>

                  <input
                    id="ot-date-input"
                    type="date"
                    value={otDateIso}
                    onChange={(e) => {
                      if (e.target.value) setOtDateIso(e.target.value);
                    }}
                    className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#14171A] px-3 font-mono text-sm text-white focus:border-[#22D3EE] focus:outline-none"
                  />

                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {quickWeekendButtons.map((btn) => {
                      const active = otDateIso === btn.iso;
                      return (
                        <button
                          key={btn.iso}
                          type="button"
                          onClick={() => setOtDateIso(btn.iso)}
                          className={`flex min-h-[38px] flex-col items-center justify-center rounded-lg border px-2 py-1 text-center transition-colors ${
                            active
                              ? 'border-amber-400/75 bg-amber-500/20 text-amber-100'
                              : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25'
                          }`}
                        >
                          <span className="text-[11px] font-bold leading-tight">{btn.label}</span>
                          <span className="font-mono text-[10px] tabular-nums leading-tight opacity-80">
                            {formatIsoToShortTrDate(btn.iso)}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              {/* Overtime Shift Selector + Note + Add Button */}
              <div className="grid grid-cols-1 gap-3 md:grid-cols-12 md:items-end">
                <div className="md:col-span-6">
                  <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                    Mesai Vardiyası
                  </span>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {OVERTIME_SHIFT_BUTTONS.map((sh) => {
                      const active = otShift === sh.code;
                      return (
                        <button
                          key={sh.code}
                          type="button"
                          onClick={() => setOtShift(sh.code)}
                          className={`flex min-h-[42px] flex-col items-center justify-center rounded-lg border px-2 py-1 text-center transition-colors ${
                            active
                              ? sh.code === 'g0818'
                                ? 'border-emerald-400/70 bg-emerald-500/20 text-emerald-200'
                                : 'border-[#22D3EE]/70 bg-[#22D3EE]/20 text-[#22D3EE]'
                              : 'border-white/10 bg-[#14171A] text-zinc-300 hover:border-white/25'
                          }`}
                        >
                          <span className="text-xs font-bold leading-tight">{sh.label}</span>
                          <span className="font-mono text-[10px] leading-tight opacity-80">
                            {sh.hours}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="md:col-span-4">
                  <label
                    htmlFor="ot-note-input"
                    className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
                  >
                    Açıklama (Opsiyonel)
                  </label>
                  <input
                    id="ot-note-input"
                    type="text"
                    maxLength={80}
                    value={otNote}
                    onChange={(e) => setOtNote(e.target.value)}
                    placeholder="Ör. Pres revizyon, planlı bakım"
                    className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#14171A] px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none"
                  />
                </div>

                <div className="md:col-span-2">
                  <button
                    type="button"
                    onClick={handleAddOvertime}
                    className="inline-flex min-h-[42px] w-full items-center justify-center gap-1.5 rounded-lg bg-amber-400 px-3 text-xs font-extrabold text-[#070A0D] transition-colors hover:bg-amber-300"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    <span>Mesai Ekle</span>
                  </button>
                </div>
              </div>
            </div>

            {/* All Planned Overtime List (across both weeks & custom future dates) */}
            {allScheduledOvertime.length === 0 ? (
              <div className="rounded-lg border border-dashed border-white/10 bg-[#0D1013] px-4 py-4 text-center text-xs text-zinc-500">
                Henüz planlanmış hafta sonu / ek mesai kaydı bulunmuyor.
              </div>
            ) : (
              <div className="space-y-1.5">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-400">
                  Planlı Mesai Listesi ({allScheduledOvertime.length} kayıt)
                </div>
                <div className="divide-y divide-white/8 rounded-xl border border-amber-400/20 bg-[#0D1013] overflow-hidden">
                  {allScheduledOvertime.map(({ weekStartIso, entry }) => {
                    const dayMeta = SCHEDULE_DAY_MAP[entry.day];
                    const shiftMeta = SHIFT_SLOT_META[entry.shift];
                    const weekBadge =
                      weekStartIso === thisWeekIso
                        ? 'Bu Hafta'
                        : weekStartIso === nextWeekIso
                          ? 'Önümüzdeki Hafta'
                          : formatIsoToShortTrDate(weekStartIso);
                    return (
                      <div
                        key={entry.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                      >
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-mono font-bold tabular-nums text-amber-300">
                              {formatIsoToTrDate(entry.dateIso)} · {dayMeta?.label || entry.day}
                            </span>
                            <span className="font-mono text-[11px] font-semibold text-[#22D3EE]">
                              {shiftMeta.shortLabel} ({shiftMeta.hours})
                            </span>
                            <span className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-semibold text-zinc-300">
                              {weekBadge}
                            </span>
                          </div>
                          <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs">
                            <span className="font-bold text-white">
                              {formatShortOperatorName(entry.operatorName)}
                            </span>
                            <span className="text-zinc-400">({entry.discipline})</span>
                            {entry.note && (
                              <span className="text-zinc-400">· {entry.note}</span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveOvertime(weekStartIso, entry.id)}
                          aria-label={`${entry.operatorName} mesai kaydını kaldır`}
                          className="flex min-h-[36px] min-w-[36px] shrink-0 items-center justify-center rounded-lg text-zinc-500 hover:bg-red-500/20 hover:text-red-300"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* PART C: WEEKLY NOTE + SAVE CTA */}
          <div className="border-t border-white/10 pt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label
                htmlFor="week-plan-note"
                className="mb-1.5 block text-[11px] font-semibold uppercase tracking-wider text-zinc-400"
              >
                Haftalık Plan Notu (Rapor ve Mailde Görünür — Opsiyonel)
              </label>
              <input
                id="week-plan-note"
                type="text"
                maxLength={250}
                value={activePlan.note || ''}
                onChange={(e) => {
                  const val = e.target.value;
                  updateActiveWeekPlan((plan) => ({ ...plan, note: val }));
                }}
                placeholder="Ör. Cumartesi günü 08:00'de bakım girişi yapılacaktır."
                className="min-h-[42px] w-full rounded-lg border border-white/15 bg-[#0D1013] px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none"
              />
            </div>

            <button
              type="button"
              disabled={saving}
              onClick={() => void handleSaveSchedule()}
              className={`inline-flex min-h-[42px] shrink-0 items-center justify-center gap-2 rounded-lg px-5 text-xs font-extrabold transition-colors ${
                isDirty
                  ? 'bg-[#22D3EE] text-[#070A0D] hover:bg-[#38E1FA]'
                  : 'border border-emerald-400/35 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/25'
              } disabled:opacity-60`}
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              <span>
                {saving
                  ? 'Kaydediliyor...'
                  : isDirty
                    ? 'Vardiya Planını Kaydet'
                    : 'Kaydedildi · Tekrar Kaydet'}
              </span>
            </button>
          </div>
        </section>

        {/* 3. PRINT & EMAIL REPORT SECTION */}
        <section className="rounded-xl border border-white/10 bg-[#14171A] p-4 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h4 className="flex items-center gap-2 text-sm font-bold text-white">
                <Printer className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                <span>Vardiya &amp; Mesai Raporu — Yazdır veya Mail Gönder</span>
              </h4>
              <p className="mt-0.5 text-[11px] text-zinc-400">
                Bu hafta, önümüzdeki hafta veya 2 haftalık raporu A4 formatında yazdırabilir ya da istediğiniz e-posta adresine gönderebilirsiniz.
              </p>
            </div>
          </div>

          {/* Report Scope Selector */}
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {(
              [
                {
                  id: 'this_week' as const,
                  label: 'Bu Hafta',
                  sub: formatWeekRangeTr(thisWeekIso),
                },
                {
                  id: 'next_week' as const,
                  label: 'Önümüzdeki Hafta',
                  sub: formatWeekRangeTr(nextWeekIso),
                },
                {
                  id: 'both_weeks' as const,
                  label: '2 Haftalık Plan',
                  sub: `${formatIsoToShortTrDate(thisWeekIso)} – ${formatIsoToTrDate(getDateIsoForWeekDay(nextWeekIso, 'sun'))}`,
                },
              ]
            ).map((opt) => {
              const active = reportScope === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setReportScope(opt.id)}
                  className={`flex min-h-[50px] flex-col items-start justify-center rounded-lg border px-3 py-2 text-left transition-colors ${
                    active
                      ? 'border-[#22D3EE]/70 bg-[#22D3EE]/15 text-white'
                      : 'border-white/10 bg-[#0D1013] text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <span className={`text-xs font-bold ${active ? 'text-[#22D3EE]' : 'text-white'}`}>
                    {opt.label}
                  </span>
                  <span className="font-mono text-[10px] tabular-nums text-zinc-400">
                    {opt.sub}
                  </span>
                </button>
              );
            })}
          </div>

          {reportScope === 'next_week' && (
            <label className="flex cursor-pointer items-center gap-2 rounded-lg border border-amber-400/25 bg-amber-500/10 px-3 py-2 text-xs text-amber-100">
              <input
                type="checkbox"
                checked={includeCurrentWeekendInNextWeek}
                onChange={(e) => setIncludeCurrentWeekendInNextWeek(e.target.checked)}
                className="h-4 w-4 accent-amber-400"
              />
              <span>
                Bu hafta sonu mesaisini de ({formatIsoToShortTrDate(thisWeekSatIso)} Cmt /{' '}
                {formatIsoToShortTrDate(thisWeekSunIso)} Paz) bu rapora dahil et
              </span>
            </label>
          )}

          {/* Print / Copy / Preview Actions */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handlePrintReport}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg bg-white px-4 text-xs font-extrabold text-[#070A0D] transition-colors hover:bg-zinc-200"
            >
              <Printer className="h-4 w-4" aria-hidden="true" />
              <span>Raporu Yazdır / PDF</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyPlainText()}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-white/15 bg-[#0D1013] px-3.5 text-xs font-semibold text-zinc-200 hover:border-white/30 hover:text-white"
            >
              {copiedText ? (
                <>
                  <Check className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                  <span className="text-emerald-300">Kopyalandı</span>
                </>
              ) : (
                <>
                  <Copy className="h-4 w-4" aria-hidden="true" />
                  <span>Metin Olarak Kopyala</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowReportPreview((v) => !v)}
              className="inline-flex min-h-[42px] items-center gap-2 rounded-lg border border-white/15 bg-[#0D1013] px-3.5 text-xs font-semibold text-zinc-300 hover:border-white/30 hover:text-white"
            >
              {showReportPreview ? (
                <>
                  <EyeOff className="h-4 w-4" aria-hidden="true" />
                  <span>Önizlemeyi Gizle</span>
                </>
              ) : (
                <>
                  <Eye className="h-4 w-4" aria-hidden="true" />
                  <span>Rapor Önizle</span>
                </>
              )}
            </button>
          </div>

          {/* Inline Screen Preview */}
          {showReportPreview && (
            <div className="rounded-xl border border-white/15 bg-white p-4 text-slate-900 space-y-4">
              <div className="border-b-2 border-slate-900 pb-2">
                <div className="text-sm font-bold text-slate-900">{builtReport.subject}</div>
                <div className="text-[11px] text-slate-600">
                  Oluşturma: {formatIsoToTrDate(toLocalIsoDate(now))} · Hazırlayan:{' '}
                  {formatShortOperatorName(currentAdmin.name)}
                </div>
              </div>
              {builtReport.weekBlocks.map((block) => (
                <div key={`prev-${block.weekStartIso}`} className="space-y-2">
                  <div className="text-xs font-bold text-slate-900">
                    {block.title} ({block.rangeLabel})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-slate-900 text-white">
                          <th className="border border-slate-700 px-2.5 py-1.5 text-left">
                            Vardiya (Pzt–Cum)
                          </th>
                          <th className="border border-slate-700 px-2.5 py-1.5 text-left">
                            Operatörler
                          </th>
                          <th className="border border-slate-700 px-2.5 py-1.5 text-center w-14">
                            Kişi
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {block.shifts.map((sh) => (
                          <tr key={sh.shiftId}>
                            <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-bold whitespace-nowrap">
                              {sh.label}
                              <div className="font-mono text-[10px] font-normal text-slate-600">
                                {sh.hours}
                              </div>
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5">
                              {sh.operators.length > 0
                                ? sh.operators
                                    .map((op) => `${op.name} (${op.discipline})`)
                                    .join(', ')
                                : 'Atama yok'}
                            </td>
                            <td className="border border-slate-300 px-2.5 py-1.5 text-center font-mono font-bold">
                              {sh.operators.length}
                            </td>
                          </tr>
                        ))}
                        {block.offOperators.length > 0 && (
                          <tr>
                            <td className="border border-slate-300 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-600">
                              İzinli / Plan Dışı
                            </td>
                            <td
                              colSpan={2}
                              className="border border-slate-300 px-2.5 py-1.5 text-slate-600"
                            >
                              {block.offOperators.map((op) => op.name).join(', ')}
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>
                  <div className="text-[11px] font-bold text-amber-800 pt-1">
                    Hafta Sonu &amp; Ek Mesai ({block.overtime.length})
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full border-collapse text-xs">
                      <thead>
                        <tr className="bg-amber-100 text-amber-950">
                          <th className="border border-slate-300 px-2 py-1 text-left">Tarih / Gün</th>
                          <th className="border border-slate-300 px-2 py-1 text-left">Vardiya</th>
                          <th className="border border-slate-300 px-2 py-1 text-left">Operatör</th>
                          <th className="border border-slate-300 px-2 py-1 text-left">Açıklama</th>
                        </tr>
                      </thead>
                      <tbody>
                        {block.overtime.length === 0 ? (
                          <tr>
                            <td
                              colSpan={4}
                              className="border border-slate-300 px-2 py-2 text-center text-slate-500"
                            >
                              Planlanmış mesai yok.
                            </td>
                          </tr>
                        ) : (
                          block.overtime.map((ot) => (
                            <tr key={ot.id}>
                              <td className="border border-slate-300 px-2 py-1 whitespace-nowrap">
                                {formatIsoToTrDate(ot.dateIso)} (
                                {SCHEDULE_DAY_MAP[ot.day]?.label || ot.day})
                              </td>
                              <td className="border border-slate-300 px-2 py-1 whitespace-nowrap">
                                {SHIFT_SLOT_META[ot.shift].shortLabel} (
                                {SHIFT_SLOT_META[ot.shift].hours})
                              </td>
                              <td className="border border-slate-300 px-2 py-1 font-semibold">
                                {ot.operatorName} ({ot.discipline})
                              </td>
                              <td className="border border-slate-300 px-2 py-1 text-slate-600">
                                {ot.note || '—'}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                  {block.note && (
                    <div className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1.5 text-[11px] text-amber-950">
                      <strong>Not:</strong> {block.note}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Email Sender + Saved Emails */}
          <div className="border-t border-white/10 pt-4 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <span className="flex items-center gap-1.5 text-xs font-bold text-white">
                <Mail className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                <span>Raporu E-Posta ile Gönder</span>
              </span>
              {!sheetsWebhookUrl && onOpenSheetsSetup && (
                <button
                  type="button"
                  onClick={onOpenSheetsSetup}
                  className="text-[11px] font-semibold text-amber-300 hover:underline"
                >
                  Apps Script Kur →
                </button>
              )}
            </div>

            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                inputMode="email"
                value={emailInput}
                onChange={(e) => setEmailInput(e.target.value)}
                placeholder="ornek@firma.com (çoklu alıcı için virgül koyun)"
                aria-label="Alıcı e-posta adresi"
                className="min-h-[42px] flex-1 rounded-lg border border-white/15 bg-[#0D1013] px-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none"
              />
              <button
                type="button"
                disabled={savingEmail || !emailInput.trim()}
                onClick={() => void handleSaveEmailOnly()}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg border border-white/15 bg-[#0D1013] px-3.5 text-xs font-semibold text-zinc-200 hover:border-white/30 hover:text-white disabled:opacity-50"
              >
                <BookmarkPlus className="h-4 w-4" aria-hidden="true" />
                <span>{savingEmail ? 'Kaydediliyor...' : 'Maili Kaydet'}</span>
              </button>
              <button
                type="button"
                disabled={sendingEmail || !emailInput.trim() || !sheetsWebhookUrl}
                onClick={() => void handleSendReportEmail()}
                className="inline-flex min-h-[42px] shrink-0 items-center justify-center gap-1.5 rounded-lg bg-[#22D3EE] px-4 text-xs font-extrabold text-[#070A0D] transition-colors hover:bg-[#38E1FA] disabled:opacity-50"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
                <span>{sendingEmail ? 'Gönderiliyor...' : 'Raporu Mail Gönder'}</span>
              </button>
            </div>

            <p className="text-[11px] text-zinc-500">
              Gönderdiğiniz e-posta adresi sisteme otomatik kaydedilir; sonraki raporlarda tek dokunuşla seçebilirsiniz.
            </p>

            {/* Inline Email Status / Error Box (always visible right under Send button) */}
            {mailFeedback && (
              <div
                role="status"
                className={`flex items-start gap-2 rounded-lg border px-3 py-2.5 text-xs ${
                  mailFeedback.kind === 'success'
                    ? 'border-emerald-500/40 bg-emerald-950/45 text-emerald-200'
                    : 'border-red-500/45 bg-red-950/45 text-red-200'
                }`}
              >
                {mailFeedback.kind === 'success' ? (
                  <CheckCircle2
                    className="mt-0.5 h-4 w-4 shrink-0 text-emerald-400"
                    aria-hidden="true"
                  />
                ) : (
                  <AlertTriangle
                    className="mt-0.5 h-4 w-4 shrink-0 text-red-400"
                    aria-hidden="true"
                  />
                )}
                <div className="flex-1 space-y-1.5">
                  <div>{mailFeedback.text}</div>
                  {mailFeedback.kind === 'error' && onOpenSheetsSetup && (
                    <button
                      type="button"
                      onClick={onOpenSheetsSetup}
                      className="inline-flex min-h-[30px] items-center rounded-md border border-red-400/40 bg-red-500/15 px-2.5 text-[11px] font-bold text-red-100 hover:bg-red-500/25"
                    >
                      Mesaj &amp; Sheets Ayarlarına Git →
                    </button>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setMailFeedback(null)}
                  aria-label="Mail bildirimini kapat"
                  className="text-zinc-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            {/* Saved Emails List */}
            {draftConfig.savedEmails.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                  Kayıtlı E-Postalar ({draftConfig.savedEmails.length})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {draftConfig.savedEmails.map((savedEmail) => {
                    const isSelected = parseEmailList(emailInput).includes(savedEmail);
                    return (
                      <div
                        key={savedEmail}
                        className={`inline-flex items-center overflow-hidden rounded-lg border text-xs ${
                          isSelected
                            ? 'border-[#22D3EE]/60 bg-[#22D3EE]/15 text-[#22D3EE]'
                            : 'border-white/12 bg-[#0D1013] text-zinc-200'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handlePickSavedEmail(savedEmail)}
                          className="min-h-[34px] px-2.5 font-mono text-[11px] hover:bg-white/5"
                        >
                          {savedEmail}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteSavedEmail(savedEmail)}
                          aria-label={`${savedEmail} adresini kayıtlı listeden sil`}
                          className="flex min-h-[34px] items-center justify-center border-l border-white/10 px-2 text-zinc-500 hover:bg-red-500/20 hover:text-red-300"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        </section>
      </div>

      {/* FORMAL A4 PRINT-ONLY SHEET (visible ONLY when printing) */}
      <div className="hidden print:block shift-schedule-print-sheet text-slate-900">
        <div className="border-b-2 border-slate-900 pb-3 mb-5 flex items-end justify-between gap-4">
          <div>
            <div className="text-xl font-extrabold tracking-tight text-slate-900">
              BAKIM TAKİP — VARDİYA VE MESAİ PLANI
            </div>
            <div className="mt-1 text-xs font-medium text-slate-600">{builtReport.subject}</div>
          </div>
          <div className="text-right text-xs text-slate-600">
            <div>
              <strong>Tarih:</strong> {formatIsoToTrDate(toLocalIsoDate(now))}
            </div>
            <div>
              <strong>Hazırlayan:</strong> {formatShortOperatorName(currentAdmin.name)}
            </div>
          </div>
        </div>

        {builtReport.weekBlocks.map((block, idx) => (
          <div
            key={`print-${block.weekStartIso}`}
            className={`${idx > 0 ? 'print-page-break-before pt-2' : ''} mb-6 space-y-4`}
          >
            <div className="flex items-baseline justify-between border-b border-slate-300 pb-1.5">
              <h2 className="text-base font-bold text-slate-900">{block.title}</h2>
              <span className="font-mono text-xs font-semibold text-slate-700">
                {block.rangeLabel}
              </span>
            </div>

            <div className="print-break-inside-avoid">
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                Hafta İçi Vardiyalar ({block.weekdayRangeLabel})
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-900 text-white">
                    <th className="border border-slate-900 px-3 py-2 text-left w-48">Vardiya</th>
                    <th className="border border-slate-900 px-3 py-2 text-left">
                      Görevli Bakım Operatörleri
                    </th>
                    <th className="border border-slate-900 px-3 py-2 text-center w-16">Kişi</th>
                  </tr>
                </thead>
                <tbody>
                  {block.shifts.map((sh) => (
                    <tr key={sh.shiftId}>
                      <td className="border border-slate-400 bg-slate-50 px-3 py-2 align-top">
                        <div className="font-bold text-slate-900">{sh.label}</div>
                        <div className="font-mono text-[11px] text-slate-600">{sh.hours}</div>
                      </td>
                      <td className="border border-slate-400 px-3 py-2 align-top leading-relaxed">
                        {sh.operators.length > 0 ? (
                          sh.operators.map((op, opIdx) => (
                            <span key={op.id}>
                              <strong>{op.name}</strong>{' '}
                              <span className="text-slate-600">({op.discipline})</span>
                              {opIdx < sh.operators.length - 1 ? ', ' : ''}
                            </span>
                          ))
                        ) : (
                          <span className="text-slate-500">Atama yapılmadı</span>
                        )}
                      </td>
                      <td className="border border-slate-400 px-3 py-2 text-center font-mono font-bold align-top">
                        {sh.operators.length}
                      </td>
                    </tr>
                  ))}
                  {block.offOperators.length > 0 && (
                    <tr>
                      <td className="border border-slate-400 bg-slate-50 px-3 py-2 font-semibold text-slate-700">
                        İzinli / Plan Dışı
                      </td>
                      <td colSpan={2} className="border border-slate-400 px-3 py-2 text-slate-700">
                        {block.offOperators.map((op) => op.name).join(', ')}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="print-break-inside-avoid">
              <div className="mb-1.5 text-xs font-bold uppercase tracking-wider text-slate-700">
                Hafta Sonu &amp; Ek Mesai Listesi
              </div>
              <table className="w-full border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-200 text-slate-900">
                    <th className="border border-slate-400 px-2.5 py-2 text-left">Tarih / Gün</th>
                    <th className="border border-slate-400 px-2.5 py-2 text-left">Vardiya</th>
                    <th className="border border-slate-400 px-2.5 py-2 text-left">Operatör</th>
                    <th className="border border-slate-400 px-2.5 py-2 text-left">Bölüm</th>
                    <th className="border border-slate-400 px-2.5 py-2 text-left">Açıklama</th>
                  </tr>
                </thead>
                <tbody>
                  {block.overtime.length === 0 ? (
                    <tr>
                      <td
                        colSpan={5}
                        className="border border-slate-400 px-3 py-2.5 text-center text-slate-500"
                      >
                        Bu hafta için planlanmış hafta sonu / ek mesai bulunmuyor.
                      </td>
                    </tr>
                  ) : (
                    block.overtime.map((ot) => (
                      <tr key={ot.id}>
                        <td className="border border-slate-400 px-2.5 py-2 whitespace-nowrap font-mono">
                          <strong>{formatIsoToTrDate(ot.dateIso)}</strong> (
                          {SCHEDULE_DAY_MAP[ot.day]?.label || ot.day})
                        </td>
                        <td className="border border-slate-400 px-2.5 py-2 whitespace-nowrap">
                          {SHIFT_SLOT_META[ot.shift].shortLabel} ({SHIFT_SLOT_META[ot.shift].hours})
                        </td>
                        <td className="border border-slate-400 px-2.5 py-2 font-bold">
                          {ot.operatorName}
                        </td>
                        <td className="border border-slate-400 px-2.5 py-2">{ot.discipline}</td>
                        <td className="border border-slate-400 px-2.5 py-2 text-slate-700">
                          {ot.note || '—'}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {block.note && (
              <div className="print-break-inside-avoid rounded border border-slate-400 bg-slate-50 px-3 py-2 text-xs text-slate-800">
                <strong>Haftalık Not:</strong> {block.note}
              </div>
            )}
          </div>
        ))}

        {/* Print Signature Footer */}
        <div className="print-break-inside-avoid mt-8 grid grid-cols-2 gap-12 pt-6 border-t border-slate-300 text-xs text-slate-700">
          <div>
            <div className="font-bold text-slate-900">Hazırlayan</div>
            <div className="mt-1">{formatShortOperatorName(currentAdmin.name)}</div>
            <div className="mt-8 border-t border-slate-400 pt-1 text-[10px] text-slate-500">
              İmza
            </div>
          </div>
          <div>
            <div className="font-bold text-slate-900">Onaylayan</div>
            <div className="mt-1 text-slate-500">Bakım Yönetimi</div>
            <div className="mt-8 border-t border-slate-400 pt-1 text-[10px] text-slate-500">
              İmza
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
