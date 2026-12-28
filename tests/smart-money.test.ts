import { describe, expect, it } from 'vitest';
import { findSwings } from '../shared/engine';
import { dealingRange, findLiquidity, findStructure } from '../shared/engine/structure';
import { atr } from '../shared/indicators/math';
import type { Candle } from '../shared/types';

// Candles drawn from a list of closes: each candle opens at the last close, with a small wick each side.
const from = (closes: number[], wick = 0.2): Candle[] => closes.map((cl, i) => {
  const o = i ? closes[i - 1] : cl;
  return { time: 1_700_000_000 + i * 900, open: o, high: Math.max(o, cl) + wick, low: Math.min(o, cl) - wick, close: cl, volume: 1 };
});
// A repeatable pretend market.
function walk(n: number, seed = 7): Candle[] {
  let s = seed, p = 100; const closes: number[] = [];
  for (let i = 0; i < n; i++) { s = (s * 1103515245 + 12345) % 2147483648; p += (s / 2147483648 - 0.5) * 2; closes.push(Math.round(p * 100) / 100); }
  return from(closes, 0.3);
}

describe('market structure', () => {
  it('calls a break with the trend BOS and the first break against it CHoCH', () => {
    // up to 110, back to 105, up through 110 (break up), on to 120, back to 114, then down through 105-and-114 lows
    const c = from([100, 102, 104, 106, 108, 110, 108, 106, 105, 106, 108, 111, 113, 116, 118, 120, 118, 116, 114, 116, 117, 115, 112, 109, 106, 103, 100]);
    const b = findStructure(c, findSwings(c, '15m', 2));
    expect(b.map((x) => `${x.kind} ${x.direction}`)).toEqual(['BOS up', 'CHoCH down']);
    expect(b[0].swing.price).toBeCloseTo(110.2, 6);          // the high that was broken (110 plus its wick)
    expect(c[b[0].index].close).toBeGreaterThan(110.2);       // on a close, not a wick
    expect(b[1].swing.kind).toBe('low');
  });

  it('never uses a candle that has not happened yet', () => {
    const c = walk(400);
    const full = findStructure(c, findSwings(c, '15m', 3));
    expect(full.length).toBeGreaterThan(5);
    for (const cut of [120, 250, 333]) {
      const part = findStructure(c.slice(0, cut), findSwings(c.slice(0, cut), '15m', 3));
      expect(part).toEqual(full.filter((b) => b.index < cut));
    }
  });
});

describe('liquidity pools', () => {
  it('finds equal highs and tells a sweep from a clean break', () => {
    // two tops at 110, then a candle that spikes above and closes back under: a sweep
    const closes = [100, 104, 108, 110, 107, 104, 106, 109, 110, 107, 105, 104, 106, 108, 109.5, 108, 105, 103];
    const c = from(closes, 0.2);
    c[14].high = 111.5; // the spike through the two tops, closing at 109.5
    const pools = findLiquidity(c, findSwings(c, '15m', 2), atr(c, 5), 0.3);
    const eqh = pools.find((p) => p.kind === 'high')!;
    expect(eqh.members).toHaveLength(2);
    expect(eqh.price).toBeCloseTo(110.2, 6);
    expect([eqh.takenIndex, eqh.swept]).toEqual([14, true]);
    c[14].close = 112; c[14].high = 112.2; c[15].open = 112; c[15].high = 112.2; // the same move, but closing beyond
    expect(findLiquidity(c, findSwings(c, '15m', 2), atr(c, 5), 0.3).find((p) => p.kind === 'high')!.swept).toBe(false);
  });

  it('a pool that is still standing has not been traded through', () => {
    const c = walk(500, 11);
    for (const p of findLiquidity(c, findSwings(c, '15m', 3), atr(c, 14), 0.2).filter((x) => x.takenIndex === undefined)) {
      const after = c.slice(p.members[p.members.length - 1].index + 1);
      expect(p.kind === 'high' ? Math.max(...after.map((x) => x.high)) <= p.price : Math.min(...after.map((x) => x.low)) >= p.price).toBe(true);
    }
  });
});

describe('premium and discount', () => {
  it('splits the last swing range in half and puts the entry zone at 62% to 79% of the leg', () => {
    const c = from([110, 106, 103, 100, 103, 106, 110, 114, 118, 120, 118, 116, 115, 116]);
    const r = dealingRange(findSwings(c, '15m', 2))!;
    expect([r.low.price, r.high.price, r.up]).toEqual([99.8, 120.2, true]);
    expect(r.mid).toBeCloseTo(110, 6);
    expect(r.oteTop).toBeCloseTo(120.2 - 0.62 * 20.4, 6);
    expect(r.oteBottom).toBeCloseTo(120.2 - 0.79 * 20.4, 6);
  });
});
