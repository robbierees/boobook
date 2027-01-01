// The sums behind three of our own indicators: Trend agreement, Held levels and Day stretch. Closed candles only.
// They show what price has done. Tested on years of past candles, following any of them blindly did no better than picking at random,
// so nothing here may be described as a signal or an edge. Nothing here ever looks at a later candle.
import type { Candle, Tf } from '../types';
import { TF_SECONDS } from '../timeframes';
import { atr, ema } from '../indicators/math';
import { findSwings } from './index';
import { usual } from './reallevels';

// ---------------------------------------------------------------- Trend
export const TREND = { length: 50, room: 0.5 };
/** Which two slower charts have to agree with this one. */
export function trendLadder(tf: Tf): Tf[] {
  const s = TF_SECONDS[tf];
  return s <= 900 ? ['1h', '4h'] : s < 14400 ? ['4h', 'D'] : s < 86400 ? ['D', 'W'] : s === 86400 ? ['W'] : [];
}
/** Each candle's side of its average: 1 above, -1 below. It only changes on a close clearly past the line (`room` candle sizes), so it does not flicker. 0 until there is enough to go on. */
export function trendSide(c: Candle[], length = TREND.length, room = TREND.room): { line: number[]; side: number[] } {
  const line = ema(c.map((x) => x.close), length), a = atr(c, 14), side = new Array<number>(c.length).fill(0); let now = 0;
  for (let i = 0; i < c.length; i++) {
    const gap = c[i].close - line[i]; if (Number.isFinite(gap) && a[i] > 0) { if (gap > room * a[i]) now = 1; else if (gap < -room * a[i]) now = -1; }
    side[i] = now;
  }
  return { line, side };
}
/** 1 when this chart and every slower one agree on up, -1 when all agree on down, otherwise 0. A slower candle counts only once it has closed. */
export function trendAgree(own: { end: number; side: number }[], slower: { end: number; side: number }[][]): number[] {
  const at = slower.map(() => -1);
  return own.map((o) => {
    let all = o.side;
    slower.forEach((s, k) => { while (at[k] + 1 < s.length && s[at[k] + 1].end <= o.end) at[k]++; const v = at[k] >= 0 ? s[at[k]].side : 0; if (v !== all) all = 0; });
    return all;
  });
}

// ---------------------------------------------------------------- Levels
export const LEVELS = { look: 400, swing: 3, width: 0.35, apart: 1.5, minHeld: 3, minScore: 60, past: 0.25 };
export interface ScoredZone { top: number; bottom: number; mid: number; /** visits where price came in and closed back out the same side */ held: number; /** visits where it closed out the far side */ broke: number; /** 0 to 100: the share of visits that held, pulled towards 50 while there are few */ score: number; since: number }
/** Zones where price turned more than once, each scored on how candles CLOSED around it, not on touches. Strongest first. */
export function scoredZones(all: Candle[], tf: Tf, o = LEVELS): ScoredZone[] {
  const c = all.slice(-o.look), A = usual(c); if (c.length < 60 || !(A > 0)) return [];
  const pts = findSwings(c, tf, o.swing).sort((x, y) => x.price - y.price), out: ScoredZone[] = [];
  for (let s = 0, e = 0; s < pts.length; s++) {
    if (e < s) e = s; while (e + 1 < pts.length && pts[e + 1].price - pts[s].price <= 2 * o.width * A) e++;
    if (e === s) continue;
    const pad = Math.max(0, (o.width * A - (pts[e].price - pts[s].price)) / 2), bottom = pts[s].price - pad, top = pts[e].price + pad;
    let first = Infinity; for (let k = s; k <= e; k++) first = Math.min(first, pts[k].index);
    let held = 0, broke = 0, from = 0, inside = false;
    for (let i = first; i < c.length; i++) {
      const x = c[i], side = x.close > top + o.past * A ? 1 : x.close < bottom - o.past * A ? -1 : 0;
      if (x.high >= bottom && x.low <= top) inside = true;
      if (side) { if (from && from !== side) broke++; else if (inside) held++; from = side; inside = false; }
    }
    out.push({ top, bottom, mid: (top + bottom) / 2, held, broke, score: Math.round((100 * (held + 1)) / (held + broke + 2)), since: c[first].time });
  }
  const best: ScoredZone[] = [];
  for (const z of out.sort((x, y) => y.score - x.score || y.held - x.held)) if (best.every((b) => Math.abs(b.mid - z.mid) > o.apart * A)) best.push(z);
  return best;
}
export const isStrong = (z: ScoredZone, o = LEVELS) => z.held >= o.minHeld && z.score >= o.minScore;

// ---------------------------------------------------------------- Stretch
export const STRETCH = { days: 60, far: 90 };
/** How far `move` has gone beside what was normal by this time of day: the share of the past days that had moved less, with the sign of the move. -100 to 100. */
export function stretchRank(move: number, past: number[]): number {
  if (!past.length) return NaN; const m = Math.abs(move); let less = 0, same = 0;
  for (const p of past) { const q = Math.abs(p); if (q < m) less++; else if (q === m) same++; }
  return Math.sign(move) * (100 * (less + same / 2)) / past.length;
}
