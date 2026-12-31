import { expect, it } from 'vitest';
import { depthMap, type BookSnap } from '../shared/depthmap';
const snap = (t: number, bid: number, ask: number, n = 5): BookSnap => ({ t, bids: [{ price: bid, size: n }], asks: [{ price: ask, size: 2 }] });
it('keeps a price in the same column as time moves, newest at the front', () => {
  const m = depthMap([snap(0, 100, 110), snap(1000, 100, 108)], 3, 10)!;
  expect([m.lo, m.hi, m.most, m.secs]).toEqual([100, 110, 5, 1]);
  expect(m.size[10]).toBe(5); expect(m.size[20]).toBe(5); // the 100 bid, second row and third row
  expect(m.side[20]).toBe(1); expect(m.side[2 * 10 + 8]).toBe(-1); expect(m.size.slice(0, 10).every((x) => x === 0)).toBe(true);
  expect(m.at(20)).toEqual({ price: 100.5, ago: 0 }); expect(m.at(10).ago).toBe(1);
});
it('adds sizes that share a slice of price and never drops any', () => {
  const m = depthMap([{ t: 0, bids: [{ price: 1, size: 3 }, { price: 1.01, size: 4 }], asks: [{ price: 2, size: 1 }] }], 1, 4)!;
  expect(m.size[0]).toBe(7); expect(m.size.reduce((a, b) => a + b, 0)).toBe(8);
});
it('has nothing to draw for an empty book', () => { expect(depthMap([], 5, 5)).toBeNull(); expect(depthMap([{ t: 0, bids: [], asks: [] }], 5, 5)).toBeNull(); });
