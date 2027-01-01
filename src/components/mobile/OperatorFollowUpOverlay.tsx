import { AlertTriangle, Clock, MessageSquareWarning, Send } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTrDateAndTime } from '../../lib/googleSheets';
import {
  getPendingFollowUpsForOperator,
  normalizeOperatorName,
  replyToFaultAdminFollowUp,
} from '../../lib/maintenanceService';
import { playFaultAlertTone, vibrateFaultAlert } from '../../lib/pushNotificationService';
import type { FaultRecord, MaintenanceOperator } from '../../types/app';

interface OperatorFollowUpOverlayProps {
  faults: FaultRecord[];
  operator: MaintenanceOperator;
  isAdmin: boolean;
}

const RENAG_INTERVAL_MS = 3 * 60 * 1000; // Re-open every 3 minutes until replied or stopped by Admin

export function OperatorFollowUpOverlay({
  faults,
  operator,
  isAdmin,
}: OperatorFollowUpOverlayProps) {
  const pending = useMemo(() => {
    if (isAdmin) return [];
    return getPendingFollowUpsForOperator(faults, operator.name);
  }, [faults, operator.name, isAdmin]);

  const [snoozedUntilMs, setSnoozedUntilMs] = useState<number>(0);
  const [replyText, setReplyText] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tickMs, setTickMs] = useState(() => Date.now());
  const lastAlertedKeyRef = useRef<string>('');

  const activeItem = pending[0] ?? null;
  const activeKey = activeItem ? `${activeItem.fault.id}:${activeItem.entry.id}` : '';
  const isModalOpen = Boolean(activeItem && tickMs >= snoozedUntilMs);

  // Re-check snooze timer every 15s while there are pending items
  useEffect(() => {
    if (pending.length === 0) {
      setSnoozedUntilMs(0);
      lastAlertedKeyRef.current = '';
      return;
    }
    const id = window.setInterval(() => setTickMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [pending.length]);

  // Reset draft when switching to a different follow-up item
  useEffect(() => {
    setReplyText('');
    setError(null);
    if (activeKey && activeKey !== lastAlertedKeyRef.current) {
      setSnoozedUntilMs(0);
    }
  }, [activeKey]);

  // Play sound + vibrate whenever the modal pops up (fresh item or after 3-min snooze!)
  useEffect(() => {
    if (!isModalOpen || !activeKey) return;
    const alertStamp = `${activeKey}:${snoozedUntilMs}`;
    if (lastAlertedKeyRef.current === alertStamp) return;
    lastAlertedKeyRef.current = alertStamp;
    playFaultAlertTone();
    vibrateFaultAlert();
  }, [isModalOpen, activeKey, snoozedUntilMs]);

  if (!activeItem) return null;

  const { fault, entry } = activeItem;
  const myKey = normalizeOperatorName(operator.name);

  // Show THIS operator's own previous replies on the same fault so they see context too
  const previousOwnReplies = (fault.adminFollowUps ?? [])
    .filter((f) => f.id !== entry.id && Boolean(f.replies[myKey]))
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''))
    .slice(0, 2);

  const ageMin = fault.createdAt
    ? Math.max(0, Math.round((Date.now() - fault.createdAt.getTime()) / 60000))
    : null;
  const ageLabel =
    ageMin === null
      ? ''
      : ageMin >= 1440
        ? `${Math.floor(ageMin / 1440)} gündür açık`
        : ageMin >= 60
          ? `${Math.floor(ageMin / 60)} saattir açık`
          : `${ageMin} dk açık`;

  const handleSubmit = async () => {
    const cleaned = replyText.trim();
    if (cleaned.length < 5) {
      setError('Lütfen en az 5 karakterlik bir açıklama yazın.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await replyToFaultAdminFollowUp({
        faultId: fault.id,
        followUpId: entry.id,
        operatorName: operator.name,
        text: cleaned,
      });
      setReplyText('');
      setSnoozedUntilMs(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cevap gönderilemedi. Tekrar deneyin.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSnooze = () => {
    setSnoozedUntilMs(Date.now() + RENAG_INTERVAL_MS);
    setTickMs(Date.now());
  };

  // Minimized sticky nagging banner (cannot be permanently dismissed!)
  if (!isModalOpen) {
    return (
      <div className="fixed left-2 right-2 bottom-[calc(4.35rem+env(safe-area-inset-bottom,0px))] z-50 md:bottom-4 md:left-auto md:right-4 md:w-96">
        <button
          type="button"
          onClick={() => {
            setSnoozedUntilMs(0);
            setTickMs(Date.now());
          }}
          className="flex w-full items-center justify-between gap-2 rounded-xl border-2 border-amber-400 bg-[#1B1206] px-3.5 py-2.5 text-left shadow-[0_0_24px_rgba(251,191,36,0.4)] animate-pulse"
        >
          <div className="flex min-w-0 items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
            <div className="min-w-0">
              <div className="truncate font-mono text-[11px] font-black text-amber-300">
                ADMİN UYARISI ({pending.length}) · {fault.machine}
              </div>
              <div className="truncate text-[11px] text-amber-100">{entry.message}</div>
            </div>
          </div>
          <span className="shrink-0 rounded-lg bg-amber-400 px-2.5 py-1 font-mono text-[10px] font-black text-[#070A0D]">
            CEVAPLA
          </span>
        </button>
      </div>
    );
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="op-followup-title"
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/85 p-3 backdrop-blur-sm"
    >
      <div className="flex max-h-[90dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border-2 border-amber-400 bg-[#0D1013] text-zinc-100 shadow-[0_0_40px_rgba(251,191,36,0.35)]">
        {/* Urgent Header */}
        <div className="flex items-start justify-between gap-2 border-b border-amber-400/35 bg-amber-500/15 px-4 py-3">
          <div className="flex items-start gap-2.5 min-w-0">
            <MessageSquareWarning
              className="mt-0.5 h-5 w-5 shrink-0 text-amber-300 animate-pulse"
              aria-hidden="true"
            />
            <div className="min-w-0">
              <div className="font-mono text-[11px] font-black tracking-wide text-amber-300">
                ADMİN UYARISI · CEVAP BEKLİYOR
                {pending.length > 1 ? ` (1/${pending.length})` : ''}
              </div>
              <h2
                id="op-followup-title"
                className="truncate text-base font-extrabold text-white"
              >
                {fault.machine}
              </h2>
              {ageLabel && (
                <div className="mt-0.5 inline-flex items-center gap-1 font-mono text-[10.5px] font-bold text-amber-200">
                  <Clock className="h-3 w-3" aria-hidden="true" />
                  <span>{ageLabel}</span>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Body */}
        <div className="space-y-3 overflow-y-auto p-4">
          <div className="rounded-xl border border-amber-400/35 bg-amber-950/30 p-3">
            <div className="font-mono text-[10px] font-bold text-amber-300">
              {entry.createdBy}
              {entry.createdAt && !Number.isNaN(new Date(entry.createdAt).getTime())
                ? ` · ${formatTrDateAndTime(new Date(entry.createdAt))}`
                : ''}
            </div>
            <p className="mt-1 text-sm font-bold leading-snug text-white">{entry.message}</p>
          </div>

          {previousOwnReplies.length > 0 && (
            <div className="space-y-1.5 rounded-xl border border-white/10 bg-[#071417] p-2.5">
              <div className="font-mono text-[9.5px] font-bold uppercase text-[#7EA5A2]">
                Önceki Cevabınız
              </div>
              {previousOwnReplies.map((prev) => {
                const rep = prev.replies[myKey];
                return (
                  <div key={prev.id} className="text-[11px] text-zinc-300">
                    <span className="font-bold text-zinc-400">“{prev.message}”</span>
                    {' → '}
                    <span className="font-semibold text-[#D7E8A5]">{rep?.text}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-zinc-200">
              Cevabınız (Admin’e özel gider, cevap vermeden uyarı kapanmaz)
            </label>
            <textarea
              rows={3}
              maxLength={400}
              value={replyText}
              onChange={(e) => {
                setReplyText(e.target.value);
                setError(null);
              }}
              placeholder="Örn: Parça bekliyoruz / yarın sabah ilk iş bakılacak / elektrik kontrolü yapıldı..."
              className="w-full rounded-xl border border-white/20 bg-[#071417] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-amber-400 focus:outline-none"
              autoFocus
            />
            {error && <p className="text-xs font-semibold text-red-400">{error}</p>}
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={() => void handleSubmit()}
            className="flex min-h-[48px] w-full items-center justify-center gap-2 rounded-xl bg-amber-400 px-4 text-sm font-black text-[#070A0D] hover:bg-amber-300 disabled:opacity-50"
          >
            <Send className="h-4 w-4" aria-hidden="true" />
            <span>{submitting ? 'Gönderiliyor...' : 'Cevabı Gönder'}</span>
          </button>

          <button
            type="button"
            onClick={handleSnooze}
            className="w-full rounded-lg border border-white/10 bg-white/5 py-2 font-mono text-[10.5px] font-semibold text-zinc-400 hover:bg-white/10 hover:text-zinc-200"
          >
            Şimdi makineye bakıyorum (3 dk sonra tekrar uyar)
          </button>
        </div>
      </div>
    </div>
  );
}
