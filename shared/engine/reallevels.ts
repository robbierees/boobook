// Support and resistance the way a trader marks it: the few prices where the 4-hour and 1-hour charts clearly turned.
// The 15-minute chart is only used to see a candle close through one. Closed candles only, nothing later than the last given.
import type { Candle } from '../types';
import { atr } from '../indicators/math';
import { findSwings } from './index';
import { levelEvent, type EventFacts } from '../events';

export interface RealLevel { price: number; top: number; bottom: number; /** separate times price turned here */ turns: number; tf: '4h' | '1h'; /** the first of those turns */ since: number }
const APART = 8 * 3600; // two turns closer together than this are the same visit

/** At most `max` levels, the most tested first, none on top of another. */
export function realLevels(h4: Candle[], h1: Candle[], max = 8): RealLevel[] {
  const a = atr(h4, 14), A = a[a.length - 1]; if (h4.length < 30 || !(A > 0)) return [];
  const pts = [...findSwings(h4, '4h', 3).map((s) => ({ t: s.time, p: s.price, big: true })), ...findSwings(h1, '1h', 5).map((s) => ({ t: s.time, p: s.price, big: false }))].sort((x, y) => x.t - y.t);
  const reach = 0.3 * A, found: (RealLevel & { weight: number })[] = [];
  for (const c of pts) {
    const near = pts.filter((x) => Math.abs(x.p - c.p) <= reach), visits: { t: number; big: boolean }[] = [];
    for (const x of near) { const v = visits[visits.length - 1]; if (v && x.t - v.t < APART) v.big ||= x.big; else visits.push({ t: x.t, big: x.big }); }
    const ps = near.map((x) => x.p).sort((x, y) => x - y), big = visits.filter((v) => v.big).length;
    // two clear 4-hour turns, or three turns with a 4-hour one among them; less than that is not a level yet
    if (visits.length + big >= 4) found.push({ price: ps[ps.length >> 1], top: ps[ps.length - 1], bottom: ps[0], turns: visits.length, tf: big >= 2 ? '4h' : '1h', since: visits[0].t, weight: visits.length + big });
  }
  const out: RealLevel[] = [];
  for (const { weight: _w, ...l } of found.sort((x, y) => y.weight - x.weight || (x.top - x.bottom) - (y.top - y.bottom))) {
    if (out.length >= max) break;
    if (out.every((o) => Math.abs(o.price - l.price) > 0.8 * A)) out.push(l);
  }
  return out;
}

/**
 * The big levels, from the daily or the weekly chart: prices where it really turned at least three separate times. Fewer and
 * wider apart than the 4-hour and 1-hour ones, so they still read when years of candles are on the screen.
 */
export function bigLevels(d: Candle[], tf: 'D' | 'W', max = tf === 'W' ? 5 : 6): { price: number; turns: number }[] {
  const a = atr(d, 14), A = a[a.length - 1]; if (d.length < 60 || !(A > 0)) return [];
  const pts = findSwings(d, tf, tf === 'W' ? 2 : 3).sort((x, y) => x.time - y.time), found: { price: number; turns: number; spread: number }[] = [];
  for (const c of pts) {
    const near = pts.filter((x) => Math.abs(x.price - c.price) <= 0.35 * A); let turns = 0, last = -Infinity;
    for (const x of near) { if (x.index - last >= 4) turns++; last = x.index; } // turns within a few candles of each other are one visit
    const ps = near.map((x) => x.price).sort((x, y) => x - y);
    if (turns >= 3) found.push({ price: ps[ps.length >> 1], turns, spread: ps[ps.length - 1] - ps[0] });
  }
  const out: { price: number; turns: number }[] = [];
  for (const l of found.sort((x, y) => y.turns - x.turns || x.spread - y.spread)) { if (out.length >= max) break; if (out.every((o) => Math.abs(o.price - l.price) > 1.5 * A)) out.push({ price: l.price, turns: l.turns }); }
  return out;
}

