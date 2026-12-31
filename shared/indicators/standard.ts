// The sums behind a batch of well-known indicators, written here from their published definitions.
// Every value at candle i uses candles up to i only.
import type { Candle } from '../types';
import { atr, ema, highest, lowest, rsi, sma } from './math';
import { aroon, awesome, emaFrom, smaFrom, stochRsi, ultimate, vwma } from './extra';
import { linreg, spread } from './trend';
import { adx } from './plugins/adx';
import { hull } from './plugins/hull';
import { stochastic } from './plugins/stochastic';

export const closes = (c: Candle[]) => c.map((x) => x.close);
export const roc = (v: number[], p: number) => v.map((x, i) => (i >= p && v[i - p] ? (100 * (x - v[i - p])) / v[i - p] : NaN));
const zip = (a: number[], b: number[], f: (x: number, y: number) => number) => a.map((x, i) => f(x, b[i]));

export const aroonOsc = (c: Candle[], p: number) => { const a = aroon(c, p); return zip(a.up, a.down, (x, y) => x - y); };
export const dayRange = (c: Candle[], p: number) => sma(c.map((x) => x.high - x.low), p);
/** Bollinger band trend: how far apart the lower bands of a short and a long set sit, less the same for the upper bands, in per cent of the short middle. */
export function bbTrend(v: number[], short: number, long: number, mult: number): number[] {
  const m1 = sma(v, short), m2 = sma(v, long), s1 = spread(v, short), s2 = spread(v, long);
  return v.map((_, i) => (100 * (Math.abs(m1[i] - mult * s1[i] - (m2[i] - mult * s2[i])) - Math.abs(m1[i] + mult * s1[i] - (m2[i] + mult * s2[i])))) / m1[i]);
}
/** Chop zone: the slope of the 34 EMA as an angle, scaled by the range of the last 30 candles. Positive = rising. */
export function chopZone(c: Candle[], p = 30, len = 34): number[] {
  const e = ema(closes(c), len), hh = highest(c.map((x) => x.high), p), ll = lowest(c.map((x) => x.low), p);
  return c.map((x, i) => {
    const mid = (x.high + x.low + x.close) / 3, range = hh[i] - ll[i];
    if (!i || !Number.isFinite(e[i - 1]) || !(range > 0) || !mid) return NaN;
    return Math.round((180 / Math.PI) * Math.atan((((e[i] - e[i - 1]) / mid) * 25 * ll[i]) / range));
  });
}
/** Historical volatility: the spread of the last N one-candle moves (logarithms), in per cent, scaled up to a year of `perYear` candles. */
export function histVol(v: number[], p: number, perYear: number): number[] {
  const r = v.map((x, i) => (i && x > 0 && v[i - 1] > 0 ? Math.log(x / v[i - 1]) : NaN)), s = spread(r.slice(1), p);
  return v.map((_, i) => (i ? 100 * s[i - 1] * Math.sqrt(perYear) : NaN));
}
export function median(c: Candle[], p: number): number[] {
  const m = c.map((x) => (x.high + x.low) / 2);
  return m.map((_, i) => (i < p - 1 ? NaN : m.slice(i - p + 1, i + 1).sort((a, b) => a - b)[Math.ceil(p / 2) - 1]));
}
export const netVolume = (c: Candle[]) => c.map((x, i) => (i ? Math.sign(x.close - c[i - 1].close) * x.volume : NaN));
/** Special K (Martin Pring): twelve rates of change, short to very long, added up with weights. Needs 725 candles. */
export function specialK(v: number[]): number[] {
  const P: [number, number, number][] = [[10, 10, 1], [15, 10, 2], [20, 10, 3], [30, 15, 4], [40, 50, 1], [65, 65, 2], [75, 75, 3], [100, 100, 4], [195, 130, 1], [265, 130, 2], [390, 130, 3], [530, 195, 4]];
  const parts = P.map(([r, s, w]) => ({ w, v: smaFrom(roc(v, r), s) }));
  return v.map((_, i) => parts.reduce((a, x) => a + x.w * x.v[i], 0));
}
/** How close the order of the last N closes is to a steady rise, -100 to 100. */
export function rci(v: number[], p: number): number[] {
  return v.map((_, i) => {
    if (i < p - 1) return NaN;
    let d = 0; for (let a = i - p + 1; a <= i; a++) { let less = 0, same = 0; for (let b = i - p + 1; b <= i; b++) { if (v[b] < v[a]) less++; else if (v[b] === v[a]) same++; } d += (a - (i - p + 1) + 1 - (less + (same + 1) / 2)) ** 2; }
    return 100 * (1 - (6 * d) / (p * (p * p - 1)));
  });
}
/** Twice-smoothed one-candle change over the same of its size, -1 to 1, with its signal. */
export function smiErgodic(v: number[], short: number, long: number, sig: number): { line: number[]; signal: number[]; gap: number[] } {
  const d = v.map((x, i) => (i ? x - v[i - 1] : NaN)), two = (q: number[]) => emaFrom(emaFrom(q, long), short), a = two(d), b = two(d.map(Math.abs));
  const line = zip(a, b, (x, y) => (y ? x / y : Number.isNaN(x) ? NaN : 0)), signal = emaFrom(line, sig);
  return { line, signal, gap: zip(line, signal, (x, y) => x - y) };
}
/** How closely the last N closes follow a straight line in time, -1 to 1 (a correlation). */
export function trendStrength(v: number[], p: number): number[] {
  const mt = (p - 1) / 2, vt = (p * p - 1) / 12;
  return v.map((_, i) => {
    if (i < p - 1) return NaN;
    let m = 0; for (let k = 0; k < p; k++) m += v[i - p + 1 + k] / p;
    let xy = 0, yy = 0; for (let k = 0; k < p; k++) { const y = v[i - p + 1 + k] - m; xy += ((k - mt) * y) / p; yy += (y * y) / p; }
    return yy > 0 ? Math.max(-1, Math.min(1, xy / Math.sqrt(vt * yy))) : 0;
  });
}
/** CCI of any series (Woodies CCI takes the close, not the typical price). */
export function cciOf(v: number[], p: number): number[] {
  const m = sma(v, p);
  return v.map((x, i) => { if (!Number.isFinite(m[i])) return NaN; let d = 0; for (let k = i - p + 1; k <= i; k++) d += Math.abs(v[k] - m[i]) / p; return d ? (x - m[i]) / (0.015 * d) : 0; });
}
/** Williams fractals: a high with `n` lower highs on each side (or a low with `n` higher lows). A run of up to five equal ones counts once, on its last candle. */
export function fractals(c: Candle[], n = 2): { index: number; high: boolean }[] {
  const out: { index: number; high: boolean }[] = [];
  for (let i = n; i < c.length - n; i++) for (const high of [true, false]) {
    const v = (k: number) => (high ? c[k].high : -c[k].low), top = v(i);
    let ok = true; for (let k = i + 1; k <= i + n; k++) if (v(k) >= top) ok = false;
    if (!ok) continue;
    let l = i - 1, same = 0; while (same < 4 && l >= 0 && v(l) === top) { l--; same++; }
    if (l - n + 1 < 0) continue;
    for (let k = l; k > l - n; k--) if (v(k) >= top) ok = false;
    if (ok) out.push({ index: i, high });
  }
  return out;
}
/** Highs (or lows) that are the most extreme of `n` candles each side. Known only `n` candles later. */
export function pivotPoints(c: Candle[], n: number): { index: number; high: boolean; price: number }[] {
  const out: { index: number; high: boolean; price: number }[] = [];
  for (let i = n; i < c.length - n; i++) for (const high of [true, false]) {
    const v = (k: number) => (high ? c[k].high : -c[k].low), top = v(i); let ok = true;
    for (let k = i - n; k < i && ok; k++) if (v(k) > top) ok = false;
    for (let k = i + 1; k <= i + n && ok; k++) if (v(k) >= top) ok = false;
    if (ok) out.push({ index: i, high, price: high ? c[i].high : c[i].low });
  }
  return out;
}
/** Zigzag: joins pivots that turn by at least `turn(i)` (a share of price). The newest point can still move further out. */
export function zigzag(c: Candle[], side: number, turn: (i: number) => number): { index: number; high: boolean; price: number }[] {
  const out: { index: number; high: boolean; price: number }[] = [];
  for (const p of pivotPoints(c, side)) {
    const last = out.at(-1);
    if (!last) out.push(p);
    else if (last.high === p.high) { if (p.high ? p.price > last.price : p.price < last.price) out[out.length - 1] = p; }
    else if ((p.high ? p.price > last.price : p.price < last.price) && Math.abs(p.price - last.price) / Math.abs(last.price || 1) >= turn(p.index)) out.push(p);
  }
  return out;
}
/** The best straight line through the last N closes, with the usual distance from it. */
export function regressionChannel(v: number[], p: number) {
  if (v.length < p || p < 3) return null;
  const w = v.slice(-p), m = w.reduce((a, b) => a + b, 0) / p, mt = (p - 1) / 2; let xy = 0, yy = 0;
  w.forEach((y, k) => { xy += (k - mt) * (y - m); yy += (y - m) ** 2; });
  const xx = (p * (p * p - 1)) / 12, slope = xy / xx, from = m - slope * mt, to = m + slope * mt;
  return { from, to, dev: Math.sqrt(w.reduce((a, y, k) => a + (y - from - slope * k) ** 2, 0) / (p - 1)), r: yy > 0 ? xy / Math.sqrt(xx * yy) : 0 };
}

