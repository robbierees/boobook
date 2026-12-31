// Chart patterns in plain arithmetic on closed candles: candlestick patterns, harmonic patterns,
// divergence and TD Sequential counts. Nothing here looks at a later candle: a pattern is reported on
// the candle that completes it, and swing-based ones only from the candle that confirmed the swing.
// Written from the standard published definitions (Nison for candlesticks, Carney for harmonics, DeMark for the counts).
import type { Candle } from '../types';
import type { Swing } from './index';

export interface CandlePattern { index: number; name: string; short: string; direction: 'up' | 'down' | 'neutral'; group: 'reversal' | 'continuation' | 'indecision' }

/** Candlestick patterns. Sizes are judged against the average candle of the 14 before, and reversals need a move to reverse. */
export function findCandlePatterns(c: Candle[]): CandlePattern[] {
  const out: CandlePattern[] = [];
  const add = (index: number, name: string, short: string, direction: CandlePattern['direction'], group: CandlePattern['group']) => out.push({ index, name, short, direction, group });
  for (let i = 14; i < c.length; i++) {
    let avgRange = 0, avgBody = 0;
    for (let k = i - 14; k < i; k++) { avgRange += c[k].high - c[k].low; avgBody += Math.abs(c[k].close - c[k].open); }
    avgRange /= 14; avgBody /= 14;
    if (!(avgRange > 0)) continue;
    const a = c[i], b = c[i - 1], d = c[i - 2];
    const body = (x: Candle) => Math.abs(x.close - x.open), range = (x: Candle) => x.high - x.low;
    const up = (x: Candle) => x.close > x.open, dn = (x: Candle) => x.close < x.open;
    const top = (x: Candle) => Math.max(x.open, x.close), bot = (x: Candle) => Math.min(x.open, x.close);
    const upW = (x: Candle) => x.high - top(x), loW = (x: Candle) => bot(x) - x.low;
    const big = (x: Candle) => body(x) > 1.2 * avgBody, small = (x: Candle) => body(x) < 0.5 * avgBody;
    // the move coming into the pattern: where the close 5 candles back sits against the candle before the pattern
    const fell = (j: number) => c[j].close < c[j - 5].close - 0.5 * avgRange, rose = (j: number) => c[j].close > c[j - 5].close + 0.5 * avgRange;
    const r = range(a);
    if (r <= 0) continue;
    const doji = body(a) <= 0.1 * r;

    // one candle
    if (doji) {
      if (loW(a) >= 0.6 * r && upW(a) <= 0.1 * r) add(i, 'Dragonfly doji', 'DFly', fell(i - 1) ? 'up' : 'neutral', 'indecision');
      else if (upW(a) >= 0.6 * r && loW(a) <= 0.1 * r) add(i, 'Gravestone doji', 'Grave', rose(i - 1) ? 'down' : 'neutral', 'indecision');
      else if (r >= 0.5 * avgRange) add(i, 'Doji', 'Doji', 'neutral', 'indecision');
    } else {
      const hammerShape = loW(a) >= 2 * body(a) && upW(a) <= 0.3 * body(a) + 0.05 * r && r >= 0.7 * avgRange;
      const starShape = upW(a) >= 2 * body(a) && loW(a) <= 0.3 * body(a) + 0.05 * r && r >= 0.7 * avgRange;
      if (hammerShape && fell(i - 1)) add(i, 'Hammer', 'Hammer', 'up', 'reversal');
      else if (hammerShape && rose(i - 1)) add(i, 'Hanging man', 'Hang', 'down', 'reversal');
      else if (starShape && rose(i - 1)) add(i, 'Shooting star', 'Star', 'down', 'reversal');
      else if (starShape && fell(i - 1)) add(i, 'Inverted hammer', 'InvH', 'up', 'reversal');
      else if (body(a) >= 0.95 * r && big(a)) add(i, up(a) ? 'Bullish marubozu' : 'Bearish marubozu', 'Maru', up(a) ? 'up' : 'down', 'continuation');
      else if (small(a) && upW(a) > body(a) && loW(a) > body(a) && r >= 0.7 * avgRange) add(i, 'Spinning top', 'Spin', 'neutral', 'indecision');
    }
    // two candles
    if (up(a) && dn(b) && a.close >= b.open && a.open <= b.close && body(a) > body(b) && fell(i - 1)) add(i, 'Bullish engulfing', 'Engulf', 'up', 'reversal');
    else if (dn(a) && up(b) && a.close <= b.open && a.open >= b.close && body(a) > body(b) && rose(i - 1)) add(i, 'Bearish engulfing', 'Engulf', 'down', 'reversal');
    else if (big(b) && dn(b) && top(a) < top(b) && bot(a) > bot(b) && body(a) < 0.6 * body(b) && fell(i - 1)) add(i, doji ? 'Bullish harami cross' : 'Bullish harami', 'Harami', 'up', 'reversal');
    else if (big(b) && up(b) && top(a) < top(b) && bot(a) > bot(b) && body(a) < 0.6 * body(b) && rose(i - 1)) add(i, doji ? 'Bearish harami cross' : 'Bearish harami', 'Harami', 'down', 'reversal');
    if (big(b) && dn(b) && up(a) && a.open <= b.close && a.close > (b.open + b.close) / 2 && a.close < b.open && fell(i - 1)) add(i, 'Piercing line', 'Pierce', 'up', 'reversal');
    if (big(b) && up(b) && dn(a) && a.open >= b.close && a.close < (b.open + b.close) / 2 && a.close > b.open && rose(i - 1)) add(i, 'Dark cloud cover', 'Cloud', 'down', 'reversal');
    const tol = 0.05 * avgRange;
    if (Math.abs(a.high - b.high) <= tol && up(b) && dn(a) && rose(i - 1) && Math.max(a.high, b.high) >= Math.max(...c.slice(i - 10, i - 1).map((x) => x.high))) add(i, 'Tweezer top', 'Tweez', 'down', 'reversal');
    if (Math.abs(a.low - b.low) <= tol && dn(b) && up(a) && fell(i - 1) && Math.min(a.low, b.low) <= Math.min(...c.slice(i - 10, i - 1).map((x) => x.low))) add(i, 'Tweezer bottom', 'Tweez', 'up', 'reversal');
    if (a.high < b.high && a.low > b.low && range(b) >= avgRange) add(i, 'Inside bar', 'Inside', 'neutral', 'continuation');
    else if (a.high > b.high && a.low < b.low && r >= 1.3 * avgRange && !out.some((p) => p.index === i && p.name.includes('engulfing'))) add(i, 'Outside bar', 'Outside', up(a) ? 'up' : 'down', 'continuation');
    // three candles
    if (big(d) && dn(d) && small(b) && top(b) < d.close + 0.25 * body(d) && big(a) && up(a) && a.close > (d.open + d.close) / 2 && fell(i - 2)) add(i, body(b) <= 0.1 * range(b) ? 'Morning doji star' : 'Morning star', 'MStar', 'up', 'reversal');
    if (big(d) && up(d) && small(b) && bot(b) > d.close - 0.25 * body(d) && big(a) && dn(a) && a.close < (d.open + d.close) / 2 && rose(i - 2)) add(i, body(b) <= 0.1 * range(b) ? 'Evening doji star' : 'Evening star', 'EStar', 'down', 'reversal');
    const strong = (x: Candle) => body(x) >= 0.8 * avgBody;
    if (up(a) && up(b) && up(d) && strong(a) && strong(b) && strong(d) && a.close > b.close && b.close > d.close && b.open > d.open && b.open < d.close && a.open > b.open && a.open < b.close && upW(a) < 0.3 * body(a)) add(i, 'Three white soldiers', '3 Sold', 'up', 'reversal');
    if (dn(a) && dn(b) && dn(d) && strong(a) && strong(b) && strong(d) && a.close < b.close && b.close < d.close && b.open < d.open && b.open > d.close && a.open < b.open && a.open > b.close && loW(a) < 0.3 * body(a)) add(i, 'Three black crows', '3 Crows', 'down', 'reversal');
    if (big(d) && dn(d) && top(b) < top(d) && bot(b) > bot(d) && up(b) && up(a) && a.close > d.open && fell(i - 2)) add(i, 'Three inside up', '3 In', 'up', 'reversal');
    if (big(d) && up(d) && top(b) < top(d) && bot(b) > bot(d) && dn(b) && dn(a) && a.close < d.open && rose(i - 2)) add(i, 'Three inside down', '3 In', 'down', 'reversal');
  }
  return out;
}

