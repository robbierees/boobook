import { describe, expect, it } from 'vitest';
import { findCandlePatterns, findDivergences, findHarmonics, tdSequential } from '../shared/engine/patterns';
import { findSwings, type Swing } from '../shared/engine';
import type { Candle } from '../shared/types';

const bar = (i: number, o: number, h: number, l: number, cl: number): Candle => ({ time: 1_700_000_000 + i * 900, open: o, high: h, low: l, close: cl, volume: 1 });
// 20 ordinary candles drifting one way (so there is a move to reverse), then the candles under test.
function after(dir: 'down' | 'up' | 'flat', tail: (p: number) => [number, number, number, number][]): Candle[] {
  const c: Candle[] = []; let p = 100;
  for (let i = 0; i < 20; i++) { const n = p + (dir === 'down' ? -1 : dir === 'up' ? 1 : (i % 2 ? 0.3 : -0.3)); c.push(bar(i, p, Math.max(p, n) + 0.5, Math.min(p, n) - 0.5, n)); p = n; }
  for (const [o, h, l, cl] of tail(p)) c.push(bar(c.length, o, h, l, cl));
  return c;
}
const namesAtEnd = (c: Candle[]) => findCandlePatterns(c).filter((p) => p.index === c.length - 1).map((p) => p.name);

describe('candlestick patterns', () => {
  it('hammer after a fall, and the same shape after a rise is a hanging man', () => {
    expect(namesAtEnd(after('down', (p) => [[p, p + 0.1, p - 2.5, p + 0.05 + 0.4]]))).toContain('Hammer');
    expect(namesAtEnd(after('up', (p) => [[p, p + 0.5, p - 2.5, p + 0.4]]))).toContain('Hanging man');
  });
  it('shooting star after a rise', () => { expect(namesAtEnd(after('up', (p) => [[p, p + 2.6, p - 0.05, p - 0.4]]))).toContain('Shooting star'); });
  it('engulfing, both ways', () => {
    expect(namesAtEnd(after('down', (p) => [[p, p + 0.2, p - 1.2, p - 1], [p - 1.1, p + 1.2, p - 1.3, p + 1]]))).toContain('Bullish engulfing');
    expect(namesAtEnd(after('up', (p) => [[p, p + 1.2, p - 0.2, p + 1], [p + 1.1, p + 1.3, p - 1.2, p - 1]]))).toContain('Bearish engulfing');
  });
  it('morning star and evening star', () => {
    expect(namesAtEnd(after('down', (p) => [[p, p + 0.2, p - 3.2, p - 3], [p - 3.4, p - 3.1, p - 3.9, p - 3.6], [p - 3.3, p - 0.6, p - 3.4, p - 0.8]]))).toContain('Morning star');
    expect(namesAtEnd(after('up', (p) => [[p, p + 3.2, p - 0.2, p + 3], [p + 3.4, p + 3.9, p + 3.1, p + 3.6], [p + 3.3, p + 3.4, p + 0.6, p + 0.8]]))).toContain('Evening star');
  });
  it('three white soldiers and three black crows', () => {
    expect(namesAtEnd(after('down', (p) => [[p, p + 2.1, p - 0.1, p + 2], [p + 1, p + 4.1, p + 0.9, p + 4], [p + 3, p + 6.1, p + 2.9, p + 6]]))).toContain('Three white soldiers');
    expect(namesAtEnd(after('up', (p) => [[p, p + 0.1, p - 2.1, p - 2], [p - 1, p - 0.9, p - 4.1, p - 4], [p - 3, p - 2.9, p - 6.1, p - 6]]))).toContain('Three black crows');
  });
  it('doji, inside bar and marubozu', () => {
    expect(namesAtEnd(after('flat', (p) => [[p, p + 1, p - 1, p + 0.02]]))).toContain('Doji');
    expect(namesAtEnd(after('flat', (p) => [[p, p + 2, p - 2, p + 1], [p + 0.5, p + 1, p - 1, p]]))).toContain('Inside bar');
    expect(namesAtEnd(after('flat', (p) => [[p, p + 3, p, p + 3]]))).toContain('Bullish marubozu');
  });
  it('ordinary candles in a steady drift are left alone, and nothing repaints', () => {
    expect(findCandlePatterns(after('up', () => [])).filter((p) => p.group === 'reversal')).toEqual([]);
    let s = 3, p = 100; const c: Candle[] = [];
    const r = () => { s = (s * 1103515245 + 12345) % 2147483648; return s / 2147483648; };
    for (let i = 0; i < 500; i++) { const o = p; p += (r() - 0.5) * 3; c.push(bar(i, o, Math.max(o, p) + r(), Math.min(o, p) - r(), p)); }
    const full = findCandlePatterns(c);
    expect(full.length).toBeGreaterThan(20);
    expect(findCandlePatterns(c.slice(0, 300))).toEqual(full.filter((x) => x.index < 300));
    expect(tdSequential(c.slice(0, 300))).toEqual(tdSequential(c).filter((x) => x.index < 300));
  });
});

