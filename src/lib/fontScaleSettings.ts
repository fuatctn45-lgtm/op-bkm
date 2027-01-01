export const DEFAULT_FONT_SCALE = 100;

export const FONT_SCALE_PRESETS = [
  { value: 100, label: 'Normal' },
  { value: 112, label: 'Biraz Büyük' },
  { value: 125, label: 'Büyük' },
  { value: 138, label: 'Çok Büyük' },
  { value: 150, label: 'En Büyük' },
] as const;

export type FontScalePercent = number;

const GLOBAL_FONT_SCALE_KEY = 'bakim_takip_font_scale_v1';
const MIN_SCALE = 90;
const MAX_SCALE = 160;

export function clampFontScale(raw: number): number {
  if (!Number.isFinite(raw)) return DEFAULT_FONT_SCALE;
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(raw)));
}

function getStorageKey(operatorId?: string | null): string {
  const id = (operatorId || '').trim();
  return id ? `${GLOBAL_FONT_SCALE_KEY}:${id}` : GLOBAL_FONT_SCALE_KEY;
}

export function loadSavedFontScale(operatorId?: string | null): number {
  try {
    if (operatorId) {
      const opRaw = localStorage.getItem(getStorageKey(operatorId));
      if (opRaw) {
        const parsed = Number(opRaw);
        if (Number.isFinite(parsed) && parsed >= MIN_SCALE && parsed <= MAX_SCALE) {
          return Math.round(parsed);
        }
      }
      return DEFAULT_FONT_SCALE;
    }
    const globalRaw = localStorage.getItem(GLOBAL_FONT_SCALE_KEY);
    if (globalRaw) {
      const parsed = Number(globalRaw);
      if (Number.isFinite(parsed) && parsed >= MIN_SCALE && parsed <= MAX_SCALE) {
        return Math.round(parsed);
      }
    }
    return DEFAULT_FONT_SCALE;
  } catch {
    return DEFAULT_FONT_SCALE;
  }
}

export function saveFontScale(percent: number, operatorId?: string | null): number {
  const clamped = clampFontScale(percent);
  try {
    if (operatorId) {
      localStorage.setItem(getStorageKey(operatorId), String(clamped));
    } else {
      localStorage.setItem(GLOBAL_FONT_SCALE_KEY, String(clamped));
    }
  } catch {
    // Ignore storage errors
  }
  applyFontScale(clamped);
  return clamped;
}

export function applyFontScale(percent: number): void {
  if (typeof document === 'undefined') return;
  const clamped = clampFontScale(percent);
  const root = document.documentElement;
  if (clamped === DEFAULT_FONT_SCALE) {
    root.removeAttribute('data-font-scaled');
    root.style.removeProperty('--text-scale');
    return;
  }
  root.setAttribute('data-font-scaled', 'true');
  root.style.setProperty('--text-scale', String(clamped / 100));
}
