// Every model against an outside answer: NumPy and SciPy, working from the published formula in scripts/models-reference.py, on the same numbers.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { armsOf, badAverage, burstOf, calmOf, chanceAbove, drift, jumpsOf, kelly, oneSided, overlapCorr, proofOf, strengths, themesOf, treeOf, wildFit } from '../shared/models';
import type { Candle } from '../shared/types';

const R = JSON.parse(readFileSync('tests/models-reference.json', 'utf8')) as any;
const corrOf = (x: number[][]) => { const z = x.map((s) => { const m = s.reduce((a, b) => a + b, 0) / s.length, d = Math.sqrt(s.reduce((a, b) => a + (b - m) ** 2, 0)); return s.map((v) => (v - m) / d); }); return z.map((a) => z.map((b) => a.reduce((s, v, i) => s + v * b[i], 0))); };
describe('the models against NumPy and SciPy', () => {
  it('1 Hawkes: finds the same knock-on size, and the same usual chance', () => { const b = burstOf(R.hawkes.e)!; expect(Math.abs(b.brings - R.hawkes.branch)).toBeLessThan(0.05); expect(Math.abs(b.usual - R.hawkes.usual)).toBeLessThanOrEqual(1); });
  it('2 Hayashi-Yoshida: the same correlation at every shift', () => { for (const [k, v] of Object.entries(R.overlap.at)) expect(overlapCorr(R.overlap.a, R.overlap.b, Number(k)), `shift ${k}`).toBeCloseTo(v as number, 9); });
  it('4 VPIN: the same one-sidedness and side', () => { const c: Candle[] = R.vpin.close.map((x: number, i: number) => ({ time: R.vpin.t0 + i * 3600, open: x, high: x, low: x, close: x, volume: R.vpin.vol[i] })), v = oneSided(c)!, s = R.vpin.by.sample; expect(Math.abs(v.value - s.value)).toBeLessThanOrEqual(0.51); expect(v.side).toBe(s.net > 0.05 ? 'buying' : s.net < -0.05 ? 'selling' : 'even'); expect(Math.abs(v.n - s.n)).toBeLessThanOrEqual(1); });
  it('5 chance above a price: Black and Scholes', () => { for (const [p, l, s, want] of R.above) expect(chanceAbove(p, l, s)).toBeCloseTo(want, 5); });
  it('6 GARCH: within a step of the maximum-likelihood answer, and the same size today', () => { const v = wildFit(R.garch.r), c = calmOf(R.garch.r)!; expect(Math.abs(v.a - R.garch.a)).toBeLessThan(0.02); expect(Math.abs(v.a + v.b - R.garch.keep)).toBeLessThan(0.02); expect(Math.abs(c.now / R.garch.now - 1)).toBeLessThan(0.05); expect(c.normal).toBeCloseTo(R.garch.normal, 5); });
  it('7 Merton: the same worst day in a hundred', () => { const j = jumpsOf(R.jumps.r)!, today = j.plain / 2.3263, normal = Math.sqrt(wildFit(R.jumps.r, 9).base); /* the app gives the worst day from today, so it is put back to an ordinary day before comparing */ expect(Math.abs(((j.worst / today) * normal) / R.jumps.worst - 1)).toBeLessThan(0.03); });
  it('8 Gaussian process: the textbook forecast and doubt', () => { const f = drift(R.gp.r)[4], w = R.gp.by.sample; expect(f.mid).toBeCloseTo(w.mid, 5); expect(f.own).toBeCloseTo(w.own, 5); expect(f.sd).toBeCloseTo(w.sd, 5); });
  it('9 Marchenko-Pastur: the same strengths, edge and count', () => { strengths(corrOf(R.themes.sets)).forEach((x, i) => expect(x).toBeCloseTo(R.themes.eig[i], 4)); const t = themesOf(R.themes.sets)!; expect(t.real).toBe(R.themes.real); expect(t.line).toBeCloseTo(R.themes.edge, 2); });
  it('10 spanning tree: the same links', () => { const t = treeOf(R.tree.corr.map((_: unknown, i: number) => String(i)), R.tree.corr)!; expect(t.links.map(([a, b]) => [Math.min(a, b), Math.max(a, b)]).sort((x, y) => x[0] - y[0] || x[1] - y[1])).toEqual(R.tree.links); });
  it('12 Kelly: the share that really grows fastest', () => { for (const [p, k, f] of R.kelly) expect(kelly(p, k)).toBeCloseTo(f, 4); });
  it('13 Thompson: the exact odds, within sampling error', () => { const a = armsOf(R.thompson.groups.map(([won, n]: number[], i: number) => ({ name: String(i), won, n }))); expect(Math.abs(a.find((x) => x.name === '0')!.share - R.thompson.first)).toBeLessThan(3); });
  it('14 CVaR: the same average of the worst', () => { expect(badAverage(R.cvar.r)).toBeCloseTo(R.cvar.value, 8); });
  it('15 Wald: the same running score and limit', () => { const p = proofOf(R.wald.x.map((r: number, i: number) => ({ r, at: i * 86400 })))!; expect(p.limit).toBeCloseTo(R.wald.limit, 2); p.line.forEach((x, i) => expect(Math.abs(x - R.wald.by.sample[i])).toBeLessThan(0.006)); expect(p.line.length).toBeGreaterThan(9); });
});
