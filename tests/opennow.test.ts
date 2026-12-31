import { expect, it } from 'vitest';
import { openNow } from '../shared/analytics';
import type { BotPosition } from '../shared/types';
const p = (o: Partial<BotPosition>): BotPosition => ({ id: '1', kind: 'position', symbol: 'AAA', side: 'buy', volume: 2, price: 100, openedAt: 0, rate: 1, ...o } as BotPosition);
it('adds up the result and what every stop would leave, in money and per cent', () => {
  const o = openNow([p({ stopLoss: 90 }), p({ id: '2', symbol: 'BBB', side: 'sell', volume: 1, price: 50, stopLoss: 55, rate: 2 })], { AAA: 105, BBB: 48 }, 1000);
  expect(o.result).toBeCloseTo(14); expect(o.resultPct).toBeCloseTo(1.4);
  expect(o.atStops).toBeCloseTo(-30); expect(o.atStopsPct).toBeCloseTo(-3);
});
it('a stop past the entry is a locked-in profit', () => { expect(openNow([p({ stopLoss: 104 })], { AAA: 106 }, 1000).atStopsPct).toBeCloseTo(0.8); });
it('never counts a missing stop, price or exchange rate as nought', () => {
  const o = openNow([p({}), p({ id: '2', symbol: 'BBB', stopLoss: 90, rate: undefined })], { AAA: 101 }, 1000);
  expect(o.noStop).toEqual(['AAA']); expect(o.unknown).toEqual(['BBB']); expect(o.atStops).toBeUndefined();
  expect(openNow([p({ kind: 'order' })], { AAA: 1 }, 1000)).toMatchObject({ trades: 0 });
  expect(openNow([p({ stopLoss: 90 })], { AAA: 101 }).resultPct).toBeUndefined();
});
