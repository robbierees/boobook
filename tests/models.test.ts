// Every model is given data made with a known answer, and has to find that answer. Then data with nothing in it, where it has to say so.
import { describe, expect, it } from 'vitest';
import { armsOf, badAverage, bell, bigCandles, burstOf, calmOf, chanceAbove, finishOf, forecastOf, gaussian, growthAt, jumpsOf, kelly, leadOf, oneSided, overlapCorr, proofOf, seeded, strengths, themesOf, treeOf } from '../shared/models';
import type { Candle } from '../shared/types';

const flat = (time: number, close: number, volume = 100, open = close): Candle => ({ time, open, high: Math.max(open, close), low: Math.min(open, close), close, volume });
/** Changes whose size wanders like a real market's, with known settings. */
const garch = (n: number, a: number, b: number, base: number, seed = 1, jump = 0, jumpSize = 0) => { const rnd = seeded(seed); let v = base; return Array.from({ length: n }, () => { const x = Math.sqrt(v) * gaussian(rnd); v = base * (1 - a - b) + a * x * x + b * v; return x + (rnd() < jump ? (rnd() < 0.5 ? -1 : 1) * jumpSize * Math.sqrt(v) : 0); }); };

describe('the bell curve', () => { it('matches the printed tables', () => { for (const [z, p] of [[0, 0.5], [1, 0.841345], [1.96, 0.975002], [-2.3263, 0.01], [3, 0.99865]]) expect(bell(z)).toBeCloseTo(p, 5); }); });

describe('1 Hawkes', () => {
  const make = (branch: number, fade: number, rate: number, n = 9000) => { const rnd = seeded(5); let s = rate / (1 - fade); return Array.from({ length: n }, () => { const l = rate * (1 - branch) + branch * (1 - fade) * s, e = rnd() < 1 - Math.exp(-l) ? 1 : 0; s = fade * s + e; return e; }); };
  it('finds how much each big candle brings on', () => { const b = burstOf(make(0.6, 0.75, 0.12))!; expect(b.brings).toBeGreaterThan(0.42); expect(b.brings).toBeLessThan(0.75); expect(b.better).toBe(true); });
  it('finds nothing in random candles', () => { const rnd = seeded(8), b = burstOf(Array.from({ length: 9000 }, () => (rnd() < 0.12 ? 1 : 0)))!; expect(b.brings).toBeLessThanOrEqual(0.1); expect(b.better).toBe(false); expect(Math.abs(b.now - b.usual)).toBeLessThan(6); });
  it('reads higher straight after a burst', () => { const e = make(0.6, 0.75, 0.12); expect(burstOf([...e, 1, 1, 1, 1])!.now).toBeGreaterThan(burstOf([...e, ...Array(30).fill(0)])!.now + 15); });
  it('does not call the usual busy open a burst', () => { const c = Array.from({ length: 96 * 30 }, (_, i) => { const s = i % 96 === 40 ? 10 : 1; return { ...flat(i * 900, 100), high: 100 + s, low: 100 }; }); expect(bigCandles(c).reduce((a, b) => a + b, 0)).toBe(0); });
});

describe('2 Hayashi-Yoshida', () => {
  const rnd = seeded(3), steps = Array.from({ length: 1500 }, () => gaussian(rnd) * 1e-3), path = (r: number[]) => { let p = 100; return r.map((x, i) => flat(i * 60, (p *= Math.exp(x)))); };
  const lead = path(steps), late = path(steps.map((_, i) => (steps[i - 3] ?? 0) + gaussian(rnd) * 5e-4));
  it('finds a three-minute lead, from both sides', () => { expect(leadOf('B', lead, late)!.minutes).toBe(3); expect(leadOf('A', late, lead)!.minutes).toBe(-3); });
  it('says no lead when they move together, or not at all', () => { expect(leadOf('B', lead, path(steps.map((x) => x + gaussian(rnd) * 5e-4)))!).toMatchObject({ minutes: 0 }); expect(leadOf('B', lead, path(steps.map(() => gaussian(rnd) * 1e-3)))!.minutes).toBe(0); });
  it('still works with minutes missing, which is what it is for', () => { const gap = (c: Candle[], k: number) => c.filter((_, i) => i % k !== 1); expect(overlapCorr(gap(lead, 3).map((c) => [c.time, c.close]), gap(lead, 4).map((c) => [c.time, c.close]))).toBeGreaterThan(0.85); });
});

