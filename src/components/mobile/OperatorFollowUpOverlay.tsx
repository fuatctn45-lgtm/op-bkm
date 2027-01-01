import { Clock, Send } from 'lucide-react';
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
const AUTO_DISMISS_SECONDS = 10;

function NeonRedExclamation({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 80 260"
      className={`neon-bang ${className || ''}`}
      fill="none"
      aria-hidden="true"
    >
      <path
        d="M40 12 C62 12 72 28 69 52 L53 168 C51 180 46 186 40 186 C34 186 29 180 27 168 L11 52 C8 28 18 12 40 12 Z"
        fill="#FF0000"
      />
      <circle cx="40" cy="222" r="24" fill="#FF0000" />
    </svg>
  );
}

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
  const [autoCountdown, setAutoCountdown] = useState<number>(AUTO_DISMISS_SECONDS);
  const lastAlertedKeyRef = useRef<string>('');

  const activeItem = pending[0] ?? null;
  const activeKey = activeItem ? `${activeItem.fault.id}:${activeItem.entry.id}` : '';
  const isModalOpen = Boolean(activeItem && tickMs >= snoozedUntilMs);
  const isTyping = replyText.trim().length > 0;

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
    setAutoCountdown(AUTO_DISMISS_SECONDS);
    if (activeKey && activeKey !== lastAlertedKeyRef.current) {
      setSnoozedUntilMs(0);
    }
  }, [activeKey]);

  // Reset countdown whenever the modal re-opens
  useEffect(() => {
    if (isModalOpen) {
      setAutoCountdown(AUTO_DISMISS_SECONDS);
    }
  }, [isModalOpen]);

  // Auto-collapse to main screen (bottom banner) after 10s if operator hasn't started typing
  useEffect(() => {
    if (!isModalOpen || !activeItem || isTyping || submitting) return;
    const id = window.setInterval(() => {
      setAutoCountdown((prev) => {
        if (prev <= 1) {
          const now = Date.now();
          setSnoozedUntilMs(now + RENAG_INTERVAL_MS);
          setTickMs(now);
          return AUTO_DISMISS_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [isModalOpen, activeItem, isTyping, submitting]);

  // Play sound + vibrate whenever the modal pops up (fresh item or after 3-min snooze)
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
    const now = Date.now();
    setSnoozedUntilMs(now + RENAG_INTERVAL_MS);
    setTickMs(now);
  };

  // Minimized sticky banner (frameless, transparent neon exclamation on left, text strictly to the right)
  if (!isModalOpen) {
    return (
      <div className="fixed left-2 right-2 bottom-[calc(4.35rem+env(safe-area-inset-bottom,0px))] z-50 md:bottom-4 md:left-auto md:right-4 md:w-[400px]">
        <button
          type="button"
          onClick={() => {
            setSnoozedUntilMs(0);
            setTickMs(Date.now());
          }}
          className="flex w-full items-stretch gap-3 overflow-hidden rounded-xl bg-[#160707]/95 px-2.5 py-2 text-left shadow-[0_8px_28px_rgba(0,0,0,0.65)] backdrop-blur-md"
        >
          <div className="flex w-9 shrink-0 items-center justify-center bg-transparent">
            <NeonRedExclamation className="h-12 w-full" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center overflow-hidden text-left">
            <div className="w-full truncate font-mono text-xs font-black">
              <span className="text-[#FFFF00]">ADMİN UYARISI ({pending.length})</span>
              <span className="text-red-300"> · {fault.machine}</span>
            </div>
            <div className="w-full truncate text-xs text-red-100">{entry.message}</div>
          </div>
          <span className="shrink-0 self-center rounded-lg bg-[#FF0000] px-2.5 py-1.5 font-mono text-[11px] font-black text-white">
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
      <div className="flex max-h-[90dvh] w-full max-w-lg items-stretch overflow-hidden rounded-2xl bg-[#0D1013] text-zinc-100 shadow-2xl">
        {/* FULL-HEIGHT TRANSPARENT NEON RED EXCLAMATION MARK */}
        <div className="flex w-[72px] sm:w-[92px] shrink-0 items-center justify-center bg-transparent py-3 px-1">
          <NeonRedExclamation className="h-full max-h-[420px] w-full" />
        </div>

        {/* ALL CONTENT ON THE RIGHT (CENTERED) */}
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-3 overflow-y-auto p-3.5 text-center sm:p-4">
          <div className="flex flex-col items-center space-y-1.5">
            <div className="font-mono text-xs font-black tracking-wide text-[#FFFF00]">
              ADMİN UYARISI · CEVAP BEKLİYOR
              {pending.length > 1 ? ` (1/${pending.length})` : ''}
            </div>
            <h2
              id="op-followup-title"
              className="text-lg font-extrabold leading-tight text-white break-words"
            >
              {fault.machine}
            </h2>
            {ageLabel && (
              <div className="inline-flex items-center justify-center gap-1 font-mono text-xs font-bold text-amber-300">
                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{ageLabel}</span>
              </div>
            )}
            <div className="mt-1 w-full rounded-xl border border-[#FF0000]/40 bg-red-950/30 p-3 text-center">
              <div className="font-mono text-[11px] font-bold text-red-300">
                {entry.createdBy}
                {entry.createdAt && !Number.isNaN(new Date(entry.createdAt).getTime())
                  ? ` · ${formatTrDateAndTime(new Date(entry.createdAt))}`
                  : ''}
              </div>
              <p className="mt-1 text-sm font-bold leading-snug text-white">{entry.message}</p>
            </div>
          </div>

          {previousOwnReplies.length > 0 && (
            <div className="space-y-1 rounded-xl border border-white/10 bg-[#071417] p-2.5 text-center">
              <div className="font-mono text-[10px] font-bold uppercase text-[#7EA5A2]">
                Önceki Cevabınız
              </div>
              {previousOwnReplies.map((prev) => {
                const rep = prev.replies[myKey];
                return (
                  <div key={prev.id} className="text-xs text-zinc-300">
                    <span className="text-zinc-400">“{prev.message}”</span>
                    {' → '}
                    <span className="font-semibold text-[#D7E8A5]">{rep?.text}</span>
                  </div>
                );
              })}
            </div>
          )}

          <div className="space-y-1.5">
            <label className="block text-xs font-bold text-zinc-200">Cevap</label>
            <textarea
              rows={3}
              maxLength={400}
              value={replyText}
              onChange={(e) => {
                setReplyText(e.target.value);
                setError(null);
              }}
              placeholder="Örn: Parça bekliyoruz / yarın sabah ilk iş bakılacak..."
              className="w-full rounded-xl border border-white/20 bg-[#071417] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#FF0000] focus:outline-none"
              autoFocus
            />
            {error && <p className="text-xs font-semibold text-red-400">{error}</p>}
          </div>

          <div className="space-y-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className="flex min-h-[46px] w-full items-center justify-center gap-2 rounded-xl bg-[#FF0000] px-4 text-sm font-black text-white hover:bg-red-500 disabled:opacity-50"
            >
              <Send className="h-4 w-4" aria-hidden="true" />
              <span>{submitting ? 'Gönderiliyor...' : 'Cevabı Gönder'}</span>
            </button>

            <button
              type="button"
              onClick={handleSnooze}
              className="relative w-full overflow-hidden rounded-lg border border-white/10 bg-white/5 py-2.5 text-xs font-bold text-zinc-300 hover:bg-white/10 hover:text-white"
            >
              <span
                className="pointer-events-none absolute inset-y-0 left-0 bg-[#FFFF00]/18 transition-all duration-1000 linear"
                style={{
                  width: isTyping ? '0%' : `${(autoCountdown / AUTO_DISMISS_SECONDS) * 100}%`,
                }}
                aria-hidden="true"
              />
              <span className="relative z-10">
                {isTyping ? (
                  'Şimdi geç (3 dk sonra tekrar uyar)'
                ) : (
                  <>
                    Ana ekrana git (
                    <span className="font-mono text-[#FFFF00] tabular-nums">{autoCountdown}</span> sn)
                    · 3 dk sonra tekrar uyar
                  </>
                )}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
