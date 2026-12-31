import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { aggregate } from '../shared/timeframes';
import { levelFact, leansAgainst, pastLines, spotOdds, study, visitsTo, type Bars, type LineSet } from '../shared/historysays';

const T0 = Date.UTC(2022, 0, 3) / 1000;
/** Hourly candles, 24 a day, from a random walk. `pull` nudges each step (used to plant a real effect). */
function walk(n: number, seed: number, pull: (p: number, i: number) => number = () => 0): Candle[] {
  let s = seed; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; }, g = () => r() + r() + r() + r() - 2; let p = 1000; const out: Candle[] = [];
  for (let i = 0; i < n; i++) { const open = p; let h = p, l = p; for (let k = 0; k < 12; k++) { p += g() * 0.9 + pull(p, i); h = Math.max(h, p); l = Math.min(l, p); } out.push({ time: T0 + i * 3600, open, high: h, low: l, close: p, volume: 1 }); }
  return out;
}
const bars = (h1: Candle[]): Bars => ({ h1, h4: aggregate(h1, '4h'), D: aggregate(h1, 'D'), W: aggregate(h1, 'W') });
const c = (time: number, open: number, high: number, low: number, close: number): Candle => ({ time, open, high, low, close, volume: 1 });

describe('what history says', () => {
  it('counts a visit once and says how it ended', () => {
    const flat = (i: number) => c(T0 + i * 3600, 105, 106, 104, 105), h = Array.from({ length: 400 }, (_, i) => flat(i));
    h[100] = c(h[100].time, 105, 105, 100.5, 102); h[101] = c(h[101].time, 102, 103, 100.4, 102); h[102] = c(h[102].time, 102, 107, 102, 106); // reaches 101 (line 100 + 0.1 day), then +5
    h[200] = c(h[200].time, 105, 105, 95.5, 96); for (let i = 201; i < 400; i++) h[i] = c(h[i].time, 96, 97, 95.8, 96); // straight through
    const p = { sets: [{ from: 1, lines: [{ price: 100, tf: 'D' as const }] }] as LineSet[], units: h.map(() => 10), trends: h.map(() => 'up' as const) }, v = visitsTo('intraday', h, p);
    expect(v.map((x) => [x.at, x.side, x.from, x.end])).toEqual([[100, 'support', 101, 'turned'], [200, 'support', 101, 'through']]); expect(v[0].away).toBeCloseTo((100 * 6) / 101, 5);
  });
  it('never uses a line before the candles that made it had finished', async () => {
    const b = bars(walk(6000, 5)), a = await pastLines('intraday', b), cut = 4000, t = b.h1[cut].time;
    const early = await pastLines('intraday', { h1: b.h1.slice(0, cut), h4: b.h4.filter((x) => x.time + 14400 <= t), D: b.D.filter((x) => x.time + 86400 <= t), W: b.W.filter((x) => x.time + 604800 <= t) });
    expect(early.sets.length).toBeGreaterThan(100); expect(a.sets.slice(0, early.sets.length)).toEqual(early.sets); expect(a.units.slice(0, cut)).toEqual(early.units);
  });
  it('finds nothing special in random prices', async () => {
    let turned = 0, n = 0, mt = 0, mn = 0, loud = 0, asked = 0;
    for (const seed of [3, 17, 29, 41, 59, 83]) { const s = (await study('intraday', bars(walk(9000, seed))))!; for (const v of s.real) { n++; if (v.end === 'turned') turned++; } for (const v of s.made) { mn++; if (v.end === 'turned') mt++; }
      for (const side of ['above', 'below'] as const) { const f = levelFact(s, { price: side === 'above' ? 1010 : 990, tf: 'D' }, 1000, 40, 'up', T0, 1, 'UTC'); asked++; if (f.verdict === 'more' || f.verdict === 'less') loud++; } }
    expect(n).toBeGreaterThan(300); expect(Math.abs(turned / n - mt / mn)).toBeLessThan(0.06); expect(loud).toBeLessThanOrEqual(2); expect(asked).toBe(12);
  });
  it('sees it when price really does turn at its lines', async () => {
    // hidden walls every 40 points push price back from whichever side it comes. Only the lines that landed on a wall should stand out
    const s = (await study('intraday', bars(walk(9000, 11, (p) => { const d = (((p % 40) + 40) % 40) - 20; return Math.abs(d) < 2.5 ? Math.sign(d) * 0.35 : 0; }))))!, share = (v: { end: string }[]) => v.filter((x) => x.end === 'turned').length / v.length;
    const onWall = s.real.filter((v) => { const L = v.from + (v.side === 'support' ? -1 : 1) * 0.1 * v.unit; return Math.abs((((L % 40) + 40) % 40) - 20) < 4; }); expect(onWall.length).toBeGreaterThan(40);
    expect(share(onWall)).toBeGreaterThan(0.95); expect(share(s.made)).toBeLessThan(0.6);
    const f = levelFact({ ...s, real: onWall }, { price: 990, tf: 'D' }, 1000, 40, 'flat', T0, 1, 'UTC'); expect([f.verdict, f.favours]).toEqual(['more', 'up']); expect(f.compare).toMatch(/bigger gap than luck/);
  });
  it('drops conditions in a fixed order and says when there are too few', async () => {
    const s = (await study('intraday', bars(walk(9000, 3))))!, none = { ...s, real: s.real.slice(0, 8) }, f = levelFact(none, { price: 990, tf: '4h' }, 1000, 40, 'down', T0, 1, 'UTC');
    expect(f.verdict).toBe('few'); expect(f.bar).toBeUndefined(); expect(f.text).toMatch(/too few to say anything/); expect(f.favours).toBeUndefined();
  });
  it('tests a planned trade from past visits, stop counted first', async () => {
    const s = (await study('intraday', bars(walk(9000, 3))))!, line = [{ price: 1000, tf: 'D' as const }], even = spotOdds(s, line, 'up', 40, { side: 'buy', entry: 1003, stop: 20, target: 20 }, 1, 'UTC')!, far = spotOdds(s, line, 'up', 40, { side: 'buy', entry: 1003, stop: 20, target: 60 }, 1, 'UTC')!;
    expect(even.n).toBeGreaterThanOrEqual(30); expect(even.target!.k + even.stop!.k + even.neither!.k).toBe(even.n); expect(far.target!.k).toBeLessThan(even.target!.k);
    expect(spotOdds(s, line, 'up', 40, { side: 'buy', entry: 1030, stop: 20, target: 20 }, 1, 'UTC')).toBeNull(); expect(spotOdds(s, line, 'up', 40, { side: 'buy', entry: 1003, stop: 1, target: 20 }, 1, 'UTC')).toBeNull();
  });
  it('warns only when a fact clearly leans the other way', () => {
    const f = (favours?: 'up' | 'down') => ({ id: 'support' as const, title: 'T', text: '', compare: 'C', verdict: 'less' as const, trust: 'ok' as const, n: 90, favours });
    expect(leansAgainst({ symbol: 'A', tf: '1h', at: 0, facts: [f('down'), f()] }, 'long')).toEqual(['History leans against this long. T: C']); expect(leansAgainst({ symbol: 'A', tf: '1h', at: 0, facts: [f('down'), f()] }, 'short')).toEqual([]);
  });
});
