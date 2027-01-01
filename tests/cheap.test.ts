import { describe, expect, it } from 'vitest';
import { CHEAP_BANDS, CHEAP_PAST, CHEAP_USUAL, cheapShares, cheapWords, pickCheap, priceStep } from '../shared/cheap';
import type { ScreenRow } from '../shared/screener';

const T = Date.parse('2026-12-30T23:00:00Z') / 1000; // 10am in Sydney on 31 December
const row = (symbol: string, close: number, changePct: number, relVol: number | undefined, turnover: number, o: Partial<ScreenRow> = {}): ScreenRow => ({ symbol, section: symbol, close, time: T, changePct, rsi: 50, score: 50, atrPct: 5, hits: [], turnover, ...(relVol === undefined ? {} : { relVol }), ...o });
describe('cheap shares', () => {
  it('uses the price steps of the exchange', () => { expect([priceStep(0.004), priceStep(0.099), priceStep(0.1), priceStep(1.99), priceStep(2)]).toEqual([0.001, 0.001, 0.005, 0.005, 0.01]); });
  it('keeps big jumps on heavy trading and up-trends, under $1, from that day only', () => {
    const r = cheapShares([row('A.AX', 0.02, 25, 5, 40_000), row('B.AX', 0.02, 25, 1.9, 400_000), row('I.AX', 0.02, 4.9, 5, 400_000), row('C.AX', 0.02, 25, 3, 10_000), row('D.AX', 1, 25, 5, 400_000), row('E.AX', 0.15, 1, 1, 60_000, { score: 70, m1: 30 }), row('F.AX', 0.15, 1, 1, 40_000, { score: 70, m1: 30 }), row('G.AX', 0.02, 25, 5, 40_000, { time: T - 7 * 86400 }), row('H.AX', 0.02, 25, undefined, 400_000)], '2026-12-31');
    expect(r.map((x) => [x.symbol, x.jump, x.trend])).toEqual([['$A.AX', true, false], ['$E.AX', false, true]]); expect(r[0].step).toBeCloseTo(5); expect(r[1].step).toBeCloseTo(3.33, 1);
  });
  it('sorts each list and keeps to the price band', () => {
    const r = cheapShares([row('A.AX', 0.02, 12, 5, 40_000), row('B.AX', 0.03, 40, 5, 40_000), row('C.AX', 0.3, 90, 5, 40_000)], '2026-12-31');
    expect(pickCheap(r, 'jump', 0.05).map((x) => x.symbol)).toEqual(['$B.AX', '$A.AX']); expect(pickCheap(r, 'jump', 1)[0].symbol).toBe('$C.AX'); expect(pickCheap(r, 'trend', 1)).toEqual([]);
  });
  it('has a measured past for every band, and says it', () => {
    for (const b of CHEAP_BANDS) { for (const k of ['jump', 'trend'] as const) { expect(CHEAP_PAST[k][b.max].down).toBeGreaterThan(CHEAP_PAST[k][b.max].up); expect(cheapWords(k, b.max)).toContain(`${CHEAP_PAST[k][b.max].up}%`); } expect(CHEAP_USUAL[b.max]).toBeDefined(); }
    expect(cheapWords('jump', 0.2)).toContain('5,312');
  });
});
