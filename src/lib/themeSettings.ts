export const DEFAULT_BG_COLOR = '#070A0D';

const GLOBAL_BG_KEY = 'bakim_takip_bg_color_v1';

export interface BgColorPreset {
  id: string;
  label: string;
  hex: string;
}

export const BG_COLOR_PRESETS: BgColorPreset[] = [
  { id: 'dark', label: 'Koyu', hex: '#070A0D' },
  { id: 'yellow', label: 'Sarı', hex: '#FFFF00' },
  { id: 'light-gray', label: 'Açık Gri', hex: '#F5F5F5' },
  { id: 'lime-cream', label: 'Açık Yeşil', hex: '#E8F2C1' },
];

export function normalizeHexColor(raw: string): string | null {
  const cleaned = raw.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const r = cleaned[0] + cleaned[0];
    const g = cleaned[1] + cleaned[1];
    const b = cleaned[2] + cleaned[2];
    return `#${r}${g}${b}`.toUpperCase();
  }
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned}`.toUpperCase();
  }
  return null;
}

function hexToRgb(hex: string): [number, number, number] {
  const norm = normalizeHexColor(hex) || DEFAULT_BG_COLOR;
  const n = parseInt(norm.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((v) => v.toString(16).padStart(2, '0'))
      .join('')
      .toUpperCase()
  );
}

function mixHex(a: string, b: string, ratioB: number): string {
  const [r1, g1, b1] = hexToRgb(a);
  const [r2, g2, b2] = hexToRgb(b);
  const t = Math.max(0, Math.min(1, ratioB));
  return rgbToHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function getRelativeLuminance(hex: string): number {
  const [r, g, b] = hexToRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function isLightBackground(hex: string): boolean {
  return getRelativeLuminance(hex) > 0.45;
}

function getStorageKey(operatorId?: string | null): string {
  const id = (operatorId || '').trim();
  return id ? `${GLOBAL_BG_KEY}:${id}` : GLOBAL_BG_KEY;
}

export function loadSavedBgColor(operatorId?: string | null): string {
  try {
    if (operatorId) {
      const opVal = localStorage.getItem(getStorageKey(operatorId));
      const normOp = opVal ? normalizeHexColor(opVal) : null;
      if (normOp) return normOp;
    }
    const globalVal = localStorage.getItem(GLOBAL_BG_KEY);
    const normGlobal = globalVal ? normalizeHexColor(globalVal) : null;
    return normGlobal || DEFAULT_BG_COLOR;
  } catch {
    return DEFAULT_BG_COLOR;
  }
}

export function saveBgColor(hex: string, operatorId?: string | null): string {
  const norm = normalizeHexColor(hex) || DEFAULT_BG_COLOR;
  try {
    localStorage.setItem(GLOBAL_BG_KEY, norm);
    if (operatorId) {
      localStorage.setItem(getStorageKey(operatorId), norm);
    }
  } catch {
    // Ignore storage errors
  }
  applyBgColorTheme(norm);
  return norm;
}

function updateThemeColorMeta(hex: string): void {
  try {
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', hex);
    }
  } catch {
    // Ignore DOM errors
  }
}

export function applyBgColorTheme(rawHex: string): void {
  if (typeof document === 'undefined') return;
  const hex = normalizeHexColor(rawHex) || DEFAULT_BG_COLOR;
  const root = document.documentElement;

  const vars = [
    '--app-bg',
    '--app-header',
    '--app-surface',
    '--app-surface-2',
    '--app-border',
    '--app-text',
    '--app-text-2',
    '--app-muted',
    '--app-hover',
  ];

  if (hex === DEFAULT_BG_COLOR) {
    root.removeAttribute('data-app-theme');
    for (const v of vars) root.style.removeProperty(v);
    root.style.colorScheme = 'dark';
    updateThemeColorMeta(DEFAULT_BG_COLOR);
    return;
  }

  if (isLightBackground(hex)) {
    const header = mixHex(hex, '#000000', 0.08);
    const surface = mixHex(hex, '#FFFFFF', 0.42);
    const surface2 = mixHex(hex, '#FFFFFF', 0.72);
    const hover = mixHex(hex, '#000000', 0.06);

    root.setAttribute('data-app-theme', 'light');
    root.style.colorScheme = 'light';
    root.style.setProperty('--app-bg', hex);
    root.style.setProperty('--app-header', header);
    root.style.setProperty('--app-surface', surface);
    root.style.setProperty('--app-surface-2', surface2);
    root.style.setProperty('--app-border', 'rgba(15, 23, 42, 0.22)');
    root.style.setProperty('--app-text', '#0F172A');
    root.style.setProperty('--app-text-2', '#1E293B');
    root.style.setProperty('--app-muted', '#334155');
    root.style.setProperty('--app-hover', hover);
    updateThemeColorMeta(header);
    return;
  }

  // Custom dark background color
  const header = mixHex(hex, '#000000', 0.18);
  const surface = mixHex(hex, '#FFFFFF', 0.06);
  const surface2 = mixHex(hex, '#FFFFFF', 0.12);
  const hover = mixHex(hex, '#FFFFFF', 0.16);

  root.setAttribute('data-app-theme', 'custom-dark');
  root.style.colorScheme = 'dark';
  root.style.setProperty('--app-bg', hex);
  root.style.setProperty('--app-header', header);
  root.style.setProperty('--app-surface', surface);
  root.style.setProperty('--app-surface-2', surface2);
  root.style.setProperty('--app-border', 'rgba(255, 255, 255, 0.15)');
  root.style.setProperty('--app-text', '#F8FAFC');
  root.style.setProperty('--app-text-2', '#E2E8F0');
  root.style.setProperty('--app-muted', '#94A3B8');
  root.style.setProperty('--app-hover', hover);
  updateThemeColorMeta(header);
}
