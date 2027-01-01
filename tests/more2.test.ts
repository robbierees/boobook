import { describe, expect, it } from 'vitest';
import { positionSize } from '../shared/sizing';
import { dividendReminders, dividendRows } from '../shared/dividends';
import { csvName, toCsv } from '../shared/csv';
import { benchmarkIndex, holdingsHistory, type Holding } from '../shared/holdings';
import { runResults, type ScanRun } from '../shared/scans';
import { parseAsxNews } from '../shared/sharedetails';
import type { ShareDetails } from '../shared/sharedetails';
import type { Candle } from '../shared/types';
import { Scans } from '../server/scans';

describe('position size', () => {
  it('sizes a share trade so the stop loses the chosen risk', () => {
    const r = positionSize({ account: 50000, riskPct: 1, entry: 40, stop: 38, target: 46 });
    expect(r.side).toBe('buy'); expect(r.riskMoney).toBe(500); expect(r.units).toBe(250); expect(r.actualRisk).toBe(500);
    expect(r.positionValue).toBe(10000); expect(r.pctOfAccount).toBe(20); expect(r.reward).toBe(1500); expect(r.rr).toBe(3);
  });
  it('rounds down to the size step and never risks more than chosen', () => {
    const r = positionSize({ account: 10000, riskPct: 1, entry: 8000, stop: 8035, valuePerPoint: 1, step: 0.1 });
    expect(r.side).toBe('sell'); expect(r.units).toBe(2.8); expect(r.actualRisk).toBeLessThanOrEqual(100);
    expect(positionSize({ account: 10000, riskPct: 1, entry: 100, stop: 97 }).units).toBe(33);
  });
  it('explains what is wrong in plain words', () => {
    expect(() => positionSize({ account: 0, riskPct: 1, entry: 1, stop: 2 })).toThrow('account size');
    expect(() => positionSize({ account: 1000, riskPct: 1, entry: 5, stop: 5 })).toThrow('same as the entry');
    expect(positionSize({ account: 1000, riskPct: 1, entry: 500, stop: 400 }).note).toContain('too far away');
    expect(positionSize({ account: 1000, riskPct: 2, entry: 50, stop: 49.9 }).note).toContain('more than the account');
    expect(positionSize({ account: 1000, riskPct: 1, entry: 50, stop: 49, target: 48 }).note).toContain('above the entry');
  });
});

describe('dividends on holdings', () => {
  const det = (over: Partial<ShareDetails>): ShareDetails => ({ ticker: 'BHP.AX', name: 'BHP GROUP', exchange: 'ASX', currency: 'AUD', source: 'ASX', ...over } as ShareDetails);
  const hold = (over: Partial<Holding>): Holding => ({ id: 'a', ticker: 'BHP.AX', qty: 100, cost: 40, ...over } as Holding);
  it('works out what a holding should receive and when', () => {
    const rows = dividendRows([hold({ bought: '2026-01-10' }), hold({ id: 'b', qty: 50, bought: '2027-03-06' })],
      { 'BHP.AX': det({ lastDividend: { amount: 0.9, currency: 'AUD', exDate: '2027-03-05', payDate: '2027-03-26', frankingPct: 100 }, yieldPct: 4.1 }) }, '2027-03-01');
    expect(rows[0].state).toBe('ex-soon'); expect(rows[0].qty).toBe(150); expect(rows[0].income).toBe(90); expect(rows[0].note).toContain('Only the 100');
    expect(dividendRows([hold({})], { 'BHP.AX': det({ lastDividend: { amount: 0.9, exDate: '2027-03-05', payDate: '2027-03-26' } }) }, '2027-03-10')[0].state).toBe('to-be-paid');
    expect(dividendRows([hold({})], { 'BHP.AX': det({ lastDividend: { amount: 0.9, exDate: '2027-03-05', payDate: '2027-03-26' } }) }, '2027-04-01')[0].state).toBe('paid');
    expect(dividendRows([hold({})], { 'BHP.AX': 'no such ticker' }, '2027-04-01')[0]).toMatchObject({ state: 'none', note: 'no such ticker' });
    expect(dividendRows([hold({})], { 'BHP.AX': det({}) }, '2027-04-01')[0].note).toBe('No dividend on record');
  });
  it('reminds the day before the ex-date and on pay day, and not for shares bought too late', () => {
    const d = { 'BHP.AX': det({ lastDividend: { amount: 0.9, currency: 'AUD', exDate: '2027-03-05', payDate: '2027-03-26', frankingPct: 100 } }) };
    const ex = dividendReminders(dividendRows([hold({})], d, '2027-03-04'), '2027-03-04');
    expect(ex).toHaveLength(1); expect(ex[0].key).toBe('div:BHP.AX:2027-03-05:ex'); expect(ex[0].title).toContain('tomorrow'); expect(ex[0].body).toContain('90.00 AUD'); expect(ex[0].body).toContain('26/03/2027');
    expect(dividendReminders(dividendRows([hold({})], d, '2027-03-03'), '2027-03-03')).toHaveLength(0);
    expect(dividendReminders(dividendRows([hold({})], d, '2027-03-26'), '2027-03-26')[0].key).toBe('div:BHP.AX:2027-03-26:pay');
    expect(dividendReminders(dividendRows([hold({ bought: '2027-03-05' })], d, '2027-03-26'), '2027-03-26')).toHaveLength(0);
  });
});