describe('4 VPIN', () => {
  const rnd = seeded(4), walk = (push: (i: number) => number) => { let p = 1000; return Array.from({ length: 4000 }, (_, i) => flat(i * 900, (p += gaussian(rnd) + push(i)), 100)); };
  it('reads high when the end is all one way, and names the side', () => { const v = oneSided(walk((i) => (i > 3850 ? 2.5 : 0)))!; expect(v.rank).toBeGreaterThan(95); expect(v.side).toBe('buying'); expect(oneSided(walk((i) => (i > 3850 ? -2.5 : 0)))!.side).toBe('selling'); });
  it('stays inside 0 to 100', () => { const v = oneSided(walk(() => 0))!; expect(v.value).toBeGreaterThan(0); expect(v.value).toBeLessThan(100); });
});

describe('5, 6 and 7: size, chance and jumps', () => {
  it('recovers how fast wild spells fade, and the normal size', () => { const c = calmOf(garch(4000, 0.08, 0.88, 1.44))!; expect(c.normal).toBeGreaterThan(1.05); expect(c.normal).toBeLessThan(1.35); expect(c.half).toBeGreaterThan(9); expect(c.half).toBeLessThan(35); });
  it('moves back toward normal, from above and from below', () => { const r = garch(2000, 0.08, 0.88, 1), up = calmOf([...r, 5, -5, 5])!, dn = calmOf([...r, ...Array(60).fill(0.01)])!; expect(up.now).toBeGreaterThan(up.in5); expect(up.in5).toBeGreaterThan(up.in20); expect(up.in20).toBeGreaterThan(up.normal); expect(dn.now).toBeLessThan(dn.in20); });
  it('prices a yes-or-no share like the textbook', () => { expect(chanceAbove(100, 100, 1)).toBeCloseTo(0.498, 3); expect(chanceAbove(100, 101, 1)).toBeCloseTo(bell(-(Math.log(1.01) + 0.00005) / 0.01), 6); expect(chanceAbove(100, 90, 1)).toBeGreaterThan(0.999); });
  it('what it says is what happens, on days it was not fitted on', () => { const f = finishOf(garch(4000, 0.08, 0.88, 1, 9))!; expect(Math.abs(f.said - f.happened)).toBeLessThanOrEqual(3); expect(f.size[5] / f.size[1]).toBeGreaterThan(1.8); });
  it('counts the jumps that were put in, over ten made-up markets, and sees a worse day than a bell curve does', () => {
    const all = Array.from({ length: 10 }, (_, k) => jumpsOf(garch(3000, 0.05, 0.9, 1, k + 1, 0.02, 6))!), avg = all.reduce((s, j) => s + j.perYear, 0) / 10; // 2 days in 100 is 5 a year
    expect(avg).toBeGreaterThan(4); expect(avg).toBeLessThan(6.5); expect(all.every((j) => j.past > j.promised)).toBe(true);
  }, 30_000); // heavy sums: a busy or slow computer needs longer than the usual 5 seconds
  it('agrees with a bell curve when there are no jumps', () => { const j = jumpsOf(garch(4000, 0.05, 0.9, 1, 6))!; expect(j.worst / j.plain).toBeGreaterThan(0.9); expect(j.worst / j.plain).toBeLessThan(1.12); });
});

