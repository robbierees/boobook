import { describe, expect, it } from 'vitest';
import { alignDays, commonStart, percentSeries, ratioSeries } from '../shared/compare';
import { cleanHolding, currencyOf, holdingRows, trendWord } from '../shared/holdings';
import { readBackup, settingsForBackup, settingsFromBackup } from '../shared/backup';
import { runCheckup, type CheckDeps } from '../server/checkup';
import type { Candle } from '../shared/types';

const c = (time: number, close: number): Candle => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1000 });
const D = 86400;

describe('compare markets', () => {
  const a = [c(0, 100), c(D, 110), c(2 * D, 121)], b = [c(D, 50), c(2 * D, 55), c(3 * D, 60)];
  it('starts every line on the first day they all have', () => {
    const from = commonStart([a, b])!; expect(from).toBe(D);
    expect(percentSeries(a, from)).toEqual([{ time: D, value: 0 }, { time: 2 * D, value: 10 }]);
    expect(percentSeries(b, from).map((p) => p.value)).toEqual([0, 10, 20]);
    expect(commonStart([a, []])).toBeNull(); expect(percentSeries([], 0)).toEqual([]);
  });
  it('divides one market by another on shared days only', () => { expect(ratioSeries(a, b)).toEqual([{ time: D, value: 2.2 }, { time: 2 * D, value: 2.2 }]); });
  it('lines daily candles up by day even when stamped at different hours', () => {
    const broker = [c(D * 10 + 22 * 3600, 1), c(D * 11 + 22 * 3600, 2)], share = [c(D * 11 + 14 * 3600, 5), c(D * 12 + 14 * 3600, 6)];
    expect(alignDays(broker, 'D').map((x) => x.time)).toEqual([D * 11, D * 12]); expect(alignDays(share, 'D').map((x) => x.time)).toEqual([D * 11, D * 12]);
    expect(alignDays(broker, '1h')).toBe(broker);
  });
});

describe('holdings tracker', () => {
  it('checks what is typed in', () => {
    expect(cleanHolding({ ticker: '$bhp.ax', qty: '100', cost: '40.5', bought: '2025-03-01', note: '<b>core</b>' }, 'h1')).toEqual({ id: 'h1', ticker: 'BHP.AX', qty: 100, cost: 40.5, bought: '2025-03-01', note: 'bcore/b' });
    expect(() => cleanHolding({ ticker: '../x', qty: 1, cost: 1 }, 'h')).toThrow(/ticker/);
    expect(() => cleanHolding({ ticker: 'AAPL', qty: 0, cost: 1 }, 'h')).toThrow(/How many/);
    expect(() => cleanHolding({ ticker: 'AAPL', qty: 1, cost: -1 }, 'h')).toThrow(/pay/);
    expect(currencyOf('BHP.AX')).toBe('AUD'); expect(currencyOf('AAPL')).toBe('USD'); expect(trendWord(85)).toBe('Strong up-trend'); expect(trendWord(null)).toBe('Not enough history');
  });
  it('works out value, gain and a total for each currency, and never mixes them', () => {
    const up = Array.from({ length: 260 }, (_, i) => c(i * D, 20 + i * 0.1));
    const { rows, totals } = holdingRows([{ id: '1', ticker: 'BHP.AX', qty: 100, cost: 30 }, { id: '2', ticker: 'AAPL', qty: 10, cost: 50 }, { id: '3', ticker: 'ZZZ', qty: 1, cost: 1 }], { 'BHP.AX': up, AAPL: up, ZZZ: 'no such ticker' }, 260 * D);
    expect(rows[0]).toMatchObject({ currency: 'AUD', paid: 3000, name: 'BHP' }); expect(rows[0].last).toBeCloseTo(45.9); expect(rows[0].gain).toBeCloseTo(1590); expect(rows[0].gainPct).toBeCloseTo(53); expect(rows[0].score).toBeGreaterThan(60);
    expect(rows[2]).toMatchObject({ last: null, problem: 'no such ticker', trend: 'No prices' });
    expect(totals.map((t) => [t.currency, t.count, Math.round(t.value)])).toEqual([['AUD', 1, 4590], ['USD', 1, 459]]);
  });
});

