import { Delete, KeyRound, Lock } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { resolveOperatorByPin } from '../../lib/maintenanceService';
import type { MaintenanceOperator, ReferenceLists } from '../../types/app';
import { PWAInstallButton } from '../PWAInstallButton';

interface LoginPinScreenProps {
  operators: MaintenanceOperator[];
  onPinSuccess: (operator: MaintenanceOperator, liveVeri?: ReferenceLists | null) => void;
}

export function LoginPinScreen({ operators, onPinSuccess }: LoginPinScreenProps) {
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handleDigit = (digit: string) => {
    setError(null);
    if (pin.length >= 10) return;
    setPin((prev) => prev + digit);
  };

  const handleBackspace = () => {
    setError(null);
    setPin((prev) => prev.slice(0, -1));
  };

  const handleClear = () => {
    setError(null);
    setPin('');
  };

  const handleVerifyPin = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const cleaned = pin.trim();
    if (cleaned.length < 3) {
      setError('Lütfen size verilen operatör şifresini girin.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { operator, liveVeri } = await resolveOperatorByPin(cleaned, operators);
      if (!operator) {
        setError('Şifre tanınmadı. Şifreniz veri sayfasında güncellenmiş olabilir.');
        setPin('');
        return;
      }
      onPinSuccess(operator, liveVeri);
    } catch {
      setError('Şifre doğrulama sırasında bir sorun oluştu. Tekrar deneyin.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-[100dvh] w-full flex-col justify-center bg-[#070A0D] px-2.5 py-3 pt-safe pb-safe sm:items-center sm:px-4 sm:py-8">
      <div className="w-full sm:max-w-md rounded-2xl border border-white/10 bg-[#14171A] p-4 sm:p-8">
        <div className="flex items-center justify-between gap-3 border-b border-white/10 pb-4 sm:pb-5">
          <div>
            <div className="flex items-center gap-2 font-mono text-[11px] tracking-[0.14em] text-zinc-400">
              <span className="inline-block h-2 w-2 rounded-[2px] bg-[#22D3EE]" aria-hidden="true" />
              <span>BAKIM SİSTEMİ</span>
            </div>
            <h1 className="mt-1 text-xl sm:text-2xl font-bold tracking-tight text-white">
              Bakım <span className="text-[#22D3EE]">Takip</span>
            </h1>
            <p className="mt-0.5 text-xs text-zinc-400">
              Mekanik · Elektrik · İSG
            </p>
          </div>
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#0D1013] text-[#22D3EE]">
            <KeyRound className="h-5 w-5" aria-hidden="true" />
          </div>
        </div>

        <form onSubmit={handleVerifyPin} className="mt-4 sm:mt-6">
          <div className="text-center">
            <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-zinc-200">
              <Lock className="h-3.5 w-3.5 text-[#22D3EE]" aria-hidden="true" />
              <span>Operatör Şifrenizi Girin</span>
            </div>
            <p className="mt-0.5 text-[11px] sm:text-xs text-zinc-400">
              Şifrenizle adınız, yetkiniz ve aktif işiniz otomatik tanınır.
            </p>
          </div>

          <div className="mt-3 sm:mt-4">
            <input
              type="password"
              inputMode="numeric"
              autoComplete="one-time-code"
              aria-label="Operatör Şifresi"
              value={pin}
              onChange={(e) => {
                setError(null);
                setPin(e.target.value.replace(/\D/g, '').slice(0, 8));
              }}
              placeholder="••••"
              className="min-h-[52px] sm:min-h-[56px] w-full rounded-xl border border-white/10 bg-[#0D1013] px-4 text-center font-mono text-2xl font-bold tracking-[0.45em] text-white placeholder:text-zinc-600 focus:border-[#22D3EE] focus:outline-none focus:ring-2 focus:ring-[#22D3EE]/20"
            />
          </div>

          {error && (
            <p role="alert" className="mt-2 text-center text-xs font-medium text-red-400">
              {error}
            </p>
          )}

          <div className="mt-3.5 sm:mt-4 grid grid-cols-3 gap-2 sm:gap-2.5">
            {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((digit) => (
              <button
                key={digit}
                type="button"
                onClick={() => handleDigit(digit)}
                className="flex min-h-[54px] sm:min-h-[58px] items-center justify-center rounded-xl border border-white/10 bg-[#1B1F24] font-mono text-xl font-semibold tabular-nums text-white transition-transform hover:border-white/20 hover:bg-[#23282F] active:scale-[0.96] active:bg-[#2A3038]"
              >
                {digit}
              </button>
            ))}
            <button
              type="button"
              onClick={handleClear}
              className="flex min-h-[54px] sm:min-h-[58px] items-center justify-center rounded-xl border border-white/10 bg-[#0D1013] text-xs font-semibold text-zinc-400 transition-transform hover:bg-[#1B1F24] hover:text-white active:scale-[0.96]"
            >
              Temizle
            </button>
            <button
              type="button"
              onClick={() => handleDigit('0')}
              className="flex min-h-[54px] sm:min-h-[58px] items-center justify-center rounded-xl border border-white/10 bg-[#1B1F24] font-mono text-xl font-semibold tabular-nums text-white transition-transform hover:border-white/20 hover:bg-[#23282F] active:scale-[0.96] active:bg-[#2A3038]"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Son rakamı sil"
              className="flex min-h-[54px] sm:min-h-[58px] items-center justify-center rounded-xl border border-white/10 bg-[#0D1013] text-zinc-400 transition-transform hover:bg-[#1B1F24] hover:text-white active:scale-[0.96]"
            >
              <Delete className="h-5 w-5" aria-hidden="true" />
            </button>
          </div>

          <button
            type="submit"
            disabled={submitting || pin.length < 3}
            className="mt-3.5 sm:mt-4 flex min-h-[52px] w-full items-center justify-center rounded-xl bg-[#22D3EE] px-4 text-sm font-bold text-[#070A0D] transition-transform hover:bg-[#22D3EE]/90 disabled:opacity-40 active:scale-[0.98]"
          >
            {submitting ? 'Kontrol ediliyor...' : 'Giriş Yap'}
          </button>
        </form>
      </div>
      <div className="w-full max-w-sm sm:max-w-md">
        <PWAInstallButton variant="banner" />
      </div>
    </div>
  );
}
