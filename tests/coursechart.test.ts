import { expect, it } from 'vitest';
import { LESSONS } from '../shared/course';
import { readMarket } from '../shared/coursechart';
import type { Candle } from '../shared/types';

/** Made-up days along a path of turning points, 20 days apart. */
const walk = (pts: number[]): Candle[] => pts.slice(1).flatMap((b, k) => Array.from({ length: 20 }, (_, i) => { const a = pts[k], o = a + ((b - a) * i) / 20, c = a + ((b - a) * (i + 1)) / 20; return { time: (k * 20 + i) * 86400, open: o, close: c, high: Math.max(o, c) + 0.3, low: Math.min(o, c) - 0.3, volume: 1 }; }));
const weeks = (d: Candle[]) => Array.from({ length: Math.floor(d.length / 5) }, (_, i) => { const w = d.slice(i * 5, i * 5 + 5); return { time: w[0].time, open: w[0].open, close: w[4].close, high: Math.max(...w.map((x) => x.high)), low: Math.min(...w.map((x) => x.low)), volume: 5 }; });

it('a climbing market reads as up, with higher highs and higher lows, highs and lows in turn', () => {
  const d = walk([100, 110, 105, 116, 110, 122, 116, 129]), r = readMarket(d, weeks(d), 1, 'UTC')!; expect(r.way).toBe('up'); const t = r.turns.slice(0, -1);
  for (let i = 1; i < t.length; i++) expect(t[i].high).toBe(!t[i - 1].high); expect(t.slice(-3).map((x) => x.name)).toEqual(['Higher low', 'Higher high', 'Higher low']);
  expect(r.turns.at(-1)).toMatchObject({ name: 'Now', price: r.now });
});
it('a falling market is the mirror image', () => { const d = walk([129, 116, 122, 110, 116, 105, 110, 97]), r = readMarket(d, weeks(d), 1, 'UTC')!; expect(r.way).toBe('down'); expect(r.turns.slice(0, -1).slice(-3).map((x) => x.name)).toEqual(['Lower high', 'Lower low', 'Lower high']); });
it('floors are below price, ceilings above, and the stops sit beyond them', () => {
  const d = walk([105, 110, 100, 110, 100, 110, 100, 110, 100, 105]), r = readMarket(d, weeks(d), 1, 'UTC')!; expect(r.up!).toBeGreaterThan(r.now); expect(r.dn!).toBeLessThan(r.now); expect(Math.abs(r.up! - 110)).toBeLessThan(1); expect(Math.abs(r.dn! - 100)).toBeLessThan(1); expect(r.buyStop!).toBeLessThan(r.dn!); expect(r.sellStop!).toBeGreaterThan(r.up!);
});
it('too short a history says so, and the biggest days are in view', () => { const d = walk([100, 110, 105, 116, 110, 122]); expect(readMarket(d.slice(0, 50), [], 1, 'UTC')).toBeNull(); const r = readMarket(d, weeks(d), 1, 'UTC')!; for (const t of r.biggest) expect(d.findIndex((c) => c.time === t)).toBeGreaterThanOrEqual(d.length - r.view); });
it('every teaching step has a picture', () => { for (const l of LESSONS) for (const s of l.steps) if (s.kind === 'say') expect(s.pic).toBeTruthy(); });
