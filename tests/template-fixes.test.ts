// What the trading reviewers found in the templates on 1 January 2027, kept fixed.
import { describe, expect, it } from 'vitest';
import { FUNDS_GROUP, groupOf, isHybrid } from '../shared/asxday';
import { etfStart } from '../shared/etfs';
import { distance, pipSize } from '../shared/markets';
import { cityClock } from '../shared/widgets';
import { parseShares } from '../server/shares';
import { price, type AsxRow } from '../shared/cheap';

describe('distances', () => {
  it('are in pips for a currency pair and points for the rest', () => {
    expect(pipSize(5)).toBeCloseTo(0.0001, 10); expect(pipSize(3)).toBeCloseTo(0.01, 10); expect(pipSize(4)).toBeCloseTo(0.0001, 10);
    expect(distance('EURUSD', 0.00012, 5)).toBe('1.2 pips'); expect(distance('EURUSD', 0.0001, 5)).toBe('1.0 pip'); expect(distance('USDJPY', 1.5, 3)).toBe('150 pips');
    expect(distance('AUS200', 1.2, 1)).toBe('1.2 points'); expect(distance('XAUUSD', 0.15, 2)).toBe('0.15 points');
  });
});
describe('share prices', () => {
  it('keep a half cent where the ASX trades in half cents', () => {
    expect(price(0.0125)).toBe('1.3c'); expect(price(0.625)).toBe('62.5c'); expect(price(1.645)).toBe('$1.645'); expect(price(1.64)).toBe('$1.64'); expect(price(42.5)).toBe('$42.50');
  });
  const body = { chart: { result: [{ meta: {}, timestamp: [1_700_000_000, 1_700_086_400], indicators: { quote: [{ open: [10, 11], high: [12, 13], low: [9, 10], close: [11, 12], volume: [5, 6] }], adjclose: [{ adjclose: [5.5, 12] }] } }] } };
  it('sit at what really traded on a chart, and have dividends put back in only for returns', () => {
    expect(parseShares(body, true)[0]).toMatchObject({ open: 10, high: 12, low: 9, close: 11 });
    expect(parseShares(body)[0]).toMatchObject({ open: 5, high: 6, low: 4.5, close: 5.5 });
  });
});
describe('the $100 comparison', () => {
  it('starts on the last weekly close at or before the date', () => {
    const p: [number, number][] = [[100, 1], [200, 1], [300, 1]];
    expect(etfStart(p, 250)).toBe(200); expect(etfStart(p, 200)).toBe(200); expect(etfStart(p, 50)).toBe(100);
  });
});
describe('the sessions clock', () => {
  it('opens Sydney on Monday when currency trading restarts, and at the usual hour after that', () => {
    const monday = 1440, restart = monday + 9 * 60; // 5 pm Sunday in New York is 9 am in a Sydney summer
    expect(cityClock('Sydney', monday + 8 * 60, 7, 16, restart)).toMatchObject({ open: false, mins: 60 });
    expect(cityClock('Sydney', monday + 9 * 60, 7, 16, restart).open).toBe(true);
    expect(cityClock('Sydney', 2 * 1440 + 8 * 60, 7, 16, restart).open).toBe(true);
    expect(cityClock('Sydney', monday + 8 * 60, 7, 16).open).toBe(true);
  });
});
describe('ASX groups', () => {
  const r = (t: string, n: string, s: string) => [t, n, s] as unknown as AsxRow;
  it('do not count bank hybrids or listed funds as banks', () => {
    expect(isHybrid('CBAPM.AX')).toBe(true); expect(isHybrid('CBA.AX')).toBe(false); expect(isHybrid('PXA.AX')).toBe(false);
    for (const [t, n] of [['AFI.AX', 'Australian Foundation Investment Company Limited'], ['MXT.AX', 'Metrics Master Income Trust'], ['WLE.AX', 'WAM Leaders Limited']]) expect(groupOf(r(t, n, 'Banks and finance')), n).toBe(FUNDS_GROUP);
    for (const [t, n] of [['CBA.AX', 'Commonwealth Bank of Australia'], ['MQG.AX', 'Macquarie Group Limited'], ['QBE.AX', 'QBE Insurance Group Limited'], ['ASX.AX', 'ASX Limited']]) expect(groupOf(r(t, n, 'Banks and finance')), n).toBe('Banks and finance');
    expect(groupOf(r('BHP.AX', 'BHP Group Limited', 'Mining'))).toBe('Mining');
  });
});
