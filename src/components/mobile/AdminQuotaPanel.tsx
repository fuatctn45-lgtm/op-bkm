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

  // Real Apps Script background reads today (exact if updated, else 5-min trigger estimate)
  const effectiveOpenSample = Math.max(1, Math.min(5, openFaultsCount || 5));
  const appsScriptDailyMax = 288 * 5; // 1,440 reads/day max with 5-min limit:5 query
  const appsScriptReadsToday = liveResult?.appsScriptQuota
    ? liveResult.appsScriptQuota.reads
    : Math.min(
        appsScriptDailyMax,
        Math.round((resetInfo.elapsedMinutesToday / 5) * effectiveOpenSample),
      );

  const activeOpsEstimate = Math.max(1, operatorsCount || 7);
  const otherOpsEstimate = Math.max(0, activeOpsEstimate - 1);
  const dayProgress = Math.max(0.05, resetInfo.elapsedMinutesToday / 1440);

  // Do NOT multiply an Admin/test phone's heavy reload count by all operators.
  // Primary headline values reflect ACTUAL measured counts on this device (+ bridge for reads).
  const measuredReadsTotal = deviceReads + appsScriptReadsToday;
  const typicalPerOpReadsSoFar = Math.min(
    deviceReads,
    Math.round(dayProgress * 650),
  );
  const estimatedTeamReadsSoFar =
    appsScriptReadsToday + deviceReads + otherOpsEstimate * typicalPerOpReadsSoFar;
  const projectedFullDayReads = Math.min(
    SPARK_DAILY_READ_LIMIT * 2,
    Math.round(appsScriptDailyMax + (deviceReads + otherOpsEstimate * typicalPerOpReadsSoFar) / dayProgress),
  );
  const readUsedPercent = Math.min(
    100,
    Math.round((measuredReadsTotal / SPARK_DAILY_READ_LIMIT) * 1000) / 10,
  );
  const readProjectedPercent = Math.min(
    100,
    Math.round((estimatedTeamReadsSoFar / SPARK_DAILY_READ_LIMIT) * 1000) / 10,
  );
  void projectedFullDayReads;

  // 2) Write Quota (20,000 / day)
  const typicalPerOpWritesSoFar = Math.min(deviceWrites, Math.round(dayProgress * 30));
  const estimatedTeamWritesSoFar = deviceWrites + otherOpsEstimate * typicalPerOpWritesSoFar;
  const writeUsedPercent = Math.min(
    100,
    Math.round((deviceWrites / SPARK_DAILY_WRITE_LIMIT) * 1000) / 10,
  );
  const writeProjectedPercent = Math.min(
    100,
    Math.round((estimatedTeamWritesSoFar / SPARK_DAILY_WRITE_LIMIT) * 1000) / 10,
  );

  // 3) Delete Quota (20,000 / day)
  const typicalPerOpDeletesSoFar = Math.min(deviceDeletes, Math.round(dayProgress * 5));
  const estimatedTeamDeletesSoFar = deviceDeletes + otherOpsEstimate * typicalPerOpDeletesSoFar;
  const deleteUsedPercent = Math.min(
    100,
    Math.round((deviceDeletes / SPARK_DAILY_DELETE_LIMIT) * 1000) / 10,
  );
  const deleteProjectedPercent = Math.min(
    100,
    Math.round((estimatedTeamDeletesSoFar / SPARK_DAILY_DELETE_LIMIT) * 1000) / 10,
  );

  const getMeterLevel = (usedPct: number, projPct: number): 'ok' | 'warn' | 'danger' =>
    usedPct >= 80 || projPct >= 85
      ? 'danger'
      : usedPct >= 55 || projPct >= 65
        ? 'warn'
        : 'ok';

  const isQuotaExceeded =
    liveResult?.firestoreStatus === 'quota-exceeded' || Boolean(clientStats?.lastQuotaErrorAt);
  const maxUsedPercent = Math.max(readUsedPercent, writeUsedPercent, deleteUsedPercent);
  const maxProjectedPercent = Math.max(
    readProjectedPercent,
    writeProjectedPercent,
    deleteProjectedPercent,
  );
  const statusLevel: 'ok' | 'warn' | 'danger' = isQuotaExceeded
    ? 'danger'
    : getMeterLevel(maxUsedPercent, maxProjectedPercent);

  const quotaMeters = [
    {
      id: 'reads',
      title: 'Okuma Kotası',
      subtitle: 'Bu cihaz + köprü (gerçek)',
      used: measuredReadsTotal,
      limit: SPARK_DAILY_READ_LIMIT,
      usedPct: readUsedPercent,
      projectedPct: readProjectedPercent,
      deviceValue: estimatedTeamReadsSoFar,
      deviceLabel: `Ekip tahmini (${activeOpsEstimate} op):`,
      level: isQuotaExceeded ? ('danger' as const) : getMeterLevel(readUsedPercent, readProjectedPercent),
      accentText: 'text-emerald-400',
      accentBar: 'bg-emerald-400',
    },
    {
      id: 'writes',
      title: 'Yazma Kotası',
      subtitle: 'Bu cihaz (gerçek)',
      used: deviceWrites,
      limit: SPARK_DAILY_WRITE_LIMIT,
      usedPct: writeUsedPercent,
      projectedPct: writeProjectedPercent,
      deviceValue: estimatedTeamWritesSoFar,
      deviceLabel: `Ekip tahmini (${activeOpsEstimate} op):`,
      level: isQuotaExceeded ? ('danger' as const) : getMeterLevel(writeUsedPercent, writeProjectedPercent),
      accentText: 'text-[#22D3EE]',
      accentBar: 'bg-[#22D3EE]',
    },
    {
      id: 'deletes',
      title: 'Silme Kotası',
      subtitle: 'Bu cihaz (gerçek)',
      used: deviceDeletes,
      limit: SPARK_DAILY_DELETE_LIMIT,
      usedPct: deleteUsedPercent,
      projectedPct: deleteProjectedPercent,
      deviceValue: estimatedTeamDeletesSoFar,
      deviceLabel: `Ekip tahmini (${activeOpsEstimate} op):`,
      level: isQuotaExceeded ? ('danger' as const) : getMeterLevel(deleteUsedPercent, deleteProjectedPercent),
      accentText: 'text-violet-400',
      accentBar: 'bg-violet-400',
    },
  ];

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

        {/* All 3 Daily Quota Progress Bars (Read / Write / Delete) */}
        <div className="space-y-3">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            {quotaMeters.map((meter) => {
              const valueColor =
                meter.level === 'danger'
                  ? 'text-red-400'
                  : meter.level === 'warn'
                    ? 'text-amber-400'
                    : meter.accentText;
              const barColor =
                meter.level === 'danger'
                  ? 'bg-red-500'
                  : meter.level === 'warn'
                    ? 'bg-amber-400'
                    : meter.accentBar;

              return (
                <div
                  key={meter.id}
                  className="rounded-xl border border-white/10 bg-[#0D1013] p-3.5 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="text-xs font-bold text-white">{meter.title}</div>
                      <div className="text-[10px] text-zinc-500">{meter.subtitle}</div>
                    </div>
                    <div className="text-right">
                      <div className={`font-mono text-sm font-bold ${valueColor}`}>
                        %{meter.usedPct.toFixed(1)}
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        Tahmini: ~%{meter.projectedPct.toFixed(1)}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-base font-bold text-white">
                      {formatNumberTr(meter.used)}
                    </span>
                    <span className="font-mono text-xs text-zinc-500">
                      / {formatNumberTr(meter.limit)}
                    </span>
                  </div>

                  <div className="h-2 w-full overflow-hidden rounded-full bg-white/10">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${barColor}`}
                      style={{ width: `${Math.max(2, Math.min(100, meter.usedPct))}%` }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-zinc-400">
                    <span>{meter.deviceLabel}</span>
                    <span className="font-mono font-semibold text-zinc-200">
                      ~{formatNumberTr(meter.deviceValue)}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-[#0D1013] px-3.5 py-2.5 text-[11px] text-zinc-400">
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>
                Tüm kotaların sıfırlanmasına:{' '}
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

          {liveResult?.bridgeReachable && !liveResult.bridgeSecretConfigured && (
            <div className="flex items-start gap-2 rounded-lg border border-amber-400/35 bg-amber-950/30 px-2.5 py-2 text-[11px] leading-snug text-amber-200">
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>
                Köprü paylaşımlı anahtarı (<code className="font-mono">BRIDGE_SECRET</code>) tanımlı değil.
                İsteğe bağlı koruma için <strong className="text-amber-100">Mesaj & Sheets</strong> sekmesinden
                yapılandırabilirsiniz.
              </span>
            </div>
          )}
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

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Okuma</div>
              <div className="mt-0.5 font-mono text-base font-bold text-white">
                {formatNumberTr(deviceReads)}
              </div>
              <div className="text-[10px] text-zinc-500">/ 50.000</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Önbellek</div>
              <div className="mt-0.5 font-mono text-base font-bold text-emerald-400">
                {formatNumberTr(deviceCacheHits)}
              </div>
              <div className="text-[10px] text-zinc-500">0 kota</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Yazma</div>
              <div className="mt-0.5 font-mono text-base font-bold text-[#22D3EE]">
                {formatNumberTr(deviceWrites)}
              </div>
              <div className="text-[10px] text-zinc-500">/ 20.000</div>
            </div>
            <div className="rounded-lg border border-white/10 bg-[#0D1013] p-2.5">
              <div className="text-[10px] text-zinc-400">Silme</div>
              <div className="mt-0.5 font-mono text-base font-bold text-violet-400">
                {formatNumberTr(deviceDeletes)}
              </div>
              <div className="text-[10px] text-zinc-500">/ 20.000</div>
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
