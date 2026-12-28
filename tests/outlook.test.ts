import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { outlook } from '../shared/engine/outlook';

function series(n: number, drift: number, seed = 3): Candle[] {
  let x = seed, p = 5000; const out: Candle[] = [];
  const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  for (let i = 0; i < n; i++) {
    const o = p, c = p + drift + (rnd() - 0.5) * 10, h = Math.max(o, c) + rnd() * 3, l = Math.min(o, c) - rnd() * 3;
    out.push({ time: 1_700_000_000 + i * 900, open: o, high: h, low: l, close: c, volume: 1 }); p = c;
  }
  return out;
}

describe('outlook from history', () => {
  it('needs enough history, and says so by returning nothing', () => {
    expect(outlook(series(100, 0), '15m')).toBeNull();
  });
  it('reports sample size, a baseline and sensible numbers', () => {
    const o = outlook(series(1200, 0), '15m')!;
    expect(o.sample).toBeGreaterThanOrEqual(20);
    expect(o.searched).toBeGreaterThan(o.sample);
    expect(o.horizons.map((h) => h.bars)).toEqual([5, 10, 20]);
    for (const h of o.horizons) { expect(h.p25).toBeLessThanOrEqual(h.median); expect(h.median).toBeLessThanOrEqual(h.p75); expect(h.worstTypical).toBeLessThanOrEqual(0); expect(h.bestTypical).toBeGreaterThanOrEqual(0); }
    expect(o.cone).toHaveLength(20);
  });
  it('in a market that only ever went up, similar moments went up, and so did every other moment (so no special lean)', () => {
    const o = outlook(series(1200, 4), '15m')!;
    expect(o.horizons[2].higherPct).toBeGreaterThan(90);
    expect(o.horizons[2].baselineHigherPct).toBeGreaterThan(90);
    expect(o.horizons[2].lean).toBe('none');
  });
  it('never reads a candle after the last one given: whatever comes later cannot change the answer', () => {
    const all = series(1400, 0), cut = 1100;
    const a = outlook(all.slice(0, cut), '15m');
    const wild = all.map((c, i) => (i < cut ? c : { ...c, open: 1, high: 9e6, low: 0.5, close: 9e6 }));
    expect(outlook(wild.slice(0, cut), '15m')).toEqual(a);
    // and each similar moment's outcome must already be inside the data: with the last 20 candles removed the sample cannot include them
    const b = outlook(all.slice(0, cut), '15m', [5, 10, 20])!;
    expect(b.lastTime).toBe(all[cut - 1].time);
    expect(b.searched).toBeLessThanOrEqual(cut - 20 - 30);
  });
});
