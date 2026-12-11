import { ArrowDown, ArrowUp, Plus, Trash2, X } from 'lucide-react';
import { useState } from 'react';
import { ACTOR_ROLES, WORKFLOW_STATUSES } from '../data/defaultPlan';
import type { ActorRole, FlowStep, SimulationState, WorkflowStatus } from '../types/flow';

interface StepInspectorProps {
  step: FlowStep | null;
  stepIndex: number;
  totalSteps: number;
  simulation: SimulationState;
  activeSimStep: FlowStep | null;
  onUpdateStep: (updated: FlowStep) => void;
  onMoveStep: (id: string, direction: 'up' | 'down') => void;
  onDeleteStep: (id: string) => void;
}

export function StepInspector({
  step,
  stepIndex,
  totalSteps,
  simulation,
  activeSimStep,
  onUpdateStep,
  onMoveStep,
  onDeleteStep,
}: StepInspectorProps) {
  const [newFieldText, setNewFieldText] = useState('');

  if (!step) {
    return (
      <aside className="flex w-full flex-col border-t border-slate-200 bg-white p-6 lg:w-96 lg:border-t-0 lg:border-l">
        <h2 className="text-sm font-semibold text-slate-900">Adım Düzenleyici</h2>
        <p className="mt-2 text-sm text-slate-600">
          Sol taraftaki akış şemasından bir adım seçerek başlığını, sorumlu rolünü, form alanlarını veya aktiflik durumunu düzenleyebilirsiniz.
        </p>
      </aside>
    );
  }

  const handleAddField = () => {
    const trimmed = newFieldText.trim();
    if (!trimmed) return;
    onUpdateStep({
      ...step,
      fields: [...step.fields, trimmed],
    });
    setNewFieldText('');
  };

  const handleRemoveField = (indexToRemove: number) => {
    onUpdateStep({
      ...step,
      fields: step.fields.filter((_, idx) => idx !== indexToRemove),
    });
  };

  const variationStatusMap = {
    close: 'Kapandı',
    urgent: 'Acil Geçiş / Duraklatıldı',
    part: 'Parça Bekliyor',
    external: 'Dış Servis Bekliyor',
    shift: 'Vardiya Devri',
    helper: 'Müdahalede',
    handover: 'Arıza Devri',
    planned: 'Planlı Bakım',
    'helper-exit': 'Müdahalede',
    'part-arrived': 'Yedek Parça Geldi',
    'external-arrived': 'Dış Servis Geldi',
  } as const;

  const simulatedStatus = simulation.activeVariation
    ? variationStatusMap[simulation.activeVariation]
    : activeSimStep?.status ?? 'Açık';

  const isClaimed =
    activeSimStep &&
    activeSimStep.id !== 'step-login' &&
    activeSimStep.id !== 'step-incoming' &&
    activeSimStep.id !== 'step-alert' &&
    activeSimStep.id !== 'step-fault-board';
  const isPausedByVariation =
    (simulation.activeVariation !== null &&
      simulation.activeVariation !== 'helper' &&
      simulation.activeVariation !== 'helper-exit') ||
    activeSimStep?.id === 'step-resume';
  const isClosed =
    activeSimStep?.id === 'step-close' && !simulation.operatorLocked && simulatedStatus === 'Kapandı';

  const helperList = Array.from({ length: simulation.helpersCount }, (_, idx) =>
    idx === 0 ? 'Ali Kaya (Elektrik)' : `Yardımcı Op. #${idx + 1}`,
  );

  const simulatedDocPreview = {
    belgeYolu: 'arizalar/r4xPRqceJGeusOfkXUEc',
    machine: 'HAAS CNC VF4 / 2',
    costCenter: '351321-4',
    qrKodu: 'HAAS CNC VF4 / 2-351321-4',
    jobType: 'MEKANİK ARIZA',
    ekranGorunumu: 'Bugünün Arızası (Üstte Belirgin) · Eskiler jobType Gruplu',
    formMesajiTumOplarGorur: 'Hidrolik basınç uyarısı veriyor, acil kontrol gerekli',
    preAssignedTo: simulation.adminAssignedTo,
    ekipSohbetMesajSayisi: simulation.chatMessagesCount,
    status: simulatedStatus,
    operatörKilidi: simulation.operatorLocked ? 'KİLİTLİ (Başka arıza açamaz)' : 'BOŞTA (Yeni QR okutabilir)',
    assignedTo: isClaimed && !isPausedByVariation && !isClosed ? 'Mehmet Demir (Mekanik)' : null,
    startedAt: isClaimed && !isPausedByVariation && !isClosed ? '22 Ekim 2026, 08:24:00 UTC+3' : null,
    helpers: isClaimed && !isPausedByVariation && !isClosed ? helperList : [],
    interventions: isClaimed
      ? [
          {
            operator: 'Mehmet Demir',
            role: 'Ana Operatör',
            minutes: isPausedByVariation ? 12 : 18,
            exitReason: isClosed
              ? 'Arızayı Kapat'
              : isPausedByVariation
                ? simulatedStatus
                : 'Devam Ediyor',
          },
          ...(simulation.helpersCount > 0 || isClosed
            ? [
                {
                  operator: 'Ali Kaya',
                  role: 'Yardımcı',
                  minutes: 9,
                  exitReason: isClosed ? 'Ana Op. ile Kapandı' : 'Aktif Yardımcı',
                },
              ]
            : []),
        ]
      : [],
    operatorDurationSummary: isClaimed
      ? {
          'Mehmet Demir': isPausedByVariation ? 12 : 18,
          ...(simulation.helpersCount > 0 || isClosed ? { 'Ali Kaya': 9 } : {}),
        }
      : {},
    responseMinutes: isClaimed ? 4 : null,
    totalDowntimeMinutes: isClosed ? 22 : isClaimed ? 18 : 0,
    resolvedData: isClosed
      ? {
          faultReason: 'PARÇA AŞINMA',
          downtimeReason: 'MAKİNE ARIZA',
          workDone: 'Hidrolik valf contası değiştirildi ve test edildi.',
          replacedParts: 'Valf Contası 24mm',
          closedBy: 'Mehmet Demir',
        }
      : null,
    googleSheetsHedef: isClosed
      ? {
          dosya: 'ariza-takip-sistemi / ariza-giris (A-P)',
          referansSekme: 'veri',
          bakimLoguSutunI:
            'MEHMET DEMİR - ARIZAYI KAPATTI (18 dk)\nALİ KAYA - YARDIMI TAMAMLADI (9 dk)',
          sutunM_durusNedeni: 'MAKİNE ARIZA',
          sutunN_yapilanBakim: 'PARÇA AŞINMA',
          sutunP_degisenParca: 'Valf Contası 24mm',
          islem: 'ariza-giris’e yaz → 200 OK → Firestore’dan deleteDoc',
        }
      : 'Kapanışta ariza-giris (A-P) sekmesine kopyalanıp Firestore’dan silinecek',
  };

  return (
    <aside className="flex w-full shrink-0 flex-col overflow-y-auto border-t border-slate-200 bg-white lg:w-96 lg:border-t-0 lg:border-l">
      <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4">
        <div>
          <span className="font-mono text-xs font-semibold tabular-nums text-slate-500">
            Adım {String(stepIndex + 1).padStart(2, '0')} / {String(totalSteps).padStart(2, '0')}
          </span>
          <h2 className="text-sm font-semibold text-slate-900">Adım Detayı & Düzenleme</h2>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={stepIndex === 0}
            onClick={() => onMoveStep(step.id, 'up')}
            title="Yukarı taşı"
            aria-label="Adımı yukarı taşı"
            className="rounded-md border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-35"
          >
            <ArrowUp className="h-4 w-4" />
          </button>
          <button
            type="button"
            disabled={stepIndex === totalSteps - 1}
            onClick={() => onMoveStep(step.id, 'down')}
            title="Aşağı taşı"
            aria-label="Adımı aşağı taşı"
            className="rounded-md border border-slate-200 p-1.5 text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900 disabled:opacity-35"
          >
            <ArrowDown className="h-4 w-4" />
          </button>
        </div>
      </div>

      <div className="flex-1 space-y-5 p-5">
        <div className="flex items-center justify-between border-b border-slate-100 pb-4">
          <div>
            <div className="text-xs font-medium text-slate-900">Akışta Aktif</div>
            <div className="text-xs text-slate-500">
              İstemediğiniz adımı silmeden pasife alabilirsiniz
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={step.enabled}
            onClick={() => onUpdateStep({ ...step, enabled: !step.enabled })}
            className={`relative inline-flex h-6 w-11 shrink-0 items-center rounded-full transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
              step.enabled ? 'bg-blue-700' : 'bg-slate-300'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full bg-white transition-transform ${
                step.enabled ? 'translate-x-6' : 'translate-x-1'
              }`}
            />
          </button>
        </div>

        <div>
          <label htmlFor="step-title" className="block text-xs font-medium text-slate-700">
            Adım Başlığı
          </label>
          <input
            id="step-title"
            type="text"
            value={step.title}
            onChange={(e) => onUpdateStep({ ...step, title: e.target.value })}
            className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="step-role" className="block text-xs font-medium text-slate-700">
              Sorumlu Rol
            </label>
            <select
              id="step-role"
              value={step.role}
              onChange={(e) => onUpdateStep({ ...step, role: e.target.value as ActorRole })}
              className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            >
              {ACTOR_ROLES.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="step-status" className="block text-xs font-medium text-slate-700">
              Kayıt Durumu
            </label>
            <select
              id="step-status"
              value={step.status}
              onChange={(e) =>
                onUpdateStep({ ...step, status: e.target.value as WorkflowStatus })
              }
              className="mt-1.5 w-full rounded-md border border-slate-200 bg-white px-2.5 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
            >
              {WORKFLOW_STATUSES.map((status) => (
                <option key={status} value={status}>
                  {status}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div>
          <label htmlFor="step-summary" className="block text-xs font-medium text-slate-700">
            Adım Açıklaması
          </label>
          <textarea
            id="step-summary"
            rows={2}
            value={step.summary}
            onChange={(e) => onUpdateStep({ ...step, summary: e.target.value })}
            className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        <div>
          <div className="text-xs font-medium text-slate-700">
            Bu Adımdaki Alanlar / Kontroller
          </div>
          <ul className="mt-2 space-y-1.5">
            {step.fields.map((field, idx) => (
              <li
                key={idx}
                className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs text-slate-800"
              >
                <span className="truncate">{field}</span>
                <button
                  type="button"
                  onClick={() => handleRemoveField(idx)}
                  aria-label={`Alanı kaldır: ${field}`}
                  className="text-slate-400 transition-colors hover:text-red-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>

          <div className="mt-2 flex gap-2">
            <input
              type="text"
              value={newFieldText}
              onChange={(e) => setNewFieldText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleAddField();
                }
              }}
              placeholder="Yeni alan veya kontrol ekle..."
              className="flex-1 rounded-md border border-slate-200 px-3 py-1.5 text-xs text-slate-900 focus:border-blue-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={handleAddField}
              className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 transition-colors hover:bg-slate-50 whitespace-nowrap shrink-0"
            >
              <Plus className="h-3.5 w-3.5" />
              Ekle
            </button>
          </div>
        </div>

        <div>
          <label htmlFor="step-notes" className="block text-xs font-medium text-slate-700">
            Toplantı / Uygulama Notu
          </label>
          <textarea
            id="step-notes"
            rows={2}
            value={step.notes}
            onChange={(e) => onUpdateStep({ ...step, notes: e.target.value })}
            className="mt-1.5 w-full rounded-md border border-slate-200 px-3 py-2 text-xs text-slate-700 focus:border-blue-600 focus:outline-none focus:ring-2 focus:ring-blue-600/15"
          />
        </div>

        {simulation.active && (
          <div className="border-t border-slate-200 pt-4">
            <div className="text-xs font-semibold text-slate-900">
              Canlı Simülasyon Belge Durumu
            </div>
            <pre className="mt-2 overflow-x-auto rounded-md border border-slate-200 bg-slate-900 p-3 font-mono text-xs leading-relaxed text-slate-100">
              {JSON.stringify(simulatedDocPreview, null, 2)}
            </pre>
            {simulation.log.length > 0 && (
              <ul className="mt-2.5 space-y-1 text-xs text-slate-600">
                {simulation.log.slice(-4).map((entry, idx) => (
                  <li key={idx} className="font-mono text-[11px] tabular-nums">
                    {entry}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        <div className="border-t border-slate-200 pt-4">
          <button
            type="button"
            disabled={totalSteps <= 1}
            onClick={() => onDeleteStep(step.id)}
            className="inline-flex w-full items-center justify-center gap-2 rounded-md border border-red-200 bg-white px-3 py-2 text-xs font-medium text-red-700 transition-colors hover:bg-red-50 disabled:opacity-40 whitespace-nowrap"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Bu Adımı Akıştan Kaldır
          </button>
        </div>
      </div>
    </aside>
  );
}
