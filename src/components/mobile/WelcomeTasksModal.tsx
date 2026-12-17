import { BellRing, ChevronRight, Clock, Wrench, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { formatShortOperatorName } from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator } from '../../types/app';

interface WelcomeTasksModalProps {
  operator: MaintenanceOperator;
  tasks: FaultRecord[];
  durationSeconds?: number;
  onGoToTasks: () => void;
  onClose: () => void;
}

const PROGRESS_WIDTH_CLASSES: Record<number, string> = {
  10: 'w-full',
  9: 'w-[90%]',
  8: 'w-[80%]',
  7: 'w-[70%]',
  6: 'w-[60%]',
  5: 'w-[50%]',
  4: 'w-[40%]',
  3: 'w-[30%]',
  2: 'w-[20%]',
  1: 'w-[10%]',
  0: 'w-0',
};

export function WelcomeTasksModal({
  operator,
  tasks,
  durationSeconds = 10,
  onGoToTasks,
  onClose,
}: WelcomeTasksModalProps) {
  const [remainingSec, setRemainingSec] = useState(durationSeconds);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    setRemainingSec(durationSeconds);
    const intervalId = window.setInterval(() => {
      setRemainingSec((prev) => {
        if (prev <= 1) {
          window.clearInterval(intervalId);
          window.setTimeout(() => onCloseRef.current(), 0);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [durationSeconds]);

  const widthClass = PROGRESS_WIDTH_CLASSES[Math.max(0, Math.min(10, remainingSec))] ?? 'w-0';
  const shortName = formatShortOperatorName(operator.name);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="welcome-tasks-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md overflow-hidden rounded-2xl border border-amber-400/45 bg-[#14171A] text-zinc-100 shadow-2xl shadow-black/70">
        {/* Top 10-second visual countdown bar */}
        <div className="h-1.5 w-full bg-white/10">
          <div
            className={`h-full bg-amber-400 transition-all duration-1000 ease-linear ${widthClass}`}
          />
        </div>

        <div className="p-5 space-y-4">
          {/* Header Row */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-amber-400/40 bg-amber-500/15 text-amber-300">
                <BellRing className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="font-mono text-[11px] font-bold uppercase tracking-[0.08em] text-amber-300">
                  HOŞ GELDİN, {shortName}
                </div>
                <h2
                  id="welcome-tasks-title"
                  className="mt-0.5 text-lg font-extrabold tracking-tight text-white"
                >
                  Sana ait{' '}
                  <span className="font-mono tabular-nums text-amber-300">{tasks.length}</span>{' '}
                  görev bekliyor
                </h2>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              aria-label="Uyarıyı kapat"
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-[#0D1013] text-zinc-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="text-xs leading-relaxed text-zinc-400">
            Üzerine atanmış aşağıdaki görevler müdahale bekliyor. Hemen geçebilir veya{' '}
            <strong className="font-mono tabular-nums text-amber-300">{remainingSec} sn</strong>{' '}
            içinde ekranın otomatik kapanmasını bekleyebilirsin.
          </p>

          {/* Assigned Tasks Preview List */}
          <div className="max-h-60 space-y-2 overflow-y-auto pr-0.5">
            {tasks.map((fault) => {
              const isPaused = fault.status === 'Duraklatıldı';
              return (
                <div
                  key={fault.id}
                  className="rounded-xl border border-white/10 bg-[#0D1013] p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <Wrench className="h-3.5 w-3.5 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                      <span className="truncate text-sm font-bold text-white">{fault.machine}</span>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        isPaused
                          ? 'border border-[#22D3EE]/35 bg-[#22D3EE]/15 text-[#22D3EE]'
                          : 'border border-amber-400/40 bg-amber-500/15 text-amber-300'
                      }`}
                    >
                      {isPaused ? 'DURAKLATILDI' : 'BEKLİYOR'}
                    </span>
                  </div>
                  {(fault.costCenter || fault.jobType || fault.assignedByAdmin) && (
                    <div className="mt-1 truncate font-mono text-[11px] text-zinc-400">
                      {[
                        fault.jobType,
                        fault.costCenter,
                        fault.assignedByAdmin
                          ? `Atayan: ${formatShortOperatorName(fault.assignedByAdmin)}`
                          : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  )}
                  {fault.description && (
                    <p className="mt-1 line-clamp-2 text-xs text-zinc-300">{fault.description}</p>
                  )}
                </div>
              );
            })}
          </div>

          {/* Bottom Actions */}
          <div className="flex items-center gap-2.5 pt-1">
            <button
              type="button"
              onClick={onGoToTasks}
              className="flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl bg-amber-400 px-4 text-sm font-bold text-[#070A0D] transition-colors hover:bg-amber-300 active:scale-[0.98]"
            >
              <span>Görevlere Git</span>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="flex min-h-[46px] shrink-0 items-center justify-center gap-1.5 rounded-xl border border-white/15 bg-[#0D1013] px-4 text-sm font-semibold text-zinc-200 transition-colors hover:bg-white/10 hover:text-white active:scale-[0.98]"
            >
              <Clock className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
              <span className="font-mono tabular-nums">Kapat ({remainingSec})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
