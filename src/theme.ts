import { Platform, useColorScheme } from 'react-native';

// Ledger paper: warm off-white page, ink text, one deep green for money in. Dark follows the phone's setting.
// Money in is green AND carries a "+"; money out is plain ink with a "−", so colour is never the only signal.
export const LIGHT = {
  bg: '#f5f2ea',
  card: '#fffdf7',
  cardHigh: '#ece7dc',
  line: '#ded7c8',
  text: '#1e2125',
  muted: '#585d65', // 6.0:1 on bg
  faint: '#8a8f96',
  accent: '#1f4d3f',
  accentText: '#f7f4ec',
  income: '#1b6448', // 6.3:1 on bg
  link: '#1f4d3f',
  danger: '#a3402f',
  scheme: 'light' as 'light' | 'dark',
};

export const DARK: typeof LIGHT = {
  bg: '#141618',
  card: '#1c1f22',
  cardHigh: '#272b2f',
  line: '#30353a',
  text: '#ece8df',
  muted: '#a4a8ae',
  faint: '#70757c',
  accent: '#2d6855',
  accentText: '#f2efe8',
  income: '#8fcfae',
  link: '#8fcfae',
  danger: '#e39d8f',
  scheme: 'dark',
};

export type Palette = typeof LIGHT;

/** The browser preview can be forced to one look for screenshots (tools set replay.scheme). */
function forced(): 'light' | 'dark' | null {
  if (Platform.OS !== 'web') return null;
  try { const v = localStorage.getItem('replay.scheme'); return v === 'light' || v === 'dark' ? v : null; } catch { return null; }
}

export function useC(): Palette {
  const s = useColorScheme();
  return (forced() ?? s) === 'dark' ? DARK : LIGHT;
}

/** Styles that follow the palette: const useSt = themed(c => StyleSheet.create({...})); then const st = useSt(); */
export function themed<T>(make: (c: Palette) => T): () => T {
  const cache = new Map<Palette, T>();
  return () => {
    const c = useC();
    if (!cache.has(c)) cache.set(c, make(c));
    return cache.get(c)!;
  };
}

export const F = {
  serif: Platform.select({ ios: 'ui-serif', web: 'Georgia, "Times New Roman", serif', default: 'serif' }),
  sans: Platform.select({ ios: 'system-ui', web: '-apple-system, "Segoe UI", Roboto, Arial, sans-serif', default: 'normal' }),
};

/** Fixed-width digits so amounts line up in columns. */
export const NUM = { fontVariant: ['tabular-nums' as const] };

export const S = { xs: 4, s: 8, m: 16, l: 24, xl: 32 };
