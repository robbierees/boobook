import { expect, it } from 'vitest';
import { atPrice, closeBefore, type MarketRow } from '../shared/profile';
const D = 86400, days = [{ time: 0, close: 90 }, { time: D, close: 100 }, { time: 2 * D, close: 105 }];
it('measures today from the close before the running day', () => {
  expect(closeBefore(days, 2 * D)).toBe(100); expect(closeBefore(days)).toBe(100);
  expect(closeBefore(days, 3 * D)).toBe(105); // history stopped at yesterday and today is already trading
  expect(closeBefore([])).toBeUndefined(); expect(closeBefore([days[0]])).toBeUndefined();
});
it('brings an earlier reading up to the price now', () => {
  const r = { symbol: 'X', section: 'Indices', at: 0, price: 99, prev: 100, dayPct: -1, move: -0.5, usedPct: 40, size: 1 } as MarketRow;
  expect(atPrice(r, 98)).toMatchObject({ price: 98, dayPct: -2, move: -1 }); expect(atPrice(r, 101)).toMatchObject({ dayPct: 1, move: 0.5 });
  expect(atPrice(r)).toBe(r); expect(atPrice({ ...r, usedPct: undefined }, 98).dayPct).toBe(-1);
});