describe('backup file', () => {
  it('never carries the phone channel, the key file path or an armed order switch', () => {
    const out = settingsForBackup({ tokenFile: 'C:/secret', push: { enabled: true, topic: 'boobook-abc' }, trading: { enabled: true, maxOpen: 3 }, theme: 'ocean' });
    expect(out).toEqual({ push: { enabled: true, topic: '', backupUrl: '' }, trading: { enabled: false, maxOpen: 3 }, theme: 'ocean' }); expect(JSON.stringify(out)).not.toMatch(/secret|boobook-abc/);
  });
  it('restoring keeps this computer\'s price feed and phone channel, and leaves orders off', () => {
    const back = settingsFromBackup({ feedMode: 'ctrader', push: { enabled: true, topic: '' }, trading: { enabled: true, maxOpen: 9 }, tokenFile: 'x', theme: 'ember' }, { feedMode: 'mock', push: { enabled: true, topic: 'mine' }, trading: { enabled: true } });
    expect(back).toEqual({ feedMode: 'mock', push: { enabled: true, topic: 'mine' }, trading: { enabled: false, maxOpen: 9 }, theme: 'ember' });
  });
  it('refuses files that are not a backup', () => {
    expect(() => readBackup({ hello: 1 })).toThrow(/not a Boobook backup/); expect(() => readBackup({ boobook_backup: 1, parts: {} })).toThrow(/empty/);
    expect(() => readBackup({ boobook_backup: 1, parts: { drawings: {} } })).toThrow(/damaged/);
    expect(readBackup({ boobook_backup: 1, madeAt: 5, parts: { drawings: [], evil: 'x', settings: { a: 1 } } })).toEqual({ boobook_backup: 1, madeAt: 5, parts: { drawings: [], settings: { a: 1 } } });
  });
});

describe('check my set-up', () => {
  const good: CheckDeps = {
    feed: () => ({ mode: 'ctrader', state: 'live', stale: false, marketOpen: true }), symbols: async () => 1700, candles: async () => 50,
    ai: () => ({ provider: 'claude', keySaved: true, runsToday: 2, maxPerDay: 20, otherUrl: '' }), news: async () => ({ calendar: 30, headlines: 80, errors: [] }), phone: () => ({ enabled: true, hasTopic: true }),
    shares: async () => 2500, economy: async () => ({ ok: ['RBA', 'FRED', 'World Bank'], failed: [] }), exchangeLists: async () => ({ which: 'ASX', n: 2000 }), macro: async () => ({ banks: 8, yields: 5, problems: [] }), library: async () => 1, disk: () => undefined, trading: () => false,
  };
  it('says everything is working when it is', async () => { const r = await runCheckup(good); expect(r.items).toHaveLength(13); expect(r.items.every((i) => i.state === 'ok')).toBe(true); expect(r.summary).toBe('Everything is working.'); });
  it('names what is broken and how to fix it, and one failure never stops the rest', async () => {
    const r = await runCheckup({ ...good, feed: () => ({ mode: 'ctrader', state: 'login-expired', stale: false, marketOpen: true }), shares: async () => { throw new Error('the price service answered 503'); }, phone: () => ({ enabled: false, hasTopic: false }), trading: () => true, disk: () => { throw new Error('EACCES'); } });
    const by = Object.fromEntries(r.items.map((i) => [i.id, i]));
    expect(by.feed).toMatchObject({ state: 'bad' }); expect(by.feed.fix).toMatch(/never renews a token/); expect(by.shares).toMatchObject({ state: 'bad', detail: 'the price service answered 503' }); expect(by.disk.state).toBe('bad');
    expect(by.phone.state).toBe('warn'); expect(by.trading.state).toBe('warn'); expect(by.news.state).toBe('ok'); expect(r.summary).toBe('3 things are not working, and 2 to look at.');
  });
  it('practice prices are a warning, not a fault', async () => { const r = await runCheckup({ ...good, feed: () => ({ mode: 'mock', state: 'live', stale: false, marketOpen: true }) }); expect(r.items[0].state).toBe('warn'); expect(r.summary).toMatch(/Everything needed is working/); });
});
