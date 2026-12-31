// Finds ICT's own sequence on finished candles: an old high or low is taken, price turns and breaks the last short-term swing, and a gap is left in that move.
// Rules from his 2022 Mentorship, episodes 2, 3 and 6, and his forex videos (see shared/knowledge.ts: fair-value-gap, ict-forex). It only finds candidates: which one is worth taking is a judgement.
import type { Candle } from '../types';
import { atr } from '../indicators/math';
import { tzOffsetSeconds } from '../sessions';
import { findSwings } from './index';
import { trendOf } from './scan';
import { findFvgs } from './smc';

/** 'other': gold, oil, crypto, shares and indices outside the US. The same steps, but we hold no hours of his for them. */
export type IctKind = 'index' | 'forex' | 'other';
export interface IctSetup {
  direction: 'long' | 'short'; status: 'waiting for a gap' | 'waiting for price to come back' | 'in the gap now' | 'already came back' | 'missed' | 'failed' | 'no gap, no trade';
  taken: { name: string; level: number; at: number }; extreme: { price: number; at: number };
  broke: { level: number; at: number; closedBeyond: boolean }; gap?: { top: number; bottom: number; at: number; /** made the other way in the run, then broken through: he trades it from the other side */ flipped: boolean }; otherGap?: { top: number; bottom: number; flipped: boolean };
  entry?: number; stop?: number; target?: { name: string; price: number }; rewardToRisk?: number; cameBackAt?: number;
  /** null: no hours of his are documented for this market */ inHours: boolean | null; dailyTrend: 'with' | 'against' | 'unclear'; cautions: string[];
}
export interface IctRead { kind: IctKind; hours: string; inHoursNow: boolean | null; setups: IctSetup[]; note?: string; /** when the last finished candle ended */ readTo?: number }

export const ICT_HOURS: Record<IctKind, { text: string; at: [number, number][] }> = {
  index: { text: '8:30 to 11am New York', at: [[8.5, 11]] },
  forex: { text: 'midnight to 5am and 7 to 9am New York', at: [[0, 5], [7, 9]] },
  other: { text: 'no hours of his are documented for this market', at: [] },
};
const ny = (t: number) => { const x = t + tzOffsetSeconds('America/New_York', t); return { h: (x % 86400) / 3600, day: Math.floor(x / 86400), trading: Math.floor((x + 7 * 3600) / 86400) }; };
export const inIctHours = (t: number, kind: IctKind): boolean | null => { if (kind === 'other') return null; const h = ny(t).h; return ICT_HOURS[kind].at.some(([a, b]) => h >= a && h < b); };

/** Highs and lows whose stops can be taken, each with the moment it was known. */
function pools(c15: Candle[]): { name: string; kind: 'high' | 'low'; price: number; known: number }[] {
  const out: { name: string; kind: 'high' | 'low'; price: number; known: number }[] = [], t = c15.map((c) => ny(c.time));
  for (const s of findSwings(c15, '15m', 2)) out.push({ name: `15-minute ${s.kind}`, kind: s.kind, price: s.price, known: c15[s.confirmedIndex].time + 900 });
  const group = (name: string, a: number, b: number) => { const days = new Map<number, Candle[]>(); c15.forEach((c, i) => { if (t[i].h >= a && t[i].h < b) { const l = days.get(t[i].day); if (l) l.push(c); else days.set(t[i].day, [c]); } }); for (const l of days.values()) { if (l.length < (b - a) * 3) continue; const known = l[l.length - 1].time + 900; out.push({ name: `${name} high`, kind: 'high', price: Math.max(...l.map((c) => c.high)), known }, { name: `${name} low`, kind: 'low', price: Math.min(...l.map((c) => c.low)), known }); } };
  group('Asian session', 19, 24); group('London session', 2, 5);
  const days = new Map<number, Candle[]>(); c15.forEach((c, i) => { const l = days.get(t[i].trading); if (l) l.push(c); else days.set(t[i].trading, [c]); });
  const list = [...days.values()], usual = list.slice(0, -1).map((l) => l.length).sort((a, b) => a - b)[Math.floor((list.length - 1) / 2)] ?? 0; // a share trades 24 of these a day, a currency 96
  for (const l of list.slice(0, -1)) if (l.length >= Math.min(60, Math.max(12, usual * 0.7))) { const known = l[l.length - 1].time + 900; out.push({ name: 'previous day high', kind: 'high', price: Math.max(...l.map((c) => c.high)), known }, { name: 'previous day low', kind: 'low', price: Math.min(...l.map((c) => c.low)), known }); }
  return out;
}

