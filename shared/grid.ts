// How several charts share the space: how many across, and where the dividers between them sit.
import type { Layout, Split, Tf } from './types';
import { TF_SECONDS } from './timeframes';

/** Columns and rows. Six and eight charts go whichever way round keeps each one closest to a comfortable wide shape. */
export function gridFor(n: Layout | 1, width: number, height: number): [number, number] {
  if (n <= 2) return [1, n]; // two charts sit one above the other: the higher timeframe on top, the lower one under it
  if (n === 4) return [2, 2];
  const off = (c: number) => Math.abs(Math.log(width / c / (height / (n / c)) / 1.5)), wide = n / 2;
  return !width || !height || off(wide) <= off(2) ? [wide, 2] : [2, wide];
}
/**
 * Which charts go on top and underneath when two are shown: the one being worked on, and the closest slower one of the same market
 * (at least three times slower, or the two would look alike). The slower one goes on top. Gives the new order of all the charts.
 */
export function stackTwo(panels: { symbol: string; tf: Tf }[], active: number): number[] {
  const all = panels.map((_, i) => i), sec = (i: number) => TF_SECONDS[panels[i].tf], same = all.filter((i) => i !== active && panels[i].symbol === panels[active].symbol), from = same.length ? same : all.filter((i) => i !== active);
  const slower = from.filter((i) => sec(i) >= 3 * sec(active)).sort((a, b) => sec(a) - sec(b))[0], faster = from.filter((i) => 3 * sec(i) <= sec(active)).sort((a, b) => sec(b) - sec(a))[0], other = slower ?? faster ?? from[0];
  if (other === undefined) return all;
  const two = sec(other) > sec(active) || (sec(other) === sec(active) && other < active) ? [other, active] : [active, other]; return [...two, ...all.filter((i) => !two.includes(i))];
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
