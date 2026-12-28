import { useEffect, useRef, useState } from 'react';
import type { MaintenanceOperator } from '../../types/app';

interface SplashOverlayProps {
  operator: MaintenanceOperator;
  onDone: () => void;
}

const SPLASH_HOLD_MS = 1650;
const SPLASH_FADE_MS = 320;

export function SplashOverlay({ operator, onDone }: SplashOverlayProps) {
  const [fading, setFading] = useState(false);
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  useEffect(() => {
    const fadeTimer = window.setTimeout(() => setFading(true), SPLASH_HOLD_MS);
    const doneTimer = window.setTimeout(() => onDoneRef.current(), SPLASH_HOLD_MS + SPLASH_FADE_MS);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(doneTimer);
    };
  }, []);

  const displayName = (operator.name || 'Bakım Operatörü').trim().toLocaleUpperCase('tr-TR');
  const disciplineLabel = (operator.discipline || 'Teknisyen').trim().toLocaleUpperCase('tr-TR');

  return (
    <div
      role="status"
      aria-live="polite"
      onClick={() => {
        setFading(true);
        window.setTimeout(onDone, 180);
      }}
      className="fixed inset-0 z-[100] flex flex-col items-center justify-center px-6 pt-safe pb-safe transition-opacity duration-300 select-none"
      style={{
        opacity: fading ? 0 : 1,
        pointerEvents: fading ? 'none' : 'auto',
        background: 'radial-gradient(circle at 50% 42%, #0C262B 0%, #070A0D 72%)',
      }}
    >
      <style>{`
        @keyframes btRadarRing {
          0% { transform: scale(0.45); opacity: 0.9; }
          100% { transform: scale(1.85); opacity: 0; }
        }
        @keyframes btSpinRev {
          from { transform: rotate(360deg); }
          to { transform: rotate(0deg); }
        }
        @keyframes btFadeUp {
          0% { opacity: 0; transform: translateY(10px); }
          100% { opacity: 1; transform: translateY(0); }
        }
        @keyframes btProgressFill {
          0% { width: 0%; }
          100% { width: 100%; }
        }
        .bt-ring-1 { animation: btRadarRing 1.6s ease-out infinite; }
        .bt-ring-2 { animation: btRadarRing 1.6s ease-out 0.55s infinite; }
        .bt-spin-rev { animation: btSpinRev 8s linear infinite; transform-origin: 36px 36px; }
        .bt-fade-up { opacity: 0; animation: btFadeUp 0.45s ease-out forwards; }
        .bt-progress { animation: btProgressFill 1.65s cubic-bezier(0.22, 1, 0.36, 1) forwards; }
      `}</style>

      {/* Subtle blueprint grid */}
      <div
        className="pointer-events-none absolute inset-0 opacity-[0.12]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #22D3EE 1px, transparent 1px), linear-gradient(to bottom, #22D3EE 1px, transparent 1px)',
          backgroundSize: '28px 28px',
        }}
        aria-hidden="true"
      />

      <div className="relative flex flex-col items-center">
        <div className="relative flex h-28 w-28 items-center justify-center">
          <div
            className="bt-ring-1 absolute h-20 w-20 rounded-full border-2"
            style={{ borderColor: 'rgba(34,211,238,0.65)' }}
            aria-hidden="true"
          />
          <div
            className="bt-ring-2 absolute h-20 w-20 rounded-full border"
            style={{ borderColor: 'rgba(70,214,120,0.6)' }}
            aria-hidden="true"
          />
          <svg
            width="72"
            height="72"
            viewBox="0 0 72 72"
            className="relative z-10"
            aria-hidden="true"
          >
            <polygon
              points="36,4 64,20 64,52 36,68 8,52 8,20"
              fill="#081A1E"
              stroke="#22D3EE"
              strokeWidth="2.5"
            />
            <polygon
              points="36,12 56,24 56,48 36,60 16,48 16,24"
              fill="none"
              stroke="rgba(70,214,120,0.38)"
              strokeWidth="1.5"
              className="bt-spin-rev"
            />
            <path
              d="M41 26a7 7 0 0 0-9.4 9.4l-9.2 9.2a2.8 2.8 0 0 0 4 4l9.2-9.2A7 7 0 0 0 45 30l-4 4-3-3 4-4z"
              fill="none"
              stroke="#D7E8A5"
              strokeWidth="2.4"
              strokeLinejoin="round"
            />
          </svg>
        </div>

        <div className="bt-fade-up mt-5 text-center" style={{ animationDelay: '0.18s' }}>
          <div className="font-mono text-2xl font-black tracking-tight" style={{ color: '#D7E8A5' }}>
            BAKIM <span style={{ color: '#46D678' }}>TAKİP</span>
          </div>
          <div
            className="mt-2 font-mono text-xs font-semibold tracking-[0.14em]"
            style={{ color: '#BFEAE3' }}
          >
            MERHABA · {displayName}
          </div>
          <div
            className="bt-fade-up mt-2 inline-flex items-center gap-1.5 rounded-full border px-3 py-0.5 font-mono text-xs font-bold"
            style={{
              animationDelay: '0.55s',
              borderColor: 'rgba(70,214,120,0.4)',
              background: 'rgba(70,214,120,0.12)',
              color: '#46D678',
            }}
          >
            ● {disciplineLabel} · HAZIR
          </div>
        </div>

        <div
          className="mt-5 w-48 overflow-hidden rounded-full"
          style={{ height: '3px', background: 'rgba(126,165,162,0.2)' }}
        >
          <div className="bt-progress h-full rounded-full" style={{ background: '#46D678' }} />
        </div>
      </div>
    </div>
  );
}
