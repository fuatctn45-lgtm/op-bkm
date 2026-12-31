import {
  AlertTriangle,
  CheckCircle2,
  Laptop,
  RefreshCw,
  Send,
  Smartphone,
  UserCheck,
  Users,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  fetchOperatorPushTokens,
  normalizeOperatorName,
  sameOperatorName,
} from '../../lib/maintenanceService';
import {
  listPushTokensViaWebhook,
  sendTargetedPushViaWebhook,
  type PushDeviceRecord,
  type PushTargetMode,
} from '../../lib/pushNotificationService';
import type { MaintenanceOperator } from '../../types/app';

interface AdminTargetedPushPanelProps {
  sheetsWebhookUrl: string;
  operators: MaintenanceOperator[];
}

const QUICK_TEMPLATES: { label: string; title: string; body: string }[] = [
  {
    label: 'Lütfen Ara',
    title: 'Admin Bildirimi',
    body: 'Müsait olduğunuzda lütfen beni arayın.',
  },
  {
    label: 'Acil Kontrol',
    title: 'Acil Kontrol',
    body: 'Açık arızayı acilen kontrol edebilir misiniz?',
  },
  {
    label: 'Toplantı',
    title: 'Kısa Toplantı',
    body: '5 dakika içinde bakım ofisinde toplanıyoruz.',
  },
  {
    label: 'Vardiya Notu',
    title: 'Vardiya Notu',
    body: 'Vardiya bitmeden açık işlerinizi güncelleyip devredin.',
  },
];

function formatPlatformLabel(platform: string): string {
  const p = (platform || '').toLowerCase();
  if (p.includes('ios')) return 'iPhone / iOS';
  if (p.includes('android')) return 'Android';
  if (p.includes('desktop') || p.includes('win') || p.includes('mac')) return 'Masaüstü';
  return platform || 'Web';
}

function formatUpdatedAtShort(raw?: string): string {
  if (!raw) return '';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    return raw.slice(0, 16);
  }
  return d.toLocaleString('tr-TR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function matchesDisc(discipline: string, target: 'Elektrik' | 'Mekanik'): boolean {
  const norm = normalizeOperatorName(discipline);
  if (target === 'Elektrik') return norm.includes('ELEKTRIK');
  return norm.includes('MEKANIK');
}

