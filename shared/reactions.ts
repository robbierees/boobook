// How price REACTED at support and resistance, the way a trader reads it: a touch is not a signal, the close is.
// A level is a zone. Four things can happen there, each known only once its candle has closed:
//   rejection    price trades into the zone and closes back out the side it came from, with a long wick towards the level
//   false break  price closes beyond the zone, then closes back out the side it came from within three candles
//   break        price closes beyond the zone
//   retest       after a break price moves clear, with at least one whole candle outside the zone, comes back into it, and closes on the new side
// These follow the rules published with TradingView's support and resistance tools. The code is our own. No candle after the one
// that confirms it is ever looked at to decide what happened, and the count starts from that candle's close, where a trader could act.
import type { Candle } from './types';
import type { Trend } from './historysays';

export type Kind = 'rejection' | 'falsebreak' | 'break' | 'retest';
export const KINDS: Kind[] = ['rejection', 'falsebreak', 'break', 'retest'];
/** Fixed before any result was seen. `zone`: half its height, `clear`: how far price must leave before a retest, `step`: how far settles it, all in average days. `wick`: its share of the candle. `back`: candles a break stays open to a retest. `worn`: candles over which earlier tests are counted. */
export const REACT = {
  intraday: { zone: 0.1, clear: 0.1, step: 0.5, limit: 120, apart: 12, wick: 0.5, fake: 3, back: 120, worn: 240 },
  daily: { zone: 0.2, clear: 0.25, step: 1, limit: 10, apart: 3, wick: 0.5, fake: 3, back: 20, worn: 60 },
} as const;
type Rules = (typeof REACT)[keyof typeof REACT];
/** `dir`: the way the reaction points. `role`: what the level is acting as from here. `tests`: separate earlier visits, lately. */
export interface Reaction { kind: Kind; dir: 1 | -1; role: 'support' | 'resistance'; level: number }

