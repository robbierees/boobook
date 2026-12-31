import { describe, expect, it } from 'vitest';
import { asxYears, big, growthNeeded, inMoney, join, pastPe, plainWords, real, sharesNow, usYears, worthNow, yahooYears, yearly, type Company, type Year } from '../shared/company';
const yr = (end: string, x: Partial<Year> = {}): Year => ({ end, from: {}, ...x });
const ts = (type: string, rows: [string, number][]) => ({ meta: { type: [`annual${type}`] }, [`annual${type}`]: [null, ...rows.map(([d, raw]) => ({ asOfDate: d, currencyCode: 'AUD', reportedValue: { raw } }))] });
describe('reading the sources', () => {
  it('reads the ASX years, and never shows its "no figure" number', () => {
    const r = asxYears({ data: { incomeStatement: [{ revenue: 200, netIncome: -5, fPeriodEndDate: 46203, curCode: 'USD' }, { revenue: 100, netIncome: -99999.99, fPeriodEndDate: 45838, curCode: 'USD' }] } });
    expect(r.years.map((y) => [y.end, y.sales, y.profit])).toEqual([['2025-06', 100, undefined], ['2026-06', 200, -5]]); expect(r.currency).toBe('USD'); expect(real(-99999.99)).toBeUndefined(); expect(real(0)).toBe(0); expect(asxYears(null).years).toEqual([]);
  });
  it('reads Yahoo years, and works cash flow back when only the spare cash is given', () => {
    const r = yahooYears({ timeseries: { result: [ts('CapitalExpenditure', [['2026-06-30', -30]]), ts('FreeCashFlow', [['2026-06-30', 70]]), ts('TotalDebt', [['2026-06-30', 40]])] } }); expect(r.years).toHaveLength(1); expect(r.years[0]).toMatchObject({ end: '2026-06', capex: 30, opCash: 100, debt: 40 }); expect(r.currency).toBe('AUD');
  });
  it('takes only whole years from yearly US reports, the latest filing first, and the wider sales figure', () => {
    const x = (val: number, start: string | null, end: string, filed: string, form = '10-K') => ({ val, ...(start ? { start } : {}), end, filed, form });
    const y = usYears({ facts: { 'us-gaap': { NetIncomeLoss: { units: { USD: [x(9, '2025-01-01', '2025-12-31', '2026-02-01'), x(10, '2025-01-01', '2025-12-31', '2027-02-01'), x(3, '2025-10-01', '2025-12-31', '2026-02-01'), x(7, '2025-04-01', '2026-03-31', '2026-05-01', '10-Q')] } }, Revenues: { units: { USD: [x(100, '2025-01-01', '2025-12-31', '2026-02-01')] } }, RevenueFromContractWithCustomerExcludingAssessedTax: { units: { USD: [x(90, '2025-01-01', '2025-12-31', '2026-02-01')] } }, Assets: { units: { USD: [x(500, null, '2025-12-31', '2026-02-01'), x(400, null, '2025-06-30', '2026-02-01')] } } } } });
    expect(y).toEqual([{ end: '2025-12', sales: 100, profit: 10, assets: 500, from: { sales: 'US accounts', profit: 'US accounts', assets: 'US accounts' } }]);
  });
});
describe('putting sources together', () => {
  it('fills gaps, keeps the first source and reports figures that differ', () => {
    const a = [yr('2025-06', { sales: 100, profit: 10, from: { sales: 'ASX', profit: 'ASX' } }), yr('2026-06', { sales: 100, profit: 10, from: { sales: 'ASX', profit: 'ASX' } })], b = [yr('2020-06', { profit: 1, from: { profit: 'Yahoo' } }), yr('2026-06', { sales: 97, profit: 12, debt: 5, from: { sales: 'Yahoo', profit: 'Yahoo', debt: 'Yahoo' } })];
    const r = join(a, b); expect(r.years.map((y) => y.end)).toEqual(['2025-06', '2026-06']); expect(r.years[1]).toMatchObject({ sales: 100, profit: 10, debt: 5, from: { debt: 'Yahoo', profit: 'ASX' } }); expect(r.compared).toBe(2); expect(r.clashes).toEqual([{ end: '2026-06', field: 'profit', a: 'ASX', av: 10, b: 'Yahoo', bv: 12 }]); expect(join([], b).years).toHaveLength(2);
  });
});
describe('price against profit', () => {
  const split = [{ time: Date.UTC(2025, 0, 10) / 1000, times: 10 }];
  it('says old share counts in today’s shares, whether or not the source already did', () => {
    expect([...sharesNow([yr('2024-06', { shares: 100 }), yr('2025-06', { shares: 1010 })], split).values()]).toEqual([1000, 1010]); expect([...sharesNow([yr('2024-06', { shares: 1000 }), yr('2025-06', { shares: 1010 })], split).values()]).toEqual([1000, 1010]);
    expect([...sharesNow([yr('2023-06', { shares: 99 }), yr('2024-06', { shares: 1000 }), yr('2025-06', { shares: 1010 })], split).values()]).toEqual([990, 1000, 1010]); // the year before the split was restated, the one before that was not
  });
  it('works out each year end in the share’s own currency, with none for a loss', () => {
    const t = (y: number) => Date.UTC(y, 5, 28) / 1000, years = [yr('2024-06', { profit: 100 }), yr('2025-06', { profit: -5 }), yr('2026-06', { profit: 200 })], n = new Map([['2024-06', 100], ['2025-06', 100], ['2026-06', 100]]);
    expect(pastPe(years, n, [{ time: t(2024), close: 30 }, { time: t(2025), close: 20 }, { time: t(2026), close: 60 }], () => 1.5)).toEqual([{ end: '2024-06', pe: 20 }, { end: '2025-06', pe: null }, { end: '2026-06', pe: 20 }]); expect(pastPe(years, n, [{ time: t(2023), close: 30 }], null)).toEqual([]);
  });
});
describe('ASX companies in Australian dollars', () => {
  const t = Date.UTC(2026, 5, 30) / 1000, weeks = Array.from({ length: 52 }, (_, i) => ({ time: t - (51 - i) * 7 * 86400, close: i < 26 ? 1.4 : 1.6 }));
  it('uses the year’s average for what came in and the last day for what was held', () => {
    const [y] = inMoney([yr('2026-06', { sales: 100, profit: -10, debt: 100, shares: 7 })], weeks)!; expect(y.sales).toBeCloseTo(150); expect(y.profit).toBeCloseTo(-15); expect(y.debt).toBeCloseTo(160); expect(y.shares).toBe(7);
  });
  it('gives nothing rather than a mix when a year has no rate', () => { expect(inMoney([yr('2020-06', { sales: 1 }), yr('2026-06', { sales: 1 })], weeks)).toBeNull(); });
});
describe('what a share is worth', () => {
  it('matches the sum done by hand', () => {
    expect(worthNow({ eps: 1, growth: 0, want: 10, later: 10, payout: 1 })).toBeCloseTo(10, 6); // $1 a year for ever at 10% is worth $10
    expect(worthNow({ eps: 1, growth: 10, want: 10, later: 15, payout: 0 })).toBeCloseTo(15, 6); // growth and the wanted return cancel out
  });
  it('turned round, finds the growth the price needs', () => {
    const s = { eps: 2.5, want: 9, later: 18, payout: 0.6 }; expect(growthNeeded(worthNow({ ...s, growth: 7 }), s)).toBeCloseTo(7, 6); expect(growthNeeded(50, { ...s, eps: -1 })).toBeNull(); expect(growthNeeded(1e9, s)).toBeNull();
  });
  it('counts growth only between two profits', () => { expect(yearly(100, 121, 2)).toBeCloseTo(10); expect(yearly(-5, 10, 2)).toBeUndefined(); });
});
describe('plain words', () => {
  const c = (x: Partial<Company>): Company => ({ ticker: 'X.AX', name: 'X', priceIn: 'AUD', accountsIn: 'AUD', moneyIn: 'AUD', filed: [], years: [], past: [], peers: [], lender: false, compared: 0, clashes: [], news: [], sources: [], missing: [], yahoo: true, ...x });
  it('tells a healthy company and one burning cash apart', () => {
    const good = plainWords(c({ pe: 30, past: [{ end: '2024-06', pe: 20 }, { end: '2025-06', pe: 22 }, { end: '2026-06', pe: 21 }], years: [yr('2024-06', { sales: 80e6, profit: 8e6 }), yr('2025-06', { sales: 90e6, profit: 9e6 }), yr('2026-06', { sales: 99e6, profit: 10e6, opCash: 15e6, capex: 5e6, debt: 30e6, cash: 10e6 })] })).join(' ');
    expect(good).toContain('took in A$99.0 million, 10% more than the year before, and kept A$10.0 million as profit, 10 cents'); expect(good).toContain('A$10.0 million of cash was left over'); expect(good).toContain('owes A$20.0 million more than the cash it holds, about 2.0 years'); expect(good).toContain('dearer than its own past');
    const bad = plainWords(c({ years: [yr('2024-06', { sales: 1e6, profit: -8e6 }), yr('2025-06', { sales: 1e6, profit: -9e6 }), yr('2026-06', { sales: 1e6, profit: -9e6, opCash: -9e6, capex: 1e6, debt: 0, cash: 5e6 })] })).join(' ');
    expect(bad).toContain('lost A$9.0 million'); expect(bad).toContain('loss in 3 of the last 3 years'); expect(bad).toContain('enough for about 6 months'); expect(bad).toContain('did not make a profit');
  });
  it('leaves debt and cash flow out for a bank', () => { expect(plainWords(c({ lender: true, years: [yr('2026-06', { sales: 10e9, profit: 4e9, opCash: -9e9, capex: 1, debt: 200e9, cash: 5e9 })] })).join(' ')).not.toMatch(/owes|spent/); });
  it('writes money plainly', () => { expect([big(999.6e6, 'AUD'), big(-4272e6, 'USD'), big(1.45e12, 'AUD'), big(210e6, 'AUD')]).toEqual(['A$1.0 billion', '-US$4.3 billion', 'A$1.4 trillion', 'A$210 million']); });
});