export function AdminTargetedPushPanel({
  sheetsWebhookUrl,
  operators,
}: AdminTargetedPushPanelProps) {
  const [devices, setDevices] = useState<PushDeviceRecord[]>([]);
  const [loadingDevices, setLoadingDevices] = useState(false);
  const [needsScriptUpdate, setNeedsScriptUpdate] = useState(false);
  const [mode, setMode] = useState<PushTargetMode>('operator');
  const [selectedOperatorName, setSelectedOperatorName] = useState('');
  const [selectedToken, setSelectedToken] = useState('');
  const [selectedDiscipline, setSelectedDiscipline] = useState<'Elektrik' | 'Mekanik'>('Mekanik');
  const [titleInput, setTitleInput] = useState('Admin Bildirimi');
  const [bodyInput, setBodyInput] = useState('');
  const [targetTab, setTargetTab] = useState<'active' | 'chat' | 'performance' | 'logs'>('active');
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error' | 'warning';
    text: string;
  } | null>(null);

  const loadDevices = useCallback(async () => {
    setLoadingDevices(true);
    try {
      const [sheetRes, firestoreList] = await Promise.all([
        sheetsWebhookUrl.trim()
          ? listPushTokensViaWebhook(sheetsWebhookUrl)
          : Promise.resolve({
              ok: false,
              tokens: [] as PushDeviceRecord[],
              needsScriptUpdate: false,
            }),
        fetchOperatorPushTokens(),
      ]);

      setNeedsScriptUpdate(Boolean(sheetRes.needsScriptUpdate));

      const map = new Map<string, PushDeviceRecord>();
      // Prefer Apps Script push-tokens sheet (exact FCM delivery list)
      for (const item of sheetRes.tokens) {
        if (!item.token) continue;
        map.set(item.token, item);
      }
      // Fill any missing entries from Firestore bildirimTokenlari
      for (const item of firestoreList) {
        if (!item.token || map.has(item.token)) continue;
        map.set(item.token, item);
      }

      const merged = Array.from(map.values()).sort((a, b) => {
        const nameCmp = (a.operatorName || '').localeCompare(b.operatorName || '', 'tr');
        if (nameCmp !== 0) return nameCmp;
        return (a.platform || '').localeCompare(b.platform || '', 'tr');
      });

      setDevices(merged);
      setSelectedToken((prev) =>
        prev && merged.some((d) => d.token === prev) ? prev : merged[0]?.token || '',
      );
      setSelectedOperatorName((prev) => {
        if (prev) return prev;
        return merged[0]?.operatorName || operators[0]?.name || '';
      });
    } finally {
      setLoadingDevices(false);
    }
  }, [sheetsWebhookUrl, operators]);

  useEffect(() => {
    void loadDevices();
  }, [loadDevices]);

  const operatorOptions = useMemo(() => {
    const names = new Map<string, { name: string; id: string; discipline: string; count: number }>();
    for (const op of operators) {
      const key = normalizeOperatorName(op.name);
      if (!key) continue;
      names.set(key, {
        name: op.name,
        id: op.id,
        discipline: op.discipline,
        count: 0,
      });
    }
    for (const dev of devices) {
      const key = normalizeOperatorName(dev.operatorName);
      if (!key) continue;
      const existing = names.get(key);
      if (existing) {
        existing.count += 1;
      } else {
        names.set(key, {
          name: dev.operatorName,
          id: dev.operatorId,
          discipline: dev.discipline,
          count: 1,
        });
      }
    }
    return Array.from(names.values()).sort((a, b) => {
      if (b.count !== a.count) return b.count - a.count;
      return a.name.localeCompare(b.name, 'tr');
    });
  }, [operators, devices]);

  const targetCount = useMemo(() => {
    if (mode === 'device') {
      return selectedToken && devices.some((d) => d.token === selectedToken) ? 1 : 0;
    }
    if (mode === 'operator') {
      if (!selectedOperatorName) return 0;
      return devices.filter((d) => sameOperatorName(d.operatorName, selectedOperatorName)).length;
    }
    if (mode === 'discipline') {
      return devices.filter((d) => matchesDisc(d.discipline, selectedDiscipline)).length;
    }
    return devices.length;
  }, [mode, selectedToken, selectedOperatorName, selectedDiscipline, devices]);

  const handleSend = async () => {
    if (!sheetsWebhookUrl.trim()) {
      setFeedback({ type: 'error', text: 'Önce Apps Script Web App adresi kaydedilmeli.' });
      return;
    }
    if (!bodyInput.trim()) {
      setFeedback({ type: 'error', text: 'Lütfen gönderilecek mesajı yazın.' });
      return;
    }
    if (mode === 'operator' && !selectedOperatorName) {
      setFeedback({ type: 'error', text: 'Lütfen bir operatör seçin.' });
      return;
    }
    if (mode === 'device' && !selectedToken) {
      setFeedback({ type: 'error', text: 'Lütfen bir cihaz seçin.' });
      return;
    }

    const selectedOpMeta = operatorOptions.find((o) =>
      sameOperatorName(o.name, selectedOperatorName),
    );

    setSending(true);
    setFeedback(null);
    try {
      const res = await sendTargetedPushViaWebhook(sheetsWebhookUrl, {
        mode,
        targetOperatorId: mode === 'operator' ? selectedOpMeta?.id : undefined,
        targetOperatorName: mode === 'operator' ? selectedOperatorName : undefined,
        targetToken: mode === 'device' ? selectedToken : undefined,
        targetDiscipline: mode === 'discipline' ? selectedDiscipline : undefined,
        title: titleInput,
        body: bodyInput,
        tab: targetTab,
      });

      if (res.needsScriptUpdate) {
        setNeedsScriptUpdate(true);
        setFeedback({ type: 'warning', text: res.error || 'Apps Script güncellemesi gerekiyor.' });
        return;
      }

      if (!res.ok) {
        setFeedback({
          type: 'error',
          text: res.error || 'Bildirim gönderilemedi.',
        });
        return;
      }

      const sent = res.sent ?? 0;
      const failed = res.failed ?? 0;
      setFeedback({
        type: sent > 0 ? 'success' : 'error',
        text:
          sent > 0
            ? `Bildirim gönderildi (${sent} cihaz başarılı${failed ? `, ${failed} başarısız` : ''}).`
            : `Hedefe ulaşılamadı (${failed} başarısız).`,
      });
      if (sent > 0) {
        setBodyInput('');
      }
      if (failed > 0) {
        void loadDevices();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="border-t border-white/10 pt-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-bold text-white">
          <Send className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
          <span>Hedefli Bildirim Gönder (Kişi / Cihaz)</span>
        </div>
        <button
          type="button"
          onClick={() => void loadDevices()}
          disabled={loadingDevices}
          className="inline-flex items-center gap-1 rounded-lg border border-white/10 bg-[#0D1013] px-2.5 py-1 font-mono text-[10px] font-semibold text-zinc-300 hover:bg-white/10 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3 w-3 ${loadingDevices ? 'animate-spin' : ''}`}
            aria-hidden="true"
          />
          <span>Yenile ({devices.length})</span>
        </button>
      </div>

      {needsScriptUpdate && (
        <div className="rounded-xl border border-amber-400/35 bg-amber-950/35 px-3 py-2 text-[11px] leading-relaxed text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-300" aria-hidden="true" />
            <span>
              Tek kişi/cihaz gönderimi için yukarıdaki{' '}
              <strong className="text-white">güncel Apps Script kodunu</strong> kopyalayıp Google
              Sheets → Apps Script içinde yapıştırın ve{' '}
              <strong className="text-white">Dağıt → Yeni sürüm</strong> yapın. (Cihaz listesi şimdilik
              Firestore’dan okunuyor.)
            </span>
          </div>
        </div>
      )}

      {/* Hedef Modu */}
      <div className="grid grid-cols-4 gap-1.5">
        {(
          [
            { id: 'operator', label: 'Kişi', icon: UserCheck },
            { id: 'device', label: 'Tek Cihaz', icon: Smartphone },
            { id: 'discipline', label: 'Bölüm', icon: Users },
            { id: 'all', label: 'Tümü', icon: Users },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setMode(item.id);
                setFeedback(null);
              }}
              className={`inline-flex min-h-[38px] items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-bold transition ${
                active
                  ? 'border-[#22D3EE] bg-[#22D3EE]/18 text-[#22D3EE]'
                  : 'border-white/10 bg-[#0D1013] text-zinc-400 hover:text-zinc-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* Hedef Seçici */}
      {mode === 'operator' && (
        <select
          value={selectedOperatorName}
          onChange={(e) => {
            setSelectedOperatorName(e.target.value);
            setFeedback(null);
          }}
          className="min-h-[42px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs font-semibold text-white focus:border-[#22D3EE] focus:outline-none"
        >
          <option value="">Operatör seçin...</option>
          {operatorOptions.map((op) => (
            <option key={op.id || op.name} value={op.name}>
              {op.name} ({op.discipline}) — {op.count > 0 ? `${op.count} cihaz` : 'cihaz yok'}
            </option>
          ))}
        </select>
      )}

      {mode === 'device' && (
        <div className="max-h-48 space-y-1.5 overflow-y-auto rounded-xl border border-white/10 bg-[#0D1013] p-2">
          {devices.length === 0 ? (
            <div className="py-3 text-center text-[11px] text-zinc-500">
              {loadingDevices ? 'Cihazlar yükleniyor...' : 'Kayıtlı cihaz bulunamadı.'}
            </div>
          ) : (
            devices.map((dev) => {
              const active = selectedToken === dev.token;
              const isDesktop = (dev.platform || '').toLowerCase().includes('desktop');
              const shortTok = dev.token.slice(-6);
              return (
                <button
                  key={dev.token}
                  type="button"
                  onClick={() => {
                    setSelectedToken(dev.token);
                    setFeedback(null);
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-lg border px-2.5 py-2 text-left transition ${
                    active
                      ? 'border-[#22D3EE] bg-[#22D3EE]/15 text-white'
                      : 'border-white/5 bg-white/[0.02] text-zinc-300 hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-2">
                    {isDesktop ? (
                      <Laptop className="h-4 w-4 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                    ) : (
                      <Smartphone className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold">{dev.operatorName || 'Bilinmiyor'}</div>
                      <div className="truncate font-mono text-[10px] text-zinc-400">
                        {formatPlatformLabel(dev.platform)} · …{shortTok}
                        {dev.updatedAt ? ` · ${formatUpdatedAtShort(dev.updatedAt)}` : ''}
                      </div>
                    </div>
                  </div>
                  {active && (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#22D3EE]" aria-hidden="true" />
                  )}
                </button>
              );
            })
          )}
        </div>
      )}

      {mode === 'discipline' && (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setSelectedDiscipline('Elektrik')}
            className={`min-h-[42px] rounded-xl border text-xs font-extrabold transition ${
              selectedDiscipline === 'Elektrik'
                ? 'border-[#FFFF00] bg-[#FFFF00] text-[#071417]'
                : 'border-white/10 bg-[#0D1013] text-[#FFFF00] hover:bg-[#FFFF00]/10'
            }`}
          >
            ELK ({devices.filter((d) => matchesDisc(d.discipline, 'Elektrik')).length} cihaz)
          </button>
          <button
            type="button"
            onClick={() => setSelectedDiscipline('Mekanik')}
            className={`min-h-[42px] rounded-xl border text-xs font-extrabold transition ${
              selectedDiscipline === 'Mekanik'
                ? 'border-[#4CB8C4] bg-[#4CB8C4] text-[#071417]'
                : 'border-white/10 bg-[#0D1013] text-[#4CB8C4] hover:bg-[#4CB8C4]/10'
            }`}
          >
            MEK ({devices.filter((d) => matchesDisc(d.discipline, 'Mekanik')).length} cihaz)
          </button>
        </div>
      )}

      {/* Hızlı Şablonlar */}
      <div className="flex flex-wrap gap-1.5">
        {QUICK_TEMPLATES.map((tpl) => (
          <button
            key={tpl.label}
            type="button"
            onClick={() => {
              setTitleInput(tpl.title);
              setBodyInput(tpl.body);
              setFeedback(null);
            }}
            className="rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-semibold text-zinc-300 hover:border-[#22D3EE]/50 hover:text-white"
          >
            {tpl.label}
          </button>
        ))}
      </div>

      {/* Başlık + Sekme */}
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_140px]">
        <input
          type="text"
          value={titleInput}
          maxLength={80}
          onChange={(e) => setTitleInput(e.target.value)}
          placeholder="Bildirim başlığı (örn: Admin Bildirimi)"
          className="min-h-[40px] rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
        />
        <select
          value={targetTab}
          onChange={(e) =>
            setTargetTab(e.target.value as 'active' | 'chat' | 'performance' | 'logs')
          }
          className="min-h-[40px] rounded-xl border border-white/10 bg-[#0D1013] px-2.5 text-xs text-zinc-200 focus:border-[#22D3EE] focus:outline-none"
        >
          <option value="active">Açılış: Arızalar</option>
          <option value="chat">Açılış: Sohbet</option>
          <option value="performance">Açılış: Performans</option>
          <option value="logs">Açılış: Loglar</option>
        </select>
      </div>

      {/* Mesaj */}
      <textarea
        rows={2}
        maxLength={240}
        value={bodyInput}
        onChange={(e) => {
          setBodyInput(e.target.value);
          setFeedback(null);
        }}
        placeholder="Kısa mesaj yazın... (max 240 karakter)"
        className="w-full rounded-xl border border-white/10 bg-[#0D1013] px-3 py-2 text-xs text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none"
      />

      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] text-zinc-500">
          {bodyInput.length}/240 · Hedef: {targetCount} cihaz
        </span>
        <button
          type="button"
          disabled={sending || !sheetsWebhookUrl.trim() || !bodyInput.trim()}
          onClick={() => void handleSend()}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-[#22D3EE] px-4 text-xs font-extrabold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-45"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>
            {sending
              ? 'Gönderiliyor...'
              : targetCount > 0
                ? `Gönder (${targetCount} cihaz)`
                : 'Gönder'}
          </span>
        </button>
      </div>

      {feedback && (
        <div
          role="alert"
          className={`rounded-xl border px-3 py-2 text-xs font-medium ${
            feedback.type === 'success'
              ? 'border-emerald-400/35 bg-emerald-950/50 text-emerald-200'
              : feedback.type === 'warning'
                ? 'border-amber-400/35 bg-amber-950/45 text-amber-200'
                : 'border-red-500/40 bg-red-950/50 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}
    </div>
  );
}
