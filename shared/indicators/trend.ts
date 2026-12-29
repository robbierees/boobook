// The maths behind the trend-following pack. Written fresh for Boobook from the plain, published ideas
// (a long-average trend filter, two groups of averages, a breakout through a wide band with a closer exit band,
// a percentage trailing stop, a rolling straight-line fit, and a simple 0 to 100 trend score).
// Every function only looks backwards: a value on a finished candle never changes when later candles arrive.
import type { Candle } from '../types';
import { ema, sma } from './math';

const N = (n: number) => new Array<number>(n).fill(NaN);
const ok = Number.isFinite;

/** Rolling spread (standard deviation) of the last `p` values. */
export function spread(v: number[], p: number): number[] {
  const m = sma(v, p), out = N(v.length);
  for (let i = p - 1; i < v.length; i++) { if (!ok(m[i])) continue; let s = 0; for (let k = i - p + 1; k <= i; k++) s += (v[k] - m[i]) ** 2; out[i] = Math.sqrt(s / p); }
  return out;
}

/** Trend filter: a long average, with the trend called up while the close is above it and down while below.
 *  `bufferPct` is a no-man's-land either side of the line, so a market sitting on the line does not flip back and forth. */
export function trendFilter(c: Candle[], len: number, kind: 'sma' | 'ema' = 'sma', bufferPct = 0): { value: number; dir: 1 | -1 }[] {
  const cl = c.map((x) => x.close), ma = kind === 'ema' ? ema(cl, len) : sma(cl, len), b = Math.max(0, bufferPct) / 100;
  let dir: 1 | -1 = 1, started = false;
  return c.map((x, i) => {
    if (!ok(ma[i]) || i < len - 1) return { value: NaN, dir };
    if (!started) { dir = x.close >= ma[i] ? 1 : -1; started = true; }
    else if (dir === 1 && x.close < ma[i] * (1 - b)) dir = -1;
    else if (dir === -1 && x.close > ma[i] * (1 + b)) dir = 1;
    return { value: ma[i], dir };
  });
}

/** The usual two groups of averages: a quick group (traders) and a slow group (investors). */
export const RIBBON_FAST = [3, 5, 8, 10, 12, 15];
export const RIBBON_SLOW = [30, 35, 40, 45, 50, 60];
export function ribbon(c: Candle[], periods: number[]): number[][] {
  const cl = c.map((x) => x.close);
  return periods.map((p) => ema(cl, p).map((v, i) => (i < p - 1 ? NaN : v)));
}

/** Band breakout: a trend starts when a candle CLOSES beyond the far band (average + `enter` spreads) and ends when a candle
 *  closes back through the near band on the other side of the average (average - `exit` spreads). `state` is 1 in an up-trend,
 *  -1 in a down-trend (only when `shorts` is on) and 0 when out. */
export function bandBreakout(c: Candle[], len = 100, enter = 3, exit = 1, shorts = false) {
  const cl = c.map((x) => x.close), mid = sma(cl, len), sd = spread(cl, len);
  const upper = N(c.length), lower = N(c.length), state: (1 | 0 | -1)[] = c.map(() => 0);
  const lowerEntry = N(c.length), upperExit = N(c.length);
  const events: { i: number; kind: 'start-up' | 'end-up' | 'start-down' | 'end-down' }[] = [];
  let s: 1 | 0 | -1 = 0;
  for (let i = 0; i < c.length; i++) {
    if (!ok(mid[i]) || !ok(sd[i])) continue;
    upper[i] = mid[i] + enter * sd[i]; lower[i] = mid[i] - exit * sd[i];
    lowerEntry[i] = mid[i] - enter * sd[i]; upperExit[i] = mid[i] + exit * sd[i];
    if (s === 1 && cl[i] < lower[i]) { s = 0; events.push({ i, kind: 'end-up' }); }
    else if (s === -1 && cl[i] > upperExit[i]) { s = 0; events.push({ i, kind: 'end-down' }); }
    if (s === 0 && cl[i] > upper[i]) { s = 1; events.push({ i, kind: 'start-up' }); }
    else if (s === 0 && shorts && cl[i] < lowerEntry[i]) { s = -1; events.push({ i, kind: 'start-down' }); }
    state[i] = s;
  }
  return { mid, upper, lower, lowerEntry, upperExit, state, events };
}

/** Percentage trailing stop: in an up-trend the stop sits `pct` per cent under the highest close so far and only ever rises.
 *  A close under it flips to a down-trend, where the stop sits `pct` per cent over the lowest close and only ever falls. */
export function percentTrail(c: Candle[], pct: number): { value: number; dir: 1 | -1 }[] {
  const k = Math.max(0.01, pct) / 100;
  let dir: 1 | -1 = 1, stop = NaN;
  return c.map((x) => {
    if (!ok(stop)) { stop = x.close * (1 - k); return { value: stop, dir }; }
    if (dir === 1) { if (x.close < stop) { dir = -1; stop = x.close * (1 + k); } else stop = Math.max(stop, x.close * (1 - k)); }
    else if (x.close > stop) { dir = 1; stop = x.close * (1 - k); }
    else stop = Math.min(stop, x.close * (1 + k));
    return { value: stop, dir };
  });
}

/** Rolling straight-line fit of the last `p` closes: `value` is where the line ends, `slope` its rise per candle. */
export function linreg(v: number[], p: number): { value: number[]; slope: number[] } {
  const value = N(v.length), slope = N(v.length), mx = (p - 1) / 2;
  let sxx = 0; for (let k = 0; k < p; k++) sxx += (k - mx) ** 2;
  for (let i = p - 1; i < v.length; i++) {
    let my = 0; for (let k = 0; k < p; k++) my += v[i - p + 1 + k]; my /= p;
    let sxy = 0; for (let k = 0; k < p; k++) sxy += (k - mx) * (v[i - p + 1 + k] - my);
    const b = sxx ? sxy / sxx : 0;
    slope[i] = b; value[i] = my + b * (p - 1 - mx);
  }
  return { value, slope };
}

/** Trend score, 0 to 100. Five plain yes/no questions worth 20 each:
 *  close above the quick average, quick average above the slow one, slow average rising, price higher than `look` candles ago,
 *  and the close in the top quarter of the last `look` candles' range. 80 or more is a strong up-trend, 20 or less a strong down-trend. */
export function trendScore(c: Candle[], fast = 50, slow = 200, look = 100): number[] {
  const cl = c.map((x) => x.close), f = sma(cl, fast), s = sma(cl, slow), out = N(c.length), rise = Math.max(5, Math.round(slow / 10));
  for (let i = Math.max(fast, slow, look) + rise; i < c.length; i++) {
    if (!ok(f[i]) || !ok(s[i]) || !ok(s[i - rise])) continue;
    let hi = -Infinity, lo = Infinity;
    for (let k = i - look + 1; k <= i; k++) { if (c[k].high > hi) hi = c[k].high; if (c[k].low < lo) lo = c[k].low; }
    let n = 0;
    if (cl[i] > f[i]) n += 20;
    if (f[i] > s[i]) n += 20;
    if (s[i] > s[i - rise]) n += 20;
    if (cl[i] > cl[i - look]) n += 20;
    if (hi > lo && (cl[i] - lo) / (hi - lo) >= 0.75) n += 20;
    out[i] = n;
  }
  return out;
}
