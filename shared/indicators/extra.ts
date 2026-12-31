// Maths for the extra indicator pack. Every value at index i uses candles 0..i only, so nothing repaints.
// Written from the published definitions of each indicator (Wilder, Kaufman, Chande, Williams, Ehlers, Connors, LazyBear).
import type { Candle } from '../types';
import { ema, sma, highest, lowest, rsi, atr } from './math';

const N = (n: number) => new Array<number>(n).fill(NaN);
/** An EMA that starts at the first real number in the input, so it can be chained after another indicator. */
export function emaFrom(v: number[], period: number): number[] {
  const start = v.findIndex((x) => Number.isFinite(x)), out = N(v.length);
  if (start < 0) return out;
  const e = ema(v.slice(start), period);
  for (let i = 0; i < e.length; i++) out[start + i] = e[i];
  return out;
}
export function smaFrom(v: number[], period: number): number[] {
  const start = v.findIndex((x) => Number.isFinite(x)), out = N(v.length);
  if (start < 0) return out;
  const e = sma(v.slice(start), period);
  for (let i = 0; i < e.length; i++) out[start + i] = e[i];
  return out;
}
const closes = (c: Candle[]) => c.map((x) => x.close);
const tr = (c: Candle[], i: number) => (i ? Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close)) : c[i].high - c[i].low);
const sum = (v: number[], i: number, p: number) => { let s = 0; for (let k = i - p + 1; k <= i; k++) s += v[k]; return s; };

export const dema = (v: number[], p: number) => { const e1 = ema(v, p), e2 = emaFrom(e1, p); return v.map((_, i) => 2 * e1[i] - e2[i]); };
export const tema = (v: number[], p: number) => { const e1 = ema(v, p), e2 = emaFrom(e1, p), e3 = emaFrom(e2, p); return v.map((_, i) => 3 * e1[i] - 3 * e2[i] + e3[i]); };

