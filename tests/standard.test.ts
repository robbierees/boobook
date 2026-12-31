import { describe, expect, it } from 'vitest';
import { RCI } from 'trading-signals';
import { defaultParams, type IndicatorPlugin } from '../shared/indicators/api';
import type { Candle } from '../shared/types';
import * as S from '../shared/indicators/standard';
import { PIVOT_KINDS, pivotSet } from '../shared/indicators/plugins/pivots';

// The batch of standard indicators in shared/indicators/standard.ts: against sums done another way, and never using a later candle.
let p = 5000, seed = 7; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const c: Candle[] = Array.from({ length: 1100 }, (_, i) => { const o = p; p += (rnd() - 0.5 + 0.1 * Math.sin(i / 50)) * 30; return { time: 1700006400 + i * 900, open: o, high: Math.max(o, p) + rnd() * 9, low: Math.min(o, p) - rnd() * 9, close: p, volume: 50 + Math.round(rnd() * 500) }; });
const v = c.map((k) => k.close), session = { tz: 'UTC', open: '00:00', close: '24:00' }, last = (a: number[]) => a[a.length - 1];
const run = async (id: string, candles = c) => { const pl = (await import(`../shared/indicators/plugins/${id}.ts`)).default as IndicatorPlugin; return pl.compute({ symbol: 'T', tf: '15m', candles, params: defaultParams(pl), other: () => [], session }); };
const LINES = ['aroon-osc', 'bb-trend', 'chop-zone', 'envelope', 'hist-vol', 'lsma', 'median-bands', 'net-volume', 'special-k', 'rci-ribbon', 'smi-ergodic', 'trend-strength', 'woodies-cci', 'tech-rating', 'ma-cross', 'twap', 'ts-kst', 'ts-smi', 'ts-kvo', 'ts-trix', 'ts-dpo', 'ts-mcginley', 'ts-rel-vol-index', 'chandelier'];

describe('standard indicators', () => {
  for (const id of LINES) it(`${id}: a finished candle's value never changes when more candles arrive`, async () => {
    const early = await run(id, c.slice(0, 900)), late = await run(id); let n = 0;
    for (const l of early.lines!) { const m = late.lines!.find((x) => x.name === l.name)!, at = new Map(m.points.map((q) => [q.time, q.value])); for (const q of l.points) { n++; expect(at.get(q.time)).toBeCloseTo(q.value, 8); } }
    expect(n).toBeGreaterThan(20);
  });
  it('rank correlation agrees with the library', () => {
    const r = new RCI(30); let lib: number | null = null; for (const x of v) lib = r.add(x);
    expect(last(S.rci(v, 30))).toBeCloseTo(lib!, 6);
  });
  it('trend strength is the correlation of price with time', () => {
    const up = Array.from({ length: 20 }, (_, i) => 100 + 3 * i); expect(last(S.trendStrength(up, 14))).toBeCloseTo(1, 9); expect(last(S.trendStrength(up.map((x) => -x), 14))).toBeCloseTo(-1, 9);
    const w = v.slice(-14), my = w.reduce((a, b) => a + b) / 14; let xy = 0, xx = 0, yy = 0; w.forEach((y, k) => { xy += (k - 6.5) * (y - my); xx += (k - 6.5) ** 2; yy += (y - my) ** 2; });
    expect(last(S.trendStrength(v, 14))).toBeCloseTo(xy / Math.sqrt(xx * yy), 9);
  });
  it('historical volatility, by hand on four moves', () => {
    const m = [0.01, -0.02, 0.03, 0.02], q = m.reduce((a, x) => [...a, last(a) * Math.exp(x)], [100]), sd = Math.sqrt((0 ** 2 + 0.03 ** 2 + 0.02 ** 2 + 0.01 ** 2) / 4);
    expect(last(S.histVol(q, 4, 365))).toBeCloseTo(100 * sd * Math.sqrt(365), 6);
  });
  it('the pivot methods, by hand on open 95, high 110, low 90, close 100, next open 104', () => {
    const at = (k: string) => pivotSet(k, 95, 110, 90, 100, 104); expect(PIVOT_KINDS.length).toBe(5);
    expect(at('Fibonacci').R1).toBeCloseTo(107.64, 6); expect(at('Fibonacci').S2).toBeCloseTo(87.64, 6);
    expect(at('Woodie')).toMatchObject({ P: 102, R1: 114, S1: 94, R2: 122, S2: 82 });
    expect(at('Camarilla').R3).toBeCloseTo(105.5, 6); expect(at('Camarilla').S1).toBeCloseTo(98.1667, 3);
    expect(at('DeMark')).toEqual({ P: 102.5, R1: 115, S1: 95 }); // closed above its open: twice the high
  });
  it('fractals and pivots stand out from their neighbours, and equal highs count once', () => {
    const bar = (h: number, l: number, i: number): Candle => ({ time: i, open: l, high: h, low: l, close: h, volume: 1 });
    const one = [5, 6, 9, 9, 7, 6, 5].map((h, i) => bar(h, h - 2, i)); expect(S.fractals(one).filter((f) => f.high)).toEqual([{ index: 3, high: true }]);
    for (const f of S.pivotPoints(c, 10)) { const w = c.slice(f.index - 10, f.index + 11); expect(f.price).toBe(f.high ? Math.max(...w.map((k) => k.high)) : Math.min(...w.map((k) => k.low))); }
  });
  it('the zigzag turns every time, by at least the size asked for, and settled legs stay put', () => {
    const z = S.zigzag(c, 5, () => 0.01), e = S.zigzag(c.slice(0, 900), 5, () => 0.01); expect(z.length).toBeGreaterThan(4);
    for (let i = 1; i < z.length; i++) { expect(z[i].high).toBe(!z[i - 1].high); expect(Math.abs(z[i].price / z[i - 1].price - 1)).toBeGreaterThanOrEqual(0.01); }
    expect(z.slice(0, e.length - 1)).toEqual(e.slice(0, -1));
  });
  it('the technical rating stays between -1 and 1 and sides with a clean trend', () => {
    const r = S.ratings(c); for (const x of r.all) if (Number.isFinite(x)) expect(Math.abs(x)).toBeLessThanOrEqual(1);
    const up = Array.from({ length: 300 }, (_, i) => ({ time: i, open: 100 + i, high: 101.5 + i, low: 99.5 + i, close: 101 + i, volume: 1 })); expect(last(S.ratings(up).averages)).toBeCloseTo(13 / 15, 9); // the Hull average sits exactly on a straight line and Ichimoku wants a dip, so neither votes
  });
  it('the regression channel fits a straight line exactly', () => {
    const r = S.regressionChannel(Array.from({ length: 50 }, (_, i) => 10 + 2 * i), 50)!; expect(r.from).toBeCloseTo(10, 9); expect(r.to).toBeCloseTo(108, 9); expect(r.dev).toBeCloseTo(0, 9); expect(r.r).toBeCloseTo(1, 9);
  });
});