export interface ChartLevel { price: number; /** the chart it comes from */ tf: 'W' | 'D' | '4h' | '1h' }
/**
 * What one chart shows: its own levels and the bigger ones. Weekly and slower: weekly only. Daily: weekly and daily.
 * 1-hour to 4-hour: those plus every 4-hour and 1-hour level. Under an hour: the two nearest 4-hour/1-hour levels each side
 * of price, and the nearest daily or weekly one each side when it is within a normal day's move.
 * Two levels in the same place are drawn once, as the bigger one at its own price, so a line never shifts between charts.
 */
export function levelsFor(seconds: number, price: number, c: { W: Candle[]; D: Candle[]; h4: Candle[]; h1: Candle[] }, max = 8): ChartLevel[] {
  const last = (x: Candle[]) => { const a = atr(x, 14); return a[a.length - 1] || 0; }, sort = (l: ChartLevel[]) => l.sort((x, y) => y.price - x.price);
  const under = (big: ChartLevel[], small: ChartLevel[], reach: number) => small.filter((s) => big.every((b) => Math.abs(b.price - s.price) > reach));
  const week: ChartLevel[] = bigLevels(c.W, 'W').map((l) => ({ price: l.price, tf: 'W' })); if (seconds > 86400) return sort(week);
  const AD = last(c.D); let big = [...week, ...under(week, bigLevels(c.D, 'D').map((l) => ({ price: l.price, tf: 'D' })), AD)]; if (seconds === 86400) return sort(big);
  let small = under(big, realLevels(c.h4, c.h1, max).map((l) => ({ price: l.price, tf: l.tf })), 0.4 * last(c.h4));
  if (seconds < 3600) {
    const by = (l: ChartLevel[], up: boolean, n: number) => l.filter((x) => (up ? x.price > price : x.price <= price)).sort((x, y) => Math.abs(x.price - price) - Math.abs(y.price - price)).slice(0, n);
    small = [...by(small, true, 2), ...by(small, false, 2)]; const close = big.filter((x) => Math.abs(x.price - price) <= AD); big = [...by(close, true, 1), ...by(close, false, 1)];
  }
  return sort([...big, ...small]);
}

/** The level the last 15-minute candle closed through, if it did: price was closing on the other side, and this is the first close past it. */
export function levelBreak(m15: Candle[], levels: RealLevel[]): { level: RealLevel; direction: 'up' | 'down' } | null {
  const i = m15.length - 1, a = atr(m15, 14)[i], pad = 0.25 * a; if (i < 20 || !(a > 0)) return null;
  const hits: { level: RealLevel; direction: 'up' | 'down' }[] = [];
  for (const l of levels) {
    const side = (k: number) => (m15[k].close > l.top + pad ? 1 : m15[k].close < l.bottom - pad ? -1 : 0), now = side(i);
    if (!now) continue;
    let k = i - 1; while (k >= 0 && side(k) === 0) k--;
    if (k >= 0 && side(k) === -now) hits.push({ level: l, direction: now > 0 ? 'up' : 'down' });
  }
  return hits.sort((x, y) => y.level.turns - x.level.turns)[0] ?? null;
}

/** Closes through a real level in the last `recent` 15-minute candles. Each is judged only with the candles closed by then. */
export function levelEvents(h4: Candle[], h1: Candle[], m15: Candle[], recent = 3): EventFacts[] {
  const out: EventFacts[] = [];
  for (let i = Math.max(21, m15.length - recent + 1); i <= m15.length; i++) {
    const c = m15[i - 1], now = c.time + 900, part = m15.slice(0, i);
    const b = levelBreak(part, realLevels(h4.filter((x) => x.time + 14400 <= now), h1.filter((x) => x.time + 3600 <= now)));
    if (b) out.push(levelEvent(b, c, 0.25 * atr(part, 14)[i - 1]));
  }
  return out;
}
