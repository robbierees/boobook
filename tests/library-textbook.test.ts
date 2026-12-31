import { describe, expect, it } from 'vitest';
import { defaultParams, type IndicatorPlugin } from '../shared/indicators/api';
import type { Candle } from '../shared/types';
import { textbook } from './textbook';
import killzones from '../shared/indicators/plugins/killzones';
import { profile } from '../shared/indicators/plugins/volume-profile';

// Every indicator that comes from a library, against the same indicator written again from its published definition
// (tests/textbook.ts). Long enough that the two ways of starting an average have washed out.
let p = 7000, seed = 11; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const candles: Candle[] = Array.from({ length: 3000 }, (_, i) => { const o = p; p += (rnd() - 0.5 + 0.12 * Math.sin(i / 60)) * 40; return { time: 1700000100 + i * 900, open: o, high: Math.max(o, p) + rnd() * 15, low: Math.min(o, p) - rnd() * 15, close: p, volume: 100 + Math.round(rnd() * 900) }; });
const T = textbook(candles), session = { tz: 'Australia/Sydney', open: '10:00', close: '16:00' };
/** Which published version ours is, for the ones that have more than one. */
const WHICH: Record<string, string[]> = {
  'ts-accel-bands': ['upper', 'middle', 'lower'], 'ts-adxr': ['ADX and 13 back'], 'ts-alligator': ['jaw', 'teeth', 'lips'], 'ts-chande-kroll': ['low side', 'high side'], 'ts-dpo': ['close less the average 11 back'], 'ts-elder-ray': ['bullPower', 'bearPower'], 'ts-frama': ['of the middle price'], 'ts-gann-hilo': ['against the last average'], 'ts-gator': ['upper', 'lower'], 'ts-kvo': ['signed volume', 'signed volume signal'], 'ts-trix': ['of the logarithm, times 10,000'],
  'ts-laguerre-rsi': ['gamma 0.5'], 'ts-mama': ['mama', 'fama'], 'ts-qqe': ['rsiMa', 'trailingStop'], 'ts-rmi': ['14, 5 back'], 'ts-rvol': ['against the 20 before it'], 'ts-rwi': ['high, best of 2 to 14', 'low, best of 2 to 14'], 'ts-smi': ['10 3 3', '10 3 3 signal 3'], 'ts-kst': ['kst', 'signal'], 'ts-vhf': ['closes of 28, changes of 28'], 'ts-vidya': ['momentum over 14'], 'ts-waddah': ['trend', 'explosion', 'deadZone'],
};
describe('library indicators against their published definitions', () => {
  for (const id of Object.keys(T)) it(id, async () => {
    const pl = (await import(`../shared/indicators/plugins/${id}.ts`)).default as IndicatorPlugin;
    const lines = pl.compute({ symbol: 'T', tf: '15m', candles, params: defaultParams(pl), other: () => [], session }).lines!;
    const own = lines.map((l) => { const at = new Map(l.points.map((q) => [q.time, q.value])); return candles.slice(-200).map((c) => at.get(c.time) ?? NaN); });
    const near = (a: number[], b: number[]) => { const size = Math.max(...b.map(Math.abs)) || 1; return a.every((x, i) => Math.abs(x - b[i]) / size < 1e-6); };
    for (const k of WHICH[id] || [Object.keys(T[id])[0]]) expect(own.some((o) => near(o, T[id][k].slice(-200))), `${id}: no line equals "${k}"`).toBe(true);
    for (const [i, o] of own.entries()) expect(Object.values(T[id]).some((v) => near(o, v.slice(-200))), `${id}: line ${lines[i].title} is not in the definition`).toBe(true);
  });
});
describe('session boxes', () => {
  const day = (d: string) => { const s = Date.parse(`${d}T00:00:00Z`) / 1000 - 86400; return Array.from({ length: 192 }, (_, i) => ({ time: s + i * 900, open: i, high: i + 1, low: i - 1, close: i, volume: 1 })); };
  const at = (d: string, mode: number, label: string) => { const c = day(d), o = killzones.compute({ symbol: 'T', tf: '15m', candles: c, params: { ...defaultParams(killzones), mode: killzones.params[0].options![mode] }, other: () => [], session }), b = o.boxes!.filter((x) => x.label === label && x.from >= Date.parse(`${d}T00:00:00Z`) / 1000)[0], t = (x: number) => new Date(x * 1000).toISOString().slice(11, 16), inside = c.filter((k) => k.time >= b.from && k.time < b.to!); expect(b.top).toBe(Math.max(...inside.map((k) => k.high))); expect(b.bottom).toBe(Math.min(...inside.map((k) => k.low))); return `${t(b.from)} ${t(b.to!)}`; };
  it('sit on each city\'s own clock, summer and winter, and span the real high and low', () => {
    expect(at('2026-01-14', 0, 'London')).toBe('08:00 16:30'); expect(at('2026-07-15', 0, 'London')).toBe('07:00 15:30');
    expect(at('2026-01-14', 0, 'New York')).toBe('14:30 21:00'); expect(at('2026-07-15', 0, 'New York')).toBe('13:30 20:00');
    expect(at('2026-07-15', 0, 'Asia')).toBe('00:00 06:30'); // Tokyo, which has closed at 3:30pm since November 2024
    expect(at('2026-01-14', 1, 'NY KZ')).toBe('12:00 15:00'); expect(at('2026-07-15', 1, 'London KZ')).toBe('06:00 09:00');
  });
});
it('volume profile: the busiest price and the 70% band, worked out by hand', () => {
  const k = (low: number, high: number, volume: number) => ({ low, high, volume });
  // ten rows of 1 from 0 to 10; volume by row: 1 1 1 1 11 6 1 1 1 1 (25 in all, 70% = 17.5)
  const r = profile([k(0, 10, 10), k(4, 5, 10), k(5, 6, 5)], 10)!;
  expect(r.bins.map((x) => Math.round(x))).toEqual([1, 1, 1, 1, 11, 6, 1, 1, 1, 1]);
  expect(r.pocPrice).toBeCloseTo(4.5); expect(r.val).toBeCloseTo(4); expect(r.vah).toBeCloseTo(7);
});
