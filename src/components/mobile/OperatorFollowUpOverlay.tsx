import { Clock, MessageSquare } from 'lucide-react';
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
  bannerAtTop?: boolean;
}

const RENAG_INTERVAL_MS = 3 * 60 * 1000; // Re-open every 3 minutes until replied or stopped by Admin
const AUTO_DISMISS_SECONDS = 20;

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

function buildEcgBorderPath(w: number, h: number, pad = 14): string {
  const r = 11;
  const x0 = pad;
  const y0 = pad;
  const x1 = pad + w;
  const y1 = pad + h;
  const mx = (x0 + x1) / 2;
  const canSpike = w >= 120;
  const topSpike = canSpike
    ? ` L ${mx - 40} ${y0} L ${mx - 35} ${y0 - 3} L ${mx - 30} ${y0} L ${mx - 19} ${y0} L ${mx - 15} ${y0 + 4} L ${mx - 10} ${y0 - 12} L ${mx - 4} ${y0 + 7} L ${mx + 1} ${y0} L ${mx + 15} ${y0} L ${mx + 20} ${y0 - 4} L ${mx + 26} ${y0}`
    : '';
  const botSpike = canSpike
    ? ` L ${mx + 40} ${y1} L ${mx + 35} ${y1 + 3} L ${mx + 30} ${y1} L ${mx + 19} ${y1} L ${mx + 15} ${y1 - 4} L ${mx + 10} ${y1 + 12} L ${mx + 4} ${y1 - 7} L ${mx - 1} ${y1} L ${mx - 15} ${y1} L ${mx - 20} ${y1 + 4} L ${mx - 26} ${y1}`
    : '';
  return `M ${x0 + r} ${y0}${topSpike} L ${x1 - r} ${y0} A ${r} ${r} 0 0 1 ${x1} ${y0 + r} L ${x1} ${y1 - r} A ${r} ${r} 0 0 1 ${x1 - r} ${y1}${botSpike} L ${x0 + r} ${y1} A ${r} ${r} 0 0 1 ${x0} ${y1 - r} L ${x0} ${y0 + r} A ${r} ${r} 0 0 1 ${x0 + r} ${y0} Z`;
}

function AdminCardNeonBorder() {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const [size, setSize] = useState<{ w: number; h: number }>({ w: 0, h: 0 });
  const pad = 14;

  useEffect(() => {
    const parent = hostRef.current?.parentElement;
    if (!parent) return;
    const sync = () => {
      const w = parent.offsetWidth;
      const h = parent.offsetHeight;
      if (w >= 8 && h >= 8) {
        setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
      }
    };
    sync();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(sync);
      ro.observe(parent);
      return () => ro.disconnect();
    }
    window.addEventListener('resize', sync);
    return () => window.removeEventListener('resize', sync);
  }, []);

  const borderPath =
    size.w >= 8 && size.h >= 8 ? buildEcgBorderPath(size.w, size.h, pad) : '';

  return (
    <div
      ref={hostRef}
      className="pointer-events-none absolute -inset-[14px]"
      aria-hidden="true"
    >
      {borderPath && (
        <svg
          viewBox={`0 0 ${size.w + pad * 2} ${size.h + pad * 2}`}
          className="h-full w-full overflow-visible"
          fill="none"
        >
          <defs>
            <filter id="opCardNeonRedGlow" x="-25%" y="-25%" width="150%" height="150%">
              <feGaussianBlur stdDeviation="1.6" result="blur1" />
              <feGaussianBlur stdDeviation="3.2" result="blur2" />
              <feMerge>
                <feMergeNode in="blur2" />
                <feMergeNode in="blur1" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          <path className="border-ecg-track" d={borderPath} pathLength={1000} />
          <g filter="url(#opCardNeonRedGlow)">
            <path className="border-ecg-halo" d={borderPath} pathLength={1000} />
            <path className="border-ecg-live" d={borderPath} pathLength={1000} />
          </g>
          <path className="border-ecg-core" d={borderPath} pathLength={1000} />
        </svg>
      )}
    </div>
  );
}