/** The size of an ordinary candle lately: a rejection smaller than that is not one anybody would see. */
function ordinary(c: Candle[], i: number): number { const r = c.slice(Math.max(0, i - 24), i).map((x) => x.high - x.low).sort((a, b) => a - b); return r[r.length >> 1] ?? 0; }
/** What the candle at `i` did at this level, if anything. Only candles up to and including `i` are read. */
export function reactionAt(c: Candle[], i: number, level: number, unit: number, R: Rules): Reaction | null {
  const w = R.zone * unit, k = c[i], p = c[i - 1]; if (!(w > 0) || i < 2) return null;
  if (k.low > level + w && k.high < level - w) return null;
  for (const dir of [1, -1] as const) { // 1: price above the level pointing up, -1: the mirror
    const past = (x: number) => dir * (x - level), near = dir > 0 ? k.low : k.high, touched = past(near) <= w;
    if (past(k.close) <= w) continue; // must have closed out of the zone on this side
    const role = dir > 0 ? 'support' : 'resistance';
    // from the other side: a break, unless price was here a moment ago, in which case the last break was false
    if (past(p.close) <= w) {
      let b = i - 1, deepest = Infinity; while (b >= 0 && i - b <= R.fake && past(c[b].close) <= w) { deepest = Math.min(deepest, past(c[b].close)); b--; }
      if (b >= 0 && past(c[b].close) > w) { if (deepest < -w) return { kind: 'falsebreak', dir, role, level }; }
      else if (b >= 0) { let q = i - 1; while (q >= 0 && i - q <= R.back && Math.abs(past(c[q].close)) <= w) q--; if (q >= 0 && past(c[q].close) < -w) return { kind: 'break', dir, role, level }; }
    }
    if (!touched) continue;
    // came back to a level broken from the other side not long ago
    let q = i - 1, top = -Infinity, came = false, clear = false; const from = Math.max(1, i - R.back);
    for (; q >= from; q--) { if (past(c[q].close) <= w) break; top = Math.max(top, past(dir > 0 ? c[q].high : c[q].low)); if (past(dir > 0 ? c[q].low : c[q].high) > w) clear = true; else if (past(dir > 0 ? c[q].low : c[q].high) <= w) { const before = c[q - 1]; if (past(before.close) > w && past(dir > 0 ? before.low : before.high) > w) came = true; } }
    if (q >= from && clear && !came && top >= w + R.clear * unit) { let z = q; while (z >= 0 && q - z <= R.back && Math.abs(past(c[z].close)) <= w) z--; if (z >= 0 && past(c[z].close) < -w) return { kind: 'retest', dir, role, level }; }
    const range = k.high - k.low, wick = dir > 0 ? Math.min(k.open, k.close) - k.low : k.high - Math.max(k.open, k.close);
    if (past(p.close) > 0 && dir * (k.close - k.open) > 0 && range > 0 && wick >= R.wick * range && range >= ordinary(c, i)) return { kind: 'rejection', dir, role, level };
  }
  return null;
}
/** Separate times price came into the zone in the stretch before candle `i` (candles next to each other are one visit). */
export function testsBefore(c: Candle[], i: number, level: number, unit: number, R: Rules): number {
  const w = R.zone * unit; let n = 0, last = -Infinity; for (let k = Math.max(0, i - R.worn); k < i - R.apart; k++) if (c[k].low <= level + w && c[k].high >= level - w) { if (k - last > R.apart) n++; last = k; }
  return n;
}
export interface Case { at: number; time: number; kind: Kind; dir: 1 | -1; big: boolean; /** with the daily trend, against it, or no trend */ trend: 'with' | 'against' | 'none'; tests: number; level: number; from: number; unit: number; end: 'worked' | 'failed' | 'neither'; /** a trade with its stop just behind the zone (or the wick) and a target twice as far */ plan: 'target' | 'stop' | 'neither'; /** that stop, in average days */ stop: number }
/** Every past reaction at a set of lines, and whether price then went `step` the way it pointed before going `step` the other way. */
export function reactionsTo(c: Candle[], p: { sets: { from: number; lines: { price: number; tf: string }[] }[]; units: number[]; trends: Trend[] }, R: Rules): Case[] {
  const out: Case[] = [], busy = new Map<string, number>();
  for (let s = 0; s < p.sets.length; s++) for (let i = Math.max(2, p.sets[s].from), till = p.sets[s + 1]?.from ?? c.length; i < till; i++) {
    const U = p.units[i]; if (!(U > 0)) continue;
    for (const l of p.sets[s].lines) {
      if (c[i].low > l.price + R.zone * U && c[i - 1].close > l.price + R.zone * U) continue; if (c[i].high < l.price - R.zone * U && c[i - 1].close < l.price - R.zone * U) continue;
      const r = reactionAt(c, i, l.price, U, R); if (!r) continue;
      const k = `${r.kind}${r.dir}`; if (i <= (busy.get(k) ?? -1)) continue;
      const from = c[i].close, up = from + R.step * U, down = from - R.step * U; let end: Case['end'] | null = null, at = i;
      for (let q = i + 1; q < Math.min(c.length, i + 1 + R.limit) && !end; q++) { const good = r.dir > 0 ? c[q].high >= up : c[q].low <= down, bad = r.dir > 0 ? c[q].low <= down : c[q].high >= up; if (bad) end = 'failed'; else if (good) end = 'worked'; at = q; }
      if (!end) { if (i + R.limit >= c.length) continue; end = 'neither'; }
      let tip = r.dir > 0 ? Math.min(c[i].low, l.price - R.zone * U) : Math.max(c[i].high, l.price + R.zone * U); if (r.kind === 'falsebreak') for (let q = i - R.fake; q < i; q++) tip = r.dir > 0 ? Math.min(tip, c[q].low) : Math.max(tip, c[q].high);
      const risk = Math.abs(from - tip) + 0.02 * U; let plan: Case['plan'] = 'neither';
      for (let q = i + 1; q < Math.min(c.length, i + 1 + R.limit); q++) { if (r.dir > 0 ? c[q].low <= from - risk : c[q].high >= from + risk) { plan = 'stop'; break; } if (r.dir > 0 ? c[q].high >= from + 2 * risk : c[q].low <= from - 2 * risk) { plan = 'target'; break; } }
      const t = p.trends[i]; out.push({ at: i, time: c[i].time, kind: r.kind, dir: r.dir, big: l.tf === 'W' || l.tf === 'D', trend: t === 'flat' ? 'none' : (t === 'up') === (r.dir > 0) ? 'with' : 'against', tests: testsBefore(c, i, l.price, U, R), level: l.price, from, unit: U, end, plan, stop: risk / U });
      busy.set(k, Math.max(at, i + R.apart)); break;
    }
  }
  return out;
}
