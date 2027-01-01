import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  MessageSquareWarning,
  Reply,
  Send,
  StopCircle,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatTrDateAndTime } from '../../lib/googleSheets';
import {
  deleteFaultAdminFollowUp,
  formatShortOperatorName,
  getEffectiveAssignedTeam,
  normalizeOperatorName,
  sendFaultAdminFollowUp,
  stopFaultAdminFollowUp,
} from '../../lib/maintenanceService';
import { sendTargetedPushViaWebhook } from '../../lib/pushNotificationService';
import type { AdminFollowUpEntry, FaultRecord } from '../../types/app';
import { OperatorUserIcon } from './OperatorUserIcon';

interface AdminFollowUpModalProps {
  fault: FaultRecord;
  adminName: string;
  sheetsWebhookUrl: string;
  onClose: () => void;
}

function getFaultAgeText(createdAt: Date | null): string {
  if (!createdAt) return '';
  const diffMin = Math.max(0, Math.round((Date.now() - createdAt.getTime()) / 60000));
  if (diffMin < 60) return `${diffMin} dk açık`;
  const hours = Math.floor(diffMin / 60);
  if (hours < 24) return `${hours} sa açık`;
  const days = Math.floor(hours / 24);
  const remH = hours % 24;
  return remH > 0 ? `${days} gün ${remH} sa açık` : `${days} gündür açık`;
}

