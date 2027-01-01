import { describe, expect, it } from 'vitest';
import { asxDay, asxDayView, dayMovers, dayWords } from '../shared/asxday';
import { ETFS, type AsxRow } from '../shared/cheap';
import { against, centsWords, sameDate } from '../shared/divs';
import { backReturn, doubtDay, etfGroup, paidYield } from '../shared/etfs';
import type { Candle } from '../shared/types';
import { App } from '../server/app';
import { comingFrom, readDividends } from '../server/divs';
import { fundFacts } from '../server/bigscan';

const at = (d: string) => Date.parse(`${d}T00:00:00Z`) / 1000, T = at('2026-12-31');
const row = (code: string, pct: number, value = 200_000, o: { sector?: string; price?: number; edge?: 1 | -1 | 0; time?: number } = {}): AsxRow => [`${code}.AX`, code, o.sector ?? 'Health', 1e9, o.price ?? 2, pct, 1e6, [value, o.time ?? T, o.edge ?? 0]];
describe('ASX market summary', () => {
  const all = [row('A', 3, 200_000, { edge: 1 }), row('B', 1), row('C', -4, 200_000, { price: 0.5, edge: -1 }), row('D', 0), row('SMALL', 90, 5_000), row('OLD', 50, 200_000, { time: T - 5 * 86400 }), row('IDLE', 0, 0), row('FUND', 9, 200_000, { sector: ETFS })];
  it('counts every share that traded that day and leaves funds and idle shares out', () => { const d = asxDay(all)!; expect([d.day, d.up, d.down, d.same, d.idle]).toEqual(['2026-12-31', 3, 1, 1, 2]); expect(d.highs.map((x) => x.symbol)).toEqual(['$A.AX']); expect(d.lows.map((x) => x.symbol)).toEqual(['$C.AX']); });
  it('leaves barely traded shares out of the movers and the industries', () => { const d = asxDay(all)!; expect(d.sectors).toEqual([{ name: 'Health', typical: 0.5, up: 2, down: 1, n: 4 }]); expect(dayMovers(d, 0, 10).up.map((x) => x.name)).toEqual(['A', 'B']); expect(dayMovers(d, 1, 10).down).toEqual([]); });
  it('says the day in words', () => { const s = (name: string, typical: number) => ({ name, typical, up: 1, down: 1, n: 3 }); expect(dayWords({ up: 7, down: 3, sectors: [s('Health', 1), s('Property', -1)] })).toBe('Most shares rose. Health did best. Property did worst.'); expect(dayWords({ up: 1, down: 9, sectors: [s('Health', -1), s('Property', -2)] })).toBe('Most shares fell. No industry had a good day. Property did worst.'); });
  it('has nothing to show before the figures are in', () => { expect(asxDayView([])).toBeUndefined(); expect(asxDayView([['A.AX', 'A', 'Health', 1, 1, 1, 1] as unknown as AsxRow])).toBeUndefined(); });
});
const daily = (from: string, to: string, price: (d: string) => number): Candle[] => { const out: Candle[] = []; for (let t = at(from); t <= at(to); t += 86400) { const p = price(new Date(t * 1000).toISOString().slice(0, 10)); out.push({ time: t, open: p, high: p, low: p, close: p, volume: 1 } as Candle); } return out; };
describe('ETF figures', () => {
  it('measures from the same date earlier, and gives years as % a year', () => { const c = daily('2021-12-01', '2026-12-31', (d) => (d <= '2021-12-31' ? 100 : d <= '2025-12-31' ? 150 : d <= '2026-11-30' ? 160 : 200)); expect(backReturn(c, 1)).toBe(25); expect(backReturn(c, 12)).toBe(33.3); expect(backReturn(c, 60)).toBe(14.9); });
  it('says nothing for a fund that is too new', () => { expect(backReturn(daily('2026-06-01', '2026-12-31', () => 1), 12)).toBeUndefined(); expect(backReturn([], 1)).toBeUndefined(); });
  it('reads a stamp the evening before as the Sydney day it belongs to', () => { const c = daily('2026-11-01', '2026-12-31', (d) => (d === '2026-12-01' ? 90 : 100)).map((x) => ({ ...x, time: x.time - 3600 })); expect(backReturn(c, 1)).toBe(0); });
  it('adds up the payments of the last year only', () => expect(paidYield([{ day: '2025-12-31', amount: 9 }, { day: '2026-01-02', amount: 1 }, { day: '2026-12-31', amount: 2 }], '2026-12-31', 100)).toBe(3));
  it('finds prices left unadjusted and payments counted twice', () => {
    const c = daily('2026-01-01', '2026-12-31', (d) => (d < '2026-06-10' ? 2.84 : 28.7)); expect(doubtDay(c)).toBe('2026-06-10'); expect(doubtDay(daily('2026-01-01', '2026-02-01', () => 5))).toBeUndefined();
    expect(doubtDay([], [{ day: '2026-06-30', amount: 0.35 }, { day: '2026-07-01', amount: 0.35 }])).toBe('2026-07-01'); expect(doubtDay([], [{ day: '2026-06-29', amount: 4.9 }, { day: '2026-07-03', amount: 0.3 }])).toBeUndefined();
  });
  it('blanks a doubtful year even where the scan had a rougher figure', () => { const c = daily('2025-01-01', '2026-12-31', () => 5), r = { m1: 9, y1: 9, ...fundFacts(c, [{ day: '2026-06-30', amount: 0.35 }, { day: '2026-07-01', amount: 0.35 }]) }; expect([r.m1, r.y1, r.paid, r.y5]).toEqual([0, undefined, undefined, undefined]); });
  it('groups funds by what they hold, not by who makes them', () => { for (const [c, n, g] of [['A300', 'Global X Australia 300 ETF', 'Australian shares'], ['IVV', 'iShares S&P 500 ETF', 'US shares'], ['VGS', 'Vanguard MSCI Index International Shares ETF', 'World shares'], ['GEAR', 'Betashares Geared Australian Equities Complex ETF', 'Geared and bear'], ['AAA', 'BetaShares Australian High Interest Cash ETF', 'Bonds and cash'], ['GOLD', 'Global X Physical Gold Structured', 'Gold, oil and currencies'], ['HACK', 'BetaShares Global Cybersecurity ETF', 'Industries and themes']]) expect(etfGroup(`${c}.AX`, n)).toBe(g); });
});
const raw = (d: string) => ({ raw: at(d) }), page = (ex: string, amount: number, stamp: string) => ({ quoteSummary: { result: [{ calendarEvents: { exDividendDate: raw(ex) }, defaultKeyStatistics: { lastDividendValue: { raw: amount }, lastDividendDate: raw(stamp) } }] } });
describe('dividend calendar', () => {
  it('keeps coming dates, and the amount only when it belongs to that date', () => { expect(comingFrom(page('2027-01-28', 0.15, '2027-01-27'), '2027-01-01')).toEqual({ ex: '2027-01-28', amount: 0.15 }); expect(comingFrom(page('2027-01-07', 0.04, '2026-09-01'), '2027-01-01')).toEqual({ ex: '2027-01-07' }); expect(comingFrom(page('2026-12-31', 0.1, '2026-12-31'), '2027-01-01')).toBeNull(); expect(comingFrom({}, '2027-01-01')).toBeNull(); expect(sameDate('2027-01-04')).toBe(false); });
  it('marks a payment unlike the ones before it', () => { const past = [{ day: '2026-03-01', amount: 0.03 }, { day: '2026-09-01', amount: 0.035 }]; expect(against(0.18, '2027-03-18', past)).toEqual({ usual: 0.035, odd: true }); expect(against(0.036, '2027-03-18', past)).toEqual({ usual: 0.035 }); expect(against(0.18, '2027-03-18', [])).toEqual({}); });
  it('writes cents and dollars', () => expect([centsWords(0.054790), centsWords(0.1), centsWords(1.5253)]).toEqual(['5.48c', '10c', '$1.53']));
  it('gives up rather than show half a calendar when the service says slow down', async () => { const f = (async (u: string) => (/quoteSummary/.test(String(u)) ? new Response('', { status: 429 }) : new Response('crumb', { headers: { 'set-cookie': 'a=b' } }))) as unknown as typeof fetch; await expect(readDividends([{ ticker: 'A.AX', name: 'A', price: 1, yieldPct: 3, turnover: 1e6 }], '2027-01-01', f, 0)).rejects.toThrow(/slow down/); });
});
describe('movers after a restart', () => {
  it('shows the last answer straight away while a new one is worked out', async () => {
    const r = { at: Math.floor(Date.now() / 1000), rows: [{ symbol: 'X' }], scanned: 1 }; let done: (v: unknown) => void = () => {};
    const me = (wait: boolean) => Object.assign(Object.create(App.prototype), { settings: { feedMode: 'mock', watchlist: [] }, moversSaved: new Map(), screen: () => (wait ? new Promise((ok) => { done = ok; }) : Promise.resolve(r)) });
    expect(await me(false).screenSoon('ex:TEST')).toEqual(r); const old = await me(true).screenSoon('ex:TEST'); expect(old.older).toBe(true); expect(old.rows).toEqual(r.rows); done(r);
  });
});