/** Technical rating: 15 averages and 11 oscillators each vote buy (+1), sell (-1) or nothing. -1 to 1. */
export function ratings(c: Candle[]): { all: number[]; averages: number[]; oscillators: number[] } {
  const C = closes(c), H = c.map((x) => x.high), L = c.map((x) => x.low);
  const mas = [...[10, 20, 30, 50, 100, 200].flatMap((p) => [sma(C, p), ema(C, p)]), hull(C, 9), vwma(c, 20)];
  const mid = (p: number) => zip(highest(H, p), lowest(L, p), (a, b) => (a + b) / 2), conv = mid(9), base = mid(26), b52 = mid(52);
  const R = rsi(C, 14), st = stochastic(c, 14, 3, 3), cc = cciOf(c.map((x) => (x.high + x.low + x.close) / 3), 20), dx = adx(c, 14), ao = awesome(c);
  const mom = C.map((x, i) => (i >= 10 ? x - C[i - 10] : NaN)), macd = zip(ema(C, 12), ema(C, 26), (a, b) => a - b), sig = emaFrom(macd, 9), sr = stochRsi(C), hh = highest(H, 14), ll = lowest(L, 14);
  const wr = C.map((x, i) => (hh[i] > ll[i] ? (-100 * (hh[i] - x)) / (hh[i] - ll[i]) : NaN)), e13 = ema(C, 13), bull = zip(H, e13, (a, b) => a - b), bear = zip(L, e13, (a, b) => a - b), uo = ultimate(c), e50 = ema(C, 50);
  const averages: number[] = [], oscillators: number[] = [], all: number[] = [];
  for (let i = 0; i < c.length; i++) {
    const vote = (ready: number, buy: boolean, sell: boolean) => (Number.isFinite(ready) ? (buy ? 1 : sell ? -1 : 0) : NaN);
    const mean = (v: number[]) => { const k = v.filter(Number.isFinite); return k.length ? k.reduce((a, b) => a + b, 0) / k.length : NaN; };
    const k = i - 1, a1 = (conv[i] + base[i]) / 2, a2 = b52[i], x = C[i];
    averages.push(mean([...mas.map((m) => vote(m[i], x > m[i], x < m[i])),
      vote(a2, a1 > a2 && x > a1 && x < base[i] && conv[k] < base[k] && conv[i] > base[i], a2 > a1 && x < a2 && x > base[i] && conv[k] > base[k] && conv[i] < base[i])]));
    const up = x > e50[i], down = x < e50[i];
    oscillators.push(mean([
      vote(R[k], R[i] < 30 && R[i] > R[k], R[i] > 70 && R[i] < R[k]),
      vote(st.d[k], st.k[i] < 20 && st.d[i] < 20 && st.k[i] > st.d[i] && st.k[k] < st.d[k], st.k[i] > 80 && st.d[i] > 80 && st.k[i] < st.d[i] && st.k[k] > st.d[k]),
      vote(cc[k], cc[i] < -100 && cc[i] > cc[k], cc[i] > 100 && cc[i] < cc[k]),
      vote(dx.adx[k], dx.adx[i] > 20 && dx.plus[k] < dx.minus[k] && dx.plus[i] > dx.minus[i], dx.adx[i] > 20 && dx.plus[k] > dx.minus[k] && dx.plus[i] < dx.minus[i]),
      vote(ao[k], (ao[i] > 0 && ao[k] <= 0) || (ao[i] > 0 && ao[k] > 0 && ao[i] > ao[k] && ao[i - 2] > ao[k]), (ao[i] < 0 && ao[k] >= 0) || (ao[i] < 0 && ao[k] < 0 && ao[i] < ao[k] && ao[i - 2] < ao[k])),
      vote(mom[k], mom[i] > mom[k], mom[i] < mom[k]),
      vote(sig[i], macd[i] > sig[i], macd[i] < sig[i]),
      vote(sr.d[k], down && sr.k[i] < 20 && sr.d[i] < 20 && sr.k[i] > sr.d[i] && sr.k[k] < sr.d[k], up && sr.k[i] > 80 && sr.d[i] > 80 && sr.k[i] < sr.d[i] && sr.k[k] > sr.d[k]),
      vote(wr[k], wr[i] < -80 && wr[i] > wr[k], wr[i] > -20 && wr[i] < wr[k]),
      vote(e50[i], up && bear[i] < 0 && bear[i] > bear[k], down && bull[i] > 0 && bull[i] < bull[k]),
      vote(uo[i], uo[i] > 70, uo[i] < 30),
    ]));
    all.push(mean([averages[i], oscillators[i]]));
  }
  return { all, averages, oscillators };
}
export { atr, ema, emaFrom, linreg, sma, smaFrom };
