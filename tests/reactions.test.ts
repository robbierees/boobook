import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { levelFact, spotOdds, type Study } from '../shared/historysays';
import { REACT, reactionAt, reactionsTo, testsBefore } from '../shared/reactions';

// The level is 100, an average day 10, so the zone is 99 to 101. `flip` mirrors every candle about 100.
const R = REACT.intraday, T0 = Date.UTC(2026, 0, 5) / 1000;
type Q = [o: number, h: number, l: number, c: number];
const bars = (list: Q[], flip = false): Candle[] => list.map(([o, h, l, c], i) => (flip ? { time: T0 + i * 3600, open: 200 - o, high: 200 - l, low: 200 - h, close: 200 - c, volume: 1 } : { time: T0 + i * 3600, open: o, high: h, low: l, close: c, volume: 1 }));
const high = Array.from({ length: 30 }, (): Q => [104, 105, 103, 104]), low = Array.from({ length: 30 }, (): Q => [96, 97, 95, 96]);
const last = (l: Q[], flip = false) => { const c = bars(l, flip), r = reactionAt(c, c.length - 1, 100, 10, R); return r && [r.kind, r.dir]; };

describe('what price did at a level', () => {
  for (const flip of [false, true]) { const up = flip ? -1 : 1;
    it(`reads each reaction the way a trader does${flip ? ', upside down' : ''}`, () => {
      expect(last([...high, [102, 103, 99.5, 102.6]], flip)).toEqual(['rejection', up]);
      expect(last([...high, [104, 104.2, 100.5, 101.5]], flip)).toBeNull(); // dipped in and closed out, but falling with no wick to speak of
      expect(last([...high, [101.6, 101.9, 100.9, 101.8]], flip)).toBeNull(); // too small a candle for anyone to see
      expect(last([...high, [102, 103, 99.5, 100.5]], flip)).toBeNull(); // still in the zone: nothing is known yet
      expect(last([...high, [104, 104, 98, 98.5], [98.5, 102.5, 98, 102]], flip)).toEqual(['falsebreak', up]);
      expect(last([...low, [97, 103, 97, 102]], flip)).toEqual(['break', up]);
      expect(last([...low, [97, 103, 97, 102], [102, 105, 101.5, 104], [104, 104, 100.5, 101.5]], flip)).toEqual(['retest', up]);
      expect(last([...low, [97, 103, 97, 102], [102, 102.5, 100.8, 101.5]], flip)).toBeNull(); // the very next candle: price never left
      expect(last([...low, [97, 103, 97, 102], [102, 105, 101.5, 104], [104, 104, 100.5, 101.5], [102, 106, 102, 105], [105, 105, 100.5, 101.6]], flip)).toBeNull(); // only the first return is the retest
      expect(last([...low, [97, 103, 97, 102], [102, 105, 101.5, 104], ...high.slice(0, 3), [104, 104, 97, 98]], flip)).toEqual(['break', -up]); // the break failed after more than a moment
    }); }
  it('counts from the close, against the trade when one candle did both, and never looks ahead', () => {
    const c = bars([...high, [102, 103, 99.5, 102.6], [103, 108, 102, 107.7], ...high]), p = { sets: [{ from: 1, lines: [{ price: 100, tf: 'D' }] }], units: c.map(() => 10), trends: c.map(() => 'up' as const) };
    expect(reactionsTo(c, p, R).map((x) => [x.at, x.kind, x.from, x.end, x.plan, x.trend])).toEqual([[30, 'rejection', 102.6, 'worked', 'neither', 'with']]);
    const both = c.map((x, i) => (i === 31 ? { ...x, low: 97 } : x)); expect(reactionsTo(both, p, R)[0].end).toBe('failed');
    let s = 9; const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647, w: Q[] = []; let q = 100; for (let i = 0; i < 900; i++) { const o = q; q += (rnd() - 0.5) * 3 - (q - 100) * 0.02; w.push([o, Math.max(o, q) + rnd(), Math.min(o, q) - rnd(), q]); }
    const all = bars(w); let seen = 0; for (let i = 40; i < 900; i++) { const a = reactionAt(all, i, 100, 10, R); if (a) seen++; expect(reactionAt(all.slice(0, i + 1), i, 100, 10, R)).toEqual(a); } expect(seen).toBeGreaterThan(20);
  });
  it('says what price is doing now and how often the level was tested', () => {
    const s = { frame: 'intraday', since: T0, real: [], made: [], moves: [], plain: [], bars: [] } as Study, f = (l: Q[], price: number) => levelFact(s, { price: 100, tf: '4h' }, price, 10, bars(l), 1, 'UTC');
    expect(f([...high, [102, 103, 99.5, 102.6]], 102.6)).toMatchObject({ tag: 'Rejected', id: 'support', state: expect.stringMatching(/dipped into it and closed back above/) });
    expect(f([...high, [104, 104, 100.4, 100.6]], 100.6)).toMatchObject({ tag: 'In the zone', state: expect.stringMatching(/A touch is not a signal/) });
    expect(f(high, 104).tag).toBeUndefined(); expect(f(high, 104).often).toMatch(/^Not tested/);
    const few = levelFact({ ...s, moves: Array.from({ length: 30 }, (_, i) => ({ kind: 'rejection', dir: 1, end: i % 2 ? 'worked' : 'failed' })) as never }, { price: 100, tf: '4h' }, 102.6, 10, bars([...high, [102, 103, 99.5, 102.6]]), 1, 'UTC'); expect(few.compare).toMatch(/15 of 30.*Too few at made-up lines/); expect(few.compare).not.toMatch(/\?/);
    expect(f([...low, [97, 103, 97, 102]], 102)).toMatchObject({ tag: 'Broke up' });
    expect(f([...low, [97, 103, 97, 102], ...high.slice(0, 6)], 104)).toMatchObject({ state: expect.stringMatching(/closed above it 6 hours ago.*retest/) });
    expect(testsBefore(bars([...high, [102, 103, 99.5, 102], ...high, [102, 103, 99.5, 102], [102, 103, 99.5, 102], ...high]), 93, 100, 10, R)).toBe(2);
    const v = Array.from({ length: 40 }, (_, i) => ({ at: 2, time: T0 + i * 86400, side: i % 2 ? 'support' : 'resistance', big: false, trend: 'up', hours: 1, from: 100, unit: 10, end: 'neither', away: 0 })), t = { ...s, real: [...v, ...v], bars: bars([...high, ...high, ...high, ...high, ...high]) } as never, ask = (price: number) => spotOdds(t, [{ price: 100, tf: '4h' }], 'up', 10, { side: 'buy', entry: 101, stop: 6, target: 6 }, 1, 'UTC', { bars: bars([...high, [102, 103, 99.5, 102.6]]), price })!.text;
    expect(ask(102.6)).toMatch(/4-hour support 100.0. Price dipped into it/); expect(ask(96)).not.toMatch(/Price/); // price is below the line, so what it did there is not told from above
  });
});
