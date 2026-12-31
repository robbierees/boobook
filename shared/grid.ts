// How several charts share the space: how many across, and where the dividers between them sit.
import type { Layout, Split } from './types';

/** Columns and rows. Six and eight charts go whichever way round keeps each one closest to a comfortable wide shape. */
export function gridFor(n: Layout | 1, width: number, height: number): [number, number] {
  if (n <= 2) return [n, 1]; if (n === 4) return [2, 2];
  const off = (c: number) => Math.abs(Math.log(width / c / (height / (n / c)) / 1.5)), wide = n / 2;
  return !width || !height || off(wide) <= off(2) ? [wide, 2] : [2, wide];
}
/** Where the dividers are, as shares from the left (or the top). A saved set only counts while it fits the number there are now. */
export function dividers(count: number, saved: number[] | undefined, one: number | undefined): number[] {
  if (count === 2 && one !== undefined) return [one];
  if (saved?.length === count - 1 && saved.every((x, i) => x > (saved[i - 1] ?? 0) && x < 1)) return saved;
  return Array.from({ length: count - 1 }, (_, i) => (i + 1) / count);
}
/** Moves one divider, keeping some room for the charts on both sides of it. */
export function moveDivider(at: number[], i: number, to: number): number[] {
  const gap = at.length > 1 ? 0.1 : 0.15, lo = (at[i - 1] ?? 0) + gap, hi = (at[i + 1] ?? 1) - gap;
  return at.map((x, k) => (k === i ? Math.max(lo, Math.min(hi, to)) : x));
}
/** The sizes between the dividers, for the page's grid. */
export const tracks = (at: number[]): string => [...at, 1].map((x, i) => `minmax(0, ${(x - (at[i - 1] ?? 0)).toFixed(4)}fr)`).join(' ');
export const keepSplit = (was: Split | undefined, axis: 'x' | 'y', at: number[] | null): Split => {
  const w: Split = { x: 0.5, y: 0.5, ...was };
  if (!at) return axis === 'x' ? { ...w, x: 0.5, cols: undefined } : { ...w, y: 0.5, rows: undefined };
  return at.length === 1 ? { ...w, [axis]: at[0] } : { ...w, [axis === 'x' ? 'cols' : 'rows']: at };
};