export interface Harmonic { name: string; direction: 'up' | 'down'; points: Swing[]; ratios: { ab: number; bc: number; cd: number; ad: number }; knownIndex: number }
const HARMONICS: { name: string; ab: [number, number]; bc: [number, number]; cd: [number, number]; ad: [number, number] }[] = [
  { name: 'Gartley', ab: [0.618, 0.618], bc: [0.382, 0.886], cd: [1.13, 1.618], ad: [0.786, 0.786] },
  { name: 'Bat', ab: [0.382, 0.5], bc: [0.382, 0.886], cd: [1.618, 2.618], ad: [0.886, 0.886] },
  { name: 'Butterfly', ab: [0.786, 0.786], bc: [0.382, 0.886], cd: [1.618, 2.24], ad: [1.27, 1.27] },
  { name: 'Crab', ab: [0.382, 0.618], bc: [0.382, 0.886], cd: [2.618, 3.618], ad: [1.618, 1.618] },
];
/** Swings thinned so highs and lows alternate (of two highs in a row, the higher is kept). */
export function alternate(swings: Swing[]): Swing[] {
  const out: Swing[] = [];
  for (const s of [...swings].sort((a, b) => a.index - b.index || (a.kind === 'high' ? -1 : 1))) {
    const last = out[out.length - 1];
    if (!last || last.kind !== s.kind) out.push(s);
    else if (s.kind === 'high' ? s.price > last.price : s.price < last.price) out[out.length - 1] = s;
  }
  return out;
}
/** Harmonic patterns (XABCD) from five alternating swings, each leg within `tol` of its ratio. */
export function findHarmonics(swings: Swing[], tol = 0.06): Harmonic[] {
  const z = alternate(swings), out: Harmonic[] = [];
  const within = (v: number, [lo, hi]: [number, number]) => v >= lo - tol * Math.max(1, lo) && v <= hi + tol * Math.max(1, hi);
  for (let i = 4; i < z.length; i++) {
    const [X, A, B, C, D] = z.slice(i - 4, i + 1), xa = Math.abs(A.price - X.price), ab = Math.abs(B.price - A.price), bc = Math.abs(C.price - B.price), cd = Math.abs(D.price - C.price);
    if (!xa || !ab || !bc) continue;
    const r = { ab: ab / xa, bc: bc / ab, cd: cd / bc, ad: Math.abs(D.price - A.price) / xa };
    const bullish = X.kind === 'low';
    // shape: B stays inside X..A, C stays inside A..B; D is past B, and past X only for the extension patterns
    if (bullish ? !(B.price > X.price && C.price < A.price && D.price < B.price) : !(B.price < X.price && C.price > A.price && D.price > B.price)) continue;
    for (const h of HARMONICS) {
      if (!within(r.ab, h.ab) || !within(r.bc, h.bc) || !within(r.cd, h.cd) || !within(r.ad, h.ad)) continue;
      if ((h.ad[0] < 1) !== (bullish ? D.price > X.price : D.price < X.price)) continue;
      out.push({ name: h.name, direction: bullish ? 'up' : 'down', points: [X, A, B, C, D], ratios: r, knownIndex: Math.max(...[X, A, B, C, D].map((s) => s.confirmedIndex)) });
      break;
    }
  }
  return out;
}

