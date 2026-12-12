import { MessageSquare, Send, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatTrTime } from '../../lib/googleSheets';
import { sameOperatorName } from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator, TeamMessage } from '../../types/app';

interface TeamChatViewProps {
  messages: TeamMessage[];
  faults: FaultRecord[];
  currentOperator: MaintenanceOperator;
  isAdmin: boolean;
  linkedFault: FaultRecord | null;
  onClearLinkedFault: () => void;
  onSendMessage: (text: string, linkedFault?: FaultRecord | null) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onClearFaultMessage: (faultId: string) => Promise<void>;
  onClearAllFaultMessages: (faultIds: string[]) => Promise<void>;
}

export function TeamChatView({
  messages,
  faults,
  currentOperator,
  isAdmin,
  linkedFault,
  onClearLinkedFault,
  onSendMessage,
  onDeleteMessage,
  onClearFaultMessage,
  onClearAllFaultMessages,
}: TeamChatViewProps) {
  const [subView, setSubView] = useState<'team' | 'form'>('team');
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingFaultMsgId, setDeletingFaultMsgId] = useState<string | null>(null);
  const [confirmClearAllForm, setConfirmClearAllForm] = useState(false);
  const [clearingAllForm, setClearingAllForm] = useState(false);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (subView === 'team' && listRef.current) {
      listRef.current.scrollTo({
        top: listRef.current.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [messages.length, subView]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    try {
      await onSendMessage(trimmed, linkedFault);
      setText('');
      if (linkedFault) onClearLinkedFault();
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    try {
      await onDeleteMessage(id);
    } finally {
      setDeletingId(null);
    }
  };

  const faultsWithMessages = faults.filter((f) => f.description.trim().length > 0);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-3 sm:gap-4">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-white">
            <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
            <span>
              Ekip <span className="text-[#22D3EE]">Sohbeti</span>
            </span>
          </h2>
          <p className="mt-0.5 text-[11px] sm:text-xs text-zinc-400">
            {isAdmin
              ? 'Admin yetkisiyle tüm ekip mesajlarını görebilir ve silebilirsiniz'
              : 'Operatörler arası canlı mesajlaşma ve arıza form mesajları'}
          </p>
        </div>

        <div className="grid w-full grid-cols-2 gap-1 rounded-xl border border-white/10 bg-[#14171A] p-1 sm:w-auto">
          <button
            type="button"
            onClick={() => setSubView('team')}
            className={`min-h-[42px] rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-colors truncate ${
              subView === 'team' ? 'bg-[#22D3EE] text-[#070A0D]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Sohbet ({messages.length})
          </button>
          <button
            type="button"
            onClick={() => setSubView('form')}
            className={`min-h-[42px] rounded-lg px-2.5 sm:px-3 text-xs font-semibold transition-colors truncate ${
              subView === 'form' ? 'bg-[#22D3EE] text-[#070A0D]' : 'text-zinc-400 hover:text-white'
            }`}
          >
            Arıza Mesajı ({faultsWithMessages.length})
          </button>
        </div>
      </div>

      {subView === 'form' ? (
        <div className="space-y-3">
          {isAdmin && faultsWithMessages.length > 0 && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#14171A] px-3.5 py-2 text-xs">
              <span className="text-zinc-400">
                Admin yetkisiyle arıza mesajlarını tek tek veya topluca silebilirsiniz.
              </span>
              {confirmClearAllForm ? (
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearingAllForm}
                    onClick={async () => {
                      setClearingAllForm(true);
                      try {
                        await onClearAllFaultMessages(faultsWithMessages.map((f) => f.id));
                        setConfirmClearAllForm(false);
                      } finally {
                        setClearingAllForm(false);
                      }
                    }}
                    className="min-h-[32px] rounded-lg bg-red-500 px-2.5 text-[11px] font-bold text-white hover:bg-red-400 disabled:opacity-50"
                  >
                    {clearingAllForm ? 'Siliniyor...' : 'Evet, Tümünü Sil'}
                  </button>
                  <button
                    type="button"
                    disabled={clearingAllForm}
                    onClick={() => setConfirmClearAllForm(false)}
                    className="min-h-[32px] rounded-lg border border-white/15 px-2.5 text-[11px] font-semibold text-zinc-300 hover:bg-white/10"
                  >
                    Vazgeç
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAllForm(true)}
                  className="inline-flex min-h-[32px] shrink-0 items-center gap-1 rounded-lg border border-red-500/40 bg-red-500/15 px-2.5 text-[11px] font-bold text-red-300 hover:bg-red-500/25"
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Tümünü Sil</span>
                </button>
              )}
            </div>
          )}

          {faultsWithMessages.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 bg-[#14171A] p-8 text-center text-sm text-zinc-400">
              Açık arızalarda form mesajı bulunmuyor.
            </div>
          ) : (
            faultsWithMessages.map((fault) => (
              <article
                key={fault.id}
                className="rounded-2xl border border-white/10 bg-[#14171A] p-3.5 sm:p-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-zinc-400">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 min-w-0">
                    <span className="font-semibold text-white">{fault.machine}</span>
                    <span>
                      {fault.userName || 'Kullanıcı'} · <span className="text-[#22D3EE]">{fault.jobType}</span>
                    </span>
                  </div>
                  {isAdmin && (
                    <button
                      type="button"
                      disabled={deletingFaultMsgId === fault.id}
                      onClick={async () => {
                        setDeletingFaultMsgId(fault.id);
                        try {
                          await onClearFaultMessage(fault.id);
                        } finally {
                          setDeletingFaultMsgId(null);
                        }
                      }}
                      aria-label={`${fault.machine} arıza mesajını sil`}
                      title="Admin olarak arıza mesajını sil"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-red-400 transition-colors hover:bg-red-500/20 hover:text-red-300 disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="mt-2 rounded-xl border border-white/10 bg-black/35 px-3.5 py-2.5 text-sm leading-relaxed text-zinc-200 break-words">
                  {fault.description}
                </p>
              </article>
            ))
          )}
        </div>
      ) : (
        <div className="flex h-[calc(100dvh-14.25rem)] min-h-[360px] max-h-[680px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14171A] sm:h-[64vh]">
          <div
            ref={listRef}
            className="flex-1 space-y-2.5 overflow-y-auto p-3 sm:p-4"
          >
            {messages.length === 0 ? (
              <div className="flex h-full flex-col items-center justify-center text-center text-sm text-zinc-500">
                <MessageSquare className="h-8 w-8 text-zinc-700" aria-hidden="true" />
                <p className="mt-2">Henüz ekip mesajı yok. İlk mesajı gönderin.</p>
              </div>
            ) : (
              messages.map((msg) => {
                const isMine = sameOperatorName(msg.senderName, currentOperator.name);
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                  >
                    <div
                      className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 ${
                        isMine
                          ? 'border border-[#22D3EE]/35 bg-[#0F242A] text-white'
                          : 'border border-white/10 bg-[#1B1F24] text-zinc-100'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-3 text-[11px]">
                        <span
                          className={`font-semibold truncate ${
                            isMine ? 'text-[#22D3EE]' : 'text-zinc-300'
                          }`}
                        >
                          {msg.senderName} · {msg.senderDiscipline}
                        </span>
                        <div className="flex items-center gap-1.5 shrink-0">
                          <span className="font-mono tabular-nums text-zinc-400">
                            {msg.createdAt ? formatTrTime(msg.createdAt) : ''}
                          </span>
                          {isAdmin && (
                            <button
                              type="button"
                              disabled={deletingId === msg.id}
                              onClick={() => void handleDelete(msg.id)}
                              aria-label="Mesajı sil"
                              title="Admin olarak mesajı sil"
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-red-400 transition-colors hover:bg-red-500/20 hover:text-red-300 disabled:opacity-40"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      {msg.machine && (
                        <div className="mt-1 font-mono text-[11px] text-amber-300">
                          Makine: {msg.machine}
                        </div>
                      )}

                      <p className="mt-1 whitespace-pre-wrap text-sm leading-relaxed break-words text-zinc-100">
                        {msg.text}
                      </p>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <form
            onSubmit={handleSubmit}
            className="shrink-0 border-t border-white/10 bg-[#0D1013] p-2.5 sm:p-3 space-y-2"
          >
            {linkedFault && (
              <div className="flex items-center justify-between rounded-xl border border-[#22D3EE]/35 bg-[#22D3EE]/10 px-3 py-1.5 text-xs text-[#22D3EE]">
                <span className="truncate">
                  İlgili Makine: <strong className="text-white">{linkedFault.machine}</strong>
                </span>
                <button
                  type="button"
                  onClick={onClearLinkedFault}
                  aria-label="Makine etiketini kaldır"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#22D3EE] hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={1000}
                placeholder={`${currentOperator.name} olarak yaz...`}
                className="min-h-[48px] flex-1 rounded-xl border border-white/10 bg-[#14171A] px-3.5 text-base sm:text-sm text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/20"
              />
              <button
                type="submit"
                disabled={sending || !text.trim()}
                aria-label="Mesaj gönder"
                className="flex min-h-[48px] min-w-[48px] shrink-0 items-center justify-center rounded-xl bg-[#22D3EE] px-4 text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 disabled:opacity-40 active:scale-[0.97]"
              >
                <Send className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
