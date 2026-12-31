// The magnet: the end of a line you draw jumps to the price you were aiming at. Plain sums on screen distances, so it
// feels the same at any zoom. It never touches buy and sell plans or the stops and targets of real trades.
import { DRAW_TOOLS } from './drawtools';
import type { Candle } from './types';

export interface MagnetPoint { time: number; price: number }
/** Where a time and a price sit on the screen; null when they are off it. */
export interface MagnetView { x: (time: number) => number | null; y: (price: number) => number | null }

/** Tools whose points snap. A plan has its own rules, and a note goes exactly where you put it. */
export const SNAPS: string[] = DRAW_TOOLS.filter((t) => !t.free && t.id !== 'long' && t.id !== 'short').map((t) => t.id);

/**
 * The point to use for a tap at (x, y): the nearest candle high, low, open or close, or a support or resistance line,
 * within `reach` pixels. Highs and lows win a near tie, because that is where lines are drawn. Nothing near: `at` as it is.
 */
export function magnet(at: MagnetPoint, x: number, y: number, candles: Candle[], levels: number[], v: MagnetView, reach: number): MagnetPoint {
  let best = at, gap = reach;
  if (candles.length) {
    let lo = 0, hi = candles.length - 1;
    while (lo < hi) { const m = (lo + hi) >> 1; if (candles[m].time < at.time) lo = m + 1; else hi = m; }
    for (const dir of [-1, 1]) for (let i = dir < 0 ? lo : lo + 1; i >= 0 && i < candles.length; i += dir) {
      const c = candles[i], cx = v.x(c.time); if (cx === null) break;
      if (Math.abs(cx - x) > reach) { if (Math.abs(i - lo) > 1) break; continue; }
      for (const [price, extra] of [[c.high, 0], [c.low, 0], [c.open, 4], [c.close, 4]]) {
        const cy = v.y(price); if (cy === null) continue;
        const g = Math.hypot(cx - x, cy - y) + extra;
        if (g < gap) { gap = g; best = { time: c.time, price }; }
      }
    }
  }
  for (const price of levels) { const ly = v.y(price); if (ly !== null && Math.abs(ly - y) + 2 < gap) { gap = Math.abs(ly - y) + 2; best = { time: at.time, price }; } }
  return best;
}
