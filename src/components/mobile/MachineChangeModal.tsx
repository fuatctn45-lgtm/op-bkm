import { ArrowRight, Check, Search, Wrench, X } from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import type { FaultRecord } from '../../types/app';

export interface MachineOption {
  machine: string;
  costCenter: string;
}

interface MachineChangeModalProps {
  fault: FaultRecord;
  machines: MachineOption[];
  isAdmin: boolean;
  /** Optional pre-selected target machine (e.g. when Admin opens from a pending request) */
  initialMachine?: string;
  initialCostCenter?: string;
  onSubmit: (payload: {
    requestedMachine: string;
    requestedCostCenter: string;
    note?: string;
  }) => Promise<void>;
  onClose: () => void;
}

export function MachineChangeModal({
  fault,
  machines,
  isAdmin,
  initialMachine,
  initialCostCenter,
  onSubmit,
  onClose,
}: MachineChangeModalProps) {
  const defaultTarget =
    initialMachine ?? fault.machineChangeRequest?.requestedMachine ?? '';
  const defaultCost =
    initialCostCenter ?? fault.machineChangeRequest?.requestedCostCenter ?? '';

  const [search, setSearch] = useState('');
  const [selectedMachine, setSelectedMachine] = useState(defaultTarget);
  const [selectedCostCenter, setSelectedCostCenter] = useState(defaultCost);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const normalizedCurrent = fault.machine.trim().toLocaleUpperCase('tr-TR');

  const filteredMachines = useMemo(() => {
    const q = search.trim().toLocaleUpperCase('tr-TR');
    return machines.filter((item) => {
      const normM = item.machine.trim().toLocaleUpperCase('tr-TR');
      if (normM === normalizedCurrent) return false;
      if (!q) return true;
      return (
        normM.includes(q) ||
        item.costCenter.trim().toLocaleUpperCase('tr-TR').includes(q)
      );
    });
  }, [machines, search, normalizedCurrent]);

  const trimmedSearch = search.trim();
  const hasExactMatch = useMemo(() => {
    if (!trimmedSearch) return true;
    const normQ = trimmedSearch.toLocaleUpperCase('tr-TR');
    return machines.some(
      (m) => m.machine.trim().toLocaleUpperCase('tr-TR') === normQ,
    );
  }, [machines, trimmedSearch]);

  const handleSelectOption = (opt: MachineOption) => {
    setSelectedMachine(opt.machine);
    setSelectedCostCenter(opt.costCenter);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const finalMachine = selectedMachine.trim();
    if (!finalMachine) {
      setError('Lütfen listeden olması gereken makineyi seçin.');
      return;
    }
    if (finalMachine.toLocaleUpperCase('tr-TR') === normalizedCurrent) {
      setError('Seçilen makine mevcut makine ile aynı. Farklı bir makine seçin.');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        requestedMachine: finalMachine,
        requestedCostCenter: selectedCostCenter.trim(),
        note: note.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İşlem tamamlanamadı.');
      setSubmitting(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="machine-change-modal-title"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/80 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="flex max-h-[92dvh] w-full max-w-md flex-col overflow-hidden rounded-2xl border border-white/15 bg-[#14171A] text-zinc-100 shadow-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 py-3.5">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 font-mono text-[11px] font-bold tracking-[0.04em] text-amber-300">
              <Wrench className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                {isAdmin ? 'ADMİN · MAKİNE İSMİNİ DEĞİŞTİR' : 'YANLIŞ MAKİNE BİLDİRİMİ'}
              </span>
            </div>
            <h2
              id="machine-change-modal-title"
              className="mt-0.5 text-base font-bold text-white"
            >
              {isAdmin ? 'Listeden Doğru Makineyi Seçin' : 'Doğru Makineyi Seçip Admine Gönderin'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Kapat"
            className="flex min-h-[40px] min-w-[40px] shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3.5">
            {/* Current (Wrong) Machine -> Selected (Correct) Machine */}
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-white/10 bg-[#0D1013] p-3">
              <div>
                <div className="font-mono text-[10px] font-bold tracking-[0.06em] text-rose-400">
                  YANLIŞ MAKİNE (MEVCUT)
                </div>
                <div className="mt-0.5 text-sm font-bold text-white break-words">
                  {fault.machine}
                </div>
                {fault.costCenter && (
                  <div className="font-mono text-[11px] text-zinc-400">
                    {fault.costCenter}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 border-t border-white/10 pt-2">
                <ArrowRight className="h-4 w-4 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <div className="font-mono text-[10px] font-bold tracking-[0.06em] text-emerald-400">
                    OLMASI GEREKEN MAKİNE
                  </div>
                  {selectedMachine ? (
                    <>
                      <div className="mt-0.5 text-sm font-extrabold text-emerald-200 break-words">
                        {selectedMachine}
                      </div>
                      {selectedCostCenter && (
                        <div className="font-mono text-[11px] text-zinc-400">
                          {selectedCostCenter}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="mt-0.5 text-xs text-zinc-500">
                      Aşağıdaki listeden makine seçin...
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Search Input */}
            <div className="space-y-1">
              <div className="flex items-center justify-between px-0.5 text-[11px] text-zinc-400">
                <span className="font-semibold">Tüm Makine Listesi</span>
                <span className="font-mono tabular-nums text-[#22D3EE]">
                  {filteredMachines.length} makine
                </span>
              </div>
              <div className="relative">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Makine veya bölüm ara..."
                  className="min-h-[44px] w-full rounded-xl border border-white/15 bg-[#0D1013] pl-9 pr-3 text-sm text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none"
                />
              </div>
            </div>

            {/* Machine List */}
            <div className="max-h-[260px] overflow-y-auto rounded-xl border border-white/10 bg-[#0A0D10] divide-y divide-white/5">
              {trimmedSearch && !hasExactMatch && (
                <button
                  type="button"
                  onClick={() =>
                    handleSelectOption({
                      machine: trimmedSearch.toLocaleUpperCase('tr-TR'),
                      costCenter: '',
                    })
                  }
                  className="flex w-full items-center justify-between gap-2 bg-[#22D3EE]/10 px-3 py-2.5 text-left text-xs font-bold text-[#22D3EE] hover:bg-[#22D3EE]/20"
                >
                  <span className="truncate">
                    &ldquo;{trimmedSearch.toLocaleUpperCase('tr-TR')}&rdquo; olarak seç
                  </span>
                  <span className="shrink-0 font-mono text-[10px]">YENİ AD</span>
                </button>
              )}

              {filteredMachines.length === 0 ? (
                <div className="px-3 py-5 text-center text-xs text-zinc-500">
                  Listede eşleşen makine bulunamadı. Yukarıya adını yazıp seçebilirsiniz.
                </div>
              ) : (
                filteredMachines.map((opt) => {
                  const isSelected =
                    selectedMachine.trim().toLocaleUpperCase('tr-TR') ===
                    opt.machine.trim().toLocaleUpperCase('tr-TR');
                  return (
                    <button
                      key={`${opt.machine}|${opt.costCenter}`}
                      type="button"
                      onClick={() => handleSelectOption(opt)}
                      className={`flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-emerald-500/20 text-white'
                          : 'text-zinc-200 hover:bg-white/5'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="truncate text-xs sm:text-sm font-bold">
                          {opt.machine}
                        </div>
                        {opt.costCenter && (
                          <div className="truncate font-mono text-[10px] text-zinc-400">
                            {opt.costCenter}
                          </div>
                        )}
                      </div>
                      {isSelected && (
                        <Check
                          className="h-4 w-4 shrink-0 text-emerald-400"
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  );
                })
              )}
            </div>

            {/* Optional Note (for operators) */}
            {!isAdmin && (
              <input
                type="text"
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Kısa açıklama (opsiyonel)"
                className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none"
              />
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-red-500/40 bg-red-950/50 px-3 py-2 text-xs font-medium text-red-200"
              >
                {error}
              </div>
            )}
          </div>

          {/* Footer Submit Button */}
          <div className="border-t border-white/10 px-4 py-3 flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] rounded-xl border border-white/15 bg-[#0D1013] px-4 text-xs font-semibold text-zinc-300 hover:bg-white/10"
            >
              Vazgeç
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedMachine.trim()}
              className={`flex min-h-[46px] flex-1 items-center justify-center gap-1.5 rounded-xl px-4 text-sm font-bold transition-colors disabled:opacity-45 ${
                isAdmin
                  ? 'bg-emerald-400 text-[#070A0D] hover:bg-emerald-300'
                  : 'bg-amber-400 text-[#070A0D] hover:bg-amber-300'
              }`}
            >
              <Check className="h-4 w-4" aria-hidden="true" />
              <span>
                {submitting
                  ? 'Kaydediliyor...'
                  : isAdmin
                    ? 'OK · Makineyi Değiştir'
                    : 'Admine Gönder'}
              </span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