export function AdminFollowUpModal({
  fault,
  adminName,
  sheetsWebhookUrl,
  onClose,
}: AdminFollowUpModalProps) {
  const assignedList = useMemo(() => {
    const team = getEffectiveAssignedTeam(fault);
    const out: string[] = [];
    const seen = new Set<string>();
    const add = (n?: string | null) => {
      const clean = (n || '').trim();
      if (!clean) return;
      const key = normalizeOperatorName(clean);
      if (seen.has(key)) return;
      seen.add(key);
      out.push(clean);
    };
    for (const n of team) add(n);
    add(fault.preAssignedTo);
    add(fault.assignedTo);
    for (const h of fault.helpers || []) add(h);
    return out;
  }, [fault]);

  const [selectedOps, setSelectedOps] = useState<string[]>(() => assignedList);
  const [messageInput, setMessageInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [stoppingId, setStoppingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null,
  );

  const followUps: AdminFollowUpEntry[] = useMemo(() => {
    return [...(fault.adminFollowUps ?? [])].sort((a, b) =>
      (b.createdAt || '').localeCompare(a.createdAt || ''),
    );
  }, [fault.adminFollowUps]);

  const ageText = getFaultAgeText(fault.createdAt);

  const toggleTargetOp = (name: string) => {
    const key = normalizeOperatorName(name);
    setSelectedOps((prev) =>
      prev.some((n) => normalizeOperatorName(n) === key)
        ? prev.filter((n) => normalizeOperatorName(n) !== key)
        : [...prev, name],
    );
  };

  const quickTemplates = [
    ageText
      ? `Bu makine ${ageText}, hâlen çözülmedi. Nedeni nedir?`
      : 'Bu iş hâlen tamamlanmadı. Nedeni nedir?',
    'Parça / dış servis durumu nedir?',
    'Bugün içinde tamamlanabilecek mi?',
  ];

  const handleSend = async () => {
    const text = messageInput.trim();
    if (text.length < 4) {
      setFeedback({ type: 'error', text: 'Lütfen en az 4 karakterlik bir uyarı mesajı yazın.' });
      return;
    }
    if (selectedOps.length === 0) {
      setFeedback({ type: 'error', text: 'En az 1 görevli operatör seçin.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      await sendFaultAdminFollowUp({
        faultId: fault.id,
        message: text,
        targetOperators: selectedOps,
        adminName,
      });

      // Best-effort instant targeted push ONLY to selected assigned operator(s)
      if (sheetsWebhookUrl.trim()) {
        const pushTitle = `⚠ ${fault.machine} · Admin Uyarısı`;
        const pushBody = text.slice(0, 180);
        await Promise.allSettled(
          selectedOps.map((opName) =>
            sendTargetedPushViaWebhook(sheetsWebhookUrl, {
              mode: 'operator',
              targetOperatorName: opName,
              title: pushTitle,
              body: pushBody,
              tab: 'active',
            }),
          ),
        );
      }

      setMessageInput('');
      setFeedback({
        type: 'success',
        text: `Uyarı gönderildi (${selectedOps.map(formatShortOperatorName).join(', ')}). Cevap verene veya siz durdurana kadar hatırlatılacak.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Uyarı gönderilemedi.',
      });
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async (followUpId?: string) => {
    setStoppingId(followUpId || 'all');
    setFeedback(null);
    try {
      await stopFaultAdminFollowUp({
        faultId: fault.id,
        followUpId,
        adminName,
      });
      setFeedback({
        type: 'success',
        text: 'Takip uyarısı durduruldu — operatörleri artık rahatsız etmeyecek.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Takip durdurulamadı.',
      });
    } finally {
      setStoppingId(null);
    }
  };

  const handleDelete = async (followUpId?: string) => {
    setDeletingId(followUpId || 'all');
    setFeedback(null);
    try {
      await deleteFaultAdminFollowUp({
        faultId: fault.id,
        followUpId,
      });
      setConfirmClearAll(false);
      setFeedback({
        type: 'success',
        text: followUpId ? 'Mesaj silindi.' : 'Tüm yazışma geçmişi silindi.',
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Mesaj silinemedi.',
      });
    } finally {
      setDeletingId(null);
    }
  };

  const activeCount = followUps.filter((f) => {
    if (f.stopped) return false;
    return f.targetOperators.some((op) => !f.replies[normalizeOperatorName(op)]);
  }).length;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-followup-modal-title"
      className="fixed inset-0 z-[60] flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl border border-amber-400/40 bg-[#0B171A] text-zinc-100 shadow-2xl sm:rounded-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex shrink-0 items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-xs font-extrabold text-amber-300">
              <MessageSquareWarning className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Özel Görev Uyarısı &amp; Takip</span>
              {ageText && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] text-amber-200">
                  {ageText}
                </span>
              )}
            </div>
            <h2
              id="admin-followup-modal-title"
              className="mt-0.5 truncate text-sm font-extrabold text-white"
            >
              {fault.machine}
            </h2>
            <p className="text-[10.5px] text-[#7EA5A2]">
              Yalnızca seçili görevli operatör(ler) ve Admin görebilir.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 hover:bg-white/10"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-4 overflow-y-auto p-4 pb-safe-sheet">
          {/* Hedef Operatör Seçimi */}
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-bold text-zinc-200">
                Kimlere Gitsin? ({selectedOps.length})
              </span>
              {activeCount > 0 && (
                <button
                  type="button"
                  disabled={stoppingId !== null}
                  onClick={() => void handleStop(undefined)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-500/15 px-2.5 py-1 text-[10px] font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  <StopCircle className="h-3 w-3" aria-hidden="true" />
                  <span>Tüm Takibi Durdur ({activeCount})</span>
                </button>
              )}
            </div>

            {assignedList.length === 0 ? (
              <div className="rounded-xl border border-amber-400/35 bg-amber-950/30 p-3 text-xs text-amber-200">
                Bu arızaya henüz atanmış operatör yok. Önce görevli atayın.
              </div>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {assignedList.map((opName) => {
                  const key = normalizeOperatorName(opName);
                  const checked = selectedOps.some((n) => normalizeOperatorName(n) === key);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => toggleTargetOp(opName)}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border px-2.5 text-xs font-bold transition ${
                        checked
                          ? 'border-[#22D3EE] bg-[#0D2B31] text-[#D7E8A5]'
                          : 'border-white/10 bg-[#071417] text-zinc-400 hover:text-zinc-200'
                      }`}
                    >
                      <OperatorUserIcon
                        className="h-3.5 w-3.5 shrink-0"
                        color={checked ? '#22D3EE' : '#71717A'}
                        strokeWidth={2.2}
                      />
                      <span>{formatShortOperatorName(opName)}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {/* Hızlı Şablonlar */}
          <div className="flex flex-wrap gap-1.5">
            {quickTemplates.map((tpl) => (
              <button
                key={tpl}
                type="button"
                onClick={() => setMessageInput(tpl)}
                className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10.5px] font-semibold text-zinc-300 hover:border-amber-400/50 hover:text-white"
              >
                {tpl}
              </button>
            ))}
          </div>

          {/* Yeni Mesaj */}
          <div className="space-y-2">
            <textarea
              rows={3}
              maxLength={400}
              value={messageInput}
              onChange={(e) => {
                setMessageInput(e.target.value);
                setFeedback(null);
              }}
              placeholder="Örn: Bu makineyi 2 gündür görevli olarak atadım ama hâlen olmadı, neden?"
              className="w-full rounded-xl border border-white/15 bg-[#071417] px-3 py-2.5 text-xs text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono text-[10px] text-[#7EA5A2]">
                {messageInput.length}/400 · Cevap verene kadar uyarır
              </span>
              <button
                type="button"
                disabled={busy || assignedList.length === 0 || selectedOps.length === 0}
                onClick={() => void handleSend()}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-amber-400 px-4 text-xs font-extrabold text-[#070A0D] hover:bg-amber-300 disabled:opacity-45"
              >
                <Send className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{busy ? 'Gönderiliyor...' : 'Uyarıyı Gönder'}</span>
              </button>
            </div>
          </div>

          {feedback && (
            <div
              role="alert"
              className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                feedback.type === 'success'
                  ? 'border-emerald-400/35 bg-emerald-950/50 text-emerald-200'
                  : 'border-red-500/40 bg-red-950/50 text-red-200'
              }`}
            >
              {feedback.text}
            </div>
          )}

          {/* Geçmiş Uyarılar & Operatör Cevapları */}
          <div className="space-y-2 border-t border-white/10 pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-xs font-bold text-zinc-200">
                Uyarı &amp; Cevap Geçmişi ({followUps.length})
              </div>
              {followUps.length > 0 && !confirmClearAll && (
                <button
                  type="button"
                  disabled={deletingId !== null}
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/12 px-2 py-1 font-mono text-[10px] font-bold text-rose-200 hover:bg-rose-500/20 disabled:opacity-50"
                >
                  <Trash2 className="h-3 w-3" aria-hidden="true" />
                  <span>Tümünü Sil</span>
                </button>
              )}
              {confirmClearAll && (
                <div className="inline-flex items-center gap-1.5">
                  <span className="text-[10px] font-bold text-rose-300">Tümü silinsin mi?</span>
                  <button
                    type="button"
                    disabled={deletingId !== null}
                    onClick={() => void handleDelete(undefined)}
                    className="rounded-md bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                  >
                    {deletingId === 'all' ? '...' : 'Evet, Sil'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="rounded-md border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-zinc-300 hover:bg-white/10"
                  >
                    Vazgeç
                  </button>
                </div>
              )}
            </div>

            {followUps.length === 0 ? (
              <div className="rounded-xl border border-dashed border-white/10 bg-[#071417] p-4 text-center text-[11px] text-[#7EA5A2]">
                Bu iş için henüz uyarı mesajı gönderilmemiş.
              </div>
            ) : (
              <div className="space-y-2.5">
                {followUps.map((entry) => {
                  const hasPending =
                    !entry.stopped &&
                    entry.targetOperators.some((op) => !entry.replies[normalizeOperatorName(op)]);
                  const createdDate = entry.createdAt ? new Date(entry.createdAt) : null;
                  return (
                    <div
                      key={entry.id}
                      className={`rounded-xl border p-3 space-y-2 ${
                        hasPending
                          ? 'border-amber-400/45 bg-amber-950/20'
                          : entry.stopped
                            ? 'border-white/10 bg-[#071417]'
                            : 'border-emerald-400/35 bg-emerald-950/15'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px] text-[#7EA5A2]">
                            <span className="font-bold text-amber-300">{entry.createdBy}</span>
                            {createdDate && !Number.isNaN(createdDate.getTime()) && (
                              <span>· {formatTrDateAndTime(createdDate)}</span>
                            )}
                          </div>
                          <p className="mt-1 text-xs font-semibold text-white">{entry.message}</p>
                        </div>
                        <div className="flex shrink-0 items-center gap-1">
                          {entry.stopped ? (
                            <span className="shrink-0 rounded bg-zinc-700/60 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-zinc-300">
                              DURDURULDU
                            </span>
                          ) : hasPending ? (
                            <button
                              type="button"
                              disabled={stoppingId !== null}
                              onClick={() => void handleStop(entry.id)}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-rose-500/45 bg-rose-500/15 px-2 py-1 font-mono text-[10px] font-bold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
                            >
                              <StopCircle className="h-3 w-3" aria-hidden="true" />
                              <span>Durdur</span>
                            </button>
                          ) : (
                            <span className="shrink-0 rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-emerald-300">
                              CEVAPLANDI
                            </span>
                          )}
                          <button
                            type="button"
                            disabled={deletingId !== null}
                            onClick={() => void handleDelete(entry.id)}
                            title="Bu mesajı sil"
                            aria-label="Bu mesajı sil"
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#061114] text-zinc-400 hover:border-rose-400/50 hover:text-rose-300 disabled:opacity-50"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      </div>

                      {/* Kişi bazlı cevaplar */}
                      <div className="space-y-1.5 border-t border-white/10 pt-2">
                        {entry.targetOperators.map((opName) => {
                          const key = normalizeOperatorName(opName);
                          const rep = entry.replies[key];
                          const repDate = rep?.repliedAt ? new Date(rep.repliedAt) : null;
                          return (
                            <div
                              key={key}
                              className="flex flex-col gap-1 rounded-lg border border-white/5 bg-[#061114] px-2.5 py-2"
                            >
                              <div className="flex items-center justify-between gap-2">
                                <span className="inline-flex items-center gap-1 text-[11px] font-bold text-[#D7E8A5]">
                                  <OperatorUserIcon
                                    className="h-3 w-3 shrink-0"
                                    color={rep ? '#46D678' : '#FBBF24'}
                                    strokeWidth={2.2}
                                  />
                                  <span>{formatShortOperatorName(opName)}</span>
                                </span>
                                {rep ? (
                                  <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-bold text-emerald-300">
                                    <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                                    {repDate && !Number.isNaN(repDate.getTime())
                                      ? formatTrDateAndTime(repDate)
                                      : 'Cevapladı'}
                                  </span>
                                ) : (
                                  <span className="inline-flex items-center gap-1 font-mono text-[9.5px] font-bold text-amber-300">
                                    {entry.stopped ? (
                                      'Durduruldu'
                                    ) : (
                                      <>
                                        <Clock className="h-3 w-3" aria-hidden="true" />
                                        <span>Cevap Bekleniyor</span>
                                      </>
                                    )}
                                  </span>
                                )}
                              </div>
                              {rep && (
                                <div className="flex items-end justify-between gap-2">
                                  <p className="text-xs text-zinc-200">{rep.text}</p>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedOps([opName]);
                                      setMessageInput(
                                        `Geçen sefer "${rep.text}" demiştin — hâlen olmadı, son durum nedir?`,
                                      );
                                      setFeedback(null);
                                    }}
                                    className="inline-flex shrink-0 items-center gap-1 rounded border border-[#22D3EE]/35 bg-[#0D2B31] px-2 py-0.5 font-mono text-[9.5px] font-bold text-[#22D3EE] hover:bg-[#123A42]"
                                  >
                                    <Reply className="h-2.5 w-2.5" aria-hidden="true" />
                                    <span>Sor</span>
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-[#071417] px-2.5 py-2 text-[10px] text-[#7EA5A2]">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
            <span>
              Uyarı aktifken operatörün ekranında sürekli görünür ve cevap verene (veya siz Durdur diyene) kadar her 3 dakikada bir yeniden açılır.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
