// Accent and background colors. The defaults live in global.css; this only overrides
// CSS variables on <html> when the user has picked something else.

type Hsl = [h: number, s: number, l: number];

export interface Background {
  id: string;
  name: string;
  /** Hue and saturation of the surfaces; lightness comes from the light or dark scale. */
  h: number;
  s: number;
  /** Shifts every surface's lightness, e.g. darker for true black. */
  l?: number;
}

export const LIGHT_BACKGROUNDS: Background[] = [
  { id: 'warm', name: 'Warm', h: 30, s: 33 },
  { id: 'white', name: 'White', h: 0, s: 0, l: 1 },
  { id: 'stone', name: 'Stone', h: 40, s: 9 },
  { id: 'sand', name: 'Sand', h: 38, s: 48, l: -1 },
  { id: 'sage', name: 'Sage', h: 100, s: 14 },
  { id: 'mist', name: 'Mist', h: 210, s: 24 },
  { id: 'blush', name: 'Blush', h: 350, s: 30 },
];

export const DARK_BACKGROUNDS: Background[] = [
  { id: 'espresso', name: 'Espresso', h: 26, s: 25 },
  { id: 'black', name: 'Black', h: 0, s: 0, l: -4 },
  { id: 'graphite', name: 'Graphite', h: 0, s: 0 },
  { id: 'slate', name: 'Slate', h: 215, s: 22 },
  { id: 'navy', name: 'Navy', h: 228, s: 38 },
  { id: 'forest', name: 'Forest', h: 150, s: 20 },
  { id: 'plum', name: 'Plum', h: 290, s: 18 },
];

export const DEFAULT_BG = { light: 'warm', dark: 'espresso' } as const;

/** The default accent ('') is wood: darker in light mode and lighter in dark mode. */
const WOOD = { light: '#9a5b33', dark: '#c98d61' };

export const ACCENTS: { name: string; hex: string }[] = [
  { name: 'Wood', hex: '' },
  { name: 'Copper', hex: '#c2643a' },
  { name: 'Amber', hex: '#d99a3b' },
  { name: 'Olive', hex: '#76843b' },
  { name: 'Green', hex: '#2f8a5b' },
  { name: 'Teal', hex: '#23897f' },
  { name: 'Blue', hex: '#1d83ea' },
  { name: 'Indigo', hex: '#5865f2' },
  { name: 'Violet', hex: '#8b6cf0' },
  { name: 'Rose', hex: '#d9467a' },
  { name: 'Red', hex: '#d9443f' },
  { name: 'Graphite', hex: '#6b6b70' },
];

export function accentName(hex: string) {
  if (hex === 'wood') return 'Wood';
  return ACCENTS.find((a) => a.hex.toLowerCase() === hex.toLowerCase())?.name ?? hex.toUpperCase();
}

export function backgroundFor(dark: boolean, id: string): Background {
  const list = dark ? DARK_BACKGROUNDS : LIGHT_BACKGROUNDS;
  return list.find((b) => b.id === id) ?? list[0];
}

/** The surface and text colors for a background, as CSS variable values. */
export function surfaces(dark: boolean, b: Background) {
  const { h, s, l = 0 } = b;
  const c = (sat: number, light: number) => hex([h, Math.min(100, sat), light + l]);
  const bg = dark
    ? { bg: c(s, 7.3), bg2: c(s, 10.8), bg3: c(s, 14.6), line: c(s * 0.9, 13.6) }
    : { bg: c(s * 1.5, 98.6), bg2: c(s, 93.6), bg3: c(s * 0.85, 88.2), line: c(s * 0.85, 88.8) };
  // Text keeps a hint of the hue but always reads as neutral.
  const t = (light: number) => hex([h, Math.min(40, s * 0.4), light]);
  const text = dark ? { text: t(93), text2: t(60), text3: t(39) } : { text: t(9), text2: t(41), text3: t(63) };
  return { ...bg, ...text, sheet: dark ? bg.bg2 : bg.bg };
}

/** Accent fill, a readable text version of it, a pressed shade and the color for text on it. */
export function accentVars(dark: boolean, picked: string, bg: string) {
  const fill = picked || (dark ? WOOD.dark : WOOD.light);
  const [h, s, l] = hsl(fill);
  // Text in the accent color needs 4.5:1 against the page: lighten it in dark mode, darken it in light mode.
  let tl = l;
  while (contrast(hex([h, s, tl]), bg) < 4.5 && tl > 0 && tl < 100) tl += dark ? 2 : -2;
  const onAccent = contrast('#ffffff', fill) >= contrast('#16110d', fill) ? '#ffffff' : '#16110d';
  return { accent: fill, accentText: hex([h, s, tl]), accentPress: hex([h, s, Math.max(0, l - 7)]), onAccent };
}

/** Applies the user's choices to <html>; returns the page background for the browser chrome. */
export function applyAppearance(dark: boolean, accent: string, accent2: string, bgId: string) {
  const root = document.documentElement.style;
  const v = surfaces(dark, backgroundFor(dark, bgId));
  const a = accentVars(dark, accent, v.bg);
  // The secondary accent: its own color, or the accent's ('wood' is the default wood).
  const a2 = accent2 === '' ? a : accentVars(dark, accent2 === 'wood' ? '' : accent2, v.bg);
  const vars: Record<string, string> = {
    '--bg': v.bg,
    '--bg-2': v.bg2,
    '--bg-3': v.bg3,
    '--line': v.line,
    '--sheet': v.sheet,
    '--text': v.text,
    '--text-2': v.text2,
    '--text-3': v.text3,
    '--accent': a.accent,
    '--accent-text': a.accentText,
    '--accent-press': a.accentPress,
    '--on-accent': a.onAccent,
    '--accent-2': a2.accent,
    '--accent-2-text': a2.accentText,
    '--on-accent-2': a2.onAccent,
  };
  for (const [k, val] of Object.entries(vars)) root.setProperty(k, val);
  return v.bg;
}

/* ---------- color math ---------- */

export function hsl(hexColor: string): Hsl {
  const n = parseInt(hexColor.slice(1), 16);
  const r = ((n >> 16) & 255) / 255,
    g = ((n >> 8) & 255) / 255,
    b = (n & 255) / 255;
  const max = Math.max(r, g, b),
    min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

export function hex([h, s, l]: Hsl) {
  s = Math.max(0, Math.min(100, s)) / 100;
  l = Math.max(0, Math.min(100, l)) / 100;
  const k = (n: number) => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + [f(0), f(8), f(4)].map((x) => Math.round(x * 255).toString(16).padStart(2, '0')).join('');
}

function luminance(hexColor: string) {
  const n = parseInt(hexColor.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((x) => {
    x /= 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}

export function contrast(a: string, b: string) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
