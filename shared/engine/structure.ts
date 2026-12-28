// Smart-money structure, in plain arithmetic on closed candles. Nothing here looks at a later candle:
// a swing only counts from the candle that confirmed it, and a break only counts on a candle's close.
import type { Candle } from '../types';
import type { Swing } from './index';

export interface StructureBreak {
  kind: 'BOS' | 'CHoCH';        // break of structure (with the trend) or change of character (against it)
  direction: 'up' | 'down';
  swing: Swing;                 // the swing high or low that was broken
  index: number; time: number;  // the candle that closed beyond it
}

/** Break of structure and change of character: a close beyond the latest confirmed swing high or low. */
export function findStructure(c: Candle[], swings: Swing[]): StructureBreak[] {
  const out: StructureBreak[] = [];
  const byConf = [...swings].sort((a, b) => a.confirmedIndex - b.confirmedIndex);
  let si = 0, hi: Swing | null = null, lo: Swing | null = null, trend: 'up' | 'down' | null = null;
  for (let i = 0; i < c.length; i++) {
    // a level broken on this candle is checked before swings confirmed by this same candle are taken up
    if (hi && c[i].close > hi.price) { out.push({ kind: trend === 'down' ? 'CHoCH' : 'BOS', direction: 'up', swing: hi, index: i, time: c[i].time }); trend = 'up'; hi = null; }
    if (lo && c[i].close < lo.price) { out.push({ kind: trend === 'up' ? 'CHoCH' : 'BOS', direction: 'down', swing: lo, index: i, time: c[i].time }); trend = 'down'; lo = null; }
    for (; si < byConf.length && byConf[si].confirmedIndex <= i; si++) {
      const s = byConf[si];
      if (s.kind === 'high') { if (c[i].close <= s.price) hi = s; } else if (c[i].close >= s.price) lo = s;
    }
  }
  return out;
}

export interface LiquidityPool {
  kind: 'high' | 'low';         // equal highs (buy-side liquidity above) or equal lows (sell-side below)
  price: number;                // the outer edge of the pool
  members: Swing[];
  from: number;                 // time of the first swing in it
  knownIndex: number;           // the candle from which the pool could be known
  takenIndex?: number; takenTime?: number;
  swept?: boolean;              // taken by a wick that closed back inside (a sweep), not a clean break
}

/** Equal highs and equal lows (swings within `tolAtr` × ATR of each other), and how each pool was taken. */
export function findLiquidity(c: Candle[], swings: Swing[], atrs: number[], tolAtr = 0.15, maxApart = 120): LiquidityPool[] {
  const pools: LiquidityPool[] = [];
  for (const kind of ['high', 'low'] as const) {
    const list = swings.filter((s) => s.kind === kind).sort((a, b) => a.index - b.index);
    const used = new Set<string>();
    for (let a = 0; a < list.length; a++) {
      if (used.has(list[a].id)) continue;
      const members = [list[a]];
      let edge = list[a].price;
      for (let b = a + 1; b < list.length && list[b].index - list[a].index <= maxApart; b++) {
        const s = list[b], tol = tolAtr * (atrs[s.index] || atrs[s.confirmedIndex] || 0);
        if (!tol || used.has(s.id) || Math.abs(s.price - edge) > tol) continue;
        // nothing between the two swings may have traded beyond the pool
        let clean = true;
        for (let k = members[members.length - 1].index + 1; k < s.index && clean; k++) clean = kind === 'high' ? c[k].high <= Math.max(edge, s.price) : c[k].low >= Math.min(edge, s.price);
        if (!clean) break;
        members.push(s); edge = kind === 'high' ? Math.max(edge, s.price) : Math.min(edge, s.price);
      }
      if (members.length < 2) continue;
      for (const m of members) used.add(m.id);
      const pool: LiquidityPool = { kind, price: edge, members, from: members[0].time, knownIndex: members[members.length - 1].confirmedIndex };
      for (let i = members[members.length - 1].index + 1; i < c.length; i++) {
        if (kind === 'high' ? c[i].high > edge : c[i].low < edge) {
          pool.takenIndex = i; pool.takenTime = c[i].time;
          pool.swept = kind === 'high' ? c[i].close < edge : c[i].close > edge;
          break;
        }
      }
      // a pool taken before it could even be known was never a level anyone could have used
      if (pool.takenIndex !== undefined && pool.takenIndex <= pool.knownIndex) continue;
      pools.push(pool);
    }
  }
  return pools.sort((a, b) => a.knownIndex - b.knownIndex);
}

export interface DealingRange { high: Swing; low: Swing; up: boolean; mid: number; oteTop: number; oteBottom: number }

/** The current dealing range: the latest confirmed swing high and swing low. Premium is its top half, discount its bottom half. */
export function dealingRange(swings: Swing[]): DealingRange | null {
  let high: Swing | null = null, low: Swing | null = null;
  for (const s of swings) { if (s.kind === 'high') { if (!high || s.index > high.index) high = s; } else if (!low || s.index > low.index) low = s; }
  if (!high || !low || high.price <= low.price) return null;
  const up = low.index < high.index, size = high.price - low.price;
  // optimal trade entry: the 62% to 79% pull-back of the leg
  const a = up ? high.price - 0.62 * size : low.price + 0.62 * size, b = up ? high.price - 0.79 * size : low.price + 0.79 * size;
  return { high, low, up, mid: (high.price + low.price) / 2, oteTop: Math.max(a, b), oteBottom: Math.min(a, b) };
}
