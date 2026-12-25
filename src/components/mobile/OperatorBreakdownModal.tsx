import {
  Activity,
  ArrowDown,
  ArrowRight,
  BarChart2,
  Clock,
  Coffee,
  GitBranch,
  List,
  Users,
  Utensils,
  Wrench,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { formatTrDuration, formatTrTime } from '../../lib/googleSheets';
import { getJobTypePushStyle } from '../../lib/jobTypeColors';
import { formatShortOperatorName } from '../../lib/maintenanceService';
import {
  buildOperatorShiftGantt,
  extractHelperActionNote,
  getGanttBarExitMeta,
  type GanttBarItem,
  type GanttTransition,
  type GanttTransitionKind,
  type ShiftKey,
} from '../../lib/operatorBreakdown';
import { isGenelMachineName } from '../../lib/shiftWorkload';
import type {
  ArchivedFaultRecord,
  FaultRecord,
  PerformanceLogRecord,
} from '../../types/app';

interface OperatorBreakdownModalProps {
  operatorName: string;
  discipline?: string;
  faults: FaultRecord[];
  performanceLogs: PerformanceLogRecord[];
  archivedFaults: ArchivedFaultRecord[];
  initialDayOffset: 0 | -1;
  initialShiftId: ShiftKey;
  helperMinLogMinutes: number;
  primaryMinLogMinutes: number;
  now?: Date;
  onClose: () => void;
}

type ViewMode = 'gantt' | 'list';
type EventKindFilter = 'all' | 'work' | 'breaks';

const ROW_HEIGHT = 64;

interface TransitionVisualStyle {
  stroke: string;
  text: string;
  bg: string;
  badgeClass: string;
  dashed?: boolean;
}

const TRANSITION_STYLES: Record<GanttTransitionKind, TransitionVisualStyle> = {
  urgent: {
    stroke: '#F43F5E',
    text: '#FDA4AF',
    bg: '#2A0B14',
    badgeClass: 'border-rose-500/50 bg-rose-500/15 text-rose-200',
  },
  closed: {
    stroke: '#34D399',
    text: '#6EE7B7',
    bg: '#07241A',
    badgeClass: 'border-emerald-400/50 bg-emerald-500/15 text-emerald-200',
  },
  waiting: {
    stroke: '#F59E0B',
    text: '#FCD34D',
    bg: '#271A06',
    badgeClass: 'border-amber-400/50 bg-amber-500/15 text-amber-200',
  },
  handover: {
    stroke: '#C084FC',
    text: '#E9D5FF',
    bg: '#1F1030',
    badgeClass: 'border-purple-400/50 bg-purple-500/15 text-purple-200',
  },
  'to-break': {
    stroke: '#FBBF24',
    text: '#FDE68A',
    bg: '#261A06',
    badgeClass: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
    dashed: true,
  },
  'from-break': {
    stroke: '#38BDF8',
    text: '#BAE6FD',
    bg: '#081F2D',
    badgeClass: 'border-sky-400/45 bg-sky-500/15 text-sky-200',
    dashed: true,
  },
  'helper-done': {
    stroke: '#818CF8',
    text: '#C7D2FE',
    bg: '#131630',
    badgeClass: 'border-indigo-400/45 bg-indigo-500/15 text-indigo-200',
    dashed: true,
  },
  switch: {
    stroke: '#94A3B8',
    text: '#CBD5E1',
    bg: '#111820',
    badgeClass: 'border-slate-400/40 bg-slate-500/15 text-slate-200',
    dashed: true,
  },
};

const ALL_TRANSITION_KINDS: GanttTransitionKind[] = [
  'urgent',
  'closed',
  'waiting',
  'handover',
  'to-break',
  'from-break',
  'helper-done',
  'switch',
];

function getBarFillHex(bar: GanttBarItem): string {
  const { kind, isLive, jobType } = bar.event;
  if (kind === 'break-meal') return '#FB923C';
  if (kind === 'break-tea') return '#FBBF24';
  if (isLive) return '#34D399';
  if (kind === 'work-helper') return '#818CF8';
  if (jobType) return getJobTypePushStyle(jobType).colorHex;
  return '#22D3EE';
}

function formatBarRange(bar: GanttBarItem): string {
  const startTxt = formatTrTime(bar.clippedStart);
  const endTxt = bar.event.isLive && !bar.clippedFromEnd ? 'Şimdi' : formatTrTime(bar.clippedEnd);
  const prefix = bar.clippedFromStart ? '← ' : '';
  const suffix = bar.clippedFromEnd ? ' →' : '';
  return `${prefix}${startTxt} – ${endTxt}${suffix}`;
}

interface RectBox {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function boxesOverlap(a: RectBox, b: RectBox, pad = 2): boolean {
  return !(
    a.x2 + pad <= b.x1 ||
    a.x1 - pad >= b.x2 ||
    a.y2 + pad <= b.y1 ||
    a.y1 - pad >= b.y2
  );
}

interface ComputedTransitionGeom {
  transition: GanttTransition;
  pathD: string;
  badgeX: number;
  badgeY: number;
  badgeW: number;
  badgeH: number;
  anchorX: number;
  anchorY: number;
}

export function OperatorBreakdownModal({
  operatorName,
  discipline,
  faults,
  performanceLogs,
  archivedFaults,
  initialDayOffset,
  initialShiftId,
  helperMinLogMinutes,
  primaryMinLogMinutes,
  now,
  onClose,
}: OperatorBreakdownModalProps) {
  const [dayOffset, setDayOffset] = useState<0 | -1>(initialDayOffset);
  const [shiftId, setShiftId] = useState<ShiftKey>(initialShiftId);
  const [viewMode, setViewMode] = useState<ViewMode>('gantt');
  const [kindFilter, setKindFilter] = useState<EventKindFilter>('all');
  const [selectedBarId, setSelectedBarId] = useState<string | null>(null);
  const [selectedTransitionId, setSelectedTransitionId] = useState<string | null>(null);
  const [showArrows, setShowArrows] = useState<boolean>(true);
  const [trackWidth, setTrackWidth] = useState<number>(680);
  const trackContainerRef = useRef<HTMLDivElement | null>(null);

  const gantt = useMemo(
    () =>
      buildOperatorShiftGantt({
        operatorName,
        faults,
        performanceLogs,
        archivedFaults,
        dayOffset,
        shiftId,
        helperMinLogMinutes,
        primaryMinLogMinutes,
        now,
      }),
    [
      operatorName,
      faults,
      performanceLogs,
      archivedFaults,
      dayOffset,
      shiftId,
      helperMinLogMinutes,
      primaryMinLogMinutes,
      now,
    ],
  );

  useEffect(() => {
    const el = trackContainerRef.current;
    if (!el) return;
    const syncWidth = () => {
      const next = Math.floor(el.clientWidth);
      if (next > 120) setTrackWidth(next);
    };
    syncWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(syncWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, [viewMode, gantt.lanes.length]);

  const barMap = useMemo(() => {
    const map = new Map<string, GanttBarItem>();
    for (const b of gantt.bars) map.set(b.id, b);
    return map;
  }, [gantt.bars]);

  const laneIndexMap = useMemo(() => {
    const map = new Map<string, number>();
    gantt.lanes.forEach((lane, idx) => map.set(lane.id, idx));
    return map;
  }, [gantt.lanes]);

  const outgoingByBarId = useMemo(() => {
    const map = new Map<string, GanttTransition>();
    for (const tr of gantt.transitions) map.set(tr.fromBarId, tr);
    return map;
  }, [gantt.transitions]);

  const incomingByBarId = useMemo(() => {
    const map = new Map<string, GanttTransition>();
    for (const tr of gantt.transitions) map.set(tr.toBarId, tr);
    return map;
  }, [gantt.transitions]);

  const selectedTransition = useMemo(() => {
    if (!selectedTransitionId) return null;
    return gantt.transitions.find((tr) => tr.id === selectedTransitionId) ?? null;
  }, [gantt.transitions, selectedTransitionId]);

  const selectedBar = useMemo(() => {
    if (selectedTransition) return null;
    if (!selectedBarId) return gantt.bars[gantt.bars.length - 1] ?? null;
    return gantt.bars.find((b) => b.id === selectedBarId) ?? gantt.bars[0] ?? null;
  }, [gantt.bars, selectedBarId, selectedTransition]);

  const hasExplicitFocus = selectedBarId !== null || selectedTransitionId !== null;

  const workCount = useMemo(
    () =>
      gantt.bars.filter(
        (b) => b.event.kind === 'work-primary' || b.event.kind === 'work-helper',
      ).length,
    [gantt.bars],
  );
  const breakCount = useMemo(
    () =>
      gantt.bars.filter(
        (b) => b.event.kind === 'break-tea' || b.event.kind === 'break-meal',
      ).length,
    [gantt.bars],
  );

  const visibleListBars = useMemo(() => {
    if (kindFilter === 'work') {
      return gantt.bars.filter(
        (b) => b.event.kind === 'work-primary' || b.event.kind === 'work-helper',
      );
    }
    if (kindFilter === 'breaks') {
      return gantt.bars.filter(
        (b) => b.event.kind === 'break-tea' || b.event.kind === 'break-meal',
      );
    }
    return gantt.bars;
  }, [gantt.bars, kindFilter]);

  const totalSvgHeight = Math.max(ROW_HEIGHT, gantt.lanes.length * ROW_HEIGHT);

  // Precompute transition SVG paths & collision-free badge positions in exact pixel coordinates
  const transitionGeoms = useMemo<ComputedTransitionGeom[]>(() => {
    if (!showArrows || gantt.transitions.length === 0) return [];
    const toX = (pct: number) => (pct / 100) * trackWidth;
    const laneCenterY = (idx: number) => idx * ROW_HEIGHT + ROW_HEIGHT / 2;

    // Collect bar rectangles so transition badges avoid sitting directly on top of bars
    const barBoxes: RectBox[] = [];
    for (const bar of gantt.bars) {
      const lIdx = laneIndexMap.get(bar.laneId);
      if (lIdx === undefined) continue;
      const x1 = toX(bar.startPct);
      const w = Math.max(6, toX(bar.widthPct));
      const cy = laneCenterY(lIdx);
      barBoxes.push({ x1, y1: cy - 14, x2: x1 + w, y2: cy + 14 });
    }

    const placedBadges: RectBox[] = [];
    const results: ComputedTransitionGeom[] = [];

    for (const tr of gantt.transitions) {
      const fromBar = barMap.get(tr.fromBarId);
      const toBar = barMap.get(tr.toBarId);
      if (!fromBar || !toBar) continue;
      const fromLaneIdx = laneIndexMap.get(tr.fromLaneId);
      const toLaneIdx = laneIndexMap.get(tr.toLaneId);
      if (fromLaneIdx === undefined || toLaneIdx === undefined) continue;

      const fromLeft = toX(fromBar.startPct);
      const fromW = Math.max(6, toX(fromBar.widthPct));
      const fromRight = fromLeft + fromW;
      const y1 = laneCenterY(fromLaneIdx);

      const toLeft = toX(toBar.startPct);
      const toW = Math.max(6, toX(toBar.widthPct));
      const toRight = toLeft + toW;
      const y2 = laneCenterY(toLaneIdx);

      let pathD = '';
      let anchorX = 0;
      let anchorY = 0;

      if (fromLaneIdx === toLaneIdx) {
        // Same lane: smooth arch above the bars
        const sx = Math.max(fromLeft + 2, fromRight - Math.min(5, fromW / 3));
        const sy = y1 - 13;
        const ex = Math.min(toRight - 2, toLeft + Math.min(5, toW / 3));
        const ey = y2 - 15;
        const arcY = Math.max(6, y1 - 30);
        pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${arcY.toFixed(1)}, ${ex.toFixed(1)} ${arcY.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`;
        anchorX = (sx + ex) / 2;
        anchorY = Math.max(10, y1 - 24);
      } else {
        const gapX = toLeft - fromRight;
        const goingDown = y2 > y1;
        const dirY = goingDown ? 1 : -1;

        if (gapX >= 14) {
          // Generous horizontal gap: right-center of source -> left-center of target
          const sx = fromRight + 1;
          const sy = y1;
          const ex = toLeft - 4;
          const ey = y2;
          const ctrl = Math.max(18, Math.min(56, gapX * 0.48));
          pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${(sx + ctrl).toFixed(1)} ${sy.toFixed(1)}, ${(ex - ctrl).toFixed(1)} ${ey.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          anchorX = (sx + ex) / 2;
          anchorY = (sy + ey) / 2;
        } else {
          // Tight / immediate transition: depart bottom/top edge near end -> arrive top/bottom edge near start
          const sx = Math.max(fromLeft + 3, fromRight - Math.min(6, fromW / 2));
          const sy = y1 + dirY * 13;
          const ex = Math.min(toRight - 3, toLeft + Math.min(6, toW / 2));
          const ey = y2 - dirY * 16;
          const midY = (sy + ey) / 2;
          pathD = `M ${sx.toFixed(1)} ${sy.toFixed(1)} C ${sx.toFixed(1)} ${midY.toFixed(1)}, ${ex.toFixed(1)} ${midY.toFixed(1)}, ${ex.toFixed(1)} ${ey.toFixed(1)}`;
          anchorX = (sx + ex) / 2;
          anchorY = midY;
        }
      }

      const gapSuffix = ` · ${tr.gapMinutes} dk`;
      const badgeW = Math.max(
        66,
        Math.round(tr.shortLabel.length * 5.2 + gapSuffix.length * 5.6 + 18),
      );
      const badgeH = 17;

      const clampX = (cx: number) =>
        Math.max(badgeW / 2 + 4, Math.min(trackWidth - badgeW / 2 - 4, cx));
      const clampY = (cy: number) =>
        Math.max(badgeH / 2 + 2, Math.min(totalSvgHeight - badgeH / 2 - 2, cy));

      const yOffsets = [0, -18, 18, -36, 36, -54, 54];
      const xOffsets = [0, 26, -26, 52, -52];

      let bestX = clampX(anchorX);
      let bestY = clampY(anchorY);
      let bestScore = Number.POSITIVE_INFINITY;

      for (const dy of yOffsets) {
        for (const dx of xOffsets) {
          const cx = clampX(anchorX + dx);
          const cy = clampY(anchorY + dy);
          const candidate: RectBox = {
            x1: cx - badgeW / 2,
            y1: cy - badgeH / 2,
            x2: cx + badgeW / 2,
            y2: cy + badgeH / 2,
          };
          let penalty = Math.hypot(cx - anchorX, cy - anchorY) * 0.25;
          for (const prev of placedBadges) {
            if (boxesOverlap(candidate, prev, 3)) penalty += 1000;
          }
          for (const bBox of barBoxes) {
            if (boxesOverlap(candidate, bBox, 1)) penalty += 180;
          }
          if (penalty < bestScore) {
            bestScore = penalty;
            bestX = cx;
            bestY = cy;
            if (penalty < 1) break;
          }
        }
        if (bestScore < 1) break;
      }

      placedBadges.push({
        x1: bestX - badgeW / 2,
        y1: bestY - badgeH / 2,
        x2: bestX + badgeW / 2,
        y2: bestY + badgeH / 2,
      });

      results.push({
        transition: tr,
        pathD,
        badgeX: bestX,
        badgeY: bestY,
        badgeW,
        badgeH,
        anchorX,
        anchorY,
      });
    }

    return results;
  }, [showArrows, gantt.transitions, gantt.bars, trackWidth, laneIndexMap, barMap, totalSvgHeight]);

  const toX = (pct: number) => (pct / 100) * trackWidth;
  const laneCenterY = (idx: number) => idx * ROW_HEIGHT + ROW_HEIGHT / 2;

  const genelAudit = useMemo(() => {
    let genelJobCount = 0;
    let genelMinutes = 0;
    let totalWorkMins = 0;
    for (const bar of gantt.bars) {
      if (bar.event.kind !== 'work-primary' && bar.event.kind !== 'work-helper') continue;
      totalWorkMins += bar.clippedMinutes;
      if (isGenelMachineName(bar.event.machine)) {
        genelJobCount += 1;
        genelMinutes += bar.clippedMinutes;
      }
    }
    const baseTotal = Math.max(totalWorkMins, gantt.totalWorkMinutes);
    const genelSharePct =
      baseTotal > 0 ? Math.min(100, Math.round((genelMinutes / baseTotal) * 100)) : 0;
    const hasHighGenelAlert =
      genelJobCount >= 2 || (baseTotal >= 30 && genelSharePct >= 60);
    return { genelJobCount, genelMinutes, genelSharePct, hasHighGenelAlert };
  }, [gantt.bars, gantt.totalWorkMinutes]);

  const helperWorkNotes = useMemo(() => {
    const out: {
      barId: string;
      range: string;
      machine: string;
      minutes: number;
      note: string;
      isGenel: boolean;
    }[] = [];
    for (const bar of gantt.bars) {
      if (bar.event.kind !== 'work-helper') continue;
      const helperNote =
        extractHelperActionNote(bar.event.action) ||
        (bar.event.id.startsWith('open-seg::') ? bar.event.note?.trim() : undefined);
      if (!helperNote) continue;
      out.push({
        barId: bar.id,
        range: formatBarRange(bar),
        machine: bar.event.machine,
        minutes: bar.clippedMinutes,
        note: helperNote,
        isGenel: isGenelMachineName(bar.event.machine),
      });
    }
    return out;
  }, [gantt.bars]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="op-breakdown-title"
      className="fixed inset-0 z-[55] flex items-end justify-center bg-black/80 backdrop-blur-sm sm:items-center sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="flex max-h-[92dvh] w-full max-w-5xl flex-col overflow-hidden rounded-t-2xl border border-white/15 bg-[#12161A] shadow-2xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 bg-[#0D1115] px-4 py-3.5">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3
                id="op-breakdown-title"
                className="truncate text-base font-extrabold tracking-tight text-white"
              >
                {operatorName}
              </h3>
              {discipline && (
                <span className="rounded-md border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-2 py-0.5 font-mono text-[10px] font-bold text-[#22D3EE]">
                  {discipline}
                </span>
              )}
              {gantt.isCurrentShift && (
                <span className="rounded-md border border-emerald-400/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                  CANLI VARDİYA
                </span>
              )}
              {gantt.breaks.activeBreakReason && (
                <span className="rounded-md border border-amber-400/45 bg-amber-500/15 px-2 py-0.5 font-mono text-[10px] font-bold text-amber-300">
                  Şu an {gantt.breaks.activeBreakReason}
                </span>
              )}
              {genelAudit.hasHighGenelAlert && (
                <span
                  title={`GENEL işlerde toplam ${genelAudit.genelMinutes} dk`}
                  className="rounded-md border border-orange-400/55 bg-gradient-to-r from-rose-500/25 to-orange-500/25 px-2 py-0.5 font-mono text-[10px] font-extrabold text-orange-200"
                >
                  ⚠️ SÜREKLİ GENEL ({genelAudit.genelJobCount} kez · %{genelAudit.genelSharePct})
                </span>
              )}
            </div>
            <p className="mt-0.5 font-mono text-[11px] text-zinc-400">
              {gantt.dateStr} · {gantt.shiftLabel} · 8 saatlik Gantt çalışma, mola &amp; geçiş akışı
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
          {/* Day + Shift Switcher + Arrow Toggle + View Mode Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0E11] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => {
                    setDayOffset(0);
                    setSelectedBarId(null);
                    setSelectedTransitionId(null);
                  }}
                  className={`min-h-[30px] rounded-md px-2.5 transition-colors ${
                    dayOffset === 0
                      ? 'bg-[#22D3EE] font-bold text-[#070A0D]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Bugün
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDayOffset(-1);
                    setSelectedBarId(null);
                    setSelectedTransitionId(null);
                  }}
                  className={`min-h-[30px] rounded-md px-2.5 transition-colors ${
                    dayOffset === -1
                      ? 'bg-[#22D3EE] font-bold text-[#070A0D]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  Dün
                </button>
              </div>

              <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0E11] p-0.5 text-[11px] font-semibold">
                {(
                  [
                    { id: 'v1', label: '1. Vrd (00–08)' },
                    { id: 'v2', label: '2. Vrd (08–16)' },
                    { id: 'v3', label: '3. Vrd (16–24)' },
                  ] as const
                ).map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setShiftId(s.id);
                      setSelectedBarId(null);
                      setSelectedTransitionId(null);
                    }}
                    className={`min-h-[30px] rounded-md px-2 transition-colors ${
                      shiftId === s.id
                        ? 'bg-white/15 font-bold text-white'
                        : 'text-zinc-400 hover:text-white'
                    }`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {viewMode === 'gantt' && gantt.transitions.length > 0 && (
                <button
                  type="button"
                  onClick={() => setShowArrows((prev) => !prev)}
                  className={`inline-flex min-h-[32px] items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-bold transition-colors ${
                    showArrows
                      ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-200 hover:bg-emerald-500/20'
                      : 'border-white/10 bg-[#0B0E11] text-zinc-400 hover:text-white'
                  }`}
                >
                  <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Geçiş Okları ({gantt.transitions.length})</span>
                </button>
              )}

              <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0E11] p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setViewMode('gantt')}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 transition-colors ${
                    viewMode === 'gantt'
                      ? 'bg-[#22D3EE] font-bold text-[#070A0D]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <BarChart2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Gantt Şeması</span>
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  className={`inline-flex min-h-[30px] items-center gap-1.5 rounded-md px-2.5 transition-colors ${
                    viewMode === 'list'
                      ? 'bg-[#22D3EE] font-bold text-[#070A0D]'
                      : 'text-zinc-400 hover:text-white'
                  }`}
                >
                  <List className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Liste ({gantt.bars.length})</span>
                </button>
              </div>
            </div>
          </div>

          {/* Frequent GENEL Audit Banner */}
          {genelAudit.hasHighGenelAlert && (
            <div className="rounded-xl border border-orange-400/50 bg-gradient-to-r from-rose-950/55 to-orange-950/45 px-3.5 py-2.5 text-xs text-orange-100">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-extrabold text-orange-200">
                  ⚠️ SÜREKLİ GENEL UYARISI · {genelAudit.genelJobCount} kez · %
                  {genelAudit.genelSharePct}
                </span>
                <span className="font-mono text-[11px] font-bold tabular-nums text-orange-200">
                  GENEL Toplam: {formatTrDuration(genelAudit.genelMinutes)}
                </span>
              </div>
              <p className="mt-1 text-[11px] leading-relaxed text-orange-100/85">
                Bu vardiyada <strong className="text-white">GENEL</strong> kodlu işlere sık giriş tespit edildi. Yardımcı çıkış açıklamalarını ve geçiş akışını aşağıdan denetleyebilirsiniz.
              </p>
            </div>
          )}

          {/* Helper Exit Work Descriptions Audit Strip */}
          {helperWorkNotes.length > 0 && (
            <div className="rounded-xl border border-indigo-400/35 bg-indigo-950/25 px-3.5 py-2.5 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono text-[10px] font-extrabold uppercase tracking-wider text-indigo-300">
                  Yardımcı Çıkış İş Açıklamaları ({helperWorkNotes.length})
                </span>
              </div>
              <div className="space-y-1.5">
                {helperWorkNotes.map((item) => (
                  <button
                    key={item.barId}
                    type="button"
                    onClick={() => {
                      setViewMode('gantt');
                      setSelectedTransitionId(null);
                      setSelectedBarId(item.barId);
                    }}
                    className="flex w-full flex-col gap-0.5 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-left transition-colors hover:border-indigo-400/45 hover:bg-black/45"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px]">
                      <span className="font-bold text-white">
                        {item.machine}
                        {item.isGenel && (
                          <span className="ml-1.5 rounded bg-orange-500/25 px-1 py-0.5 font-mono text-[9px] font-extrabold text-orange-200">
                            GENEL
                          </span>
                        )}
                      </span>
                      <span className="font-mono text-[10px] text-indigo-200 tabular-nums">
                        {item.range} · {formatTrDuration(item.minutes)}
                      </span>
                    </div>
                    <p className="text-xs text-indigo-100/95 break-words">{item.note}</p>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* 4 Summary KPI Cards */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border border-[#22D3EE]/25 bg-[#0C171B] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-[#22D3EE]">
                <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Net Çalışma</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-white">
                {formatTrDuration(gantt.totalWorkMinutes + gantt.liveWorkMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                Ana {formatTrDuration(gantt.primaryWorkMinutes)}
                {gantt.helperWorkMinutes > 0
                  ? ` · Yrd ${formatTrDuration(gantt.helperWorkMinutes)}`
                  : ''}
              </div>
              {gantt.liveWorkMinutes > 0 && (
                <div className="mt-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                  +{formatTrDuration(gantt.liveWorkMinutes)} canlı
                </div>
              )}
            </div>

            <div className="rounded-xl border border-emerald-400/25 bg-[#0C1814] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-emerald-300">
                <Activity className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Vardiya Doluluğu</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-emerald-200">
                %{gantt.utilizationPct}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                Aktif {formatTrDuration(gantt.coveredWorkMinutes)} /{' '}
                {formatTrDuration(gantt.elapsedShiftMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-500">
                Boş süre: {formatTrDuration(gantt.idleMinutes)}
              </div>
            </div>

            <div className="rounded-xl border border-amber-400/25 bg-[#19150C] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-amber-300">
                <Coffee className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Çay Molası</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-amber-200">
                {formatTrDuration(gantt.breaks.teaMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                {gantt.breaks.teaCount > 0 ? `${gantt.breaks.teaCount} kez çıkıldı` : 'Kayıt yok'}
              </div>
            </div>

            <div className="rounded-xl border border-orange-400/25 bg-[#1B120C] p-3">
              <div className="flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-orange-300">
                <Utensils className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>Yemek Molası</span>
              </div>
              <div className="mt-1 font-mono text-base font-black tabular-nums text-orange-200">
                {formatTrDuration(gantt.breaks.mealMinutes)}
              </div>
              <div className="mt-0.5 font-mono text-[10px] text-zinc-400">
                {gantt.breaks.mealCount > 0 ? `${gantt.breaks.mealCount} kez çıkıldı` : 'Kayıt yok'}
              </div>
            </div>
          </div>

          {viewMode === 'gantt' ? (
            <div className="space-y-3">
              {gantt.isFutureShift ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#0D1013] px-4 py-8 text-center text-xs text-zinc-400">
                  Bu vardiya henüz başlamadı.
                </div>
              ) : gantt.lanes.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#0D1013] px-4 py-8 text-center text-xs text-zinc-400">
                  {gantt.dateStr} · {gantt.shiftShortLabel} için çalışma veya mola kaydı bulunamadı.
                </div>
              ) : (
                <>
                  {/* 8-Hour Unified Gantt Chart with Cross-Lane Transition Arrows */}
                  <div className="overflow-x-auto rounded-xl border border-white/10 bg-[#0B0F13]">
                    <div className="min-w-[660px]">
                      {/* Hour Ruler Header */}
                      <div className="flex items-center border-b border-white/10 bg-[#0E1318]">
                        <div className="w-40 shrink-0 border-r border-white/10 px-3 py-2 font-mono text-[10px] font-bold uppercase tracking-wider text-zinc-400 sm:w-48">
                          Makine / Satır
                        </div>
                        <div className="flex-1 px-2 py-2">
                          <div className="grid grid-cols-8 font-mono text-[10px] font-semibold tabular-nums text-zinc-400">
                            {gantt.hourTicks.slice(0, 8).map((tick, idx) => (
                              <div key={tick.hourLabel} className="flex items-center justify-between">
                                <span>{tick.hourLabel}</span>
                                {idx === 7 && (
                                  <span className="text-zinc-500">
                                    {gantt.hourTicks[8]?.hourLabel}
                                  </span>
                                )}
                              </div>
                            ))}
                          </div>
                        </div>
                      </div>

                      {/* Body: Fixed-height Left Lane Labels + Unified Right Timeline SVG */}
                      <div className="flex items-stretch">
                        {/* Left Lane Labels Column */}
                        <div className="w-40 shrink-0 divide-y divide-white/8 border-r border-white/10 sm:w-48">
                          {gantt.lanes.map((lane) => {
                            const isBreakLane = lane.kind === 'breaks';
                            return (
                              <div
                                key={lane.id}
                                className={`flex h-16 flex-col justify-center px-3 ${
                                  isBreakLane ? 'bg-amber-950/15' : ''
                                }`}
                              >
                                <div className="flex items-center gap-1.5">
                                  {isBreakLane ? (
                                    <Coffee
                                      className="h-3.5 w-3.5 shrink-0 text-amber-300"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Wrench
                                      className={`h-3.5 w-3.5 shrink-0 ${
                                        lane.hasLive ? 'text-emerald-400' : 'text-[#22D3EE]'
                                      }`}
                                      aria-hidden="true"
                                    />
                                  )}
                                  <span
                                    className="truncate text-xs font-bold text-white"
                                    title={lane.label}
                                  >
                                    {lane.label}
                                  </span>
                                </div>
                                <div className="mt-1 flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
                                  <span className="shrink-0 whitespace-nowrap font-bold text-[#22D3EE]">
                                    {formatTrDuration(lane.totalMinutes)}
                                  </span>
                                  {lane.jobType && (
                                    <span className="truncate text-zinc-500">· {lane.jobType}</span>
                                  )}
                                </div>
                              </div>
                            );
                          })}
                        </div>

                        {/* Right Unified 8-Hour Timeline SVG */}
                        <div className="min-w-0 flex-1 px-2">
                          <div ref={trackContainerRef} className="w-full">
                            <svg
                              width={trackWidth}
                              height={totalSvgHeight}
                              viewBox={`0 0 ${trackWidth} ${totalSvgHeight}`}
                              className="block w-full overflow-visible"
                              role="img"
                              aria-label="8 saatlik Gantt zaman çizelgesi ve geçiş okları"
                              onClick={() => {
                                setSelectedBarId(null);
                                setSelectedTransitionId(null);
                              }}
                            >
                            <defs>
                              {ALL_TRANSITION_KINDS.map((kind) => (
                                <marker
                                  key={kind}
                                  id={`gantt-arrow-${kind}`}
                                  viewBox="0 0 10 10"
                                  refX="8"
                                  refY="5"
                                  markerWidth="6"
                                  markerHeight="6"
                                  orient="auto-start-reverse"
                                >
                                  <path
                                    d="M 1 1.5 L 9 5 L 1 8.5 z"
                                    fill={TRANSITION_STYLES[kind].stroke}
                                  />
                                </marker>
                              ))}
                            </defs>

                            {/* Layer 1: Lane backgrounds, dividers & track strips */}
                            {gantt.lanes.map((lane, laneIdx) => {
                              const rowTop = laneIdx * ROW_HEIGHT;
                              const cy = laneCenterY(laneIdx);
                              const isBreakLane = lane.kind === 'breaks';
                              return (
                                <g key={lane.id}>
                                  {isBreakLane && (
                                    <rect
                                      x={0}
                                      y={rowTop}
                                      width={trackWidth}
                                      height={ROW_HEIGHT}
                                      fill="rgba(120,53,15,0.14)"
                                    />
                                  )}
                                  {laneIdx < gantt.lanes.length - 1 && (
                                    <line
                                      x1={0}
                                      x2={trackWidth}
                                      y1={rowTop + ROW_HEIGHT}
                                      y2={rowTop + ROW_HEIGHT}
                                      stroke="rgba(255,255,255,0.08)"
                                      strokeWidth="1"
                                    />
                                  )}
                                  <rect
                                    x={0}
                                    y={cy - 16}
                                    width={trackWidth}
                                    height={32}
                                    rx={6}
                                    fill="#131920"
                                  />
                                </g>
                              );
                            })}

                            {/* Layer 2: Full-Height Hourly Grid Lines */}
                            {gantt.hourTicks.map((tick) => {
                              const x = toX(tick.pct);
                              return (
                                <line
                                  key={tick.hourLabel}
                                  x1={x}
                                  x2={x}
                                  y1={0}
                                  y2={totalSvgHeight}
                                  stroke="rgba(255,255,255,0.07)"
                                  strokeWidth="1"
                                />
                              );
                            })}

                            {/* Layer 3: Transition Curves & Arrowheads */}
                            {showArrows &&
                              transitionGeoms.map(({ transition: tr, pathD }) => {
                                const style = TRANSITION_STYLES[tr.kind];
                                const isFocused =
                                  selectedTransitionId === tr.id ||
                                  (selectedBarId !== null &&
                                    (tr.fromBarId === selectedBarId ||
                                      tr.toBarId === selectedBarId));
                                const dimmed = hasExplicitFocus && !isFocused;
                                const strokeOpacity = isFocused
                                  ? 1
                                  : dimmed
                                    ? 0.22
                                    : tr.kind === 'urgent' || tr.kind === 'closed'
                                      ? 0.9
                                      : 0.72;
                                const strokeWidth = isFocused
                                  ? 2.4
                                  : tr.kind === 'urgent'
                                    ? 2.0
                                    : 1.5;

                                return (
                                  <g
                                    key={`curve::${tr.id}`}
                                    className="cursor-pointer"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedTransitionId(tr.id);
                                      setSelectedBarId(null);
                                    }}
                                  >
                                    <title>
                                      {`${tr.fromMachine} → ${tr.toMachine}: ${tr.fullLabel}${
                                        tr.gapMinutes > 0 ? ` (${formatTrDuration(tr.gapMinutes)} sonra)` : ' (hemen)'
                                      }`}
                                    </title>
                                    {/* Wide transparent hit target for easy click/tap */}
                                    <path
                                      d={pathD}
                                      fill="none"
                                      stroke="transparent"
                                      strokeWidth="12"
                                    />
                                    <path
                                      d={pathD}
                                      fill="none"
                                      stroke={style.stroke}
                                      strokeOpacity={strokeOpacity}
                                      strokeWidth={strokeWidth}
                                      strokeDasharray={style.dashed ? '4 3' : undefined}
                                      markerEnd={`url(#gantt-arrow-${tr.kind})`}
                                    />
                                  </g>
                                );
                              })}

                            {/* Layer 4: Activity Bars + Duration Labels + Terminal Status Badges */}
                            {gantt.lanes.map((lane, laneIdx) => {
                              const cy = laneCenterY(laneIdx);
                              return lane.bars.map((bar, barIdx) => {
                                const fill = getBarFillHex(bar);
                                const isSelected =
                                  selectedBarId === bar.id ||
                                  (selectedBarId === null &&
                                    selectedTransitionId === null &&
                                    selectedBar?.id === bar.id);
                                const isLinkedToTransition =
                                  selectedTransition !== null &&
                                  (selectedTransition.fromBarId === bar.id ||
                                    selectedTransition.toBarId === bar.id);

                                const barX = toX(bar.startPct);
                                const barW = Math.max(6, toX(bar.widthPct));
                                const barEndX = barX + barW;

                                const prevBar = barIdx > 0 ? lane.bars[barIdx - 1] : null;
                                const nextBar =
                                  barIdx < lane.bars.length - 1 ? lane.bars[barIdx + 1] : null;
                                const rightGapPx =
                                  (nextBar ? toX(nextBar.startPct) : trackWidth) - barEndX;
                                const leftGapPx =
                                  barX -
                                  (prevBar
                                    ? toX(prevBar.startPct) + Math.max(6, toX(prevBar.widthPct))
                                    : 0);

                                let labelText = `${bar.clippedMinutes} dk`;
                                let labelX = barX + barW / 2;
                                let labelAnchor: 'start' | 'middle' | 'end' = 'middle';
                                let labelFill = '#070A0D';
                                let labelFontSize = '10';
                                let labelFontWeight = '800';

                                if (barW >= 42) {
                                  labelText = `${bar.clippedMinutes} dk`;
                                  labelFontSize = '10';
                                } else if (barW >= 24) {
                                  labelText = `${bar.clippedMinutes}d`;
                                  labelFontSize = '9.5';
                                } else if (barW >= 15) {
                                  labelText = `${bar.clippedMinutes}`;
                                  labelFontSize = '9';
                                } else if (rightGapPx >= 42) {
                                  labelText = `${bar.clippedMinutes} dk`;
                                  labelX = Math.min(trackWidth - 4, barEndX + 5);
                                  labelAnchor = 'start';
                                  labelFill = '#E4E4E7';
                                  labelFontSize = '9.5';
                                  labelFontWeight = '700';
                                } else if (leftGapPx >= 42) {
                                  labelText = `${bar.clippedMinutes} dk`;
                                  labelX = Math.max(4, barX - 5);
                                  labelAnchor = 'end';
                                  labelFill = '#E4E4E7';
                                  labelFontSize = '9.5';
                                  labelFontWeight = '700';
                                } else {
                                  labelText = `${bar.clippedMinutes}`;
                                  labelFontSize = '8.5';
                                }

                                // Terminal exit badge when this bar has NO outgoing arrow (e.g. last job closed/handed over)
                                const hasOutgoing = outgoingByBarId.has(bar.id);
                                const exitMeta =
                                  !hasOutgoing && !bar.event.isLive
                                    ? getGanttBarExitMeta(bar.event)
                                    : null;
                                const showTerminalTag =
                                  showArrows &&
                                  exitMeta !== null &&
                                  (exitMeta.kind === 'closed' ||
                                    exitMeta.kind === 'urgent' ||
                                    exitMeta.kind === 'waiting' ||
                                    exitMeta.kind === 'handover');

                                let termTagX = barEndX + 6;
                                let termTagY = cy;
                                const termTagW = exitMeta
                                  ? Math.max(54, Math.round(exitMeta.shortLabel.length * 5.6 + 14))
                                  : 0;
                                if (showTerminalTag && termTagX + termTagW > trackWidth - 2) {
                                  // Place neatly above the bar if near the right border
                                  termTagX = Math.max(
                                    2,
                                    Math.min(trackWidth - termTagW - 2, barX + barW / 2 - termTagW / 2),
                                  );
                                  termTagY = Math.max(10, cy - 23);
                                }

                                return (
                                  <g
                                    key={bar.id}
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setSelectedTransitionId(null);
                                      setSelectedBarId(bar.id);
                                    }}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Enter' || e.key === ' ') {
                                        e.preventDefault();
                                        setSelectedTransitionId(null);
                                        setSelectedBarId(bar.id);
                                      }
                                    }}
                                    className="cursor-pointer outline-none"
                                  >
                                    <title>
                                      {`${bar.event.machine} · ${formatBarRange(bar)} (${formatTrDuration(bar.clippedMinutes)}) · ${bar.event.action}`}
                                    </title>
                                    <rect
                                      x={barX}
                                      y={isSelected || isLinkedToTransition ? cy - 15 : cy - 13}
                                      width={barW}
                                      height={isSelected || isLinkedToTransition ? 30 : 26}
                                      rx="5"
                                      fill={fill}
                                      fillOpacity={isSelected || isLinkedToTransition ? 1 : 0.9}
                                      stroke={
                                        isSelected || isLinkedToTransition
                                          ? '#FFFFFF'
                                          : 'rgba(7,10,13,0.75)'
                                      }
                                      strokeWidth={isSelected || isLinkedToTransition ? 2 : 1}
                                    />
                                    <text
                                      x={labelX}
                                      y={cy + 3.5}
                                      textAnchor={labelAnchor}
                                      fill={labelFill}
                                      fontSize={labelFontSize}
                                      fontWeight={labelFontWeight}
                                      fontFamily="ui-monospace, SFMono-Regular, monospace"
                                      pointerEvents="none"
                                      className="select-none"
                                    >
                                      {labelText}
                                    </text>

                                    {showTerminalTag && exitMeta && (
                                      <g pointerEvents="none" className="select-none">
                                        <rect
                                          x={termTagX}
                                          y={termTagY - 8}
                                          width={termTagW}
                                          height={16}
                                          rx="8"
                                          fill={TRANSITION_STYLES[exitMeta.kind].bg}
                                          stroke={TRANSITION_STYLES[exitMeta.kind].stroke}
                                          strokeWidth="1"
                                        />
                                        <text
                                          x={termTagX + termTagW / 2}
                                          y={termTagY + 3}
                                          textAnchor="middle"
                                          fill={TRANSITION_STYLES[exitMeta.kind].text}
                                          fontSize="9"
                                          fontWeight="700"
                                          fontFamily="ui-sans-serif, system-ui, sans-serif"
                                        >
                                          {exitMeta.shortLabel}
                                        </text>
                                      </g>
                                    )}
                                  </g>
                                );
                              });
                            })}

                            {/* Layer 5: Transition Label Badges (always above bars & curves) */}
                            {showArrows &&
                              transitionGeoms.map(
                                ({ transition: tr, badgeX, badgeY, badgeW, badgeH }) => {
                                  const style = TRANSITION_STYLES[tr.kind];
                                  const isFocused =
                                    selectedTransitionId === tr.id ||
                                    (selectedBarId !== null &&
                                      (tr.fromBarId === selectedBarId ||
                                        tr.toBarId === selectedBarId));
                                  const dimmed = hasExplicitFocus && !isFocused;

                                  return (
                                    <g
                                      key={`badge::${tr.id}`}
                                      role="button"
                                      tabIndex={0}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSelectedTransitionId(tr.id);
                                        setSelectedBarId(null);
                                      }}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter' || e.key === ' ') {
                                          e.preventDefault();
                                          setSelectedTransitionId(tr.id);
                                          setSelectedBarId(null);
                                        }
                                      }}
                                      opacity={dimmed ? 0.3 : 1}
                                      className="cursor-pointer outline-none"
                                    >
                                      <title>
                                        {`${tr.fromMachine} → ${tr.toMachine}: ${tr.fullLabel}${
                                          tr.gapMinutes > 0
                                            ? ` (${formatTrDuration(tr.gapMinutes)} sonra)`
                                            : ''
                                        }`}
                                      </title>
                                      <rect
                                        x={badgeX - badgeW / 2}
                                        y={badgeY - badgeH / 2}
                                        width={badgeW}
                                        height={badgeH}
                                        rx="8"
                                        fill={style.bg}
                                        stroke={isFocused ? '#FFFFFF' : style.stroke}
                                        strokeWidth={isFocused ? 1.5 : 1}
                                      />
                                      <text
                                        x={badgeX}
                                        y={badgeY + 3}
                                        textAnchor="middle"
                                        fill={style.text}
                                        fontSize="9"
                                        fontWeight="700"
                                        fontFamily="ui-sans-serif, system-ui, sans-serif"
                                        pointerEvents="none"
                                        className="select-none"
                                      >
                                        <tspan>{tr.shortLabel}</tspan>
                                        <tspan
                                          fill="#FFFFFF"
                                          fontWeight="800"
                                          fontFamily="ui-monospace, SFMono-Regular, monospace"
                                        >
                                          {` · ${tr.gapMinutes} dk`}
                                        </tspan>
                                      </text>
                                    </g>
                                  );
                                },
                              )}

                            {/* Layer 6: Current Time Indicator */}
                            {gantt.nowPct !== null && (
                              <line
                                x1={toX(gantt.nowPct)}
                                x2={toX(gantt.nowPct)}
                                y1={0}
                                y2={totalSvgHeight}
                                stroke="#F43F5E"
                                strokeWidth="2"
                                strokeDasharray="3 2"
                                pointerEvents="none"
                              />
                            )}
                            </svg>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Legend */}
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-1 text-[11px] text-zinc-400">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#22D3EE]" />
                      Ana Operatör
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#818CF8]" />
                      Yardımcı
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#34D399]" />
                      Canlı
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#FBBF24]" />
                      Çay
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-sm bg-[#FB923C]" />
                      Yemek
                    </span>
                    {showArrows && gantt.transitions.length > 0 && (
                      <>
                        <span className="inline-flex items-center gap-1 text-emerald-300">
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          Arızayı Kapattı
                        </span>
                        <span className="inline-flex items-center gap-1 text-rose-300">
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          Acil Geçiş
                        </span>
                        <span className="inline-flex items-center gap-1 text-amber-300">
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          Mola / Parça
                        </span>
                        <span className="inline-flex items-center gap-1 text-purple-300">
                          <ArrowRight className="h-3 w-3" aria-hidden="true" />
                          Devir
                        </span>
                      </>
                    )}
                    {gantt.nowPct !== null && (
                      <span className="inline-flex items-center gap-1.5 text-rose-300">
                        <span className="h-3 w-0.5 bg-rose-500" />
                        Şu an ({formatTrTime(now ?? new Date())})
                      </span>
                    )}
                  </div>

                  {/* Selected Transition Inspector */}
                  {selectedTransition && (
                    <div className="rounded-xl border border-white/15 bg-[#0D1419] p-3.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-extrabold uppercase ${
                              TRANSITION_STYLES[selectedTransition.kind].badgeClass
                            }`}
                          >
                            <ArrowRight className="h-3 w-3" aria-hidden="true" />
                            {selectedTransition.shortLabel}
                          </span>
                          <span className="font-mono text-xs text-zinc-400">
                            {selectedTransition.gapMinutes > 0
                              ? `${formatTrDuration(selectedTransition.gapMinutes)} ara ile geçiş`
                              : 'Hemen ardından geçiş'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setSelectedTransitionId(null)}
                          className="font-mono text-[10px] font-semibold text-zinc-400 hover:text-white"
                        >
                          Tüm okları göster
                        </button>
                      </div>

                      <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs font-bold text-white">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTransitionId(null);
                            setSelectedBarId(selectedTransition.fromBarId);
                          }}
                          className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 hover:bg-white/10"
                        >
                          {selectedTransition.fromMachine}
                        </button>
                        <ArrowRight className="h-4 w-4 shrink-0 text-zinc-400" aria-hidden="true" />
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedTransitionId(null);
                            setSelectedBarId(selectedTransition.toBarId);
                          }}
                          className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 hover:bg-white/10"
                        >
                          {selectedTransition.toMachine}
                        </button>
                      </div>

                      <p className="mt-2 text-xs text-zinc-300">
                        {selectedTransition.fullLabel}
                        {selectedTransition.rawAction &&
                        selectedTransition.rawAction.toLocaleUpperCase('tr-TR') !==
                          selectedTransition.fullLabel.toLocaleUpperCase('tr-TR')
                          ? ` (${selectedTransition.rawAction})`
                          : ''}
                      </p>
                    </div>
                  )}

                  {/* Selected Bar Detail Inspector */}
                  {selectedBar && (
                    <div className="rounded-xl border border-[#22D3EE]/30 bg-[#0D1419] p-3.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs font-extrabold tabular-nums text-[#22D3EE]">
                              {formatBarRange(selectedBar)}
                            </span>
                            <span className="rounded bg-white/10 px-1.5 py-0.5 font-mono text-[10px] font-bold text-white">
                              {formatTrDuration(selectedBar.clippedMinutes)}
                            </span>
                            {selectedBar.event.kind === 'work-helper' && (
                              <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-200">
                                YARDIMCI
                              </span>
                            )}
                            {selectedBar.event.kind === 'break-tea' && (
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-amber-200">
                                ÇAY MOLASI
                              </span>
                            )}
                            {selectedBar.event.kind === 'break-meal' && (
                              <span className="rounded bg-orange-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-orange-200">
                                YEMEK MOLASI
                              </span>
                            )}
                            {selectedBar.event.isLive && (
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                                CANLI
                              </span>
                            )}
                          </div>
                          <div className="mt-1 text-sm font-extrabold text-white">
                            {selectedBar.event.machine}
                            {selectedBar.event.jobType && (
                              <span className="ml-2 text-xs font-semibold text-zinc-400">
                                · {selectedBar.event.jobType}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-xs text-zinc-300">
                            {selectedBar.event.kind === 'break-tea' ||
                            selectedBar.event.kind === 'break-meal'
                              ? selectedBar.event.pausedBy
                                ? `${formatShortOperatorName(selectedBar.event.pausedBy)} ile birlikte mola verildi`
                                : 'Arıza mola için duraklatıldı'
                              : selectedBar.event.kind === 'work-helper' &&
                                  extractHelperActionNote(selectedBar.event.action)
                                ? 'YARDIMCI OLDU'
                                : selectedBar.event.action}
                          </div>
                          {selectedBar.event.note && (
                            <div
                              className={`mt-1.5 rounded-md border px-2.5 py-1.5 text-xs break-words ${
                                selectedBar.event.kind === 'work-helper'
                                  ? 'border-indigo-400/35 bg-indigo-950/35 text-indigo-100'
                                  : 'border-white/10 bg-black/30 text-zinc-200'
                              }`}
                            >
                              {selectedBar.event.kind === 'work-helper' && (
                                <span className="mr-1.5 font-mono text-[10px] font-extrabold uppercase text-indigo-300">
                                  Yardımcı İş Açıklaması:
                                </span>
                              )}
                              <span>{selectedBar.event.note}</span>
                            </div>
                          )}

                          {/* Incoming / Outgoing transition quick links */}
                          {(() => {
                            const inc = incomingByBarId.get(selectedBar.id);
                            const out = outgoingByBarId.get(selectedBar.id);
                            if (!inc && !out) return null;
                            return (
                              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-white/10 pt-2 text-[11px]">
                                {inc && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedTransitionId(inc.id);
                                      setSelectedBarId(null);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-zinc-300 hover:bg-white/10"
                                  >
                                    <span className="text-zinc-500">Önceki:</span>
                                    <span className="font-semibold text-white">
                                      {inc.fromMachine}
                                    </span>
                                    <ArrowRight className="h-3 w-3 text-zinc-400" aria-hidden="true" />
                                    <span
                                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                        TRANSITION_STYLES[inc.kind].badgeClass
                                      }`}
                                    >
                                      {inc.shortLabel}
                                    </span>
                                  </button>
                                )}
                                {out && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSelectedTransitionId(out.id);
                                      setSelectedBarId(null);
                                    }}
                                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.03] px-2 py-1 text-zinc-300 hover:bg-white/10"
                                  >
                                    <span className="text-zinc-500">Sonraki:</span>
                                    <span
                                      className={`rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${
                                        TRANSITION_STYLES[out.kind].badgeClass
                                      }`}
                                    >
                                      {out.shortLabel}
                                    </span>
                                    <ArrowRight className="h-3 w-3 text-zinc-400" aria-hidden="true" />
                                    <span className="font-semibold text-white">
                                      {out.toMachine}
                                    </span>
                                  </button>
                                )}
                              </div>
                            );
                          })()}
                        </div>
                        <div className="flex flex-col items-end gap-1">
                          <span className="font-mono text-[10px] text-zinc-500">
                            Blok veya oklara dokunun
                          </span>
                          {hasExplicitFocus && (
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedBarId(null);
                                setSelectedTransitionId(null);
                              }}
                              className="font-mono text-[10px] font-semibold text-[#22D3EE] hover:underline"
                            >
                              Seçimi temizle
                            </button>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            /* Chronological List Mode with Transition Connectors */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-white/10 bg-[#0B0E11] p-0.5 text-[11px] font-semibold">
                  {(
                    [
                      { id: 'all', label: `Tümü (${gantt.bars.length})` },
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

              {visibleListBars.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/10 bg-[#0D1013] px-4 py-8 text-center text-xs text-zinc-400">
                  {kindFilter === 'breaks'
                    ? 'Bu vardiyada kayıtlı çay veya yemek molası bulunmuyor.'
                    : 'Bu vardiyada ayrıntılı kayıt bulunamadı.'}
                </div>
              ) : (
                <div className="space-y-1">
                  {visibleListBars.map((bar, idx) => {
                    const ev = bar.event;
                    const isBreakMeal = ev.kind === 'break-meal';
                    const isBreakTea = ev.kind === 'break-tea';
                    const isHelper = ev.kind === 'work-helper';
                    const nextVisible = visibleListBars[idx + 1];
                    const outgoingTr =
                      kindFilter === 'all' && nextVisible
                        ? outgoingByBarId.get(bar.id)
                        : undefined;
                    const matchesNext =
                      outgoingTr && nextVisible && outgoingTr.toBarId === nextVisible.id;

                    return (
                      <div key={bar.id}>
                        <div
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
                                  {formatBarRange(bar)}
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
                                    <span>
                                      {isHelper && extractHelperActionNote(ev.action)
                                        ? 'YARDIMCI OLDU'
                                        : ev.action}
                                    </span>
                                    {ev.jobType ? ` · ${ev.jobType}` : ''}
                                  </>
                                )}
                              </div>

                              {ev.note && (
                                <div
                                  className={`mt-1 rounded-md border px-2 py-1 text-[11px] break-words ${
                                    isHelper
                                      ? 'border-indigo-400/35 bg-indigo-950/30 text-indigo-100'
                                      : 'border-white/10 bg-black/25 text-zinc-300'
                                  }`}
                                >
                                  {isHelper && (
                                    <span className="mr-1 font-mono text-[10px] font-bold uppercase text-indigo-300">
                                      Yardımcı İş Açıklaması:
                                    </span>
                                  )}
                                  <span>{ev.note}</span>
                                </div>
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
                              {formatTrDuration(bar.clippedMinutes)}
                            </span>
                          </div>
                        </div>

                        {/* Chronological Transition Arrow Connector between list cards */}
                        {matchesNext && outgoingTr && (
                          <div className="flex items-center gap-2 py-1 pl-5">
                            <ArrowDown
                              className="h-3.5 w-3.5 shrink-0 text-zinc-500"
                              aria-hidden="true"
                            />
                            <span
                              className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 font-mono text-[10px] font-bold ${
                                TRANSITION_STYLES[outgoingTr.kind].badgeClass
                              }`}
                            >
                              <span>{outgoingTr.shortLabel}</span>
                              <span className="font-extrabold text-white">
                                · {outgoingTr.gapMinutes} dk
                              </span>
                            </span>
                            <span className="truncate text-[11px] text-zinc-400">
                              {outgoingTr.fullLabel}
                            </span>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-2 border-t border-white/10 bg-[#0D1115] px-4 py-2.5">
          <div className="flex items-center gap-1.5 font-mono text-[10px] text-zinc-400">
            <Clock className="h-3.5 w-3.5 text-zinc-500" aria-hidden="true" />
            <span>
              {gantt.workSessionCount} çalışma · {gantt.breaks.totalBreakCount} mola ·{' '}
              {gantt.transitions.length} geçiş
            </span>
          </div>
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
