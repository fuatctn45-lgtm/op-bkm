import { Clock, Coffee, Users, Utensils, Wrench, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import { formatTrDuration, formatTrTime } from '../../lib/googleSheets';
import { formatShortOperatorName } from '../../lib/maintenanceService';
import type {
  BreakdownDayFilter,
  OperatorDailyBreakdown,
  OperatorTimelineEvent,
  ShiftKey,
} from '../../lib/operatorBreakdown';

interface OperatorBreakdownModalProps {
  breakdown: OperatorDailyBreakdown;
  discipline?: string;
  dayFilter: BreakdownDayFilter;
  shiftFilter: 'all' | ShiftKey;
  onClose: () => void;
}

type EventKindFilter = 'all' | 'work' | 'breaks';

function getShiftTag(shift: ShiftKey): string {
  if (shift === 'v1') return '1. Vrd';
  if (shift === 'v2') return '2. Vrd';
  return '3. Vrd';
}

function getPeriodLabel(dayFilter: BreakdownDayFilter, shiftFilter: 'all' | ShiftKey): string {
  const dayText =
    dayFilter === 'today' ? 'Bugün' : dayFilter === 'yesterday' ? 'Dün' : 'Tüm Kayıtlar';
  if (shiftFilter === 'all') return dayText;
  const shiftText =
    shiftFilter === 'v1'
      ? '1. Vardiya (00–08)'
      : shiftFilter === 'v2'
        ? '2. Vardiya (08–16)'
        : '3. Vardiya (16–00)';
  return `${dayText} · ${shiftText}`;
}

function formatShortDay(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return '';
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm}`;
}

function formatTimeRange(ev: OperatorTimelineEvent): string {
  const startTxt = ev.startedAt ? formatTrTime(ev.startedAt) : null;
  const endTxt = ev.endedAt ? formatTrTime(ev.endedAt) : null;
  if (ev.isLive) {
    return startTxt ? `${startTxt} – Şimdi` : 'Devam ediyor';
  }
  if (startTxt && endTxt) {
    return startTxt === endTxt ? startTxt : `${startTxt} – ${endTxt}`;
  }
  return endTxt ?? startTxt ?? '—';
}

export function OperatorBreakdownModal({
  breakdown,
  discipline,
  dayFilter,
  shiftFilter,
  onClose,
}: OperatorBreakdownModalProps) {
  const [kindFilter, setKindFilter] = useState<EventKindFilter>('all');

  const workCount = useMemo(
    () =>
      breakdown.events.filter((e) => e.kind === 'work-primary' || e.kind === 'work-helper')
        .length,
    [breakdown.events],
  );
  const breakCount = useMemo(
    () =>
      breakdown.events.filter((e) => e.kind === 'break-tea' || e.kind === 'break-meal').length,
    [breakdown.events],
  );

  const visibleEvents = useMemo(() => {
    if (kindFilter === 'work') {
      return breakdown.events.filter(
        (e) => e.kind === 'work-primary' || e.kind === 'work-helper',
      );
    }
    if (kindFilter === 'breaks') {
      return breakdown.events.filter((e) => e.kind === 'break-tea' || e.kind === 'break-meal');
    }
    return breakdown.events;
  }, [breakdown.events, kindFilter]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="op-breakdown-title"
      className="fixed inset-0 z-[55] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[88dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-white/15 bg-[#12161A] shadow-2xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-[#0D1115] px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="op-breakdown-title"
                className="truncate text-base font-extrabold tracking-tight text-white"
              >
                {breakdown.operatorName}
              </h3>
              {discipline && (
                <span className="rounded-md border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#22D3EE]">
                  {discipline}
                </span>
              )}
              {breakdown.breaks.activeBreakReason && (
                <span className="rounded-md border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  Şu an {breakdown.breaks.activeBreakReason}
                </span>
              )}
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
              {getPeriodLabel(dayFilter, shiftFilter)} · Saat saat çalışma, çay ve yemek molası dökümü
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Dökümü kapat"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-zinc-300 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* 4 Summary KPI Cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-[#22D3EE]/25 bg-[#0C171B] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[#22D3EE]">
                <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Net Çalışma</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-white">
                {formatTrDuration(breakdown.totalWorkMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                Ana {formatTrDuration(breakdown.primaryWorkMinutes)}
                {breakdown.helperWorkMinutes > 0
                  ? ` · Yrd ${formatTrDuration(breakdown.helperWorkMinutes)}`
                  : ''}
              </div>
              {breakdown.liveWorkMinutes > 0 && (
                <div className="mt-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                  +{formatTrDuration(breakdown.liveWorkMinutes)} canlı
                </div>
              )}
            </div>

            <div className="rounded-xl border border-amber-400/25 bg-[#19150C] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-amber-300">
                <Coffee className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Çay Molası</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-amber-200">
                {formatTrDuration(breakdown.breaks.teaMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                {breakdown.breaks.teaCount > 0
                  ? `${breakdown.breaks.teaCount} kez çıkıldı`
                  : 'Kayıt yok'}
              </div>
            </div>

            <div className="rounded-xl border border-orange-400/25 bg-[#1B120C] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-orange-300">
                <Utensils className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Yemek Molası</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-orange-200">
                {formatTrDuration(breakdown.breaks.mealMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                {breakdown.breaks.mealCount > 0
                  ? `${breakdown.breaks.mealCount} kez çıkıldı`
                  : 'Kayıt yok'}
              </div>
            </div>

            <div className="rounded-xl border border-white/10 bg-[#0D1013] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-zinc-300">
                <Clock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Toplam Mola</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-white">
                {formatTrDuration(breakdown.breaks.totalBreakMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                {breakdown.workSessionCount} çalışma · {breakdown.breaks.totalBreakCount} mola
              </div>
            </div>
          </div>

          {/* Filter Tabs */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0E11] p-0.5 text-[11px] font-semibold">
              {(
                [
                  { id: 'all', label: `Tümü (${breakdown.events.length})` },
                  { id: 'work', label: `Çalışma (${workCount})` },
                  { id: 'breaks', label: `Çay & Yemek (${breakCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setKindFilter(tab.id)}
                  className={`min-h-[30px] rounded-md px-2.5 transition-colors ${
                    kindFilter === tab.id
                      ? 'bg-[#22D3EE] font-bold text-[#070A0D]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
            <span className="font-mono text-[10px] text-zinc-500">
              Kronolojik sıra (eskiden yeniye)
            </span>
          </div>

          {/* Chronological Event Timeline */}
          {visibleEvents.length === 0 ? (
            <div className="rounded-xl border border-dashed border-white/10 bg-[#0D1013] px-4 py-8 text-center text-xs text-zinc-400">
              {kindFilter === 'breaks'
                ? 'Bu dönem için kayıtlı çay veya yemek molası bulunmuyor.'
                : 'Bu dönem için ayrıntılı kayıt bulunamadı.'}
            </div>
          ) : (
            <div className="space-y-2">
              {visibleEvents.map((ev) => {
                const isBreakMeal = ev.kind === 'break-meal';
                const isBreakTea = ev.kind === 'break-tea';
                const isHelper = ev.kind === 'work-helper';
                const dayPrefix =
                  dayFilter === 'all' ? formatShortDay(ev.startedAt ?? ev.endedAt) : '';

                return (
                  <div
                    key={ev.id}
                    className={`flex items-start justify-between gap-3 rounded-xl border px-3.5 py-2.5 ${
                      isBreakMeal
                        ? 'border-orange-400/35 bg-orange-950/25'
                        : isBreakTea
                          ? 'border-amber-400/35 bg-amber-950/25'
                          : ev.isLive
                            ? 'border-emerald-400/35 bg-emerald-950/20'
                            : isHelper
                              ? 'border-indigo-400/25 bg-[#0F121A]'
                              : 'border-white/10 bg-[#0D1013]'
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2.5">
                      <div
                        className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                          isBreakMeal
                            ? 'bg-orange-500/20 text-orange-300'
                            : isBreakTea
                              ? 'bg-amber-500/20 text-amber-300'
                              : isHelper
                                ? 'bg-indigo-500/20 text-indigo-300'
                                : ev.isLive
                                  ? 'bg-emerald-500/20 text-emerald-300'
                                  : 'bg-[#22D3EE]/15 text-[#22D3EE]'
                        }`}
                      >
                        {isBreakMeal ? (
                          <Utensils className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : isBreakTea ? (
                          <Coffee className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : isHelper ? (
                          <Users className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Wrench className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          <span className="font-mono text-xs font-bold tabular-nums text-white">
                            {dayPrefix ? `${dayPrefix} · ` : ''}
                            {formatTimeRange(ev)}
                          </span>
                          <span className="rounded border border-white/10 bg-black/30 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-zinc-400">
                            {getShiftTag(ev.shift)}
                          </span>
                          {isBreakMeal && (
                            <span className="rounded bg-orange-500/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-orange-200">
                              YEMEK MOLASI
                            </span>
                          )}
                          {isBreakTea && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-extrabold text-amber-200">
                              ÇAY MOLASI
                            </span>
                          )}
                          {isHelper && (
                            <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-200">
                              YARDIMCI
                            </span>
                          )}
                          {ev.isLive && (
                            <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                              CANLI
                            </span>
                          )}
                        </div>

                        <div className="mt-1 text-xs font-bold text-zinc-100 break-words">
                          {ev.machine}
                        </div>

                        <div className="mt-0.5 text-[11px] text-zinc-400">
                          {isBreakMeal || isBreakTea ? (
                            <>
                              {ev.pausedBy
                                ? `${formatShortOperatorName(ev.pausedBy)} ile birlikte mola verildi`
                                : 'Arıza mola için duraklatıldı'}
                              {ev.isLive ? ' · Hâlâ molada' : ''}
                            </>
                          ) : (
                            <>
                              <span>{ev.action}</span>
                              {ev.jobType ? ` · ${ev.jobType}` : ''}
                            </>
                          )}
                        </div>

                        {ev.note && (
                          <p className="mt-1 rounded-md border border-white/10 bg-black/25 px-2 py-1 text-[11px] text-zinc-300 break-words">
                            {ev.note}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="shrink-0 text-right">
                      <span
                        className={`font-mono text-xs font-extrabold tabular-nums ${
                          isBreakMeal
                            ? 'text-orange-300'
                            : isBreakTea
                              ? 'text-amber-300'
                              : ev.isLive
                                ? 'text-emerald-300'
                                : 'text-[#22D3EE]'
                        }`}
                      >
                        {formatTrDuration(ev.minutes)}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-end border-t border-white/10 bg-[#0D1115] px-4 py-2.5">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[38px] rounded-lg bg-[#22D3EE] px-4 text-xs font-extrabold text-[#070A0D] hover:bg-[#22D3EE]/90"
          >
            Kapat
          </button>
        </div>
      </div>
    </div>
  );
}
