import { Platform, useColorScheme } from 'react-native';

// Writing paper: warm off-white page, near-black ink, one ink-blue for actions. Deleted words fade in a dried-ink
// red-brown, always drawn struck through as well, so colour is never the only signal. Dark follows the phone.
export const LIGHT = {
  bg: '#f4f1ec',
  card: '#fbf9f5',
  cardHigh: '#ebe6de',
  line: '#dcd5ca',
  text: '#1f1d1a',
  muted: '#5c5750', // 6.4:1 on bg; every text colour is checked on every background by rules-1125.test.ts (43da)
  faint: '#6b665e',
  accent: '#2f3b52',
  accentText: '#f6f3ee',
  ghost: '#9a4a3c', // deleted words while they fade
  mark: '#8f5a16', // pause and rewrite marks on the finished text
  link: '#2f3b52',
  danger: '#a3402f',
  scheme: 'light' as 'light' | 'dark',
};

export const DARK: typeof LIGHT = {
  bg: '#16161a',
  card: '#1e1e23',
  cardHigh: '#28282e',
  line: '#34343b',
  text: '#ebe7e0',
  muted: '#a6a19a',
  faint: '#94908a',
  accent: '#9fb1d3',
  accentText: '#16161a',
  ghost: '#e0998a',
  mark: '#e2b26a',
  link: '#9fb1d3',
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

/** Fixed-width digits so the replay clock does not jitter. */
export const NUM = { fontVariant: ['tabular-nums' as const] };

export const S = { xs: 4, s: 8, m: 16, l: 24, xl: 32 };