describe('spreadsheet export', () => {
  it('quotes commas, quotes and new lines, and defuses formulas', () => {
    expect(toCsv(['A', 'B'], [['x,y', 'say "hi"'], [1.5, null], ['=SUM(A1)', '-5'], [-5, 'two\nlines']])).toBe('A,B\r\n"x,y","say ""hi"""\r\n1.5,\r\n\'=SUM(A1),\'-5\r\n-5,"two\nlines"\r\n');
    expect(csvName('Trade journal!', '2026-12-29')).toBe('boobook-trade-journal-2026-12-29.csv');
  });
});

describe('holdings value over time', () => {
  const DAY = 86400, t0 = Math.floor(Date.UTC(2026, 0, 5) / 1000);
  const candles = (closes: number[], start = t0): Candle[] => closes.map((c, i) => ({ time: start + i * DAY, open: c, high: c, low: c, close: c, volume: 1 }));
  const iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 10);
  it('adding a holding part-way does not look like a gain', () => {
    const list = [{ id: 'a', ticker: 'AAA.AX', qty: 10, cost: 10, bought: iso(t0) }, { id: 'b', ticker: 'BBB.AX', qty: 100, cost: 5, bought: iso(t0 + 2 * DAY) }] as Holding[];
    const h = holdingsHistory(list, { 'AAA.AX': candles([10, 11, 11, 12.1]), 'BBB.AX': candles([5, 5, 5, 5]) }, t0 + 10 * DAY, 'AUD');
    expect(h.points.map((p) => p.value)).toEqual([100, 110, 610, 621]);
    expect(h.points[1].index).toBeCloseTo(110, 3); expect(h.points[2].index).toBeCloseTo(110, 3); // the new holding adds value, not growth
    expect(h.points[3].index).toBeCloseTo(110 * (621 / 610), 2);
    expect(h.assumed).toEqual([]);
  });
  it('keeps currencies apart, skips unfinished days and notes missing bought dates', () => {
    const list = [{ id: 'a', ticker: 'AAA.AX', qty: 1, cost: 1 }, { id: 'u', ticker: 'AAPL', qty: 1, cost: 1, bought: iso(t0) }] as Holding[];
    const now = t0 + 2 * DAY + 100; // the third candle's day is not finished
    const h = holdingsHistory(list, { 'AAA.AX': candles([10, 11, 12]), AAPL: candles([200, 210, 220]) }, now, 'AUD');
    expect(h.points.map((p) => p.value)).toEqual([10, 11]); expect(h.assumed).toEqual(['AAA.AX']);
    expect(holdingsHistory(list, { 'AAA.AX': 'no data', AAPL: 'no data' }, now, 'AUD').points).toEqual([]);
  });
  it('lines the yardstick up at 100 on the first day', () => {
    const pts = [{ time: t0 + DAY, value: 1, index: 100 }, { time: t0 + 2 * DAY, value: 1, index: 101 }, { time: t0 + 3 * DAY, value: 1, index: 102 }];
    expect(benchmarkIndex(candles([50, 60, 66, 63]), pts)).toEqual([{ time: t0 + DAY, value: 100 }, { time: t0 + 2 * DAY, value: 110 }, { time: t0 + 3 * DAY, value: 105 }]);
    expect(benchmarkIndex([], pts)).toEqual([]);
  });
});