export interface Divergence { kind: 'regular' | 'hidden'; direction: 'up' | 'down'; a: Swing; b: Swing; knownIndex: number }
/** Divergence between price swings and an oscillator: regular (a possible turn) and hidden (a possible continuation). */
export function findDivergences(swings: Swing[], osc: number[], maxApart = 60): Divergence[] {
  const out: Divergence[] = [];
  for (const kind of ['low', 'high'] as const) {
    const list = swings.filter((s) => s.kind === kind).sort((x, y) => x.index - y.index);
    for (let i = 1; i < list.length; i++) {
      const a = list[i - 1], b = list[i], oa = osc[a.index], ob = osc[b.index];
      if (b.index - a.index > maxApart || !Number.isFinite(oa) || !Number.isFinite(ob) || oa === ob || a.price === b.price) continue;
      const priceUp = b.price > a.price, oscUp = ob > oa;
      if (priceUp === oscUp) continue;
      const knownIndex = b.confirmedIndex;
      if (kind === 'low') out.push({ kind: priceUp ? 'hidden' : 'regular', direction: 'up', a, b, knownIndex });
      else out.push({ kind: priceUp ? 'regular' : 'hidden', direction: 'down', a, b, knownIndex });
    }
  }
  return out.sort((x, y) => x.knownIndex - y.knownIndex);
}

export interface TdCount { index: number; phase: 'setup' | 'countdown'; side: 'buy' | 'sell'; count: number }
/**
 * TD Sequential: a setup counts 9 closes in a row beyond the close 4 candles earlier; a countdown then counts 13 closes at or beyond the low/high 2 earlier.
 * The setup's ninth candle may itself be the countdown's first, and the 13 waits until its low (high) is at or beyond the close of the countdown's eighth candle.
 */
export function tdSequential(c: Candle[]): TdCount[] {
  const out: TdCount[] = [];
  let buy = 0, sell = 0, cd: { side: 'buy' | 'sell'; n: number; eighth: number } | null = null;
  for (let i = 4; i < c.length; i++) {
    buy = c[i].close < c[i - 4].close ? buy + 1 : 0;
    sell = c[i].close > c[i - 4].close ? sell + 1 : 0;
    if (buy >= 1 && buy <= 9) out.push({ index: i, phase: 'setup', side: 'buy', count: buy });
    if (sell >= 1 && sell <= 9) out.push({ index: i, phase: 'setup', side: 'sell', count: sell });
    // a finished setup starts a new countdown, and cancels one the other way
    if (buy === 9) cd = { side: 'buy', n: 0, eighth: 0 };
    if (sell === 9) cd = { side: 'sell', n: 0, eighth: 0 };
    if (cd) {
      const down = cd.side === 'buy', ready = cd.n < 12 || (down ? c[i].low <= cd.eighth : c[i].high >= cd.eighth);
      if (ready && (down ? c[i].close <= c[i - 2].low : c[i].close >= c[i - 2].high)) {
        cd.n++; if (cd.n === 8) cd.eighth = c[i].close;
        out.push({ index: i, phase: 'countdown', side: cd.side, count: cd.n });
        if (cd.n === 13) cd = null;
      }
    }
  }
  return out;
}