/** Kaufman's adaptive moving average: quick in a trend, slow in chop. */
export function kama(v: number[], p = 10, fast = 2, slow = 30): number[] {
  const out = N(v.length), f = 2 / (fast + 1), s = 2 / (slow + 1);
  for (let i = p; i < v.length; i++) {
    let vol = 0; for (let k = i - p + 1; k <= i; k++) vol += Math.abs(v[k] - v[k - 1]);
    const er = vol ? Math.abs(v[i] - v[i - p]) / vol : 0, sc = (er * (f - s) + s) ** 2;
    const prev = Number.isFinite(out[i - 1]) ? out[i - 1] : v[i - 1];
    out[i] = prev + sc * (v[i] - prev);
  }
  return out;
}
/** Volume-weighted moving average (tick volume on index CFDs). */
export function vwma(c: Candle[], p: number): number[] {
  const out = N(c.length);
  for (let i = p - 1; i < c.length; i++) { let pv = 0, vv = 0; for (let k = i - p + 1; k <= i; k++) { const w = Math.max(c[k].volume, 1); pv += c[k].close * w; vv += w; } out[i] = pv / vv; }
  return out;
}
/** Parabolic SAR (Wilder). dir 1 = the dots are under price (up-trend). */
export function psar(c: Candle[], step = 0.02, max = 0.2): { value: number; dir: 1 | -1 }[] {
  const out: { value: number; dir: 1 | -1 }[] = c.map(() => ({ value: NaN, dir: 1 }));
  if (c.length < 2) return out;
  let dir: 1 | -1 = c[1].close >= c[0].close ? 1 : -1, af = step, ep = dir === 1 ? c[1].high : c[1].low, sar = dir === 1 ? c[0].low : c[0].high;
  out[1] = { value: sar, dir };
  for (let i = 2; i < c.length; i++) {
    sar = sar + af * (ep - sar);
    if (dir === 1) {
      sar = Math.min(sar, c[i - 1].low, c[i - 2].low);
      if (c[i].low < sar) { dir = -1; sar = Math.max(ep, c[i].high); ep = c[i].low; af = step; } // the new dot is never inside the candle that flipped it (TradingView's way)
      else if (c[i].high > ep) { ep = c[i].high; af = Math.min(max, af + step); }
    } else {
      sar = Math.max(sar, c[i - 1].high, c[i - 2].high);
      if (c[i].high > sar) { dir = 1; sar = Math.min(ep, c[i].low); ep = c[i].high; af = step; }
      else if (c[i].low < ep) { ep = c[i].low; af = Math.min(max, af + step); }
    }
    out[i] = { value: sar, dir };
  }
  return out;
}
/** Aroon: how recently the highest high and lowest low of the window happened (100 = just now). */
export function aroon(c: Candle[], p = 25): { up: number[]; down: number[] } {
  const up = N(c.length), down = N(c.length);
  for (let i = p; i < c.length; i++) {
    let hi = i - p, lo = i - p;
    for (let k = i - p; k <= i; k++) { if (c[k].high >= c[hi].high) hi = k; if (c[k].low <= c[lo].low) lo = k; }
    up[i] = (100 * (p - (i - hi))) / p; down[i] = (100 * (p - (i - lo))) / p;
  }
  return { up, down };
}
/** Vortex indicator: VI+ above VI- means the up-moves are winning. */
export function vortex(c: Candle[], p = 14): { plus: number[]; minus: number[] } {
  const plus = N(c.length), minus = N(c.length), vp = N(c.length), vm = N(c.length), t = N(c.length);
  for (let i = 1; i < c.length; i++) { vp[i] = Math.abs(c[i].high - c[i - 1].low); vm[i] = Math.abs(c[i].low - c[i - 1].high); t[i] = tr(c, i); }
  for (let i = p; i < c.length; i++) { const d = sum(t, i, p); if (d) { plus[i] = sum(vp, i, p) / d; minus[i] = sum(vm, i, p) / d; } }
  return { plus, minus };
}
/** Chandelier exit: a trailing stop hung from the highest high (or lowest low) by a multiple of ATR. */
export function chandelier(c: Candle[], p = 22, mult = 3): { value: number; dir: 1 | -1 }[] {
  const a = atr(c, p), hh = highest(c.map((x) => x.high), p), ll = lowest(c.map((x) => x.low), p);
  const out: { value: number; dir: 1 | -1 }[] = c.map(() => ({ value: NaN, dir: 1 }));
  let long = NaN, short = NaN, dir: 1 | -1 = 1;
  for (let i = 0; i < c.length; i++) {
    if (!Number.isFinite(a[i]) || !Number.isFinite(hh[i])) continue;
    const l = hh[i] - mult * a[i], s = ll[i] + mult * a[i], pc = c[i - 1].close;
    long = Number.isFinite(long) && pc > long ? Math.max(l, long) : l;
    short = Number.isFinite(short) && pc < short ? Math.min(s, short) : s;
    if (c[i].close > short) dir = 1; else if (c[i].close < long) dir = -1;
    out[i] = { value: dir === 1 ? long : short, dir };
  }
  return out;
}
export function stochRsi(v: number[], rsiLen = 14, stochLen = 14, k = 3, d = 3): { k: number[]; d: number[] } {
  const r = rsi(v, rsiLen), raw = N(v.length);
  for (let i = 0; i < v.length; i++) {
    if (i - stochLen + 1 < 0 || !Number.isFinite(r[i - stochLen + 1])) continue;
    let hi = -Infinity, lo = Infinity; for (let j = i - stochLen + 1; j <= i; j++) { hi = Math.max(hi, r[j]); lo = Math.min(lo, r[j]); }
    raw[i] = hi === lo ? 50 : (100 * (r[i] - lo)) / (hi - lo);
  }
  const kk = smaFrom(raw, k); return { k: kk, d: smaFrom(kk, d) };
}
export function awesome(c: Candle[], fast = 5, slow = 34): number[] { const m = c.map((x) => (x.high + x.low) / 2), f = sma(m, fast), s = sma(m, slow); return m.map((_, i) => f[i] - s[i]); }
/** True strength index (Blau): double-smoothed momentum, -100 to 100. */
export function tsi(v: number[], long = 25, short = 13): number[] {
  const m = v.map((x, i) => (i ? x - v[i - 1] : NaN)), am = m.map(Math.abs);
  const a = emaFrom(emaFrom(m, long), short), b = emaFrom(emaFrom(am, long), short);
  return v.map((_, i) => (b[i] ? (100 * a[i]) / b[i] : NaN));
}
export function ultimate(c: Candle[], p1 = 7, p2 = 14, p3 = 28): number[] {
  const bp = N(c.length), t = N(c.length), out = N(c.length);
  for (let i = 1; i < c.length; i++) { const lowest_ = Math.min(c[i].low, c[i - 1].close); bp[i] = c[i].close - lowest_; t[i] = Math.max(c[i].high, c[i - 1].close) - lowest_; }
  for (let i = p3; i < c.length; i++) {
    const r = (p: number) => { const d = sum(t, i, p); return d ? sum(bp, i, p) / d : 0.5; };
    out[i] = (100 * (4 * r(p1) + 2 * r(p2) + r(p3))) / 7;
  }
  return out;
}
/** Fisher transform (Ehlers): sharpens turning points. */
export function fisher(c: Candle[], p = 9): { fisher: number[]; trigger: number[] } {
  const m = c.map((x) => (x.high + x.low) / 2), hh = highest(m, p), ll = lowest(m, p), f = N(c.length), trig = N(c.length);
  let v = 0, prev = 0;
  for (let i = p - 1; i < c.length; i++) {
    const range = hh[i] - ll[i];
    v = 0.33 * 2 * (range ? (m[i] - ll[i]) / range - 0.5 : 0) + 0.67 * v;
    v = Math.max(-0.999, Math.min(0.999, v));
    const cur = 0.5 * Math.log((1 + v) / (1 - v)) + 0.5 * prev;
    trig[i] = prev; f[i] = cur; prev = cur;
  }
  return { fisher: f, trigger: trig };
}
export const roc = (v: number[], p = 12) => v.map((x, i) => (i >= p && v[i - p] ? (100 * (x - v[i - p])) / v[i - p] : NaN));
/** Connors RSI: the average of a short RSI, the RSI of the up/down streak, and where today's change ranks. */
export function connorsRsi(v: number[], rsiLen = 3, streakLen = 2, rankLen = 100): number[] {
  const streak = v.map(() => 0);
  for (let i = 1; i < v.length; i++) streak[i] = v[i] > v[i - 1] ? Math.max(streak[i - 1], 0) + 1 : v[i] < v[i - 1] ? Math.min(streak[i - 1], 0) - 1 : 0;
  const a = rsi(v, rsiLen), b = rsi(streak, streakLen), ch = roc(v, 1), out = N(v.length);
  for (let i = rankLen + 1; i < v.length; i++) {
    let below = 0; for (let k = i - rankLen; k < i; k++) if (ch[k] < ch[i]) below++;
    const bb = Number.isFinite(b[i]) ? b[i] : 50;
    out[i] = (a[i] + bb + (100 * below) / rankLen) / 3;
  }
  return out;
}
/** Wave trend oscillator (LazyBear's method): an overbought/oversold wave with a signal line. */
export function waveTrend(c: Candle[], channel = 10, average = 21): { wt1: number[]; wt2: number[] } {
  const ap = c.map((x) => (x.high + x.low + x.close) / 3), esa = ema(ap, channel);
  const d = emaFrom(ap.map((x, i) => Math.abs(x - esa[i])), channel);
  const ci = ap.map((x, i) => (d[i] ? (x - esa[i]) / (0.015 * d[i]) : Number.isFinite(d[i]) ? 0 : NaN));
  const wt1 = emaFrom(ci, average); return { wt1, wt2: smaFrom(wt1, 4) };
}
function stdev(v: number[], p: number): number[] { const m = sma(v, p), out = N(v.length); for (let i = p - 1; i < v.length; i++) { let s = 0; for (let k = i - p + 1; k <= i; k++) s += (v[k] - m[i]) ** 2; out[i] = Math.sqrt(s / p); } return out; }
/** Squeeze momentum (LazyBear's method): `on` = Bollinger bands inside the Keltner channel (the market is coiling). */
export function squeeze(c: Candle[], p = 20, bbMult = 2, kcMult = 1.5, wilder = false): { mom: number[]; on: boolean[] } {
  const cl = closes(c), basis = sma(cl, p), sd = stdev(cl, p), range = wilder ? atr(c, p) : sma(c.map((_, i) => tr(c, i)), p); // wilder: Wilder's ATR, as the published TTM squeeze charts use
  const hh = highest(c.map((x) => x.high), p), ll = lowest(c.map((x) => x.low), p);
  const src = cl.map((x, i) => x - ((hh[i] + ll[i]) / 2 + basis[i]) / 2), mom = N(c.length), on = c.map(() => false);
  for (let i = 0; i < c.length; i++) {
    if (i - p + 1 < 0 || !Number.isFinite(src[i - p + 1])) continue;
    // the end value of a straight line fitted through the last p values
    let sx = 0, sy = 0, sxy = 0, sxx = 0;
    for (let k = 0; k < p; k++) { const y = src[i - p + 1 + k]; sx += k; sy += y; sxy += k * y; sxx += k * k; }
    const slope = (p * sxy - sx * sy) / (p * sxx - sx * sx);
    mom[i] = (sy - slope * sx) / p + slope * (p - 1);
    on[i] = basis[i] + bbMult * sd[i] < basis[i] + kcMult * range[i] && basis[i] - bbMult * sd[i] > basis[i] - kcMult * range[i];
  }
  return { mom, on };
}
export function bbWidth(v: number[], p = 20, mult = 2): number[] { const m = sma(v, p), sd = stdev(v, p); return v.map((_, i) => (m[i] ? (100 * 2 * mult * sd[i]) / m[i] : NaN)); }
/** Choppiness index: near 100 = going sideways, near 0 = trending hard. */
export function choppiness(c: Candle[], p = 14): number[] {
  const t = c.map((_, i) => tr(c, i)), hh = highest(c.map((x) => x.high), p), ll = lowest(c.map((x) => x.low), p), out = N(c.length);
  for (let i = p; i < c.length; i++) { const range = hh[i] - ll[i]; out[i] = range > 0 ? (100 * Math.log10(sum(t, i, p) / range)) / Math.log10(p) : NaN; }
  return out;
}
const vol = (c: Candle) => Math.max(c.volume, 1);
export function obv(c: Candle[]): number[] { const out = N(c.length); let v = 0; for (let i = 0; i < c.length; i++) { if (i) v += c[i].close > c[i - 1].close ? vol(c[i]) : c[i].close < c[i - 1].close ? -vol(c[i]) : 0; out[i] = v; } return out; }
export function mfi(c: Candle[], p = 14): number[] {
  const tp = c.map((x) => (x.high + x.low + x.close) / 3), out = N(c.length);
  for (let i = p; i < c.length; i++) {
    let pos = 0, neg = 0;
    for (let k = i - p + 1; k <= i; k++) { const f = tp[k] * vol(c[k]); if (tp[k] > tp[k - 1]) pos += f; else if (tp[k] < tp[k - 1]) neg += f; }
    out[i] = neg === 0 ? (pos === 0 ? 50 : 100) : 100 - 100 / (1 + pos / neg);
  }
  return out;
}
const mfm = (x: Candle) => (x.high === x.low ? 0 : (x.close - x.low - (x.high - x.close)) / (x.high - x.low));
export function cmf(c: Candle[], p = 20): number[] { const out = N(c.length); for (let i = p - 1; i < c.length; i++) { let a = 0, b = 0; for (let k = i - p + 1; k <= i; k++) { a += mfm(c[k]) * vol(c[k]); b += vol(c[k]); } out[i] = a / b; } return out; }
export function adLine(c: Candle[]): number[] { const out = N(c.length); let v = 0; for (let i = 0; i < c.length; i++) { v += mfm(c[i]) * vol(c[i]); out[i] = v; } return out; }
