import { BellRing, MessageSquare, Send, ShieldCheck, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatTrTime } from '../../lib/googleSheets';
import { formatShortOperatorName, sameOperatorName } from '../../lib/maintenanceService';
import type { FaultRecord, MaintenanceOperator, TeamMessage } from '../../types/app';

interface TeamChatViewProps {
  messages: TeamMessage[];
  currentOperator: MaintenanceOperator;
  isAdmin: boolean;
  linkedFault: FaultRecord | null;
  onClearLinkedFault: () => void;
  onSendMessage: (text: string, linkedFault?: FaultRecord | null) => Promise<void>;
  onDeleteMessage: (messageId: string) => Promise<void>;
  onDeleteAllMessages?: () => Promise<void>;
}

function formatChatTimestamp(date: Date): string {
  const now = new Date();
  const isToday =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (isToday) return formatTrTime(date);
  const dd = String(date.getDate()).padStart(2, '0');
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  return `${dd}.${mm} ${formatTrTime(date)}`;
}

export function TeamChatView({
  messages,
  currentOperator,
  isAdmin,
  linkedFault,
  onClearLinkedFault,
  onSendMessage,
  onDeleteMessage,
  onDeleteAllMessages,
}: TeamChatViewProps) {
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [clearingAll, setClearingAll] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const didInitialScrollRef = useRef(false);

  useEffect(() => {
    const el = listRef.current;
    if (!el || messages.length === 0) return;

    if (!didInitialScrollRef.current) {
      didInitialScrollRef.current = true;
      const jumpToBottom = () => {
        const node = listRef.current;
        if (node) node.scrollTop = node.scrollHeight;
      };
      jumpToBottom();
      const rafId = window.requestAnimationFrame(jumpToBottom);
      const timerId = window.setTimeout(jumpToBottom, 80);
      return () => {
        window.cancelAnimationFrame(rafId);
        window.clearTimeout(timerId);
      };
    }

    el.scrollTo({
      top: el.scrollHeight,
      behavior: 'smooth',
    });
  }, [messages.length]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = text.trim();
    if (!trimmed || sending) return;
    setSending(true);
    setActionError(null);
    try {
      await onSendMessage(trimmed, linkedFault);
      setText('');
      if (linkedFault) onClearLinkedFault();
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Mesaj gönderilemedi. Bağlantınızı kontrol edip tekrar deneyin.',
      );
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (id: string) => {
    setDeletingId(id);
    setActionError(null);
    try {
      await onDeleteMessage(id);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Mesaj silinemedi. Lütfen tekrar deneyin.',
      );
    } finally {
      setDeletingId(null);
    }
  };

  const handleClearAll = async () => {
    if (!onDeleteAllMessages || clearingAll) return;
    setClearingAll(true);
    setActionError(null);
    try {
      await onDeleteAllMessages();
      setConfirmClearAll(false);
    } catch (err) {
      setActionError(
        err instanceof Error ? err.message : 'Mesajlar toplu silinemedi. Lütfen tekrar deneyin.',
      );
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-2.5 sm:gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-base sm:text-lg font-bold tracking-tight text-white">
            <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
            <span>
              Ekip <span className="text-[#22D3EE]">Sohbeti</span>
            </span>
          </h2>
          <p className="mt-0.5 text-[11px] sm:text-xs text-zinc-400">
            {isAdmin
              ? 'Admin yetkisiyle mesajları tek tek veya toplu olarak silebilirsiniz'
              : 'Operatörler arası canlı mesajlaşma'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-semibold tabular-nums text-zinc-400">
            {messages.length} mesaj
          </span>
          {isAdmin && onDeleteAllMessages && messages.length > 0 && !confirmClearAll && (
            <button
              type="button"
              onClick={() => setConfirmClearAll(true)}
              className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-red-500/35 bg-red-950/40 px-2.5 text-xs font-semibold text-red-300 transition-colors hover:bg-red-900/50"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tümünü Sil</span>
            </button>
          )}
        </div>
      </div>

      {actionError && (
        <div
          role="alert"
          className="flex items-start justify-between gap-2 rounded-xl border border-red-500/45 bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-100"
        >
          <span className="min-w-0 break-words">{actionError}</span>
          <button
            type="button"
            onClick={() => setActionError(null)}
            aria-label="Hata bildirimini kapat"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-red-200 hover:bg-red-500/20 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {isAdmin && confirmClearAll && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-red-500/40 bg-red-950/40 px-3.5 py-2.5 text-xs text-red-100">
          <span>Tüm ekip sohbet mesajları kalıcı olarak silinsin mi?</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => setConfirmClearAll(false)}
              className="min-h-[34px] rounded-lg border border-white/15 bg-white/5 px-3 font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-50"
            >
              Vazgeç
            </button>
            <button
              type="button"
              disabled={clearingAll}
              onClick={() => void handleClearAll()}
              className="min-h-[34px] rounded-lg bg-red-600 px-3 font-bold text-white hover:bg-red-500 disabled:opacity-50"
            >
              {clearingAll ? 'Siliniyor...' : 'Evet, Tümünü Sil'}
            </button>
          </div>
        </div>
      )}

      <div className="flex h-[calc(100dvh-13.5rem)] min-h-[320px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#14171A] sm:h-[68vh] sm:min-h-[420px]">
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
              const normSender = msg.senderName.trim().replace(/[İı]/g, 'i').toLowerCase();
              const isSystemMsg =
                normSender === 'sistem' || msg.senderUid === 'system-auto-shift';
              const normDisc = msg.senderDiscipline.trim().replace(/[İı]/g, 'i').toLowerCase();
              const isAdminMsg =
                !isSystemMsg && (normDisc === 'admin' || normDisc === 'yönetici' || normDisc === 'yonetici');
              const isGoldAuthority = isAdminMsg || isSystemMsg;
              const isFieldAlert =
                !isGoldAuthority &&
                (msg.senderDiscipline === 'Saha Bildirimi' || msg.senderUid === 'saha-bildirim');
              const isMine = !isFieldAlert && sameOperatorName(msg.senderName, currentOperator.name);

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[88%] rounded-2xl px-3.5 py-2.5 sm:px-4 sm:py-3 ${
                      isGoldAuthority
                        ? 'border border-amber-400/35 border-l-4 border-l-amber-400 bg-[#241B0A] text-white shadow-[0_2px_14px_rgba(245,158,11,0.12)]'
                        : isFieldAlert
                          ? 'border border-orange-400/45 border-l-4 border-l-orange-500 bg-[#26160B] text-white shadow-[0_2px_14px_rgba(249,115,22,0.14)]'
                          : isMine
                            ? 'border border-[#22D3EE]/35 bg-[#0F242A] text-white'
                            : 'border border-white/10 bg-[#1B1F24] text-zinc-100'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2.5 text-[11px]">
                      <div className="flex items-center gap-1.5 min-w-0">
                        <span
                          className={`truncate ${
                            isGoldAuthority
                              ? 'font-bold text-amber-200'
                              : isFieldAlert
                                ? 'font-bold text-orange-200'
                                : isMine
                                  ? 'font-semibold text-[#22D3EE]'
                                  : 'font-semibold text-zinc-300'
                          }`}
                        >
                          {isGoldAuthority
                            ? isSystemMsg
                              ? 'SİSTEM'
                              : formatShortOperatorName(msg.senderName)
                            : isFieldAlert
                              ? msg.senderName
                              : msg.senderDiscipline
                                ? `${formatShortOperatorName(msg.senderName)} · ${msg.senderDiscipline}`
                                : formatShortOperatorName(msg.senderName)}
                        </span>
                        {isGoldAuthority && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded border border-amber-400/45 bg-amber-400/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-amber-300">
                            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                            <span>{isSystemMsg ? 'SİSTEM' : 'ADMIN'}</span>
                          </span>
                        )}
                        {isFieldAlert && (
                          <span className="inline-flex shrink-0 items-center gap-1 rounded border border-orange-400/50 bg-orange-500/20 px-1.5 py-0.5 text-[10px] font-bold tracking-wide text-orange-300">
                            <BellRing className="h-3 w-3" aria-hidden="true" />
                            <span>SAHA BİLDİRİMİ</span>
                          </span>
                        )}
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span
                          className={`font-mono tabular-nums ${
                            isGoldAuthority
                              ? 'text-amber-200/75'
                              : isFieldAlert
                                ? 'text-orange-200/75'
                                : 'text-zinc-400'
                          }`}
                        >
                          {msg.createdAt ? formatChatTimestamp(msg.createdAt) : ''}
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

                    <p
                      className={`mt-1 whitespace-pre-wrap text-sm leading-relaxed break-words ${
                        isGoldAuthority || isFieldAlert ? 'font-medium text-white' : 'text-zinc-100'
                      }`}
                    >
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
              placeholder={`${formatShortOperatorName(currentOperator.name)} olarak yaz...`}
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
    </div>
  );
}
