import { useEffect, useMemo, useState } from 'react';
import {
  formatShortOperatorName,
  getOperatorBreakInfo,
  resolveHelperJoinedAt,
  sameOperatorName,
} from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator } from '../../types/app';

interface LiveTeamClocksViewProps {
  operators: MaintenanceOperator[];
  faults: FaultRecord[];
  onOpenFault?: (fault: FaultRecord) => void;
}

type TeamFilter = 'all' | 'working' | 'break' | 'idle';

interface OperatorLiveRow {
  operator: MaintenanceOperator;
  displayName: string;
  machine: string;
  roleLabel: string;
  state: 'working' | 'break' | 'idle';
  startedAt: Date | null;
  fault: FaultRecord | null;
  isHelper: boolean;
}

function formatHms(totalSec: number): string {
  const s = Math.max(0, Math.floor(totalSec));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function formatStartHm(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return '--:--';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
}

function parseIsoDate(raw: string | null | undefined): Date | null {
  if (!raw) return null;
  const d = new Date(raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function StatusGlyph({
  state,
  isHelper,
  elapsedSec,
}: {
  state: 'working' | 'break' | 'idle';
  isHelper: boolean;
  elapsedSec: number;
}) {
  if (state === 'working') {
    const isLong = elapsedSec >= 45 * 60;
    const fill = isLong ? '#FB7185' : isHelper ? '#38BDF8' : '#FACC15';
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="5.5" fill={fill} />
        <g stroke={fill} strokeWidth="2" strokeLinecap="round">
          <line x1="12" y1="2.2" x2="12" y2="4.2" />
          <line x1="12" y1="19.8" x2="12" y2="21.8" />
          <line x1="2.2" y1="12" x2="4.2" y2="12" />
          <line x1="19.8" y1="12" x2="21.8" y2="12" />
          <line x1="5.1" y1="5.1" x2="6.5" y2="6.5" />
          <line x1="17.5" y1="17.5" x2="18.9" y2="18.9" />
          <line x1="18.9" y1="5.1" x2="17.5" y2="6.5" />
          <line x1="6.5" y1="17.5" x2="5.1" y2="18.9" />
        </g>
      </svg>
    );
  }
  if (state === 'break') {
    return (
      <svg width="24" height="24" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
        <circle cx="12" cy="12" r="8.5" fill="#2E1A47" />
        <path d="M14.5 5.2a7 7 0 0 1 0 13.6 7 7 0 1 0 0-13.6z" fill="#FDE047" />
      </svg>
    );
  }
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" className="mt-0.5 shrink-0" aria-hidden="true">
      <circle cx="12" cy="12" r="6.5" fill="none" stroke="#52706E" strokeWidth="2" />
    </svg>
  );
}

export function LiveTeamClocksView({
  operators,
  faults,
  onOpenFault,
}: LiveTeamClocksViewProps) {
  const [filter, setFilter] = useState<TeamFilter>('all');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const rows = useMemo<OperatorLiveRow[]>(() => {
    const activeFaults = faults.filter(
      (f) => f.status === 'Müdahalede' || f.status === 'Duraklatıldı',
    );

    const list: OperatorLiveRow[] = operators.map((op) => {
      // 1. Primary operator on an active fault
      const primaryFault = activeFaults.find((f) =>
        sameOperatorName(f.assignedTo, op.name),
      );
      if (primaryFault) {
        const brk = getOperatorBreakInfo(primaryFault, op.name);
        if (brk) {
          return {
            operator: op,
            displayName: formatShortOperatorName(op.name),
            machine: primaryFault.machine,
            roleLabel: 'MOLA',
            state: 'break',
            startedAt: parseIsoDate(brk.startedAt) ?? primaryFault.breakPausedAt,
            fault: primaryFault,
            isHelper: false,
          };
        }
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: primaryFault.machine,
          roleLabel: 'ANA',
          state: 'working',
          startedAt: primaryFault.activeStartedAt ?? primaryFault.startedAt,
          fault: primaryFault,
          isHelper: false,
        };
      }

      // 2. Helper operator on an active fault
      const helperFault = activeFaults.find((f) =>
        f.helpers.some((h) => sameOperatorName(h, op.name)),
      );
      if (helperFault) {
        const brk = getOperatorBreakInfo(helperFault, op.name);
        if (brk) {
          return {
            operator: op,
            displayName: formatShortOperatorName(op.name),
            machine: helperFault.machine,
            roleLabel: 'MOLA',
            state: 'break',
            startedAt: parseIsoDate(brk.startedAt) ?? helperFault.breakPausedAt,
            fault: helperFault,
            isHelper: true,
          };
        }
        const joinedAt =
          resolveHelperJoinedAt(helperFault.helperJoinedAt, op.name) ??
          helperFault.activeStartedAt ??
          helperFault.startedAt;
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: helperFault.machine,
          roleLabel: 'YRD',
          state: 'working',
          startedAt: joinedAt,
          fault: helperFault,
          isHelper: true,
        };
      }

      // 3. Fallback: operator document lock without matching active fault in list
      if (op.activeFaultMachine) {
        return {
          operator: op,
          displayName: formatShortOperatorName(op.name),
          machine: op.activeFaultMachine,
          roleLabel: op.activeRole === 'helper' ? 'YRD' : 'ANA',
          state: 'working',
          startedAt: null,
          fault: null,
          isHelper: op.activeRole === 'helper',
        };
      }

      // 4. Idle
      return {
        operator: op,
        displayName: formatShortOperatorName(op.name),
        machine: 'Boşta · Hazır',
        roleLabel: 'BOŞTA',
        state: 'idle',
        startedAt: null,
        fault: null,
        isHelper: false,
      };
    });

    return list;
  }, [operators, faults]);

  const counts = useMemo(() => {
    let working = 0;
    let onBreak = 0;
    let idle = 0;
    for (const r of rows) {
      if (r.state === 'working') working += 1;
      else if (r.state === 'break') onBreak += 1;
      else idle += 1;
    }
    return { working, onBreak, idle };
  }, [rows]);

  const visibleRows = useMemo(() => {
    const rank = (s: OperatorLiveRow['state']) =>
      s === 'working' ? 0 : s === 'break' ? 1 : 2;
    return rows
      .filter((r) => filter === 'all' || r.state === filter)
      .sort((a, b) => {
        if (rank(a.state) !== rank(b.state)) return rank(a.state) - rank(b.state);
        if (a.state !== 'idle' && b.state !== 'idle') {
          const secA = a.startedAt ? Math.max(0, (nowMs - a.startedAt.getTime()) / 1000) : 0;
          const secB = b.startedAt ? Math.max(0, (nowMs - b.startedAt.getTime()) / 1000) : 0;
          if (secA !== secB) return sortDir === 'desc' ? secB - secA : secA - secB;
        }
        return a.operator.name.localeCompare(b.operator.name, 'tr');
      });
  }, [rows, filter, sortDir, nowMs]);

  const nowDate = new Date(nowMs);
  const nowClockStr = `${String(nowDate.getHours()).padStart(2, '0')}:${String(
    nowDate.getMinutes(),
  ).padStart(2, '0')}:${String(nowDate.getSeconds()).padStart(2, '0')}`;

  return (
    <div
      className="flex flex-1 flex-col gap-5 rounded-2xl px-4 py-5 font-mono sm:px-6 sm:py-6"
      style={{ background: '#081A1E', color: '#D7E8A5' }}
    >
      {/* Outlined top filter pills matching world-clock reference */}
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-bold sm:text-xs">
          {(
            [
              { id: 'all', label: `Tümü (${rows.length})`, color: '#46D678' },
              { id: 'working', label: `Çalışıyor (${counts.working})`, color: '#46D678' },
              { id: 'break', label: `Mola (${counts.onBreak})`, color: '#FB7185' },
              { id: 'idle', label: `Boşta (${counts.idle})`, color: '#7EA5A2' },
            ] as const
          ).map((item) => {
            const active = filter === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setFilter(item.id)}
                className="min-h-[34px] rounded-md border px-2.5 py-1 transition-colors"
                style={{
                  borderColor: active ? item.color : 'rgba(126,165,162,0.32)',
                  color: active ? item.color : '#7EA5A2',
                  background: active ? `${item.color}18` : 'transparent',
                }}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        <div className="flex items-center gap-2 text-[11px] font-bold sm:text-xs">
          <button
            type="button"
            onClick={() => setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'))}
            className="min-h-[34px] rounded-md border px-2.5 py-1"
            style={{
              borderColor: 'rgba(191,234,227,0.35)',
              color: '#BFEAE3',
            }}
          >
            {sortDir === 'desc' ? 'En Uzun ↓' : 'En Yeni ↑'}
          </button>
          <span className="tabular-nums" style={{ color: '#46D678' }}>
            {nowClockStr}
          </span>
        </div>
      </div>

      {/* Pure borderless zero-card operator world-clock rows */}
      {visibleRows.length === 0 ? (
        <div
          className="flex flex-1 items-center justify-center py-12 text-center text-sm"
          style={{ color: '#7EA5A2' }}
        >
          Bu filtrede operatör bulunmuyor.
        </div>
      ) : (
        <div className="flex flex-1 flex-col gap-5">
          {visibleRows.map((row) => {
            const elapsedSec =
              row.state === 'idle' || !row.startedAt
                ? 0
                : Math.max(0, Math.floor((nowMs - row.startedAt.getTime()) / 1000));
            const isIdle = row.state === 'idle';
            const isBreak = row.state === 'break';
            const isLong = row.state === 'working' && elapsedSec >= 45 * 60;

            const nameColor = isIdle ? '#84A09C' : '#D7E8A5';
            const timeColor = isIdle
              ? '#52706E'
              : isBreak
                ? '#FBBF24'
                : isLong
                  ? '#FBCFE8'
                  : '#BFEAE3';
            const metaColor = isIdle
              ? '#52706E'
              : isBreak
                ? '#FBBF24'
                : '#46D678';
            const metaText = isIdle
              ? 'HAZIR'
              : row.startedAt
                ? `${formatStartHm(row.startedAt)} · ${row.roleLabel}`
                : row.roleLabel;

            const content = (
              <>
                <div className="flex min-w-0 items-start gap-3">
                  <StatusGlyph
                    state={row.state}
                    isHelper={row.isHelper}
                    elapsedSec={elapsedSec}
                  />
                  <div className="min-w-0">
                    <div
                      className="truncate text-lg font-bold leading-tight tracking-tight sm:text-2xl"
                      style={{ color: nameColor }}
                    >
                      {row.displayName}
                    </div>
                    <div
                      className="mt-0.5 truncate text-xs leading-snug sm:text-sm"
                      style={{ color: '#7EA5A2' }}
                    >
                      {row.machine}
                    </div>
                  </div>
                </div>

                <div className="shrink-0 text-right">
                  <div
                    className="text-lg font-bold leading-tight tracking-wide tabular-nums sm:text-2xl"
                    style={{ color: timeColor }}
                  >
                    {isIdle || !row.startedAt ? '--:--:--' : formatHms(elapsedSec)}
                  </div>
                  <div
                    className="mt-0.5 text-[11px] font-bold tabular-nums sm:text-xs"
                    style={{ color: metaColor }}
                  >
                    {metaText}
                  </div>
                </div>
              </>
            );

            if (row.fault && onOpenFault) {
              return (
                <button
                  key={row.operator.id}
                  type="button"
                  onClick={() => onOpenFault(row.fault as FaultRecord)}
                  className="flex w-full items-center justify-between gap-4 text-left transition-opacity active:opacity-75"
                  style={{ opacity: isIdle ? 0.68 : 1 }}
                >
                  {content}
                </button>
              );
            }

            return (
              <div
                key={row.operator.id}
                className="flex w-full items-center justify-between gap-4 text-left"
                style={{ opacity: isIdle ? 0.68 : 1 }}
              >
                {content}
              </div>
            );
          })}
        </div>
      )}

      <div
        className="flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[11px] sm:text-xs"
        style={{ borderColor: 'rgba(126,165,162,0.16)', color: '#7EA5A2' }}
      >
        <span>Aktif satıra dokunarak arıza detayına gidebilirsiniz</span>
        <span style={{ color: '#46D678' }}>
          {counts.working} işte · {counts.onBreak} mola · {counts.idle} boşta
        </span>
      </div>
    </div>
  );
}
