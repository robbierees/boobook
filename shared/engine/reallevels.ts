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