/**
 * `c` is the entry chart (1-minute, or 5-minute), `c15` the 15-minute chart, `daily` finished daily candles. Finished candles only.
 * `back`: how many seconds back a sweep may have happened to be listed.
 */
export function findIct(c: Candle[], c15: Candle[], daily: Candle[], kind: IctKind, opts: { back?: number; pip?: number; secs?: number } = {}): IctRead {
  const out: IctSetup[] = [], base = { kind, hours: ICT_HOURS[kind].text };
  if (c.length < 60 || c15.length < 60) return { ...base, inHoursNow: false, setups: [], note: 'Not enough candles.' };
  const secs = opts.secs ?? 60, end = c[c.length - 1].time + secs, from = end - (opts.back ?? 6 * 3600), A = atr(c, 14), A15 = atr(c15, 14), sw = findSwings(c, secs === 60 ? '1m' : '5m', 2), gaps = findFvgs(c, A, [], 0.3, 0, true), P = pools(c15), trend = daily.length >= 55 ? trendOf(daily) : 'flat', last = c[c.length - 1].close;
  const cautions: string[] = [], shutBetween = (a: number, b: number) => { for (let i = a + 1; i <= b; i++) if (c[i].time - c[i - 1].time > 1800) return true; return false; }; // the jump over a night or weekend is not his energetic move
  if (daily.length >= 7) { const r = daily.slice(-6).map((d) => d.high - d.low); if (r[5] > 2 * (r.slice(0, 5).reduce((a, b) => a + b, 0) / 5)) cautions.push('yesterday was over twice the normal day: he sits out the day after'); }
  const run = daily.slice(-4), three = (up: boolean) => run.length === 4 && [1, 2, 3].every((i) => (up ? run[i].close > run[i - 1].close : run[i].close < run[i - 1].close));
  for (const up of [true, false]) {
    const side = P.filter((p) => p.kind === (up ? 'low' : 'high')), past = (x: Candle, v: number) => (up ? x.low < v : x.high > v), ext = (x: Candle) => (up ? x.low : x.high), better = (a: number, b: number) => (up ? a < b : a > b);
    // the first candle to go past each level after it was known; several levels taken in one run count once, by the best-known one
    const hits: { k: number; name: string; level: number }[] = [];
    for (const p of side) {
      if (c15.some((x) => x.time >= p.known && x.time + 900 <= c[0].time && past(x, p.price))) continue; // gone before the entry chart starts
      const k = c.findIndex((x) => x.time >= p.known && past(x, p.price)); if (k >= 20 && c[k].time >= from) hits.push({ k, name: p.name, level: p.price });
    }
    hits.sort((a, b) => a.k - b.k || Number(/^15/.test(a.name)) - Number(/^15/.test(b.name)));
    const seen = new Set<number>();
    for (const h of hits) {
      // follow the run to its far point; a break of the last short-term swing made before that point ends the search
      let e = h.k, broke = -1, s = -1; const limit = Math.min(c.length - 1, h.k + (3 * 3600) / secs);
      const swing = (at: number) => { for (let n = sw.length - 1; n >= 0; n--) if (sw[n].index < at && sw[n].confirmedIndex <= at + 2 && sw[n].kind === (up ? 'high' : 'low')) return n; return -1; };
      s = swing(e);
      for (let i = h.k; i <= limit; i++) { if (better(ext(c[i]), ext(c[e]))) { e = i; s = swing(e); } else if (i > e && s >= 0 && (up ? c[i].high > sw[s].price : c[i].low < sw[s].price)) { broke = i; break; } }
      if (broke < 0 || s < 0 || seen.has(e) || shutBetween(h.k, broke)) continue; seen.add(e);
      const a15 = A15[A15.length - 1], lvl = sw[s].price; if (Math.abs((up ? c[broke].high : c[broke].low) - ext(c[e])) < 0.75 * a15) continue; // he wants an energetic move, not a drift
      const made = (g: (typeof gaps)[number]) => (g.inverted ? g.direction === 'down' : g.direction === 'up'), far = Math.max(ext(c[e]), lvl), near = Math.min(ext(c[e]), lvl);
      // the gap left by the breaking move itself (the last one, nearest the broken swing), or one left on the way out that price has since closed through (an inversion gap)
      const own = gaps.filter((g) => made(g) === up && g.startIndex >= e - 1 && g.confirmedIndex > e && g.confirmedIndex <= broke + 5 && !shutBetween(g.confirmedIndex - 2, g.confirmedIndex)).pop();
      const flip = gaps.filter((g) => made(g) !== up && g.confirmedIndex >= h.k - 3600 / secs && g.confirmedIndex <= e && g.top <= far && g.bottom >= near && g.inverted && g.invertedIndex !== undefined && g.invertedIndex > e && g.invertedIndex <= broke + 5).sort((a, b) => b.top - b.bottom - (a.top - a.bottom))[0];
      const z = own ?? flip, took = hits.filter((q) => q.k >= h.k && q.k <= e).reduce((a, b) => (better(b.level, a.level) ? b : a), h);
      const f: IctSetup = { direction: up ? 'long' : 'short', status: 'waiting for a gap', taken: { name: took.name, level: took.level, at: c[took.k].time }, extreme: { price: ext(c[e]), at: c[e].time }, broke: { level: lvl, at: c[broke].time, closedBeyond: c.slice(broke, broke + 3).some((x) => (up ? x.close > lvl : x.close < lvl)) }, inHours: inIctHours(c[broke].time, kind), dailyTrend: trend !== 'up' && trend !== 'down' ? 'unclear' : (trend === 'up') === up ? 'with' : 'against', cautions: [...cautions] };
      if (kind !== 'other' && three(up)) f.cautions.push(`three daily closes ${up ? 'up' : 'down'} in a row: he avoids trading further that way in London`);
      if (kind === 'forex' && opts.pip) { const day = ny(c[h.k].time).day, asia = c15.filter((x) => { const q = ny(x.time); return q.h >= 19 && q.day === day - 1; }); if (asia.length) { const w = (Math.max(...asia.map((x) => x.high)) - Math.min(...asia.map((x) => x.low))) / opts.pip; if (w > 40) f.cautions.push(`the Asian range was ${Math.round(w)} pips wide: he wants 40 or less`); } }
      if (!f.broke.closedBeyond) f.cautions.push('only a wick went through the swing: he prefers a close');
      if (!z) { if (c.length - 1 > broke + 5) f.status = 'no gap, no trade'; out.push(f); continue; }
      const i = z.confirmedIndex, entry = up ? z.top : z.bottom, one = c.slice(i - 2, i), /* indices: beyond candle one of the gap; forex: beyond the high or low just made */ stop = z === flip || kind === 'forex' ? ext(c[e]) : up ? Math.min(...one.map((x) => x.low)) : Math.max(...one.map((x) => x.high)), known = Math.max(i, broke, z === flip ? z.invertedIndex! : 0), risk = Math.abs(entry - stop);
      f.gap = { top: z.top, bottom: z.bottom, at: c[i].time, flipped: z === flip }; if (own && flip) f.otherGap = { top: flip.top, bottom: flip.bottom, flipped: true }; f.entry = entry; f.stop = stop;
      // the target: the nearest untouched high or low on the other side that pays at least twice the risk
      const goals = P.filter((p) => p.kind === (up ? 'high' : 'low') && p.known <= c[known].time && (up ? p.price - entry : entry - p.price) >= 2 * risk && !c.slice(0, known + 1).some((x) => x.time >= p.known && (up ? x.high > p.price : x.low < p.price))).sort((a, b) => Math.abs(a.price - entry) - Math.abs(b.price - entry));
      if (goals[0]) { f.target = { name: goals[0].name, price: goals[0].price }; f.rewardToRisk = Number((Math.abs(goals[0].price - entry) / risk).toFixed(1)); } else f.cautions.push('no clear old high or low ahead worth twice the risk');
      const back = c.findIndex((x, n) => n > known && (up ? x.low <= entry : x.high >= entry)), reached = (n: number) => !!f.target && (up ? c[n].high >= f.target.price : c[n].low <= f.target.price);
      f.status = 'waiting for price to come back';
      if (back < 0) { if (c.some((_, n) => n > known && reached(n)) || c.length - 1 - known > (2 * 3600) / secs) f.status = 'missed'; }
      else { f.cameBackAt = c[back].time; f.status = c.slice(back).some((x) => (up ? x.low <= stop : x.high >= stop)) ? 'failed' : c.length - 1 - back <= 900 / secs && (up ? last <= entry + 0.5 * risk : last >= entry - 0.5 * risk) ? 'in the gap now' : 'already came back'; }
      out.push(f);
    }
  }
  return { ...base, readTo: end, inHoursNow: inIctHours(end, kind), setups: out.sort((a, b) => b.broke.at - a.broke.at) };
}
