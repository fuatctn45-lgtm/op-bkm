import {
  ArrowDown,
  ArrowRight,
  CornerUpLeft,
  GitBranch,
  Lock,
  LockOpen,
  PauseCircle,
  Users,
} from 'lucide-react';
import { STATUS_COLORS } from '../data/defaultPlan';
import type {
  FlowStep,
  LayoutOrientation,
  SimulationDecisionType,
  SimulationState,
} from '../types/flow';

interface FlowchartCanvasProps {
  steps: FlowStep[];
  selectedStepId: string | null;
  orientation: LayoutOrientation;
  simulation: SimulationState;
  onSelectStep: (id: string) => void;
  onSimulateDecision: (type: SimulationDecisionType) => void;
}

const VARIATION_BUTTON_MAP: Record<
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
  | 'external-arrived',
  SimulationDecisionType
> = {
  close: 'var-finish',
  urgent: 'var-urgent',
  part: 'var-part',
  external: 'var-external',
  shift: 'var-shift',
  helper: 'var-helper',
  handover: 'var-handover',
  planned: 'var-planned',
  'helper-exit': 'var-helper-leave',
  'part-arrived': 'res-part-arrived',
  'external-arrived': 'res-external-arrived',
};

export function FlowchartCanvas({
  steps,
  selectedStepId,
  orientation,
  simulation,
  onSelectStep,
  onSimulateDecision,
}: FlowchartCanvasProps) {
  const activeSteps = steps.filter((step) => step.enabled);
  const currentActiveStep =
    simulation.active && activeSteps[simulation.currentStepIndex]
      ? activeSteps[simulation.currentStepIndex]
      : null;

  const isHorizontal = orientation === 'horizontal';

  return (
    <div className="blueprint-grid flex-1 overflow-auto p-6 md:p-10">
      <div className={`mx-auto ${isHorizontal ? 'min-w-max py-6' : 'max-w-3xl'}`}>
        <div className="mb-8 flex flex-wrap items-baseline justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-xl font-bold tracking-tight text-slate-900">
              Bakım Operatörü Müdahale ve Arıza Kapatma Akışı
            </h1>
            <p className="mt-1 text-sm text-slate-600">
              <span>arizabildirim-89dfa</span>
              <span aria-hidden="true" className="mx-2 text-slate-400">·</span>
              <span className="font-mono text-xs text-slate-700">arizalar</span>
              <span aria-hidden="true" className="mx-2 text-slate-400">·</span>
              <span className="tabular-nums">{activeSteps.length} aktif adım</span>
              <span aria-hidden="true" className="mx-2 text-slate-400">·</span>
              <span className="font-medium text-slate-700">Tek Aktif İş Kilidi</span>
              {steps.length > activeSteps.length && (
                <>
                  <span aria-hidden="true" className="mx-2 text-slate-400">·</span>
                  <span className="tabular-nums text-slate-500">
                    {steps.length - activeSteps.length} pasif
                  </span>
                </>
              )}
            </p>
          </div>
          <p className="text-xs text-slate-500">
            Düzenlemek için herhangi bir adıma tıklayın
          </p>
        </div>

        <div
          aria-label="Hızlı adım geçişi"
          className="mb-6 flex flex-wrap items-center gap-1.5"
        >
          {steps.map((step, idx) => {
            const isSelected = step.id === selectedStepId;
            return (
              <button
                key={step.id}
                type="button"
                onClick={() => {
                  onSelectStep(step.id);
                  document
                    .getElementById(`flow-card-${step.id}`)
                    ?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                }}
                className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700 hover:border-slate-400 hover:text-slate-900'
                }`}
              >
                <span className="font-mono font-semibold tabular-nums">
                  {String(idx + 1).padStart(2, '0')}
                </span>
                <span className="max-w-[140px] truncate">{step.title}</span>
              </button>
            );
          })}
        </div>

        <div
          className={
            isHorizontal
              ? 'flex items-start gap-0'
              : 'flex flex-col items-center'
          }
        >
          {steps.map((step, index) => {
            const isSelected = step.id === selectedStepId;
            const isSimCurrent = currentActiveStep?.id === step.id;
            const statusStyle = STATUS_COLORS[step.status];
            const stepNumber = String(index + 1).padStart(2, '0');
            const isLast = index === steps.length - 1;

            return (
              <div
                key={step.id}
                id={`flow-card-${step.id}`}
                className={
                  isHorizontal
                    ? 'flex items-start'
                    : 'flex w-full flex-col items-center'
                }
              >
                <div className={isHorizontal ? 'w-80 shrink-0' : 'w-full max-w-xl'}>
                  <button
                    type="button"
                    onClick={() => onSelectStep(step.id)}
                    className={`group relative w-full rounded-lg border bg-white p-5 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-600 focus-visible:ring-offset-2 ${
                      !step.enabled
                        ? 'border-dashed border-slate-300 bg-slate-50/80 opacity-60 hover:opacity-85'
                        : isSimCurrent
                          ? 'border-blue-600 ring-2 ring-blue-600/20'
                          : isSelected
                            ? 'border-slate-900 ring-1 ring-slate-900/15'
                            : 'border-slate-200 hover:border-slate-400'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-3 text-xs">
                      <div className="flex items-center gap-2 text-slate-500">
                        <span className="font-mono font-semibold tabular-nums text-slate-900">
                          {stepNumber}
                        </span>
                        <span aria-hidden="true" className="text-slate-300">/</span>
                        <span className="font-medium text-slate-700">{step.role}</span>
                      </div>

                      <div className="flex items-center gap-2">
                        {!step.enabled && (
                          <span className="inline-flex items-center gap-1 text-slate-500">
                            <PauseCircle className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>Pasif</span>
                          </span>
                        )}
                        <span className={`font-medium ${statusStyle.text}`}>
                          {step.status}
                        </span>
                      </div>
                    </div>

                    <h2 className="mt-2.5 text-base font-semibold text-slate-900">
                      {step.title}
                    </h2>

                    <p className="mt-1.5 text-sm leading-relaxed text-slate-600">
                      {step.summary}
                    </p>

                    {step.fields.length > 0 && (
                      <ul className="mt-4 space-y-1 border-t border-slate-100 pt-3 text-xs text-slate-600">
                        {step.fields.map((field, fIdx) => (
                          <li key={fIdx} className="flex items-baseline gap-2">
                            <span aria-hidden="true" className="font-mono text-slate-400">
                              —
                            </span>
                            <span>{field}</span>
                          </li>
                        ))}
                      </ul>
                    )}

                    {isSimCurrent && (
                      <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-blue-100 pt-3 text-xs font-medium text-blue-700">
                        <span>
                          Simülasyon: HAAS CNC VF4 / 2 (351321-4)
                        </span>
                        <span className="inline-flex items-center gap-1 font-mono text-[11px] text-slate-700">
                          {simulation.operatorLocked ? (
                            <>
                              <Lock className="h-3 w-3 text-amber-700" aria-hidden="true" />
                              <span>Op. Kilitli</span>
                            </>
                          ) : (
                            <>
                              <LockOpen className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                              <span>Op. Boşta</span>
                            </>
                          )}
                        </span>
                      </div>
                    )}
                  </button>

                  {step.enabled && step.variations && step.variations.length > 0 && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-white/95 p-4">
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-800">
                        <div className="flex items-center gap-2">
                          <GitBranch className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                          <span>
                            {step.id === 'step-resume'
                              ? 'Beklemeden Çıkış & Geliş Tetikleyicileri'
                              : 'Saha Varyasyonları & Tek İş Kilidi Kuralları'}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] font-normal text-slate-500">
                          {step.variations.length} senaryo
                        </span>
                      </div>

                      <div className="mt-3 divide-y divide-slate-100 border-t border-slate-100">
                        {step.variations.map((variation) => {
                          const isCurrentVar =
                            isSimCurrent && simulation.activeVariation === variation.id;
                          const varStatusStyle = STATUS_COLORS[variation.targetStatus];

                          return (
                            <div
                              key={variation.id}
                              className={`py-2.5 first:pt-3 last:pb-0 ${
                                isCurrentVar ? 'rounded bg-blue-50/60 px-2 -mx-2' : ''
                              }`}
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="text-xs font-semibold text-slate-900">
                                  {variation.label}
                                </span>
                                <div className="flex items-center gap-2 text-[11px]">
                                  <span className={`font-medium ${varStatusStyle.text}`}>
                                    {variation.targetStatus}
                                  </span>
                                  <span aria-hidden="true" className="text-slate-300">·</span>
                                  <span
                                    className={`inline-flex items-center gap-1 font-medium ${
                                      variation.unlocksOperator
                                        ? 'text-emerald-700'
                                        : 'text-blue-700'
                                    }`}
                                  >
                                    {variation.badgeText ? (
                                      <span>{variation.badgeText}</span>
                                    ) : variation.unlocksOperator ? (
                                      <>
                                        <LockOpen className="h-3 w-3" aria-hidden="true" />
                                        <span>Kilit Açılır</span>
                                      </>
                                    ) : (
                                      <>
                                        <Users className="h-3 w-3" aria-hidden="true" />
                                        <span>Yardımcı Katılır</span>
                                      </>
                                    )}
                                  </span>
                                </div>
                              </div>
                              <p className="mt-1 text-xs leading-relaxed text-slate-600">
                                {variation.effect}
                              </p>

                              {isSimCurrent && (
                                <div className="mt-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onSimulateDecision(VARIATION_BUTTON_MAP[variation.id])
                                    }
                                    className="rounded border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-medium text-slate-800 transition-colors hover:border-blue-400 hover:bg-blue-50 whitespace-nowrap"
                                  >
                                    Bu Varyasyonu Simüle Et
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>

                      {isSimCurrent && step.id === 'step-repair' && (
                        <div className="mt-3 flex justify-end border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('var-finish')}
                            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            Onarımı Bitir — Kapatma Adımına Geç →
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {step.enabled && step.closingForm && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-white/95 p-4">
                      <div className="flex items-center justify-between gap-2 text-xs font-semibold text-slate-900">
                        <span>Kapanış Zorunlu Soruları & Form Alanları</span>
                        <span className="font-mono text-[11px] font-normal text-emerald-700">
                          resolvedData
                        </span>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-4 border-t border-slate-100 pt-3 sm:grid-cols-2">
                        <div>
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                            1. ARIZA NEDENİ (Zorunlu)
                          </div>
                          <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-600">
                            {step.closingForm.faultReasons.map((reason) => (
                              <li key={reason}>· {reason}</li>
                            ))}
                          </ul>
                        </div>

                        <div className="sm:border-l sm:border-slate-100 sm:pl-4">
                          <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-700">
                            2. DURUŞ NEDENİ (Zorunlu)
                          </div>
                          <ul className="mt-1.5 space-y-0.5 font-mono text-[11px] text-slate-600">
                            {step.closingForm.downtimeReasons.map((reason) => (
                              <li key={reason}>· {reason}</li>
                            ))}
                          </ul>

                          <div className="mt-4 border-t border-slate-100 pt-3 space-y-2">
                            <div>
                              <div className="text-[11px] font-semibold text-slate-800">
                                3. Yapılan İşin Açıklaması (Zorunlu)
                              </div>
                              <p className="text-[11px] text-slate-500">
                                Uygulanan onarım ve kontrol özeti
                              </p>
                            </div>
                            <div>
                              <div className="text-[11px] font-semibold text-slate-800">
                                4. Değişen Parça (Varsa)
                              </div>
                              <p className="text-[11px] text-slate-500">
                                Kullanılan / değiştirilen yedek parça adı ve adedi
                              </p>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

                  {step.enabled && step.decision && (
                    <div className="mt-3 rounded-lg border border-slate-200 bg-white/95 p-4">
                      <div className="flex items-center gap-2 text-xs font-semibold text-slate-800">
                        <GitBranch className="h-3.5 w-3.5 text-blue-700" aria-hidden="true" />
                        <span>Karar Noktası: {step.decision.question}</span>
                      </div>

                      <div className="mt-3 grid grid-cols-1 gap-3 border-t border-slate-100 pt-3 sm:grid-cols-2">
                        <div>
                          <div className="text-xs font-semibold text-slate-900">
                            {step.decision.yesLabel}
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {step.decision.yesAction}
                          </p>
                        </div>
                        <div className="sm:border-l sm:border-slate-100 sm:pl-3">
                          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900">
                            {step.decision.loopBackToStepId && (
                              <CornerUpLeft className="h-3 w-3 text-amber-700" aria-hidden="true" />
                            )}
                            <span>{step.decision.noLabel}</span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-600">
                            {step.decision.noAction}
                          </p>
                        </div>
                      </div>

                      {isSimCurrent && step.id === 'step-login' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('pin-invalid')}
                            className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-100 whitespace-nowrap shrink-0"
                          >
                            Hatalı Şifre (Engelle)
                          </button>
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('pin-valid')}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                          >
                            Op. Şifresi — Mehmet Demir →
                          </button>
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('pin-admin')}
                            className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            Admin Şifresi — Admin Sayfası →
                          </button>
                        </div>
                      )}

                      {isSimCurrent && step.id === 'step-claim' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('lock-blocked')}
                            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
                          >
                            Aktif İşi Var (Engelle)
                          </button>
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('qr-mismatch')}
                            className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-100 whitespace-nowrap shrink-0"
                          >
                            Yanlış QR (Uyarı)
                          </button>
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('qr-match')}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                          >
                            QR Okut — Bakımı Başlat →
                          </button>
                        </div>
                      )}

                      {isSimCurrent && step.id === 'step-resume' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('res-resume-qr')}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                          >
                            QR Okut — Müdahaleye Devam Et ↺
                          </button>
                        </div>
                      )}

                      {isSimCurrent && step.id === 'step-close' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('approve-no')}
                            className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 transition-colors hover:bg-amber-100 whitespace-nowrap shrink-0"
                          >
                            Sorun Devam Ediyor (Müdahaleye Dön)
                          </button>
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('approve-yes')}
                            className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0"
                          >
                            Arızayı Kapat & Kilitleri Aç
                          </button>
                        </div>
                      )}

                      {isSimCurrent && step.id === 'step-helpers' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('var-helper')}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                          >
                            QR ile Yardımcı Giriş Yap (+1)
                          </button>
                          <button
                            type="button"
                            disabled={simulation.helpersCount === 0}
                            onClick={() => onSimulateDecision('var-helper-leave')}
                            className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 transition-colors hover:bg-slate-50 disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            Yardımcı Bağımsız Çıkış Yap (-1)
                          </button>
                        </div>
                      )}

                      {isSimCurrent && step.id === 'step-admin-panel' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('admin-assign')}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                          >
                            Planlı Bakım / Arızaya Görevli Ata
                          </button>
                        </div>
                      )}

                      {isSimCurrent && step.id === 'step-messaging' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('chat-send')}
                            className="rounded-md bg-blue-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-blue-800 whitespace-nowrap shrink-0"
                          >
                            Operatör Mesajı Gönder (+1)
                          </button>
                          <button
                            type="button"
                            disabled={simulation.chatMessagesCount === 0}
                            onClick={() => onSimulateDecision('admin-delete-msg')}
                            className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-100 disabled:opacity-40 whitespace-nowrap shrink-0"
                          >
                            Admin Mesajı Sil (-1)
                          </button>
                        </div>
                      )}

                      {isSimCurrent && step.id === 'step-sheets-archive' && (
                        <div className="mt-3 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('sheets-fail')}
                            className="rounded-md border border-red-300 bg-red-50 px-3 py-1.5 text-xs font-medium text-red-800 transition-colors hover:bg-red-100 whitespace-nowrap shrink-0"
                          >
                            Sheets Hatası (Silme, Koru)
                          </button>
                          <button
                            type="button"
                            onClick={() => onSimulateDecision('sheets-ok')}
                            className="rounded-md bg-emerald-700 px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-emerald-800 whitespace-nowrap shrink-0"
                          >
                            Sheets’e Yazıldı → Firestore’dan Sil
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {!isLast && (
                  <div
                    aria-hidden="true"
                    className={
                      isHorizontal
                        ? 'flex h-32 w-12 shrink-0 items-center justify-center text-slate-400'
                        : 'flex h-10 flex-col items-center justify-center text-slate-400'
                    }
                  >
                    {isHorizontal ? (
                      <div className="flex items-center">
                        <div className="h-px w-6 bg-slate-300" />
                        <ArrowRight className="h-4 w-4 -ml-1 text-slate-400" />
                      </div>
                    ) : (
                      <div className="flex flex-col items-center">
                        <div className="h-5 w-px bg-slate-300" />
                        <ArrowDown className="h-4 w-4 -mt-1 text-slate-400" />
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
