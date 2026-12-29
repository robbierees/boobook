import { describe, expect, it } from 'vitest';
import { SharePrices, parseShares, shareUrl, weekly } from '../server/shares';
import { MY_SHARES, SHARE_LISTS, cleanTicker, isShareList, shareTickers } from '../shared/sharelists';
import { App } from '../server/app';

const DAY = 86400, MON = Date.UTC(2026, 11, 21, 14, 30) / 1000; // Monday 21 Dec 2026
const answer = (closes: (number | null)[], start = MON, adj?: number[]) => ({ chart: { result: [{ meta: {}, timestamp: closes.map((_, i) => start + i * DAY), indicators: { quote: [{ open: closes.map((c) => c && c - 1), high: closes.map((c) => c && c + 2), low: closes.map((c) => c && c - 2), close: closes, volume: closes.map(() => 100) }], adjclose: [{ adjclose: adj ?? closes }] } }], error: null } });

describe('share prices', () => {
  it('only asks one fixed address, for a real-looking ticker', () => {
    expect(shareUrl('bhp.ax')).toBe('https://query1.finance.yahoo.com/v8/finance/chart/BHP.AX?range=5y&interval=1d');
    expect(shareUrl('BRK-B')).toContain('/chart/BRK-B?');
    for (const bad of ['', '../x', 'A/B', 'AAPL?x=1', 'A B', 'TOOLONGTICKER1']) expect(() => shareUrl(bad)).toThrow();
    expect(cleanTicker(' aapl ')).toBe('AAPL'); expect(cleanTicker('a&b')).toBeNull();
  });
  it('reads candles, skips a day with no close yet, and adjusts for splits and dividends', () => {
    const c = parseShares(answer([100, 110, null], MON, [50, 110, 0]));
    expect(c).toHaveLength(2);
    expect(c[0]).toMatchObject({ time: MON, open: 49.5, high: 51, low: 49, close: 50 }); expect(c[1].close).toBe(110);
    expect(() => parseShares({ chart: { result: null, error: { description: 'No data found' } } })).toThrow(/No data found/);
  });
  it('builds weekly candles from daily ones', () => {
    const d = parseShares(answer([10, 11, 12, 13, 14, null, null, 20, 21])), w = weekly(d); // Mon-Fri, weekend, Mon-Tue
    expect(w).toHaveLength(2);
    expect(w[0]).toMatchObject({ time: Date.UTC(2026, 11, 21) / 1000, open: 9, high: 16, low: 8, close: 14, volume: 500 });
    expect(w[1]).toMatchObject({ time: Date.UTC(2026, 11, 28) / 1000, open: 19, close: 21 });
  });
  it('keeps an answer for half an hour and reports a missing ticker plainly', async () => {
    let asked = 0, clock = 1_000_000;
    const fake = (async (url: string) => { asked++; return url.includes('NOPE') ? { ok: false, status: 404, json: async () => ({}) } : { ok: true, status: 200, json: async () => answer([10, 11]) }; }) as unknown as typeof fetch;
    const s = new SharePrices(fake, () => clock, 0);
    expect(await s.daily('AAPL')).toHaveLength(2); await s.daily('aapl'); expect(asked).toBe(1);
    clock += 31 * 60 * 1000; await s.daily('AAPL'); expect(asked).toBe(2);
    await expect(s.daily('NOPE')).rejects.toThrow(/no such ticker/);
  });
  it('the lists are well formed', () => {
    const sectors = SHARE_LISTS.find((l) => l.id === 'shares-us-sectors')!;
    expect(sectors.tickers).toHaveLength(11);
    for (const l of SHARE_LISTS) { expect(isShareList(l.id)).toBe(true); expect(new Set(l.tickers.map((t) => t[0])).size).toBe(l.tickers.length); for (const [t, n] of l.tickers) { expect(cleanTicker(t)).toBe(t); expect(n.length).toBeGreaterThan(1); } }
    expect(SHARE_LISTS.find((l) => l.id === 'shares-asx')!.tickers.every(([t]) => t.endsWith('.AX'))).toBe(true);
    expect(shareTickers(MY_SHARES, 'bhp.ax, aapl  bhp.ax ; bad/one')).toEqual([['BHP.AX', ''], ['AAPL', '']]);
    expect(isShareList('Forex')).toBe(false);
  });
});

describe('share lists in the screener and the mood read-out', () => {
  const rising = (n: number, step: number) => { const start = Math.floor(Date.now() / 1000) - n * DAY; return answer(Array.from({ length: n }, (_, i) => 100 + i * step), start); };
  const app = new App(); app.feed.stop();
  const asked: string[] = [];
  app.shares = new SharePrices((async (url: string) => { asked.push(url); const t = decodeURIComponent(url.split('/chart/')[1].split('?')[0]); if (t === 'XLU') return { ok: false, status: 500, json: async () => ({}) }; return { ok: true, status: 200, json: async () => rising(400, t === 'XLK' ? 1 : t === 'XLE' ? -0.1 : 0.2) }; }) as unknown as typeof fetch, () => Date.now(), 0);

  it('sector rotation runs on the sector funds, never on the broker feed', async () => {
    const d = await app.mood('shares-us-sectors', 60);
    expect(d.shares).toBe(true); expect(d.names!.XLK).toBe('Technology');
    expect(d.rotation).toHaveLength(10); expect(d.now!.markets).toBe(10); expect(d.problems.join()).toContain('XLU');
    const by = Object.fromEntries(d.rotation.map((r) => [r.symbol, r]));
    expect(by.XLK.strength).toBeGreaterThan(0); expect(by.XLE.strength).toBeLessThan(0);
    expect(asked.every((u) => u.startsWith('https://query1.finance.yahoo.com/v8/finance/chart/'))).toBe(true);
  });
  it('the screener scans a share list on daily and weekly candles only', async () => {
    const r = await app.screen('shares-us-sectors', 'W', 60);
    expect(r.shares).toBe(true); expect(r.rows).toHaveLength(10); expect(r.rows.find((x) => x.symbol === 'XLK')!.section).toBe('Technology');
    await expect(app.screen('shares-us-sectors', '1h', 60)).rejects.toThrow(/daily and weekly/);
  });
  it('an empty own list says how to fill it, and a dead service says so', async () => {
    expect((await app.screen(MY_SHARES, 'D', 60)).note).toMatch(/Add tickers in Settings/);
    const dead = new App(); dead.feed.stop();
    dead.shares = new SharePrices((async () => ({ ok: false, status: 503, json: async () => ({}) })) as unknown as typeof fetch, () => Date.now(), 0);
    await expect(dead.screen('shares-us-sectors', 'D', 60)).rejects.toThrow(/did not answer/);
    await expect(dead.mood('shares-us-sectors', 60)).rejects.toThrow(/did not answer/);
  });
});
