// The magnet: the end of a line you draw jumps to the price you were aiming at. Plain sums on screen distances, so it
// feels the same at any zoom. It never touches buy and sell plans or the stops and targets of real trades.
import { DRAW_TOOLS } from './drawtools';
import type { Candle } from './types';

export interface MagnetPoint { time: number; price: number }
/** Where a time and a price sit on the screen; null when they are off it. */
export interface MagnetView { x: (time: number) => number | null; y: (price: number) => number | null }

/** Tools whose points snap. A plan has its own rules, and a note goes exactly where you put it. */
export const SNAPS: string[] = DRAW_TOOLS.filter((t) => !t.free && t.id !== 'long' && t.id !== 'short').map((t) => t.id);

/** What there is to snap to on each kind of chart: a line shows closing prices only, and Heikin Ashi bodies are averages, so only their tips are real prices. */
export type SnapTo = 'all' | 'tips' | 'close';
export const snapTo = (style: string): SnapTo => (['line', 'markers', 'step', 'area', 'baseline', 'columns'].includes(style) ? 'close' : style === 'heikin' ? 'tips' : 'all');
const SWING = 2, WICK = 3, BODY = 6, LEVEL = 7; // how much closer the lesser ones must be to win, in pixels

/**
 * The point to use for a tap at (x, y): a candle's high, low, open or close, or a support or resistance line, within `reach` pixels.
 * The nearest wins, but a turning point (a high above, or a low below, the two candles each side) beats the ordinary candle next to
 * it, and any candle tip beats a line running past, because that is where lines are drawn. Nothing near: `at` as it is.
 */
export function magnet(at: MagnetPoint, x: number, y: number, candles: Candle[], levels: number[], v: MagnetView, reach: number, to: SnapTo = 'all'): MagnetPoint {
  let best = at, score = Infinity;
  const offer = (dist: number, extra: number, point: MagnetPoint) => { if (dist <= reach && dist + extra < score) { score = dist + extra; best = point; } };
  if (candles.length) {
    let lo = 0, hi = candles.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (candles[m].time < at.time) lo = m + 1; else hi = m; }
    const turn = (i: number, k: 'high' | 'low') => { for (let j = 1; j <= SWING; j++) for (const o of [candles[i - j], candles[i + j]]) if (!o || (k === 'high' ? o.high > candles[i].high : o.low < candles[i].low)) return false; return true; };
    for (const dir of [-1, 1]) for (let i = dir < 0 ? lo : lo + 1; i >= 0 && i < candles.length; i += dir) {
      const c = candles[i], cx = v.x(c.time); if (cx === null) break;
      if (Math.abs(cx - x) > reach) { if (Math.abs(i - lo) > 1) break; continue; }
      const put = (price: number, extra: number) => { const cy = v.y(price); if (cy !== null) offer(Math.hypot(cx - x, cy - y), extra, { time: c.time, price }); };
      if (to === 'close') { put(c.close, 0); continue; }
      put(c.high, turn(i, 'high') ? 0 : WICK); put(c.low, turn(i, 'low') ? 0 : WICK);
      if (to === 'all') { put(c.open, BODY); put(c.close, BODY); }
    }
  }
  for (const price of levels) { const ly = v.y(price); if (ly !== null) offer(Math.abs(ly - y), LEVEL, { time: at.time, price }); }
  return best;
}