export function OperatorFollowUpOverlay({
  faults,
  operator,
  isAdmin,
  bannerAtTop = false,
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
  const isReplyLongEnough = replyText.trim().length >= 10;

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

  // Reset countdown whenever the full-page warning re-opens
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

  // Play sound + vibrate whenever the full-page warning pops up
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

  // Minimized sticky banner (moves to top while chat is open so input box stays unobstructed)
  if (!isModalOpen) {
    return (
      <div
        className={`fixed left-2 right-2 z-50 md:left-auto md:right-4 md:w-[400px] ${
          bannerAtTop
            ? 'top-[calc(3.55rem+env(safe-area-inset-top,0px))] md:top-16'
            : 'bottom-[calc(4.35rem+env(safe-area-inset-bottom,0px))] md:bottom-4'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            setSnoozedUntilMs(0);
            setTickMs(Date.now());
          }}
          className="flex w-full items-stretch gap-3 overflow-hidden rounded-xl bg-transparent px-2.5 py-2 text-left"
        >
          <div className="flex w-9 shrink-0 items-center justify-center bg-transparent">
            <NeonRedExclamation className="h-12 w-full" />
          </div>
          <div className="flex min-w-0 flex-1 flex-col justify-center overflow-hidden text-left drop-shadow-[0_1px_4px_rgba(0,0,0,0.95)]">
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

  // FULL-PAGE FRAMELESS WARNING SCREEN (heartbeat pulse applied directly to Admin message border)
  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="op-followup-title"
      className="fixed inset-0 z-[70] flex min-h-[100dvh] w-full flex-col bg-[#070A0D]/97 backdrop-blur-md pt-safe pb-safe"
    >
      {/* Centered full-page content (flows naturally downward as messages grow) */}
      <div className="mx-auto flex min-w-0 flex-1 w-full max-w-xl flex-col justify-start gap-4 overflow-y-auto px-4 py-6 text-center sm:px-6">
        <div className="flex flex-col items-center space-y-2 pt-2">
          <div className="font-mono text-xs font-black tracking-wide text-[#FFFF00]">
            ADMİN UYARISI · CEVAP BEKLİYOR
            {pending.length > 1 ? ` (1/${pending.length})` : ''}
          </div>
          <h2
            id="op-followup-title"
            className="text-xl sm:text-2xl font-extrabold leading-tight text-white break-words"
          >
            {fault.machine}
          </h2>
          {ageLabel && (
            <div className="inline-flex items-center justify-center gap-1 font-mono text-xs font-bold text-amber-300">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{ageLabel}</span>
            </div>
          )}
          <div className="relative my-3 w-full rounded-xl bg-red-950/30 p-4 text-center">
            <AdminCardNeonBorder />
            <div className="relative z-10">
              <div className="font-mono text-[11px] font-bold text-red-300">
                {entry.createdBy}
                {entry.createdAt && !Number.isNaN(new Date(entry.createdAt).getTime())
                  ? ` · ${formatTrDateAndTime(new Date(entry.createdAt))}`
                  : ''}
              </div>
              <p className="mt-1.5 text-sm sm:text-base font-bold leading-snug text-white">
                {entry.message}
              </p>
            </div>
          </div>
        </div>

        <div className="space-y-4 pb-2">
          {previousOwnReplies.length > 0 && (
            <div className="space-y-1 rounded-xl border border-white/10 bg-[#071417] p-3 text-center">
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
              className="w-full rounded-xl border-2 border-[#46D678] bg-[#071417] px-3 py-2.5 text-sm text-white placeholder:text-zinc-500 focus:border-[#46D678] focus:shadow-[0_0_12px_rgba(70,214,120,0.35)] focus:outline-none"
            />
            {error && <p className="text-xs font-semibold text-red-400">{error}</p>}
          </div>

          <div className="space-y-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmit()}
              className={`flex min-h-[54px] w-full items-center justify-center gap-2.5 rounded-xl border px-4 text-base sm:text-lg font-black tracking-wide transition-all duration-200 disabled:opacity-50 ${
                isReplyLongEnough
                  ? 'border-[#46D678]/80 bg-[#46D678]/18 text-[#46D678] shadow-[0_0_16px_rgba(70,214,120,0.25)] hover:bg-[#46D678]/26'
                  : 'border-[#22D3EE]/55 bg-[#0D2B31] text-[#22D3EE] hover:bg-[#123A42]'
              }`}
            >
              <MessageSquare className="h-5 w-5 sm:h-6 sm:w-6 shrink-0 stroke-[2.25]" aria-hidden="true" />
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
