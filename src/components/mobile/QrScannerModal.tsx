import { Html5Qrcode } from 'html5-qrcode';
import { Camera, CheckCircle2, Keyboard, Link2, QrCode, RefreshCw, X } from 'lucide-react';
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  buildExpectedQrCode,
  evaluateMachineQrScan,
  extractQrToken,
  mergeMachineQrMappings,
  normalizeMachineNameKey,
} from '../../lib/maintenanceService';
import type { MachineQrMapping } from '../../types/app';

const DUPLICATE_REJECT_THROTTLE_MS = 1500;

interface QrScannerModalProps {
  machine: string;
  costCenter: string;
  modeLabel: string;
  machineQrMappings: MachineQrMapping[];
  isAdmin?: boolean;
  /** When true, simply scans and pairs any QR code to this machine without starting a fault */
  pairOnly?: boolean;
  /** When set (e.g. "Bakıma Başla"), after QR verifies show this confirmation button before starting */
  confirmButtonLabel?: string;
  verifiedHeading?: string;
  verifiedDescription?: string;
  onVerified: (scannedCode: string) => Promise<void>;
  onPairAndVerify?: (scannedCode: string) => Promise<void>;
  onClose: () => void;
}

export function QrScannerModal({
  machine,
  costCenter,
  modeLabel,
  machineQrMappings,
  isAdmin = false,
  pairOnly = false,
  confirmButtonLabel,
  verifiedHeading,
  verifiedDescription,
  onVerified,
  onPairAndVerify,
  onClose,
}: QrScannerModalProps) {
  const reactId = useId().replace(/:/g, '');
  const readerId = `qr-reader-${reactId}`;
  const scannerRef = useRef<Html5Qrcode | null>(null);
  const handledRef = useRef(false);
  const lastRejectedRef = useRef<{ code: string; ts: number }>({ code: '', ts: 0 });

  const [cameraState, setCameraState] = useState<'starting' | 'active' | 'unavailable'>('starting');
  const [cameraRetryKey, setCameraRetryKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [verifiedReadyCode, setVerifiedReadyCode] = useState<string | null>(null);
  const [pendingBind, setPendingBind] = useState<{
    rawCode: string;
    qrToken: string;
  } | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [manualCode, setManualCode] = useState('');

  const expectedQr = buildExpectedQrCode(machine, costCenter);

  const mergedMappings = useMemo(
    () => mergeMachineQrMappings(machineQrMappings),
    [machineQrMappings],
  );

  const currentMappings = useMemo(() => {
    const targetKey = normalizeMachineNameKey(machine);
    return mergedMappings.filter(
      (item) => normalizeMachineNameKey(item.machine) === targetKey,
    );
  }, [mergedMappings, machine]);
  const currentMapping = currentMappings[0];

  const stopCamera = async () => {
    const instance = scannerRef.current;
    if (!instance) return;
    scannerRef.current = null;
    try {
      if (instance.isScanning) {
        await instance.stop();
      }
      instance.clear();
    } catch {
      // Ignore cleanup race conditions
    }
  };

  const restartCamera = (preserveError = false) => {
    handledRef.current = false;
    lastRejectedRef.current = { code: '', ts: 0 };
    setVerifying(false);
    setVerifiedReadyCode(null);
    setPendingBind(null);
    if (!preserveError) {
      setError(null);
    }
    setCameraRetryKey((k) => k + 1);
  };

  const handleCandidateCode = async (
    rawCode: string,
    source: 'camera' | 'manual' = 'camera',
  ) => {
    if (handledRef.current || verifying || pendingBind || verifiedReadyCode) return;
    const trimmed = rawCode.trim();
    if (!trimmed) {
      setError(
        isAdmin
          ? 'Lütfen makine üzerindeki QR kodunu okutun veya manuel girin.'
          : 'Lütfen makine üzerindeki QR kodunu kamera ile okutun.',
      );
      return;
    }

    if (source === 'camera') {
      const now = Date.now();
      if (
        lastRejectedRef.current.code === trimmed &&
        now - lastRejectedRef.current.ts < DUPLICATE_REJECT_THROTTLE_MS
      ) {
        return;
      }
    }

    if (pairOnly) {
      handledRef.current = true;
      setVerifying(true);
      setError(null);
      await stopCamera();
      try {
        await onVerified(trimmed);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'QR eşleştirme kaydedilemedi.');
        restartCamera(true);
      }
      return;
    }

    const evaluation = evaluateMachineQrScan(
      trimmed,
      machine,
      costCenter,
      mergedMappings,
    );

    if (evaluation.status === 'matched') {
      handledRef.current = true;
      lastRejectedRef.current = { code: '', ts: 0 };
      setError(null);
      await stopCamera();

      if (confirmButtonLabel) {
        setVerifiedReadyCode(trimmed);
        return;
      }

      setVerifying(true);
      try {
        await onVerified(trimmed);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'İşlem başlatılamadı.');
        restartCamera(true);
      }
      return;
    }

    if (evaluation.status === 'wrong-machine') {
      if (source === 'camera') {
        lastRejectedRef.current = { code: trimmed, ts: Date.now() };
      }
      setError(
        `Yanlış makine QR kodu! Bu etiket "${evaluation.conflictMachine}" makinesine kayıtlı. Beklenen makine: ${machine}`,
      );
      return;
    }

    if (
      evaluation.status === 'unpaired-can-bind' &&
      isAdmin &&
      onPairAndVerify
    ) {
      setError(null);
      setPendingBind({
        rawCode: trimmed,
        qrToken: evaluation.qrToken || extractQrToken(trimmed),
      });
      return;
    }

    if (source === 'camera') {
      lastRejectedRef.current = { code: trimmed, ts: Date.now() };
    }

    if (evaluation.status === 'mismatch' && evaluation.expectedToken) {
      setError(
        `Yanlış makine QR kodu okutuldu ("${extractQrToken(trimmed)}"). "${machine}" makinesinin kayıtlı QR kodu: ${evaluation.expectedToken}`,
      );
      return;
    }

    setError(
      `Yanlış makine QR kodu okutuldu ("${trimmed}"). Beklenen etiket: ${expectedQr}`,
    );
  };

  const handleConfirmReadyStart = async () => {
    if (!verifiedReadyCode || verifying) return;
    setVerifying(true);
    setError(null);
    try {
      await onVerified(verifiedReadyCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'İşlem başlatılamadı.');
      restartCamera(true);
    }
  };

  const handleConfirmBind = async () => {
    if (!pendingBind || !onPairAndVerify || verifying) return;
    handledRef.current = true;
    setVerifying(true);
    setError(null);
    await stopCamera();
    try {
      await onPairAndVerify(pendingBind.rawCode);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'QR eşleştirme yapılamadı.');
      restartCamera(true);
    }
  };

  const handleManualSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    void handleCandidateCode(manualCode, 'manual');
  };

  const handleCandidateCodeRef = useRef(handleCandidateCode);
  handleCandidateCodeRef.current = handleCandidateCode;

  useEffect(() => {
    let cancelled = false;

    const scanConfig = {
      fps: 10,
      qrbox: (viewfinderWidth: number, viewfinderHeight: number) => {
        const minSide = Math.max(80, Math.floor(Math.min(viewfinderWidth, viewfinderHeight)));
        const maxAllowed = Math.max(60, minSide - 12);
        const preferred = Math.floor(minSide * 0.72);
        const edge = Math.min(240, maxAllowed, Math.max(100, preferred));
        return { width: edge, height: edge };
      },
    };

    const onDecodeSuccess = (decodedText: string) => {
      if (cancelled) return;
      const trimmed = decodedText.trim();
      const now = Date.now();
      if (
        lastRejectedRef.current.code === trimmed &&
        now - lastRejectedRef.current.ts < DUPLICATE_REJECT_THROTTLE_MS
      ) {
        return;
      }
      void handleCandidateCodeRef.current(decodedText, 'camera');
    };
    const onDecodeMiss = () => {
      // Ignore per-frame decode misses
    };

    async function initScanner() {
      await stopCamera();
      if (cancelled) return;
      setCameraState('starting');
      const scanner = new Html5Qrcode(readerId);
      scannerRef.current = scanner;

      // Attempt 1: standard rear camera without rigid aspectRatio (prevents Android OverconstrainedError)
      try {
        await scanner.start(
          { facingMode: 'environment' },
          scanConfig,
          onDecodeSuccess,
          onDecodeMiss,
        );
        if (!cancelled) {
          setCameraState('active');
        }
        return;
      } catch {
        // Fall through to explicit camera enumeration for Android multi-lens / WebView devices
      }

      if (cancelled) return;

      // Attempt 2: pick an explicit rear camera ID via getCameras()
      try {
        const cameras = await Html5Qrcode.getCameras();
        if (cancelled) return;
        if (cameras && cameras.length > 0) {
          const rearCam =
            cameras.find((c) => /back|rear|environment|arka/i.test(c.label)) ??
            cameras[cameras.length - 1];
          await scanner.start(rearCam.id, scanConfig, onDecodeSuccess, onDecodeMiss);
          if (!cancelled) {
            setCameraState('active');
          }
          return;
        }
      } catch {
        // Ignore and report unavailable below
      }

      if (!cancelled) {
        setCameraState('unavailable');
      }
    }

    void initScanner();

    return () => {
      cancelled = true;
      void stopCamera();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readerId, cameraRetryKey]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="qr-modal-title"
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/80 px-3 pt-[max(0.75rem,env(safe-area-inset-top))] pb-3 backdrop-blur-sm sm:items-center sm:p-4"
    >
      <div className="max-h-[92dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-white/10 bg-[#14171A] p-3.5 sm:p-5 text-zinc-100 shadow-2xl">

        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-[#22D3EE]">
              <QrCode className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>{modeLabel}</span>
            </div>
            <h2 id="qr-modal-title" className="mt-1 text-base font-bold text-white">
              {machine}
            </h2>
            <p className="mt-0.5 font-mono text-xs text-zinc-400 break-all">
              {currentMapping
                ? `Kayıtlı Fabrika QR: ${currentMappings.map((m) => m.qrToken).join(' / ')}`
                : `Etiket: ${expectedQr}`}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              void stopCamera();
              onClose();
            }}
            aria-label="Kapat"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-xl text-zinc-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Camera viewport (hidden once 1st-scan QR is verified and awaiting button tap) */}
        {!verifiedReadyCode && (
          <div className="mt-3 overflow-hidden rounded-xl border border-white/10 bg-black">
            <div id={readerId} className="min-h-[240px] w-full" />
            {cameraState === 'starting' && (
              <div className="flex items-center justify-center gap-2 py-4 text-xs text-zinc-400">
                <Camera className="h-4 w-4 text-[#22D3EE]" aria-hidden="true" />
                <span>Arka kamera açılıyor...</span>
              </div>
            )}
            {cameraState === 'unavailable' && (
              <div className="space-y-3 px-4 py-4 text-center text-xs text-zinc-400">
                <p>
                  {isAdmin
                    ? 'Kamera izni verilmedi veya cihazda arka kamera açılamadı. Tarayıcı / Android uygulama kamera iznini açıp tekrar deneyin veya aşağıdan makine kodunu manuel girin.'
                    : "Kamera veya QR etiket okunamıyorsa kamerayı yeniden başlatın; etiket hasarlıysa Yönetici'den geçici QR izni isteyin."}
                </p>
                <button
                  type="button"
                  onClick={() => restartCamera(false)}
                  className="inline-flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/15 px-3.5 py-2 text-xs font-bold text-[#22D3EE] hover:bg-[#22D3EE]/25"
                >
                  <Camera className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Kamerayı Yeniden Başlat</span>
                </button>
              </div>
            )}
          </div>
        )}

        {/* 1st-Scan Verified Confirmation -> Bakıma Başla */}
        {verifiedReadyCode && confirmButtonLabel && (
          <div className="mt-4 rounded-xl border border-emerald-400/50 bg-[#09231B] p-4 space-y-3.5 text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-xl border border-emerald-400/40 bg-emerald-500/20 text-emerald-300">
              <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
            </div>
            <div>
              <div className="font-mono text-[11px] font-semibold tracking-[0.06em] text-emerald-300">
                {verifiedHeading || '1. QR DOĞRULANDI'}
              </div>
              <div className="mt-1 text-base font-bold text-white">{machine}</div>
              <p className="mt-1 text-xs text-emerald-100/80">
                {verifiedDescription ||
                  'Makine QR kodu doğrulandı. Müdahaleyi başlatmak için aşağıdaki butona basın; işlemi kapatmak veya seçenekleri görmek için 2. kez QR okutacaksınız.'}
              </p>
            </div>
            <button
              type="button"
              disabled={verifying}
              onClick={() => void handleConfirmReadyStart()}
              className="flex min-h-[54px] w-full items-center justify-center gap-2 rounded-xl bg-emerald-400 px-4 text-base font-bold text-[#070A0D] transition-colors hover:bg-emerald-300 active:scale-[0.99] disabled:opacity-50"
            >
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
              <span>{verifying ? 'İşleniyor...' : confirmButtonLabel}</span>
            </button>
          </div>
        )}

        {/* First-time factory QR pairing confirmation */}
        {pendingBind && (
          <div className="mt-3 rounded-xl border border-[#22D3EE]/50 bg-[#0B1E24] p-3.5 space-y-3">
            <div className="flex items-start gap-2.5">
              <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-[#22D3EE]" aria-hidden="true" />
              <div className="min-w-0 text-xs">
                <div className="font-bold text-white">
                  Yeni Fabrika QR Etiketi Algılandı
                </div>
                <p className="mt-1 leading-relaxed text-zinc-300">
                  <strong className="text-[#22D3EE] font-mono">{pendingBind.qrToken}</strong> kodlu QR etiketi{' '}
                  <strong className="text-white">{machine}</strong> makinesine ilk kez eşleştirilecek. Doğru makinenin başındaysanız onaylayın.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={verifying}
                onClick={() => setPendingBind(null)}
                className="min-h-[44px] rounded-xl border border-white/15 bg-[#14171A] px-3 text-xs font-semibold text-zinc-200 hover:bg-white/10 disabled:opacity-45"
              >
                Vazgeç / Tekrar Okut
              </button>
              <button
                type="button"
                disabled={verifying}
                onClick={() => void handleConfirmBind()}
                className="min-h-[44px] rounded-xl bg-[#22D3EE] px-3 text-xs font-bold text-[#070A0D] hover:bg-[#22D3EE]/90 disabled:opacity-45"
              >
                {verifying ? 'Kaydediliyor...' : confirmButtonLabel ? `Eşleştir & ${confirmButtonLabel}` : 'Eşleştir & Devam Et'}
              </button>
            </div>
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="mt-3 rounded-xl border border-red-500/40 bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-200 break-words space-y-2.5"
          >
            <div>{error}</div>
            <button
              type="button"
              onClick={() => restartCamera(false)}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-red-400/40 bg-red-500/20 px-3 text-[11px] font-bold text-red-100 hover:bg-red-500/30"
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Kamerayı Yeniden Başlat</span>
            </button>
          </div>
        )}

        {/* Manual fallback strictly restricted to Admins */}
        {isAdmin && !verifiedReadyCode && !pendingBind && (
          <div className="mt-3 border-t border-white/10 pt-3">
            {!manualOpen ? (
              <button
                type="button"
                onClick={() => setManualOpen(true)}
                className="flex min-h-[40px] w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-[#0D1013] px-3 text-xs font-semibold text-zinc-300 transition-colors hover:border-[#22D3EE]/40 hover:text-[#22D3EE]"
              >
                <Keyboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>QR Okunmuyor · Makine Kodunu Manuel Gir</span>
              </button>
            ) : (
              <form onSubmit={handleManualSubmit} className="space-y-2 rounded-xl border border-white/10 bg-[#0D1013] p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-[#22D3EE]">
                    <Keyboard className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>MANUEL MAKİNE / QR KODU</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setManualOpen(false)}
                    className="text-[11px] font-semibold text-zinc-400 hover:text-zinc-200"
                  >
                    Gizle
                  </button>
                </div>
                <p className="text-[11px] text-zinc-400">
                  Etiket yırtık veya karanlıksa makine üzerindeki QR / etiket kodunu yazıp doğrulayın.
                </p>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={manualCode}
                    onChange={(e) => setManualCode(e.target.value)}
                    disabled={verifying}
                    placeholder={currentMapping?.qrToken || expectedQr}
                    className="min-h-[42px] min-w-0 flex-1 rounded-lg border border-white/15 bg-[#14171A] px-3 font-mono text-xs text-white placeholder:text-zinc-500 focus:border-[#22D3EE] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={verifying || !manualCode.trim()}
                    className="min-h-[42px] shrink-0 rounded-lg bg-[#22D3EE] px-3.5 text-xs font-bold text-[#070A0D] transition-colors hover:bg-[#22D3EE]/90 disabled:opacity-45"
                  >
                    {verifying ? '...' : 'Doğrula'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}

      </div>
    </div>
  );
}
