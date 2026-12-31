import { expect, it } from 'vitest';
import { tickDigits, ticks } from '../shared/plotscale';
it('rules a graph at round numbers inside its range', () => {
  expect(ticks(0, 100)).toEqual([0, 25, 50, 75, 100]);
  expect(ticks(-5.8, 6.1, 4)).toEqual([-5, 0, 5]);
  expect(ticks(0.13, 0.31, 4)).toEqual([0.15, 0.2, 0.25, 0.3]);
  expect(ticks(8484.5, 8640.1, 3)).toEqual([8500, 8600]);
});
it('gives nothing for an empty or broken range', () => { expect(ticks(5, 5)).toEqual([]); expect(ticks(NaN, 1)).toEqual([]); });
it('says how many decimals keep the labels different', () => { expect(tickDigits([0, 25, 50])).toBe(0); expect(tickDigits([0, 0.25, 0.5])).toBe(2); expect(tickDigits([-2.5, 0, 2.5])).toBe(1); });
