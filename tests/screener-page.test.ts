// The Screener page: the one Yahoo switch, number filters, saved screens, and the words of a shared set-up.
import os from 'node:os';
import { describe, expect, it } from 'vitest';
import { BigScan } from '../server/bigscan';
import { CompanySource } from '../server/company';
import { Outside } from '../server/outside';
import { ShareDetailSource } from '../server/sharedetails';
import { SharePrices } from '../server/shares';
import { bulkList, bulkRow } from '../server/yahoo';
import { headline, HOLE, raising, trueWidth } from '../shared/course';
import { applyScreen, cleanScan, type Screen } from '../shared/scans';
import { cleanRanges, gains, inRanges, sparkAt, sparkOf, typed, type ScreenRow } from '../shared/screener';
import { shareDigits } from '../shared/sharelists';
import { POST_MAX, postLength, postLink, postText } from '../shared/sharepost';
import { DEFAULT_SETTINGS, type WatchSetup } from '../shared/types';

const q = (o: object) => ({ symbol: 'ABC.AX', longName: 'Abc Mining Limited', regularMarketPrice: 0.05, averageDailyVolume3Month: 2e6, marketCap: 4e7, currency: 'AUD', financialCurrency: 'AUD', regularMarketTime: 1, ...o });
const row = (symbol: string, o: Partial<ScreenRow>): ScreenRow => ({ symbol, section: '', close: 1, time: 1, changePct: 0, rsi: 50, score: 50, atrPct: 2, hits: [], ...o });

