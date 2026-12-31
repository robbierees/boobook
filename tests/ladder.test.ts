import { expect, it } from 'vitest';
import { ladderSums } from '../shared/homerow';
it('adds up each side of the depth ladder', () => {
  const s = ladderSums([{ size: 3 }, { size: 6 }], [{ size: 1 }]);
  expect(s).toEqual({ buy: 9, sell: 1, buyPct: 90, most: 6, deep: 9 });
});
it('an empty or one-sided book never divides by nought', () => {
  expect(ladderSums([], []).buyPct).toBe(50); expect(ladderSums([], []).most).toBeGreaterThan(0);
  expect(ladderSums([{ size: 2 }], []).buyPct).toBe(100);
});
