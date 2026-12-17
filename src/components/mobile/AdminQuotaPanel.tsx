import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Clock,
  ExternalLink,
  Gauge,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  Zap,
} from 'lucide-react';
import {
  checkLiveQuotaStatus,
  FIREBASE_USAGE_CONSOLE_URL,
  getFirebaseQuotaResetInfo,
  resetClientQuotaStats,
  SPARK_DAILY_DELETE_LIMIT,
  SPARK_DAILY_READ_LIMIT,
  SPARK_DAILY_WRITE_LIMIT,
  subscribeClientQuotaStats,
  type ClientQuotaStats,
  type LiveQuotaCheckResult,
} from '../../lib/quotaTracker';

interface AdminQuotaPanelProps {
  sheetsWebhookUrl: string;
  operatorsCount: number;
  openFaultsCount: number;
}

function formatNumberTr(n: number): string {
  return Math.max(0, Math.round(n)).toLocaleString('tr-TR');
}

function formatTimeShortTr(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleTimeString('tr-TR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function AdminQuotaPanel({
  sheetsWebhookUrl,
  operatorsCount,
  openFaultsCount,
}: AdminQuotaPanelProps) {
  const [clientStats, setClientStats] = useState<ClientQuotaStats | null>(null);
  const [nowTick, setNowTick] = useState(() => Date.now());
  const [checking, setChecking] = useState(false);
  const [liveResult, setLiveResult] = useState<LiveQuotaCheckResult | null>(null);

  useEffect(() => {
    const unsub = subscribeClientQuotaStats(setClientStats);
    const timer = window.setInterval(() => setNowTick(Date.now()), 30_000);
    return () => {
      unsub();
      window.clearInterval(timer);
    };
  }, []);

  const resetInfo = useMemo(() => getFirebaseQuotaResetInfo(new Date(nowTick)), [nowTick]);

  const handleRunLiveCheck = async () => {
    setChecking(true);
    try {
      const res = await checkLiveQuotaStatus(sheetsWebhookUrl);
      setLiveResult(res);
    } finally {
      setChecking(false);
    }
  };

  // Auto-run a lightweight bridge/status check when opening the Quota tab if not yet checked
  useEffect(() => {
    if (liveResult || checking) return;
    void handleRunLiveCheck();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const deviceReads = clientStats?.serverReads ?? 0;
  const deviceCacheHits = clientStats?.cacheHits ?? 0;
  const deviceWrites = clientStats?.writes ?? 0;
  const deviceDeletes = clientStats?.deletes ?? 0;

  // Estimate Apps Script background reads today (real value if Apps Script updated, else estimate)
  const effectiveOpenSample = Math.max(1, Math.min(5, openFaultsCount || 5));
  const appsScriptReadsToday = liveResult?.appsScriptQuota
    ? liveResult.appsScriptQuota.reads
    : Math.min(7_200, Math.round(resetInfo.elapsedMinutesToday * effectiveOpenSample));

  const appsScriptDailyMax = 1_440 * 5; // 7,200 reads/day max with 1-min limit:5 query
  const activeOpsEstimate = Math.max(1, operatorsCount || 7);
  // Estimated team total so far today + full-day projection
  const estimatedTeamReadsSoFar =
    appsScriptReadsToday + Math.max(deviceReads, Math.round((resetInfo.elapsedMinutesToday / 1440) * 180)) * activeOpsEstimate;
  const projectedFullDayReads = Math.min(
    SPARK_DAILY_READ_LIMIT * 2,
    appsScriptDailyMax + Math.max(250, deviceReads * 1.5) * activeOpsEstimate,
  );

  const usedPercentNow = Math.min(
    100,
    Math.round((estimatedTeamReadsSoFar / SPARK_DAILY_READ_LIMIT) * 1000) / 10,
  );
  const projectedPercent = Math.min(
    100,
    Math.round((projectedFullDayReads / SPARK_DAILY_READ_LIMIT) * 1000) / 10,
  );

  const isQuotaExceeded =
    liveResult?.firestoreStatus === 'quota-exceeded' || Boolean(clientStats?.lastQuotaErrorAt);
  const statusLevel: 'ok' | 'warn' | 'danger' = isQuotaExceeded
    ? 'danger'
    : usedPercentNow >= 80 || projectedPercent >= 85
      ? 'danger'
      : usedPercentNow >= 55 || projectedPercent >= 65
        ? 'warn'
        : 'ok';

  const cacheSavingsPercent =
    deviceReads + deviceCacheHits > 0
      ? Math.round((deviceCacheHits / (deviceReads + deviceCacheHits)) * 100)
      : 0;

  return (
    <div className="space-y-4">
      {/* Main Quota Overview Card */}
      <section className="rounded-xl border border-white/10 bg-[#15191F] p-4 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Gauge className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
              <h2 className="text-sm font-bold text-white">Firebase Günlük Kota Kontrolü</h2>
            </div>
            <p className="text-[11px] text-zinc-400">
              Ücretsiz Spark Plan limitleri (50.000 okuma / 20.000 yazma / 20.000 silme) her gün Türkiye saatiyle{' '}
              <strong className="text-zinc-200">{resetInfo.resetAtTrLabel}</strong>’de sıfırlanır.
            </p>
          </div>

          <span
            className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1 text-[11px] font-bold ${
              statusLevel === 'ok'
                ? 'border-emerald-400/35 bg-emerald-500/15 text-emerald-300'
                : statusLevel === 'warn'
                  ? 'border-amber-400/40 bg-amber-500/15 text-amber-300'
                  : 'border-red-500/50 bg-red-500/20 text-red-200'
            }`}
          >
            {statusLevel === 'ok' ? (
              <>
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Kota Güvenli</span>
              </>
            ) : statusLevel === 'warn' ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Kota Yükseliyor</span>
              </>
            ) : (
              <>
                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{isQuotaExceeded ? 'Kota Aşıldı!' : 'Kritik Seviye'}</span>
              </>
            )}
          </span>
        </div>

        {/* Live Check Banner */}
        {liveResult && (
          <div
            className={`rounded-xl border px-3 py-2.5 text-xs flex flex-wrap items-center justify-between gap-2 ${
              liveResult.firestoreStatus === 'ok'
                ? 'border-emerald-400/30 bg-emerald-950/35 text-emerald-200'
                : liveResult.firestoreStatus === 'quota-exceeded'
                  ? 'border-red-500/45 bg-red-950/50 text-red-200'
                  : 'border-amber-400/35 bg-amber-950/40 text-amber-200'
            }`}
          >
            <div className="flex items-center gap-2 min-w-0">
              {liveResult.firestoreStatus === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" aria-hidden="true" />
              ) : (
                <AlertTriangle className="h-4 w-4 shrink-0 text-red-400" aria-hidden="true" />
              )}
              <span className="font-medium">{liveResult.firestoreMessage}</span>
            </div>
            <span className="font-mono text-[10px] opacity-80 shrink-0">
              Son kontrol: {formatTimeShortTr(liveResult.checkedAt)}
            </span>
          </div>
        )}

        {/* Daily Progress Bar */}
        <div className="rounded-xl border border-white/10 bg-[#0D1013] p-3.5 space-y-2.5">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="text-[11px] font-semibold text-zinc-400">
                Bugünkü Tahmini Toplam Okuma ({activeOpsEstimate} operatör + bildirim köprüsü)
              </div>
              <div className="mt-0.5 flex items-baseline gap-2">
                <span className="font-mono text-lg font-bold text-white">
                  ~{formatNumberTr(estimatedTeamReadsSoFar)}
                </span>
                <span className="font-mono text-xs text-zinc-500">
                  / {formatNumberTr(SPARK_DAILY_READ_LIMIT)}
                </span>
              </div>
            </div>
            <div className="text-right">
              <div
                className={`font-mono text-sm font-bold ${
                  statusLevel === 'ok'
                    ? 'text-emerald-400'
                    : statusLevel === 'warn'
                      ? 'text-amber-400'
                      : 'text-red-400'
                }`}
              >
                %{usedPercentNow.toFixed(1)}
              </div>
              <div className="text-[10px] text-zinc-500">
                Gün sonu tahmini: ~%{projectedPercent.toFixed(0)}
              </div>
            </div>
          </div>

          <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                statusLevel === 'ok'
                  ? 'bg-emerald-400'
                  : statusLevel === 'warn'
                    ? 'bg-amber-400'
                    : 'bg-red-500'
              }`}
              style={{ width: `${Math.max(2, Math.min(100, usedPercentNow))}%` }}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>
                Sıfırlanmaya:{' '}
                <strong className="font-mono text-zinc-200">
                  {resetInfo.resetInHours} sa {resetInfo.resetInMinutes} dk
                </strong>
              </span>
            </span>
            <span className="font-mono text-[10px] text-zinc-500">
              Kota Günü (Pasifik): {resetInfo.dayKey}
            </span>
          </div>
        </div>

        {/* Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={checking}
            onClick={() => void handleRunLiveCheck()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#22D3EE] px-4 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} aria-hidden="true" />
            <span>{checking ? 'Kontrol Ediliyor...' : 'Kotayı Şimdi Kontrol Et'}</span>
          </button>

          <a
            href={FIREBASE_USAGE_CONSOLE_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 text-xs font-semibold text-white hover:bg-white/10"
          >
            <ExternalLink className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
            <span>Firebase Resmi Kota Grafiğini Aç</span>
          </a>

          <button
            type="button"
            onClick={() => {
              resetClientQuotaStats();
            }}
            className="ml-auto inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-white/10 bg-[#0D1013] px-3 text-[11px] font-medium text-zinc-400 hover:text-white"
            title="Yalnızca bu cihazın yerel sayacını sıfırlar"
          >
            <RotateCcw className="h-3 w-3" aria-hidden="true" />
            <span>Cihaz Sayacını Sıfırla</span>
          </button>
        </div>
      </section>

      {/* Detailed Breakdown Grid */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {/* Background Push Trigger (Apps Script) */}
        <section className="rounded-xl border border-white/10 bg-[#15191F] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Zap className="h-4 w-4 text-amber-400" aria-hidden="true" />
              <span>Arka Plan Bildirim Köprüsü</span>
            </div>
            <span className="font-mono text-[10px] font-semibold text-zinc-400">
              {liveResult?.bridgeHasQuotaTelemetry ? 'Canlı Veri' : 'Tahmini'}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Bugünkü Okuma</div>
              <div className="mt-0.5 font-mono text-base font-bold text-white">
                {formatNumberTr(appsScriptReadsToday)}
              </div>
              <div className="text-[10px] text-zinc-500">Maks: 7.200 / gün</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Tetikleyici & Cihaz</div>
              <div className="mt-0.5 font-mono text-base font-bold text-emerald-400">
                {liveResult?.appsScriptQuota
                  ? liveResult.appsScriptQuota.triggerActive
                    ? `${liveResult.appsScriptQuota.intervalMin} dk`
                    : 'Kapalı'
                  : '1 dk'}
              </div>
              <div className="text-[10px] text-zinc-500">
                {liveResult?.bridgeReachable
                  ? `${liveResult.tokensCount} kayıtlı telefon`
                  : 'Köprü bekleniyor'}
              </div>
            </div>
          </div>

          <div className="text-[11px] leading-relaxed text-zinc-400">
            {liveResult?.bridgeHasQuotaTelemetry ? (
              <>
                Bugün <strong className="text-zinc-200">{formatNumberTr(liveResult.appsScriptQuota?.runs ?? 0)}</strong>{' '}
                kez çalıştı (son çalışma: <strong className="font-mono text-zinc-200">{formatTimeShortTr(liveResult.appsScriptQuota?.lastRunAt ?? null)}</strong>).
              </>
            ) : (
              <>
                Gerçek arka plan sayaçlarını canlı görmek için <strong className="text-zinc-200">Mesaj & Sheets</strong> sekmesindeki son Apps Script kodunu kopyalayıp yeni sürüm olarak dağıtın.
              </>
            )}
          </div>
        </section>

        {/* This Device Actual Measured Reads */}
        <section className="rounded-xl border border-white/10 bg-[#15191F] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-bold text-white">
              <Smartphone className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
              <span>Bu Cihazın Gerçek Ölçümü (Bugün)</span>
            </div>
            {cacheSavingsPercent > 0 && (
              <span className="font-mono text-[10px] font-semibold text-emerald-400">
                %{cacheSavingsPercent} önbellek tasarrufu
              </span>
            )}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Sunucu Okuma</div>
              <div className="mt-0.5 font-mono text-base font-bold text-white">
                {formatNumberTr(deviceReads)}
              </div>
              <div className="text-[10px] text-zinc-500">Kotadan düşer</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Önbellek</div>
              <div className="mt-0.5 font-mono text-base font-bold text-emerald-400">
                {formatNumberTr(deviceCacheHits)}
              </div>
              <div className="text-[10px] text-zinc-500">0 kota harcar</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Yazma / Silme</div>
              <div className="mt-0.5 font-mono text-base font-bold text-[#22D3EE]">
                {formatNumberTr(deviceWrites)} / {formatNumberTr(deviceDeletes)}
              </div>
              <div className="text-[10px] text-zinc-500">
                Limit {formatNumberTr(SPARK_DAILY_WRITE_LIMIT)} / {formatNumberTr(SPARK_DAILY_DELETE_LIMIT)}
              </div>
            </div>
          </div>

          {/* Per-Collection Breakdown */}
          {clientStats && (
            <div className="flex flex-wrap gap-1.5 pt-0.5 text-[10px] font-mono text-zinc-400">
              <span className="rounded-md border border-white/10 bg-[#0D1013] px-2 py-1">
                Arızalar: <strong className="text-white">{clientStats.bySource.arizalar}</strong>
              </span>
              <span className="rounded-md border border-white/10 bg-[#0D1013] px-2 py-1">
                Operatör: <strong className="text-white">{clientStats.bySource.bakimOplari}</strong>
              </span>
              <span className="rounded-md border border-white/10 bg-[#0D1013] px-2 py-1">
                Log/Arşiv:{' '}
                <strong className="text-white">
                  {clientStats.bySource.loglar + clientStats.bySource.arsiv}
                </strong>
              </span>
              <span className="rounded-md border border-white/10 bg-[#0D1013] px-2 py-1">
                Sohbet: <strong className="text-white">{clientStats.bySource.mesajlar}</strong>
              </span>
              <span className="rounded-md border border-white/10 bg-[#0D1013] px-2 py-1">
                Ayarlar: <strong className="text-white">{clientStats.bySource.ayarlar}</strong>
              </span>
            </div>
          )}
        </section>
      </div>

      {/* Quick Quota Health Tips */}
      <section className="rounded-xl border border-white/10 bg-[#14171A] p-3.5 text-[11px] leading-relaxed text-zinc-400 space-y-1.5">
        <div className="flex items-center gap-1.5 font-semibold text-zinc-200">
          <Activity className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
          <span>Kesin Resmi Sayıyı Görmek İçin</span>
        </div>
        <p>
          Yukarıdaki sayaçlar bu cihazın gerçek okumalarını ve arka plan bildirim köprüsünü gösterir.
          Tüm operatör telefonlarının birleşik kesin resmi grafiği için{' '}
          <strong className="text-zinc-200">Firebase Resmi Kota Grafiğini Aç</strong> butonuna dokunmanız yeterlidir
          (açılan sayfada <em>Reads / Okumalar</em> çizgisi 50.000’in altında kaldığı sürece sistem ücretsiz ve kesintisiz çalışır).
        </p>
      </section>
    </div>
  );
}