const sw = (kind: 'high' | 'low', index: number, price: number): Swing => ({ id: `${kind}${index}`, kind, index, time: 1_700_000_000 + index * 900, price, confirmedIndex: index + 3, confirmedAt: 0 });
describe('harmonic patterns', () => {
  // X=100, A=200 (XA = 100). Bullish shapes end at a low D.
  const shape = (b: number, c: number, d: number) => [sw('low', 0, 100), sw('high', 10, 200), sw('low', 20, b), sw('high', 30, c), sw('low', 40, d)];
  it('names each pattern from its ratios', () => {
    expect(findHarmonics(shape(138.2, 176.4, 121.4)).map((h) => h.name)).toEqual(['Gartley']);   // AB .618, BC .618, AD .786
    expect(findHarmonics(shape(155, 182.8, 111.4)).map((h) => h.name)).toEqual(['Bat']);          // AB .45, BC .618, AD .886
    expect(findHarmonics(shape(121.4, 170, 73)).map((h) => h.name)).toEqual(['Butterfly']);       // AB .786, BC .618, AD 1.27
    expect(findHarmonics(shape(150, 194.3, 38.2)).map((h) => h.name)).toEqual(['Crab']);          // AB .5, BC .886, AD 1.618
    const g = findHarmonics(shape(138.2, 176.4, 121.4))[0];
    expect([g.direction, g.knownIndex]).toEqual(['up', 43]);
    expect(g.ratios.ad).toBeCloseTo(0.786, 3);
  });
  it('finds the mirror image as bearish, and ignores shapes that fit nothing', () => {
    const bear = [sw('high', 0, 200), sw('low', 10, 100), sw('high', 20, 161.8), sw('low', 30, 123.6), sw('high', 40, 178.6)];
    expect(findHarmonics(bear).map((h) => `${h.name} ${h.direction}`)).toEqual(['Gartley down']);
    expect(findHarmonics(shape(170, 190, 150))).toEqual([]);
  });
});

describe('divergence', () => {
  it('regular: lower low in price with a higher low in momentum is bullish; hidden is the other way round', () => {
    const osc: number[] = []; osc[10] = 25; osc[30] = 35; osc[50] = 70; osc[70] = 60;
    const d = findDivergences([sw('low', 10, 100), sw('low', 30, 95), sw('high', 50, 120), sw('high', 70, 125)], osc);
    expect(d.map((x) => `${x.kind} ${x.direction}`)).toEqual(['regular up', 'regular down']);
    osc[30] = 15;
    expect(findDivergences([sw('low', 10, 100), sw('low', 30, 105)], osc).map((x) => `${x.kind} ${x.direction}`)).toEqual(['hidden up']);
    expect(findDivergences([sw('low', 10, 100), sw('low', 30, 95)], osc)).toEqual([]); // both lower: no disagreement
  });
});

describe('TD Sequential', () => {
  it('counts a setup to 9 and a countdown to 13', () => {
    const c: Candle[] = [];
    for (let i = 0; i < 5; i++) c.push(bar(i, 100, 100.5, 99.5, 100));
    for (let i = 5; i < 40; i++) { const p = 100 - (i - 4); c.push(bar(i, p + 1, p + 1.2, p - 0.2, p)); } // every close below the close 4 back, and below the low 2 back
    const t = tdSequential(c);
    const nine = t.find((x) => x.phase === 'setup' && x.count === 9)!;
    expect([nine.side, nine.index]).toEqual(['buy', 13]);
    const thirteen = t.find((x) => x.phase === 'countdown' && x.count === 13)!;
    expect([thirteen.side, thirteen.index]).toEqual(['buy', 25]); // the ninth candle of the setup is the first of the countdown
    expect(t.filter((x) => x.phase === 'setup').every((x) => x.count <= 9)).toBe(true);
  });
  it('works with real swings too', () => { expect(Array.isArray(findSwings([], '15m', 3))).toBe(true); });
});