describe('scan history', () => {
  it('scores each past run against the latest closes', () => {
    const runs: ScanRun[] = [{ id: 's', at: 100, day: '2026-12-01', tf: 'D', universe: 'x', hits: [['AAA', 10], ['BBB', 20], ['GONE', 5]] }, { id: 's', at: 200, day: '2026-12-02', tf: 'D', universe: 'x', hits: [] }];
    const r = runResults(runs, { AAA: 12, BBB: 19 });
    expect(r[0].at).toBe(200); expect(r[0].avgPct).toBeNull();
    expect(r[1]).toMatchObject({ matches: 3, measured: 2, avgPct: 7.5, winnersPct: 50, best: { symbol: 'AAA', pct: 20 }, worst: { symbol: 'BBB', pct: -5 } });
    expect(r[1].rows[2]).toEqual({ symbol: 'GONE', then: 5, now: null, pct: null });
  });
  it('a scheduled scan writes down each run once a day and forgets it when deleted', async () => {
    const mem: Record<string, unknown> = {}, keep = { load: ((k: string, f: unknown) => (k in mem ? mem[k] : f)) as any, save: ((k: string, v: unknown) => { mem[k] = v; }) as any };
    let close = 10;
    const screen = async () => ({ tf: 'D', at: 1, scanned: 2, total: 2, rows: [{ symbol: 'AAA', close, changePct: 1, rsi: 60, score: 80, trend: 'up', hits: ['strong-up'] }, { symbol: 'BBB', close: 5, changePct: 0, rsi: 40, score: 20, trend: 'down', hits: [] }] } as any);
    const scans = new Scans(screen, () => undefined, keep);
    const s = scans.put({ name: 'Up', universe: 'favourites', tf: 'D', rules: ['strong-up'], match: 'all', when: 'daily', time: '08:00', on: true });
    await scans.run(s.id); close = 11; await scans.run(s.id);
    expect(scans.runs(s.id)).toHaveLength(1); expect(scans.runs(s.id)[0].hits).toEqual([['AAA', 11]]);
    close = 12.1;
    const h = await scans.history(s.id, screen);
    expect(h.results[0]).toMatchObject({ matches: 1, avgPct: 10, winnersPct: 100 });
    scans.remove(s.id); expect(scans.runs()).toHaveLength(0);
    await expect(scans.history(s.id, screen)).rejects.toThrow('no longer exists');
  });
});

describe('ASX announcements', () => {
  it('reads the latest announcements and ignores junk', () => {
    const n = parseAsxNews({ data: { items: [{ announcementType: 'PERIODIC REPORTS', date: '2026-11-22T21:24:06.000Z', headline: ' Half Year Results ', isPriceSensitive: true }, { headline: 5 }, { date: '2026-11-11T21:36:45.000Z', headline: 'CFO Update', isPriceSensitive: false }] } });
    expect(n).toEqual([{ date: '2026-11-22', headline: 'Half Year Results', kind: 'PERIODIC REPORTS', priceSensitive: true }, { date: '2026-11-11', headline: 'CFO Update', kind: undefined, priceSensitive: false }]);
    expect(parseAsxNews(null)).toEqual([]);
  });
});

import { analyse as analyseForLines } from '../shared/engine';
describe('trend lines never cut through candles', () => {
  it('nothing cuts the line between its anchors, wicks included, and no body sits past it after that', () => {
    let seed = 7; const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
    let found = 0;
    for (let run = 0; run < 40; run++) {
      let p = 1000; const drift = (rnd() - 0.5) * 2;
      const c = Array.from({ length: 300 }, (_, i) => { const o = p; p += drift + (rnd() - 0.5) * 12; const hi = Math.max(o, p) + rnd() * 5, lo = Math.min(o, p) - rnd() * 5; return { time: i * 3600, open: o, close: p, high: hi, low: lo, volume: 1 }; });
      for (const m of analyseForLines(c, '1h').measures.filter((x) => x.type === 'trendline')) {
        found++;
        const range = c.reduce((t, x) => t + (x.high - x.low), 0) / c.length, [a, b] = m.anchors;
        expect(m.touches).toBeGreaterThanOrEqual(2);
        if (m.touches < 3) expect(m.span).toBeGreaterThanOrEqual(30); // two touches only on a long line
        const i0 = c.findIndex((x) => x.time === a.time), i1 = c.findIndex((x) => x.time === b.time), slope = (b.price - a.price) / (i1 - i0);
        for (let k = i0; k < c.length; k++) {
          const v = a.price + slope * (k - i0);
          const up = m.subtype === 'support', body = up ? v - Math.min(c[k].open, c[k].close) : Math.max(c[k].open, c[k].close) - v, wick = up ? v - c[k].low : c[k].high - v;
          expect(body).toBeLessThanOrEqual(0.08 * range + 1e-9); expect(wick).toBeLessThanOrEqual((k <= i1 ? 0.08 : 0.5) * range + 1e-9);
        }
      }
    }
    expect(found).toBeGreaterThan(2); // the made-up markets do produce lines to check
  });
});
