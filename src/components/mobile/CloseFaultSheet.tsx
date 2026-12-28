import { AlertTriangle, CheckCircle2, FileSpreadsheet, Users, X } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import {
  ARCHIVE_SHEET_NAME,
  buildBakimLoguText,
  formatTrDateAndTime,
  formatTrDuration,
} from '../../lib/googleSheets';
import {
  buildClosingEntriesPreview,
  DEFAULT_LOG_DURATION_SETTINGS,
  formatShortOperatorName,
  sameOperatorName,
  type CloseFaultInput,
} from '../../lib/maintenanceService';
import type {
  FaultRecord,
  LogDurationSettings,
  MaintenanceOperator,
  ReferenceLists,
} from '../../types/app';

interface CloseFaultSheetProps {
  fault: FaultRecord;
  operator: MaintenanceOperator;
  referenceLists: ReferenceLists;
  hasSheetsWebhook: boolean;
  logSettings?: LogDurationSettings;
  closeMode?: 'fault' | 'planned';
  requiresMultiApprovalTeam?: string[];
  onConfirmClose: (input: CloseFaultInput) => Promise<void>;
  onCancel: () => void;
}

export function CloseFaultSheet({
  fault,
  operator,
  referenceLists,
  hasSheetsWebhook,
  logSettings = DEFAULT_LOG_DURATION_SETTINGS,
  closeMode = 'fault',
  requiresMultiApprovalTeam,
  onConfirmClose,
  onCancel,
}: CloseFaultSheetProps) {
  const isPlannedClose = closeMode === 'planned';
  const multiTeam = Array.isArray(requiresMultiApprovalTeam) && requiresMultiApprovalTeam.length >= 2
    ? requiresMultiApprovalTeam
    : [];
  const isMultiApproval = multiTeam.length >= 2;
  const autoPlannedDescription = `${fault.machine} makinesine ${operator.name} tarafından planlı bakım yapıldı.`;

  const [faultReason, setFaultReason] = useState(isPlannedClose ? 'PLANLI BAKIM' : '');
  const [downtimeReason, setDowntimeReason] = useState(isPlannedClose ? 'PLANLI BAKIM' : '');
  const [workDone, setWorkDone] = useState(isPlannedClose ? autoPlannedDescription : '');
  const [replacedParts, setReplacedParts] = useState('');
  const [step, setStep] = useState<'form' | 'confirm'>(isPlannedClose ? 'confirm' : 'form');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const preview = buildClosingEntriesPreview(fault, operator.name, logSettings);

  const handleGoToConfirm = (e: FormEvent) => {
    e.preventDefault();
    if (!faultReason) {
      setError('Lütfen 1. soru olan ARIZA NEDENİ seçimini yapın.');
      return;
    }
    if (!downtimeReason) {
      setError('Lütfen 2. soru olan DURUŞ NEDENİ seçimini yapın.');
      return;
    }
    if (workDone.trim().length < 3) {
      setError('Lütfen yapılan işin açıklamasını yazın.');
      return;
    }
    setError(null);
    setStep('confirm');
  };

  const handleFinalArchive = async () => {
    setSubmitting(true);
    setError(null);
    try {
      await onConfirmClose({
        faultReason,
        downtimeReason,
        workDone: workDone.trim(),
        replacedParts: replacedParts.trim(),
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Arıza kapatma sırasında bir hata oluştu. Lütfen tekrar deneyin.',
      );
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="close-fault-title"
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-white/10 bg-[#14171A] text-zinc-100 shadow-2xl sm:rounded-2xl">
        <div className="shrink-0 border-b border-white/10 px-4 sm:px-5 pt-3 pb-3.5">
          <div className="mx-auto mb-3 h-1.5 w-10 rounded-full bg-zinc-700 sm:hidden" />
          <div className="flex items-start justify-between gap-3">
            <div>
              <div
                className={`font-mono text-[11px] font-semibold tracking-[0.06em] ${
                  isPlannedClose ? 'text-[#FFA500]' : 'text-emerald-400'
                }`}
              >
                {isPlannedClose
                  ? 'PLANLI BAKIM KAPATMA · ONAY'
                  : step === 'form'
                    ? 'ARIZA KAPATMA FORMU'
                    : 'SON ONAY · ARŞİVLE & KAPAT'}
              </div>
              <h2 id="close-fault-title" className="mt-0.5 text-base font-bold text-white">
                {fault.machine}
              </h2>
              {fault.createdAt && (
                <div className="mt-0.5 font-mono text-[11px] font-medium text-zinc-400 tabular-nums">
                  Açılış: {formatTrDateAndTime(fault.createdAt)}
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={submitting}
              onClick={onCancel}
              aria-label="Kapat"
              className="flex min-h-[44px] min-w-[44px] items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {step === 'form' ? (
          <form onSubmit={handleGoToConfirm} className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 overflow-y-auto px-4 py-4 sm:p-5 space-y-3.5 sm:space-y-4">
            {(() => {
              const heldHelperNames = Array.from(
                new Set(
                  fault.interventions
                    .filter(
                      (e) =>
                        e.role === 'Yardımcı' &&
                        (e.endedAt || e.minutes > 0) &&
                        !fault.helpers.some((h) => sameOperatorName(h, e.operator)),
                    )
                    .map((e) => e.operator),
                ),
              );
              if (fault.helpers.length === 0 && heldHelperNames.length === 0) return null;
              return (
                <div className="flex items-start gap-2.5 rounded-xl border border-[#22D3EE]/30 bg-[#22D3EE]/10 p-3 text-xs text-zinc-200">
                  <Users className="mt-0.5 h-4 w-4 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                  <div className="space-y-1">
                    {fault.helpers.length > 0 && (
                      <div>
                        Arızayı kapattığınızda aktif yardımcılar (
                        <strong className="text-white">
                          {fault.helpers.map(formatShortOperatorName).join(', ')}
                        </strong>
                        ) da otomatik kapatılıp süreleri işlenecek ve kilitleri açılacaktır.
                      </div>
                    )}
                    {heldHelperNames.length > 0 && (
                      <div>
                        Önceki aşamalarda tutulan yardımcı süreleri (
                        <strong className="text-white">
                          {heldHelperNames.map(formatShortOperatorName).join(', ')}
                        </strong>
                        ) bu kapanışta arıza ve performans kayıtlarına işlenecektir.
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            <div>
              <label
                htmlFor="fault-reason-select"
                className="block text-xs font-semibold text-zinc-300"
              >
                1. ARIZA NEDENİ (Zorunlu · Sütun N)
              </label>
              <select
                id="fault-reason-select"
                required
                value={faultReason}
                onChange={(e) => {
                  setFaultReason(e.target.value);
                  setError(null);
                }}
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 text-sm font-medium text-white focus:border-[#22D3EE] focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/20"
              >
                <option value="">Seçiniz...</option>
                {referenceLists.faultReasons.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="downtime-reason-select"
                className="block text-xs font-semibold text-zinc-300"
              >
                2. DURUŞ NEDENİ (Zorunlu · Sütun M)
              </label>
              <select
                id="downtime-reason-select"
                required
                value={downtimeReason}
                onChange={(e) => {
                  setDowntimeReason(e.target.value);
                  setError(null);
                }}
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 text-sm font-medium text-white focus:border-[#22D3EE] focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/20"
              >
                <option value="">Seçiniz...</option>
                {referenceLists.downtimeReasons.map((reason) => (
                  <option key={reason} value={reason}>
                    {reason}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="work-done-input"
                className="block text-xs font-semibold text-zinc-300"
              >
                3. Yapılan İşin Açıklaması (Zorunlu · Sütun O)
              </label>
              <textarea
                id="work-done-input"
                required
                rows={3}
                value={workDone}
                onChange={(e) => {
                  setWorkDone(e.target.value);
                  setError(null);
                }}
                placeholder="Yapılan tamir, ayar veya kontrol işlemlerini kısaca yazın..."
                className="mt-1.5 w-full rounded-xl border border-white/10 bg-[#0D1013] p-3.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/20"
              />
            </div>

            <div>
              <label
                htmlFor="replaced-parts-input"
                className="block text-xs font-semibold text-zinc-300"
              >
                4. Değişen Parça (Varsa · Sütun P)
              </label>
              <input
                id="replaced-parts-input"
                type="text"
                value={replacedParts}
                onChange={(e) => setReplacedParts(e.target.value)}
                placeholder="Örn: Hidrolik valf contası 24mm (yoksa boş bırakın)"
                className="mt-1.5 min-h-[48px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3.5 text-sm text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/20"
              />
            </div>

            {isMultiApproval && (
              <div className="rounded-xl border border-amber-400/40 bg-amber-950/35 p-3 text-xs text-amber-100">
                <div className="font-bold text-amber-300">
                  Ortak Görev — Çoklu Kapatma Onayı ({multiTeam.length} kişi)
                </div>
                <p className="mt-1 text-[11px] text-amber-100/90">
                  Onay istendiğinde <strong>süreniz hemen durur ve iş kilidiniz açılır</strong>. Diğer görevliler ({multiTeam.map(formatShortOperatorName).join(', ')}) tek dokunuşla EVET dediğinde arıza otomatik kapanır.
                </p>
              </div>
            )}

            {error && (
              <p role="alert" className="text-xs font-medium text-red-400">
                {error}
              </p>
            )}
            </div>

            <div className="flex shrink-0 gap-2.5 border-t border-white/10 bg-[#14171A] px-4 pt-3 pb-safe-sheet sm:px-5 sm:pb-5">
              <button
                type="button"
                onClick={onCancel}
                className="flex min-h-[50px] flex-1 items-center justify-center rounded-xl border border-white/15 bg-[#0D1013] text-sm font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                Vazgeç
              </button>
              <button
                type="submit"
                className="flex min-h-[50px] flex-1 items-center justify-center rounded-xl bg-emerald-400 px-4 text-sm font-bold text-[#070A0D] hover:bg-emerald-300"
              >
                Önizle & Onayla
              </button>
            </div>
          </form>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex-1 overflow-y-auto px-4 py-4 sm:p-5 space-y-3.5 sm:space-y-4">
            <div className="flex items-start gap-2.5 rounded-xl border border-amber-400/35 bg-amber-950/40 p-3.5 text-xs text-amber-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
              <div>
                <strong className="text-white">Onay:</strong>{' '}
                {hasSheetsWebhook ? (
                  <>
                    Bu arıza doğrudan <strong className="text-white">ariza-takip-sistemi ({ARCHIVE_SHEET_NAME})</strong> tablosuna yeni satır olarak yazılacak ve aktif arızalar listesinden silinecektir.
                  </>
                ) : (
                  <>
                    Admin panelinde Sheets yazma adresi henüz tanımlanmadığı için bu kayıt şimdilik <strong className="text-white">uygulama arşivine</strong> kaydedilip aktif listeden silinecektir; adres tanımlandığında <strong className="text-white">{ARCHIVE_SHEET_NAME}</strong> sekmesine tek tuşla aktarılır.
                  </>
                )}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0D1013] p-3.5 text-xs space-y-2">
              <div className="flex items-center gap-1.5 font-bold text-white">
                <FileSpreadsheet className="h-4 w-4 text-emerald-400" aria-hidden="true" />
                <span>Arşive Yazılacak Özet (A–P)</span>
              </div>
              <div className="grid grid-cols-2 gap-2 text-zinc-300">
                <div>
                  <span className="text-zinc-500">DURUŞ NEDENİ:</span>
                  <div className="font-semibold text-white">{downtimeReason}</div>
                </div>
                <div>
                  <span className="text-zinc-500">ARIZA NEDENİ:</span>
                  <div className="font-semibold text-white">{faultReason}</div>
                </div>
                <div>
                  <span className="text-zinc-500">SÜRE:</span>
                  <div className="font-mono font-semibold text-[#22D3EE]">
                    {formatTrDuration(preview.totalMinutes)}
                  </div>
                </div>
                <div>
                  <span className="text-zinc-500">DEĞİŞEN PARÇA:</span>
                  <div className="font-semibold text-white">{replacedParts || '-'}</div>
                </div>
              </div>
              <div>
                <span className="text-zinc-500">AÇIKLAMA:</span>
                <div className="text-zinc-100">{workDone}</div>
              </div>
              <div>
                <span className="text-zinc-500">BAKIM LOGU (Sütun I):</span>
                <pre className="mt-1 whitespace-pre-wrap rounded-lg border border-white/10 bg-black/50 p-2 font-mono text-[11px] text-zinc-200">
                  {buildBakimLoguText(preview.finalInterventions)}
                </pre>
              </div>
            </div>

            {isMultiApproval && (
              <div className="rounded-xl border border-amber-400/40 bg-amber-950/35 p-3 text-xs text-amber-100">
                <div className="font-bold text-amber-300">
                  Ortak Görev — Çoklu Kapatma Onayı ({multiTeam.length} kişi)
                </div>
                <p className="mt-1 text-[11px] text-amber-100/90">
                  Onay istendiğinde <strong>süreniz hemen durur ve iş kilidiniz açılır</strong>. Diğer görevliler ({multiTeam.map(formatShortOperatorName).join(', ')}) tek dokunuşla EVET dediğinde arıza otomatik kapanır.
                </p>
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-950/50 p-3 text-xs font-medium text-red-200"
              >
                {error}
              </div>
            )}
            </div>

            <div className="flex shrink-0 gap-2.5 border-t border-white/10 bg-[#14171A] px-4 pt-3 pb-safe-sheet sm:px-5 sm:pb-5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => (isPlannedClose ? onCancel() : setStep('form'))}
                className="flex min-h-[50px] flex-1 items-center justify-center rounded-xl border border-white/15 bg-[#0D1013] text-sm font-semibold text-zinc-300 hover:bg-white/10 hover:text-white"
              >
                {isPlannedClose ? 'Vazgeç' : 'Geri Dön'}
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={() => void handleFinalArchive()}
                className={`flex min-h-[50px] flex-1 items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold text-[#070A0D] disabled:opacity-50 ${
                  isMultiApproval
                    ? 'bg-amber-400 hover:bg-amber-300'
                    : isPlannedClose
                      ? 'bg-[#FFA500] hover:bg-[#FFA500]/90'
                      : 'bg-emerald-400 hover:bg-emerald-300'
                }`}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                <span>
                  {submitting
                    ? isMultiApproval
                      ? 'Onay isteniyor...'
                      : 'Kapatılıyor...'
                    : isMultiApproval
                      ? `Onay İste (${multiTeam.length} kişi)`
                      : 'Onayla & Kapat'}
                </span>
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
