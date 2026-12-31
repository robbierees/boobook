import type { Theme } from '../../shared/types';

/** Ready-made colour themes. Each can be fine-tuned colour by colour in Settings. Text stays white in all of them. */
export const THEMES: { id: string; name: string; theme: Theme }[] = [
  { id: 'midnight', name: 'Midnight blue', theme: { primary: '#2962ff', highlight: '#4cc9ff', up: '#3ee08f', down: '#ff6b81', tint: '#0c1a3d', accent: '#d4ff3a' } },
  { id: 'emerald', name: 'Emerald', theme: { primary: '#0f9d6b', highlight: '#5cf2b8', up: '#5cf2b8', down: '#ff7a6b', tint: '#062b20', accent: '#f2e94e' } },
  { id: 'amber', name: 'Amber terminal', theme: { primary: '#a86200', highlight: '#ffb53d', up: '#7ee081', down: '#ff6b6b', tint: '#2e1c00', accent: '#ffb53d' } },
  { id: 'violet', name: 'Violet', theme: { primary: '#7c3aed', highlight: '#c4a1ff', up: '#4ee0c1', down: '#ff6b9d', tint: '#1d0f3d', accent: '#ffd84a' } },
  { id: 'crimson', name: 'Crimson', theme: { primary: '#c81e4a', highlight: '#ff8fa8', up: '#58e0a0', down: '#ffb347', tint: '#330914', accent: '#ffe04a' } },
  { id: 'steel', name: 'Steel (plain)', theme: { primary: '#4a5568', highlight: '#e2e8f0', up: '#5fe39a', down: '#ff7b7b', tint: '#111418', accent: '#ffffff' } },
];
export const DEFAULT_THEME = THEMES[0].theme;
const VARS: Record<keyof Theme, string> = { primary: '--blue', highlight: '--cyan', up: '--up', down: '--down', tint: '--tint', accent: '--accent' };
const HEX = /^#[0-9a-f]{6}$/i;

/** Puts the theme's colours on the page. Anything missing or malformed falls back to the default. */
export function applyTheme(t: Partial<Theme> | undefined) {
  const root = document.documentElement.style;
  for (const k of Object.keys(VARS) as (keyof Theme)[]) { const v = t?.[k]; root.setProperty(VARS[k], typeof v === 'string' && HEX.test(v) ? v : DEFAULT_THEME[k]); }
}