describe('8 Gaussian process', () => {
  it('is unsure about a random market, and its band holds about 8 in 10', () => { const rnd = seeded(12), f = forecastOf(Array.from({ length: 600 }, () => gaussian(rnd)))!; expect(f.tests).toBe(60); expect(f.inside / f.tests).toBeGreaterThan(0.65); expect(f.inside / f.tests).toBeLessThan(0.93); });
  it('follows a strong steady drift, in the right direction', () => { const rnd = seeded(13), up = Array.from({ length: 600 }, (_, i) => 1.5 * Math.sin(i / 40) + 0.5 * gaussian(rnd)), end = up.slice(0, 460), f = forecastOf(end)!; expect(Math.sign(f.mid)).toBe(Math.sign(Math.sin(462 / 40))); expect(f.sure).toBe(true); });
});

describe('9 and 10: links between markets', () => {
  it('gets the strengths of a table right', () => { const e = strengths([[2, 1, 0], [1, 2, 0], [0, 0, 5]]); expect(e[0]).toBeCloseTo(5); expect(e[1]).toBeCloseTo(3); expect(e[2]).toBeCloseTo(1); });
  it('finds two hidden themes among forty markets, and none in noise', () => {
    const rnd = seeded(21), T = 250, f = [0, 1].map(() => Array.from({ length: T }, () => gaussian(rnd))), sets = Array.from({ length: 40 }, (_, i) => Array.from({ length: T }, (_, t) => 0.7 * f[i % 2][t] + 0.7 * gaussian(rnd)));
    expect(themesOf(sets)!.real).toBe(2); expect(themesOf(Array.from({ length: 40 }, () => Array.from({ length: T }, () => gaussian(rnd))))!.real).toBeLessThanOrEqual(1);
  });
  it('joins the closest markets with the fewest links', () => { const t = treeOf(['A', 'B', 'C', 'D'], [[1, 0.9, 0.2, 0.1], [0.9, 1, 0.8, 0.3], [0.2, 0.8, 1, 0.7], [0.1, 0.3, 0.7, 1]])!; expect(t.links.map((l) => l[2]).sort()).toEqual([0.7, 0.8, 0.9]); expect(t.average).toBe(0.5); });
});

describe('12 to 15: your trades', () => {
  it('Kelly matches the formula, is the best point, and past double it drains', () => { expect(kelly(0.5, 2)).toBeCloseTo(0.25); expect(kelly(0.3, 2)).toBe(0); const g = (f: number) => growthAt(0.5, 2, f); expect(g(0.25)).toBeGreaterThan(g(0.2)); expect(g(0.25)).toBeGreaterThan(g(0.3)); expect(g(0.51)).toBeLessThan(0); });
  it('Thompson favours a clear winner and splits a tie', () => { const a = armsOf([{ name: 'good', won: 60, n: 100 }, { name: 'poor', won: 30, n: 100 }]); expect(a[0]).toMatchObject({ name: 'good' }); expect(a[0].share).toBeGreaterThan(97); expect(armsOf([{ name: 'x', won: 20, n: 40 }, { name: 'y', won: 20, n: 40 }])[0].share).toBeLessThan(56); });
  it('CVaR is the plain average of the worst one in twenty', () => { expect(badAverage(Array.from({ length: 200 }, (_, i) => i - 100))).toBeCloseTo(95.5); expect(badAverage([1, 2, 3])).toBeNull(); });
  it('Wald: wrong about as rarely as it promises, both ways', () => {
    const run = (edge: number, seed: number) => { const rnd = seeded(seed); return proofOf(Array.from({ length: 900 }, (_, i) => ({ r: edge + 1.3 * gaussian(rnd), at: i * 86400 })))!.verdict; }, many = (edge: number) => Array.from({ length: 200 }, (_, k) => run(edge, k + 1));
    expect(many(0).filter((v) => v === 'real').length / 200).toBeLessThan(0.09); expect(many(0.2).filter((v) => v === 'real').length / 200).toBeGreaterThan(0.9);
  });
  it('Wald will not judge a handful of trades', () => { expect(proofOf(Array.from({ length: 20 }, (_, i) => ({ r: 2, at: i * 86400 })))).toBeNull(); });
});
