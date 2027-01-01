// The sums behind our own indicators: Trend agreement, Held levels, Day stretch, Push, and Breaks and retests.
// They show what price has done. Tested on years of past candles, following any of them blindly did no better than picking at random,
// so nothing here may be described as a signal or an edge. Nothing here ever looks at a later candle.
import type { Candle, Tf } from '../types';
import { TF_SECONDS } from '../timeframes';
import { tzOffsetSeconds } from '../sessions';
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

// ---------------------------------------------------------------- Push
/** `length` candles of push are blended; a candle is measured against the last `days` at the same time of day; `big` times that is a big one. */
export const PUSH = { length: 8, days: 10, big: 1.2, steep: 2.2 };
/** push: -100 (sellers) to 100 (buyers). usual: the normal size of a candle at this time. size: this candle beside that. big: larger than normal, whichever way it went. */
export interface PushRead { time: number; push: number; usual: number; size: number; big: boolean }
/** Which candles say what is normal at each time of day: the chart's own, or 15-minute ones for a faster chart (thousands of 1-minute candles would be needed otherwise). */
export const pushBase = (tf: Tf): Tf => (TF_SECONDS[tf] < 900 ? '15m' : tf);
const middle = (v: number[]) => { const s = [...v].sort((a, b) => a - b), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
/**
 * Only ever looks back: a candle is compared with the same time on EARLIER days (a weekend with weekends, where there are enough of them). A move is
 * counted from the last close, so a gap counts. A candle that stands out from the ones just before it counts for more, so a sudden huge one is never lost behind
 * quiet ones; on a wild day, when every candle is large, they are blended as usual and the bars do not flip with each one.
 * Candles without enough past are left out, never guessed.
 */
export function pushRead(chart: Candle[], base: Candle[], tf: Tf, tz: string, o = PUSH): PushRead[] {
  const sec = TF_SECONDS[tf], day = sec >= 86400, bsec = TF_SECONDS[pushBase(tf)], scale = sec < bsec ? Math.sqrt(sec / bsec) : 1, end = base.length ? base[base.length - 1].time : -Infinity;
  const all = day ? chart : sec === bsec ? [...base, ...chart.filter((c) => c.time > end)] : base, offs = new Map<number, number>(), slots = new Map<number, number[]>(), WEEKEND = 1e6, out: PushRead[] = [];
  // the market's own clock, so daylight saving does not blur one hour into the next
  const slot = (t: number) => { const d = Math.floor(t / 86400); let z = offs.get(d); if (z === undefined) offs.set(d, z = tzOffsetSeconds(tz, d * 86400 + 43200)); return Math.round((((t + z) % 86400) + 86400) % 86400 / bsec) % Math.round(86400 / bsec); };
  const rest = (t: number) => { slot(t); const d = (Math.floor((t + offs.get(Math.floor(t / 86400))!) / 86400) + 4) % 7; return d === 0 || d === 6; };
  let p = 0, blend = 0, around = 1, n = 0; const start = all[0]?.time ?? 0, recent: number[] = [];
  for (let i = 0; i < chart.length; i++) {
    const c = chart[i], at = sec >= bsec ? c.time : Math.floor((c.time - (all[0]?.time ?? 0)) / bsec) * bsec + (all[0]?.time ?? 0);
    for (; p < all.length && all[p].time < at; p++) { const size = all[p].high - all[p].low; recent.push(size); if (!day) { for (const k of rest(all[p].time) ? [slot(all[p].time), slot(all[p].time) + WEEKEND] : [slot(all[p].time)]) { const l = slots.get(k); if (l) l.push(size); else slots.set(k, [size]); } } }
    let usual = NaN;
    if (day) { if (recent.length >= 20) usual = middle(recent.slice(-20)); }
    else { const own = rest(at) ? slots.get(slot(at) + WEEKEND) || [] : [], l = own.length >= 6 ? own : slots.get(slot(at)) || []; if (l === own || l.length >= o.days) usual = middle(l.slice(-o.days)) * scale; else if (at - start >= 30 * 86400 && recent.length >= 60) usual = middle(recent.slice(-60)) * scale; } // an hour it has rarely traded: beside its recent candles instead
    if (!(usual > 0)) continue;
    const was = i ? chart[i - 1].close : c.open, size = (Math.max(c.high, was) - Math.min(c.low, was)) / usual, move = Math.max(-3, Math.min(3, (c.close - was) / usual));
    blend = Math.max(-1.2, Math.min(1.2, blend + (move - blend) * Math.min(0.7, Math.max(1, size / Math.max(1, around)) * 2 / (o.length + 1)))); around += (size - around) * 2 / (o.length + 1); n++;
    if (n > o.length * 3) { const push = 100 * Math.tanh(blend * o.steep); out.push({ time: c.time, push, usual, size, big: size >= o.big }); }
  }
  return out;
}

// ---------------------------------------------------------------- Breaks and retests
/** `strength` candles each side make a high or low; a close past it by `past` of a normal candle is a break; `wait` candles to see what comes next; forgotten after `life` candles. */
export const BREAKS = { strength: 8, wait: 16, past: 0.1, near: 0.2, life: 400 };
export type BreakEnd = 'Came back' | 'Retest held' | 'Kept going';
export interface BreakRead { price: number; high: boolean; /** when the high or low was made, when price closed through it, and when the answer came */ from: number; broke: number; to?: number; end?: BreakEnd }
/** What price did after closing through each recent high and low. Give it FINISHED candles only. An answer, once given, never changes. */
export function breakReads(c: Candle[], o = BREAKS): BreakRead[] {
  const range = atr(c, 14), out: BreakRead[] = [], open: (BreakRead & { i: number; held?: number })[] = []; let live: { price: number; high: boolean; from: number; at: number }[] = []; // every high and low still standing: a smaller, newer one never pushes out a bigger one
  const add = (price: number, high: boolean, at: number) => { live = [...live.filter((l) => l.high !== high || (high ? l.price > price : l.price < price)), { price, high, from: c[at].time, at }]; };
  for (let i = 1; i < c.length; i++) {
    const a = range[i], k = c[i]; if (!Number.isFinite(a)) continue;
    for (const b of [...open]) {
      const s = b.high ? 1 : -1, n = i - b.i, give = (end: BreakEnd, to: number) => { out.push({ price: b.price, high: b.high, from: b.from, broke: b.broke, to, end }); open.splice(open.indexOf(b), 1); };
      if (s * (k.close - b.price) < -o.past * a) { give('Came back', k.time); continue; }
      if (n >= 2 && b.held === undefined && s * ((b.high ? k.low : k.high) - b.price) < o.near * a && s * (k.close - b.price) > o.past * a) b.held = k.time;
      if (n >= o.wait) give(b.held === undefined ? 'Kept going' : 'Retest held', b.held ?? k.time);
    }
    const through = live.filter((l) => (l.high ? 1 : -1) * (k.close - l.price) > o.past * a); live = live.filter((l) => !through.includes(l) && i - l.at < o.life);
    // one candle through several at once is one break, of the furthest
    const far = through.sort((x, y) => (x.high ? y.price - x.price : x.price - y.price))[0]; if (far) open.push({ price: far.price, high: far.high, from: far.from, broke: k.time, i });
    const j = i - o.strength; if (j < o.strength) continue; const near = c.slice(j - o.strength, i + 1);
    if (near.every((x) => x.high <= c[j].high)) add(c[j].high, true, j);
    if (near.every((x) => x.low >= c[j].low)) add(c[j].low, false, j);
  }
  return [...out, ...open.map(({ price, high, from, broke }) => ({ price, high, from, broke }))].sort((x, y) => x.broke - y.broke);
}
