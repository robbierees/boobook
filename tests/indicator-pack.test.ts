import { describe, expect, it } from 'vitest';
import * as x from '../shared/indicators/extra';
import { defaultParams, type IndicatorPlugin } from '../shared/indicators/api';
import type { Candle } from '../shared/types';

const bar = (i: number, o: number, h: number, l: number, cl: number, v = 10): Candle => ({ time: 1_700_000_000 + i * 900, open: o, high: h, low: l, close: cl, volume: v });
const rising = Array.from({ length: 120 }, (_, i) => bar(i, 100 + i, 101.5 + i, 99.5 + i, 101 + i));
const flat = Array.from({ length: 120 }, (_, i) => bar(i, 100, 101, 99, 100));
function walk(n: number, seed = 5): Candle[] {
  let s = seed, p = 100; const out: Candle[] = [];
  const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
  for (let i = 0; i < n; i++) { const o = p; p += (r() - 0.5) * 2; out.push(bar(i, o, Math.max(o, p) + r(), Math.min(o, p) - r(), p, 5 + Math.floor(r() * 20))); }
  return out;
}
const last = <T,>(v: T[]): T => v[v.length - 1];
const cl = (c: Candle[]) => c.map((k) => k.close);

describe('extra indicators: known answers', () => {
  it('averages of a flat price are that price', () => {
    for (const v of [x.dema(cl(flat), 10), x.tema(cl(flat), 10), x.kama(cl(flat), 10), x.vwma(flat, 10)]) expect(last(v)).toBeCloseTo(100, 9);
  });
  it('DEMA and TEMA have no lag on a straight line', () => {
    expect(last(x.dema(cl(rising), 10))).toBeCloseTo(220, 6);
    expect(last(x.tema(cl(rising), 10))).toBeCloseTo(220, 6);
  });
  it('rate of change is the plain percentage', () => { expect(last(x.roc([100, 110, 121], 2))).toBeCloseTo(21, 9); });
  it('Aroon reads 100 up and 0 down when every candle makes a new high', () => { const a = x.aroon(rising, 25); expect([last(a.up), last(a.down)]).toEqual([100, 0]); });
  it('a steady rise pins the momentum gauges at their top', () => {
    expect(last(x.tsi(cl(rising)))).toBeCloseTo(100, 6);
    expect(last(x.mfi(rising))).toBe(100);
    expect(last(x.ultimate(rising))).toBeGreaterThan(70);
    expect(last(x.vortex(rising).plus)).toBeGreaterThan(last(x.vortex(rising).minus));
    expect(last(x.awesome(rising))).toBeCloseTo((34 - 5) / 2, 9); // the two averages of a straight line sit 14.5 candles apart
  });
  it('trailing stops sit under a rising market', () => {
    const s = last(x.psar(rising)), ch = x.chandelier(rising), at = (v: number[]) => last(v);
    expect(s.dir).toBe(1);
    expect(s.value).toBeLessThan(last(rising).low);
    expect(at(ch.long)).toBeLessThan(last(rising).low);
    const hi = Math.max(...rising.slice(-22).map((k) => k.high)), lo = Math.min(...rising.slice(-22).map((k) => k.low)); expect(hi - at(ch.long)).toBeCloseTo(at(ch.short) - lo, 9); // the same distance from each end
  });
  it('on-balance volume adds on up closes and takes away on down closes', () => {
    const c = [bar(0, 10, 11, 9, 10, 5), bar(1, 10, 12, 10, 11, 7), bar(2, 11, 11, 9, 10, 3), bar(3, 10, 10, 10, 10, 9)];
    expect(x.obv(c)).toEqual([0, 7, 4, 4]);
  });
  it('money flow reads +1 when every candle closes on its high, and A/D adds the volume', () => {
    const c = Array.from({ length: 30 }, (_, i) => bar(i, 100, 102, 99, 102, 4));
    expect(last(x.cmf(c, 20))).toBeCloseTo(1, 9);
    expect(last(x.adLine(c))).toBeCloseTo(120, 9);
  });
  it('band width is four standard deviations over the average', () => {
    const v = [1, 2, 3, 4, 5], mean = 3, sd = Math.sqrt(2);
    expect(last(x.bbWidth(v, 5, 2))).toBeCloseTo((100 * 4 * sd) / mean, 9);
  });
  it('choppiness is low in a straight trend and high going sideways, and bounded gauges stay in bounds', () => {
    expect(last(x.choppiness(rising))).toBeLessThan(38.2);
    const c = walk(600);
    const side = Array.from({ length: 60 }, (_, i) => bar(i, 100, 101, 99, i % 2 ? 100.5 : 99.5));
    expect(last(x.choppiness(side))).toBeGreaterThan(61.8);
    const inside = (v: number[], lo: number, hi: number) => v.filter(Number.isFinite).every((k) => k >= lo - 1e-9 && k <= hi + 1e-9);
    expect(inside(x.stochRsi(cl(c)).k, 0, 100)).toBe(true);
    expect(inside(x.ultimate(c), 0, 100)).toBe(true);
    expect(inside(x.mfi(c), 0, 100)).toBe(true);
    expect(inside(x.connorsRsi(cl(c)), 0, 100)).toBe(true);
    expect(inside(x.cmf(c), -1, 1)).toBe(true);
    expect(inside(x.tsi(cl(c)), -100, 100)).toBe(true);
    expect(inside(x.aroon(c).up, 0, 100)).toBe(true);
  });
  it('a dead-flat market is in a squeeze with no momentum', () => {
    const quiet = Array.from({ length: 60 }, (_, i) => bar(i, 100, 100.5, 99.5, 100));
    const s = x.squeeze(quiet);
    expect(last(s.on)).toBe(true);
    expect(last(s.mom)).toBeCloseTo(0, 9);
  });
});

const NEW = ['dema', 'tema', 'kama', 'vwma', 'psar', 'aroon', 'vortex', 'chandelier', 'stoch-rsi', 'awesome', 'tsi', 'ultimate', 'fisher', 'roc', 'connors-rsi', 'wave-trend', 'squeeze', 'bb-width', 'choppiness', 'obv', 'mfi', 'cmf', 'ad-line'];
describe('extra indicators: nothing repaints', () => {
  const c = walk(500, 9), cut = 380;
  for (const id of NEW) it(`${id} gives the same past values with or without the candles that came later`, async () => {
    const p: IndicatorPlugin = (await import(`../shared/indicators/plugins/${id}.ts`)).default;
    expect(p.id).toBe(id);
    const run = (candles: Candle[]) => { const m = new Map<string, number>(); for (const l of p.compute({ symbol: 'US500', tf: '15m', candles, params: defaultParams(p), other: () => [], session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } }).lines || []) for (const pt of l.points) m.set(`${l.name}@${pt.time}`, pt.value); return m; };
    const part = run(c.slice(0, cut)), full = run(c);
    expect(part.size).toBeGreaterThan(50);
    for (const [k, v] of part) expect(full.get(k), k).toBeCloseTo(v, 8);
  });
});