describe('Yahoo behind one switch', () => {
  it('is off in a new copy, and no reader contacts Yahoo while it is off', async () => {
    expect(DEFAULT_SETTINGS.companyYahoo === true).toBe(false);
    const asked: string[] = [], fake = (async (u: string) => { asked.push(String(u)); return new Response('{}'); }) as any, keep = { load: ((_: string, d: unknown) => d) as any, save: () => undefined };
    const sh = new SharePrices(fake), b = new BigScan(fake, 0, keep), d = new ShareDetailSource(fake), c = new CompanySource(os.tmpdir(), fake, Date.now, async () => []), o = new Outside(fake); let bulk = 0; b.bulk = async () => { bulk++; return []; };
    for (const x of [sh, b, d, c, o]) { x.yahooOn = () => false; if ('asxOn' in x) (x as any).asxOn = () => false; }
    await expect(sh.candles('BHP.AX', 'D')).rejects.toThrow(/switched off/); await expect(b.start('shares-asx-all')).rejects.toThrow(/switched off/); await d.details('BHP.AX').catch(() => undefined); await c.about('BHP.AX', false).catch(() => undefined); expect(await o.fearIndex()).toBeNull();
    expect(asked.filter((u) => /yahoo/.test(u))).toEqual([]); expect(bulk).toBe(0);
  });
  it('leaves out a company value or ratio that cannot be right', () => {
    expect(bulkRow(q({}))).toMatchObject({ ticker: 'ABC.AX', name: 'Abc Mining', turnover: 100000, cap: 4e7 });
    expect(bulkRow(q({ marketCap: 1.19e10 }))!.cap).toBeUndefined(); expect(bulkRow(q({ priceToBook: 2, financialCurrency: 'USD' }))!.pb).toBeUndefined(); expect(bulkRow(q({ trailingPE: -4 }))!.pe).toBeUndefined(); expect(bulkRow(q({ regularMarketPrice: 0 }))).toBeNull();
  });
  it('reads each industry, then the rest, and keeps each share once', async () => {
    const all = Array.from({ length: 60 }, (_, i) => q({ symbol: `A${i}.AX` })); let n = 0;
    const fake = (async (u: string, o: any) => { if (/fc\.yahoo/.test(u)) return new Response('', { headers: { 'set-cookie': 'A=1; Path=/' } }); if (/getcrumb/.test(u)) return new Response('abc'); n++; const g = /Basic Materials/.test(o.body); return new Response(JSON.stringify({ finance: { result: [{ total: g ? 1 : 60, quotes: g ? all.slice(0, 1) : /"sector"|"ETF"/.test(o.body) ? [] : all }] } })); }) as any;
    const r = await bulkList('shares-asx-all', fake, 0); expect(r).toHaveLength(60); expect(r.find((x) => x.ticker === 'A0.AX')!.sector).toBe('Mining and materials'); expect(r[5].sector).toBeUndefined(); expect(n).toBe(14); // and the funds: one list, and the ones that list misses
  });
  it('files ASX funds as ETFs, also those the source calls shares, without a company value', async () => {
    const shares = [...Array.from({ length: 60 }, (_, i) => q({ symbol: `A${i}.AX` })), q({ symbol: 'BBOZ.AX', longName: 'Betashares Australian Equities Strong Bear Currency Hedged Complex ETF' }), q({ symbol: 'PAXX.AX', longName: 'Platinum Asia Fund (Quoted Managed Hedge Fund)' }), q({ symbol: 'GOLD.AX', longName: 'Global X Physical Gold Structured' }), q({ symbol: 'STR.AX', longName: 'Structured Monitoring Products Limited' })];
    const fake = (async (u: string, o: any) => { if (/fc\.yahoo/.test(u)) return new Response('', { headers: { 'set-cookie': 'A=1; Path=/' } }); if (/getcrumb/.test(u)) return new Response('abc'); if (/v7\/finance\/quote/.test(u)) return new Response(JSON.stringify({ quoteResponse: { result: [q({ symbol: 'PMGOLD.AX', longName: 'Perth Mint Gold Structured Product' })] } })); const list = /"ETF"/.test(o.body) ? [q({ symbol: 'VAS.AX', longName: 'Vanguard Australian Shares Index ETF' })] : /"sector"/.test(o.body) ? [] : shares; return new Response(JSON.stringify({ finance: { result: [{ total: list.length, quotes: list }] } })); }) as any;
    const r = await bulkList('shares-asx-all', fake, 0), f = r.filter((x) => x.sector === 'ETFs'); expect(f.map((x) => x.ticker).sort()).toEqual(['BBOZ.AX', 'GOLD.AX', 'PAXX.AX', 'PMGOLD.AX', 'VAS.AX']); expect(f.some((x) => x.cap || x.pe || x.pb)).toBe(false); expect(r.find((x) => x.ticker === 'STR.AX')!.sector).toBeUndefined();
  });
});
describe('filters and saved screens', () => {
  it('works out gains by the calendar, and leaves out what the candles do not reach', () => {
    const c = Array.from({ length: 200 }, (_, i) => ({ time: Date.UTC(2026, 5, 1) / 1000 + i * 86400, open: 100 + i, high: 100 + i, low: 100 + i, close: 100 + i, volume: 1 })), g = gains(c, 'D');
    expect(g.w1).toBeCloseTo((299 / 292 - 1) * 100, 0); expect(g.m3).toBeGreaterThan(40); expect(g.y1).toBeUndefined();
  });
  it('keeps only rows inside every range, and a row with no figure never passes', () => {
    const rows = [row('A', { close: 0.5, turnover: 9e4 }), row('B', { close: 3, turnover: 9e6 }), row('C', { close: 0.2 })], f = cleanRanges({ close: [null, 1], turnover: [50000, null], bogus: [1, 2] });
    expect(Object.keys(f).sort()).toEqual(['close', 'turnover']); expect(inRanges(rows, f).map((r) => r.symbol)).toEqual(['A']);
    const s: Screen = { id: 'x', name: 'Penny', universe: 'shares-asx-all', tf: 'D', rules: ['strong-up'], match: 'all', limit: 40, f }; expect(applyScreen(rows, s)).toEqual([]); rows[0].hits = ['strong-up']; expect(applyScreen(rows, s)).toHaveLength(1);
  });
  it('a schedule may have filters and no rules, but not neither', () => { const b = { name: 'Penny', universe: 'shares-asx-all', tf: 'D', rules: [], match: 'all', time: '17:00', when: 'daily' }; expect(cleanScan({ ...b, f: { close: [null, 1] } }, 'a').f).toEqual({ close: [null, 1] }); expect(() => cleanScan(b, 'a')).toThrow(); });
  it('reads 50k, $2.5m and 1b, draws the small chart and picks the decimals', () => { expect([typed('50k'), typed('$2.5m'), typed('1b'), typed('-3%'), typed('cat')]).toEqual([50000, 2500000, 1e9, -3, null]); expect(sparkAt(sparkOf([1, 2, 3]))).toEqual([0, 18 / 35, 1]); expect([shareDigits(0.004), shareDigits(0.515), shareDigits(58.9)]).toEqual([4, 3, 2]); });
});
describe('sharing a set-up on X', () => {
  const s = { id: 'x', time: 1, symbol: 'EURUSD', direction: 'long', tf: '1h', quality: 80, title: 'Bounce from support', summary: '', entry: 1.105, invalidation: 1.101, target: 1.115, grade: 'A', met: 8, of: 9 } as unknown as WatchSetup;
  it('describes, fits, and goes to X’s own page for a filled-in post', () => {
    const t = postText(s, 5); expect(t).toContain('EURUSD, 1h chart (long): Bounce from support'); expect(t).toContain('wrong below 1.10100'); expect(t).toContain('not advice'); expect(t).not.toMatch(/\b(buy|sell)\b/i); expect(postLength(t)).toBeLessThanOrEqual(POST_MAX);
    expect(new URL(postLink(t)).searchParams.get('text')).toBe(t); expect(postLink(t).startsWith('https://x.com/intent/tweet?')).toBe(true); expect(postLength(postText({ ...s, title: 'word '.repeat(90) }, 5))).toBeLessThanOrEqual(POST_MAX);
  });
  it('never puts a share’s price in a post', () => { const t = postText({ ...s, symbol: '$SMI.AX', entry: 0.965, invalidation: 0.9, target: 1.2 }, 3); expect(t).toContain('ASX:SMI, 1h chart'); expect(t).not.toMatch(/0\.9|1\.2/); });
});
describe('the sums in the mining lessons', () => {
  it('true width, headline and raising, by hand', () => {
    expect(trueWidth(20, 90)).toBe(20); expect(trueWidth(20, 30)).toBeCloseTo(10, 9); expect(headline(0, 1, false, [1, 3])).toEqual({ m: 2, grade: 2, best: 3 }); expect(headline(0, 1, true, [1, 3]).grade).toBe(1);
    expect(headline(1, 12).grade).toBeGreaterThan(3); expect(headline(1, 12, true).grade).toBeLessThan(0.6); expect(HOLE).toHaveLength(16);
    expect(raising(1.8, 1.2, 0, 3)).toEqual({ quarters: 1.5, shares: 500, yours: 1 }); expect(raising(1.8, 1.2, 3, 3)).toMatchObject({ shares: 600 }); expect(raising(1.8, 1.2, 3, 3).quarters).toBeCloseTo(4, 9);
  });
});
