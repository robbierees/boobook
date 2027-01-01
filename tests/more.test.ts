import { describe, expect, it } from 'vitest';
import { exitFor, cleanHolding, type Holding } from '../shared/holdings';
import { narrow, sectorsIn, cleanScan } from '../shared/scans';
import { parseAsxList } from '../server/bigscan';
import { parseAsxDetails, parseFreeDetails, detailLine, bigMoney, asxCode } from '../shared/sharedetails';
import { ShareDetailSource } from '../server/sharedetails';
import { growthStats, rCurve, worthNoting } from '../shared/growth';
import { digestText } from '../shared/digest';
import { switchList, newList, renameList, deleteList, cleanLists, listNames, addGroup, renameGroup, deleteGroup, moveGroup, putInGroup, groupedList, cleanGroups, type ListState } from '../shared/watchlists';
import type { ScreenRow } from '../shared/screener';
import type { Candle } from '../shared/types';

const DAY = 86400, T0 = 1_700_000_000 - (1_700_000_000 % DAY);
const days = (closes: number[], range = 1): Candle[] => closes.map((c, i) => ({ time: T0 + i * DAY, open: c, high: c + range, low: c - range, close: c, volume: 1000 }));
const NOW = T0 + 400 * DAY;
const hold = (x: Partial<Holding>): Holding => ({ id: 'h1', ticker: 'BHP.AX', qty: 10, cost: 40, ...x });

describe('holding exit rules', () => {
  const up = Array.from({ length: 60 }, (_, i) => 50 + i); // 50 .. 109
  it('trailing stop sits a set per cent under the highest close and is not hit in an up-trend', () => {
    const e = exitFor(hold({ rule: 'trail', ruleValue: 20 }), days(up), NOW)!;
    expect(e.price).toBeCloseTo(109 * 0.8, 4); expect(e.hit).toBe(false); expect(e.awayPct).toBeCloseTo(20, 1);
  });
  it('trailing stop is hit when the last close falls below it', () => {
    const e = exitFor(hold({ rule: 'trail', ruleValue: 10 }), days([...up, 95]), NOW)!;
    expect(e.price).toBeCloseTo(98.1, 4); expect(e.hit).toBe(true); expect(e.text).toContain('below your exit');
  });
  it('trailing stop only counts closes since the buy date when one is given', () => {
    const c = days([200, ...up]); // an old high before the purchase
    const bought = new Date((T0 + 1 * DAY) * 1000).toISOString().slice(0, 10);
    expect(exitFor(hold({ rule: 'trail', ruleValue: 20, bought }), c, NOW)!.price).toBeCloseTo(109 * 0.8, 4);
    expect(exitFor(hold({ rule: 'trail', ruleValue: 20 }), c, NOW)!.price).toBeCloseTo(200 * 0.8, 4);
  });
  it('moving average and lowest close rules', () => {
    expect(exitFor(hold({ rule: 'ma', ruleValue: 10 }), days(up), NOW)!.price).toBeCloseTo(104.5, 4);
    expect(exitFor(hold({ rule: 'low', ruleValue: 5 }), days(up), NOW)!.price).toBe(104); // lowest of the 5 closes before the last
    expect(exitFor(hold({ rule: 'low', ruleValue: 5 }), days([...up, 100]), NOW)!.hit).toBe(true);
  });
  it('chandelier is the 22-day high less so many day-ranges', () => {
    const e = exitFor(hold({ rule: 'chandelier', ruleValue: 3 }), days(up, 1), NOW)!;
    expect(e.price).toBeCloseTo(110 - 3 * 2, 4); // high 110, each day's true range is 2
  });
  it('ignores a candle that has not finished, and needs enough history', () => {
    const c = days(up); const now = c[c.length - 1].time + 3600; // the last candle is still forming
    expect(exitFor(hold({ rule: 'trail', ruleValue: 20 }), c, now)!.price).toBeCloseTo(108 * 0.8, 4);
    expect(exitFor(hold({ rule: 'ma', ruleValue: 200 }), days(up), NOW)).toBeNull();
    expect(exitFor(hold({}), days(up), NOW)).toBeNull();
  });
  it('cleanHolding keeps a known rule inside its limits and drops an unknown one', () => {
    expect(cleanHolding({ ticker: 'bhp.ax', qty: 1, cost: 1, rule: 'trail', ruleValue: 500 }, 'x')).toMatchObject({ rule: 'trail', ruleValue: 60 });
    expect(cleanHolding({ ticker: 'bhp.ax', qty: 1, cost: 1, rule: 'trail' }, 'x').ruleValue).toBe(20);
    expect(cleanHolding({ ticker: 'bhp.ax', qty: 1, cost: 1, rule: 'sell-everything' }, 'x').rule).toBeUndefined();
  });
});

describe('narrowing a whole-market scan', () => {
  const row = (symbol: string, sector: string | undefined, cap: number | undefined, turnover: number): ScreenRow => ({ symbol, section: '', close: 1, changePct: 0, rsi: 50, score: 50, hits: [], sector, cap, turnover } as unknown as ScreenRow);
  const rows = [row('BHP.AX', 'Materials', 300e9, 400e6), row('CBA.AX', 'Banks', 250e9, 300e6), row('PDI.AX', 'Materials', 1e9, 6e6), row('XYZ.AX', undefined, 50e6, 0.6e6)];
  it('filters by industry, turnover and the largest N', () => {
    expect(narrow(rows, { sector: 'materials' }).map((r) => r.symbol)).toEqual(['BHP.AX', 'PDI.AX']);
    expect(narrow(rows, { minTurnover: 5e6 })).toHaveLength(3);
    expect(narrow(rows, { top: 2 }).map((r) => r.symbol)).toEqual(['BHP.AX', 'CBA.AX']);
    expect(narrow(rows, { sector: 'Materials', top: 2 }).map((r) => r.symbol)).toEqual(['BHP.AX']);
    expect(narrow(rows, {})).toHaveLength(4);
  });
  it('ranks by turnover when no company values are known (US list)', () => {
    const us = rows.map((r) => ({ ...r, cap: undefined }));
    expect(narrow(us, { top: 1 }).map((r) => r.symbol)).toEqual(['BHP.AX']);
  });
  it('lists the industries present, most common first', () => expect(sectorsIn(rows)).toEqual(['Materials', 'Banks']));
  it('a saved scan keeps its narrowing only on a whole-market list', () => {
    const base = { name: 'Miners', tf: 'W', rules: ['high-20'], when: 'weekly', time: '09:00' };
    expect(cleanScan({ ...base, universe: 'shares-asx-all', sector: 'Materials', top: 200, minTurnover: 1e6 }, 's1')).toMatchObject({ sector: 'Materials', top: 200, minTurnover: 1e6 });
    expect(cleanScan({ ...base, universe: 'shares-asx', sector: 'Materials', top: 200 }, 's1').sector).toBeUndefined();
  });
  it('reads both layouts of the ASX list', () => {
    const dir = '"ASX code","Company name","GICs industry group","Listing date","Market Cap"\n"BHP","BHP GROUP LIMITED","Materials","1885-08-13",298238140171\n"ZZZ","ZED CO","Not Applic","2020-01-01",\n';
    expect(parseAsxList(dir)).toEqual([['BHP.AX', 'Bhp Group Limited', 'Materials', 298238140171], ['ZZZ.AX', 'Zed Co', undefined, undefined]].map((r) => [r[0], expect.any(String), r[2], r[3]]));
    const old = 'ASX listed companies as at X\n\nCompany name,ASX code,GICS industry group\n"BHP GROUP LIMITED","BHP","Materials"\n';
    const o = parseAsxList(old); expect(o[0][0]).toBe('BHP.AX'); expect(o[0][2]).toBe('Materials'); expect(o[0][3]).toBeUndefined();
  });
});

describe('share details', () => {
  const header = { data: { displayName: 'BHP GROUP LIMITED', sector: 'Materials', industryGroup: 'Materials', marketCap: 298238140171, priceLast: 58.63 } };
  const stats = { data: { priceEarningsRatio: 19.7759, earningsPerShare: 2.96624, yieldAnnual: 4.1227, dividend: 1.3799, dividendCurrency: 'USD', dateExDate: '2026-09-03', datePayDate: '2026-09-23', frankingPercent: 100, priceFiftyTwoWeekHigh: 68.77, priceFiftyTwoWeekLow: 44.7 } };
  it('reads an ASX company page', () => {
    const d = parseAsxDetails('BHP.AX', header, stats);
    expect(d).toMatchObject({ name: 'BHP GROUP LIMITED', sector: 'Materials', marketCap: 298238140171, pe: 19.7759, yieldPct: 4.1227, high52: 68.77 });
    expect(d.lastDividend).toEqual({ amount: 1.3799, currency: 'AUD', exDate: '2026-09-03', payDate: '2026-09-23', frankingPct: 100 });
    expect(detailLine(d)).toBe('Materials · $298.2 billion · yield 4.1% · P/E 19.8');
    expect(parseAsxDetails('BHP.AX', header, null).pe).toBeUndefined();
    expect(() => parseAsxDetails('NOPE.AX', { data: {} }, null)).toThrow();
  });
  it('works a yield out of the dividends of the last year for other shares', () => {
    const now = 1_800_000_000;
    const json = { chart: { result: [{ meta: { longName: 'Apple Inc.', currency: 'USD', fullExchangeName: 'NasdaqGS', regularMarketPrice: 200, fiftyTwoWeekHigh: 250, fiftyTwoWeekLow: 150 }, events: { dividends: { a: { amount: 0.25, date: now - 30 * DAY }, b: { amount: 0.25, date: now - 120 * DAY }, c: { amount: 0.24, date: now - 500 * DAY } } } }] } };
    const d = parseFreeDetails('AAPL', json, now);
    expect(d).toMatchObject({ name: 'Apple Inc.', exchange: 'NasdaqGS', yieldPct: 0.25, dividendsLastYear: 2, high52: 250 });
    expect(d.lastDividend?.amount).toBe(0.25);
    expect(() => parseFreeDetails('NOPE', { chart: { result: null } }, now)).toThrow('no such ticker');
  });
  it('asks the ASX for .AX tickers, the free source for others, and remembers the answer', async () => {
    const asked: string[] = [];
    const f = (async (url: string) => { asked.push(url); return { ok: true, status: 200, json: async () => (url.includes('/header') ? header : url.includes('key-statistics') ? stats : { chart: { result: [{ meta: { longName: 'Apple Inc.', regularMarketPrice: 200 } }] } }) }; }) as unknown as typeof fetch;
    const src = new ShareDetailSource(f);
    expect((await src.details('$bhp.ax')).sector).toBe('Materials');
    await src.details('BHP.AX'); expect(asked).toHaveLength(3); expect(asked[2]).toContain('/announcements');
    expect((await src.details('AAPL')).name).toBe('Apple Inc.');
    expect(asked[3]).toContain('events=div');
    await expect(src.details('!!')).rejects.toThrow();
  });
  it('small helpers', () => { expect(asxCode('BHP.AX')).toBe('BHP'); expect(asxCode('AAPL')).toBeNull(); expect(bigMoney(2.5e12)).toBe('$2.50 trillion'); expect(bigMoney(45e6)).toBe('$45 million'); });
});

describe('account growth', () => {
  const at = (iso: string) => Date.parse(iso) / 1000;
  it('works out change, the worst dip and each month', () => {
    const s = [{ t: at('2026-11-20T00:00:00Z'), b: 1000 }, { t: at('2026-11-28T00:00:00Z'), b: 1200 }, { t: at('2026-12-05T00:00:00Z'), b: 900 }, { t: at('2026-12-20T00:00:00Z'), b: 1100 }];
    const g = growthStats(s, 'UTC')!;
    expect(g).toMatchObject({ start: 1000, now: 1100, change: 100, changePct: 10, peak: 1200, maxDrawdownPct: 25 });
    expect(g.currentDrawdownPct).toBeCloseTo(8.33, 2);
    expect(g.months).toEqual([{ month: '2026-11', start: 1000, end: 1200, change: 200, changePct: 20 }, { month: '2026-12', start: 1200, end: 1100, change: -100, changePct: -8.33 }]);
    expect(growthStats([])).toBeNull();
  });
  it('only writes a reading down when it changed or a day has passed', () => {
    expect(worthNoting(undefined, 100, 10)).toBe(true);
    expect(worthNoting({ t: 10, b: 100 }, 100, 500)).toBe(false);
    expect(worthNoting({ t: 10, b: 100 }, 100.5, 500)).toBe(true);
    expect(worthNoting({ t: 10, b: 100 }, 100, 10 + DAY)).toBe(true);
  });
  it('adds journal results up in time order and skips entries without one', () => {
    expect(rCurve([{ time: 30, r: -1 }, { time: 10, r: 2 }, { time: 20, r: null }])).toEqual([{ time: 10, value: 2 }, { time: 30, value: 1 }]);
  });
});

describe('weekly digest', () => {
  it('puts the week into one message', () => {
    const d = digestText({
      movers: [{ symbol: 'AUS200', weekPct: 1.2 }, { symbol: 'XAUUSD', weekPct: -2.5 }, { symbol: 'US500', weekPct: 0.4 }],
      holdings: [{ currency: 'AUD', value: 12345.6, weekPct: 1.5, best: { ticker: 'BHP.AX', weekPct: 3 }, worst: { ticker: 'CBA.AX', weekPct: -1 }, belowExit: ['CBA.AX'] }],
      scans: [{ name: 'Weekly buys', matches: 11, fresh: ['PDI.AX'] }],
      events: [{ day: 'Wed', currency: 'USD', title: 'CPI' }],
      balance: { now: 10500, weekChange: 500, weekPct: 5 },
    })!;
    expect(d.title).toBe('Boobook: your week');
    expect(d.body).toContain('up AUS200 +1.2%, US500 +0.4%; down XAUUSD -2.5%');
    expect(d.body).toContain('Holdings AUD: 12,346 (+1.5% this week). Best BHP.AX +3.0%, worst CBA.AX -1.0%. Below your exit: CBA.AX.');
    expect(d.body).toContain('Scan "Weekly buys": 11 matching, new PDI.AX.');
    expect(d.body).toContain('Wed USD CPI'); expect(d.body).toContain('Account: 10,500 (+500, +5.00% this week)');
    expect(d.body.endsWith('Information only, not advice.')).toBe(true);
  });
  it('says nothing when there is nothing to say', () => expect(digestText({ movers: [], holdings: [], scans: [], events: [] })).toBeNull());
});

describe('named watchlists', () => {
  const start = (): ListState => ({ watchlist: ['AUS200', 'US500'], listName: 'Favourites', otherLists: [] });
  it('makes, switches, renames and deletes lists without losing any', () => {
    const s = start();
    newList(s, ' ASX miners '); expect(s).toMatchObject({ listName: 'ASX miners', watchlist: [] });
    s.watchlist = ['$BHP.AX'];
    expect(listNames(s)).toEqual(['ASX miners', 'Favourites']);
    switchList(s, 'Favourites'); expect(s.watchlist).toEqual(['AUS200', 'US500']); expect(s.otherLists).toEqual([{ name: 'ASX miners', symbols: ['$BHP.AX'] }]);
    renameList(s, 'Indices'); expect(s.listName).toBe('Indices');
    deleteList(s); expect(s).toMatchObject({ listName: 'ASX miners', watchlist: ['$BHP.AX'], otherLists: [] });
  });
  it('refuses a blank or repeated name and deleting the last list', () => {
    const s = start();
    expect(() => newList(s, '  ')).toThrow(); expect(() => newList(s, 'favourites')).toThrow(); expect(() => deleteList(s)).toThrow('only list');
    newList(s, 'Ideas'); expect(() => renameList(s, 'Favourites')).toThrow();
    switchList(s, 'Nope'); expect(s.listName).toBe('Ideas');
  });
  it('breaks a list into its own categories, and each list keeps its own', () => {
    const s = start(), sec = (x: string) => (x === 'XAUUSD' ? 'Metals' : 'Indices'), show = () => groupedList(s.watchlist, s.listGroups!, sec).map((g) => `${g.name}: ${g.symbols.join(' ')}`);
    expect(addGroup(s, ' Swing ')).toBe('Swing'); addGroup(s, 'Day'); expect(() => addGroup(s, 'swing')).toThrow('already'); expect(() => addGroup(s, ' ')).toThrow('name');
    putInGroup(s, 'US500', 'Swing'); putInGroup(s, 'XAUUSD', 'Swing', 'US500'); // XAUUSD was not in the list, so it is added
    expect(s.watchlist).toEqual(['AUS200', 'US500', 'XAUUSD']); expect(show()).toEqual(['Swing: XAUUSD US500', 'Day: ', 'Indices: AUS200']);
    putInGroup(s, 'XAUUSD', 'Day'); moveGroup(s, 'Day', -1); moveGroup(s, 'Day', -1); expect(show()).toEqual(['Day: XAUUSD', 'Swing: US500', 'Indices: AUS200']);
    newList(s, 'Miners'); expect(s.listGroups).toEqual([]); switchList(s, 'Favourites'); expect(show()[0]).toBe('Day: XAUUSD');
    renameGroup(s, 'Day', 'Gold'); expect(() => renameGroup(s, 'Gold', 'SWING')).toThrow(); putInGroup(s, 'US500', null); deleteGroup(s, 'Gold');
    expect(show()).toEqual(['Swing: ', 'Indices: AUS200 US500', 'Metals: XAUUSD']); expect(s.watchlist).toHaveLength(3); // nothing left the list
  });
  it('tidies categories: one market is never in two', () => expect(cleanGroups([{ name: 'A', symbols: ['X', 4, 'Y'] }, { name: 'B', symbols: ['X', 'Z'] }, { name: 'a' }, null])).toEqual([{ name: 'A', symbols: ['X', 'Y'] }, { name: 'B', symbols: ['Z'] }]));
  it('tidies lists read from a file', () => expect(cleanLists([{ name: 'A', symbols: ['X', 5] }, { name: 'a', symbols: [] }, { symbols: [] }, 'junk'])).toEqual([{ name: 'A', symbols: ['X'] }]));
});

describe('the AI can read holdings, share details, whole-market scans and comparisons', () => {
  it('uses the read-only extras and never sees them in replay', async () => {
    const fs = await import('node:fs'), os = await import('node:os'), path = await import('node:path');
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-more-'));
    const { App } = await import('../server/app');
    const { Agent } = await import('../server/agent');
    const app = new App(); app.feed.stop();
    const agent: any = new Agent(app, 0, () => undefined);
    const row = (symbol: string, sector: string, turnover: number, hits: string[]) => ({ symbol, section: '', close: 10, changePct: 1, rsi: 60, score: 90, hits, sector, turnover });
    agent.extras = {
      bigResult: (list: string, tf: string) => ({ tf, universe: list, scanned: 3, at: 1_800_000_000, rows: [row('BHP.AX', 'Materials', 400e6, ['high-20']), row('CBA.AX', 'Banks', 300e6, ['high-20']), row('TNY.AX', 'Materials', 1e6, [])], problems: [], shares: true, names: { 'BHP.AX': 'BHP Group' } }),
      holdings: async () => ({ rows: [{ id: 'h', ticker: 'BHP.AX', qty: 10, cost: 40, name: 'BHP Group', currency: 'AUD', last: 58, dayPct: 1.234, weekPct: 2, value: 580, gain: 180, gainPct: 45, dayGain: 7, score: 35, hits: [], trend: 'Down-trend', exit: { price: 60, hit: true, at: 1, awayPct: -3, text: 'Closed at 58.00, below your exit of 60.00.' } }], totals: [{ currency: 'AUD', count: 1, value: 580, cost: 400, gain: 180, gainPct: 45, dayGain: 7 }] }),
      details: async (t: string) => ({ ticker: t, name: 'BHP GROUP LIMITED', sector: 'Materials', source: 'ASX company page' }),
    };
    const call = (name: string, args: any, replay = false) => { agent.run = { token: 't', symbol: 'AUS200', analyses: new Map(), watch: false, mode: replay ? 'replay' : 'live' }; return agent.callTool(name, args); };
    const h = await call('get_holdings', {});
    expect(h.holdings[0]).toMatchObject({ ticker: 'BHP.AX', trend: 'Down-trend', last_day_pct: 1.23 }); expect(h.holdings[0].exit_rule).toContain('below your exit');
    app.settings.screens = [{ id: 'a1', name: 'Penny miners', universe: 'shares-asx-all', tf: 'D', rules: [], match: 'all', limit: 40, sector: 'Materials', f: { turnover: [null, 5e6] } }]; app.settings.ai.watchScreen = 'a1';
    const own = await call('screen_markets', { screen: 'penny miners' }); expect(own.matches.map((m: any) => m.symbol)).toEqual(['$TNY.AX']); await expect(call('screen_markets', { screen: 'nope' })).rejects.toThrow(/Penny miners/);
    const look = (symbol: string, screen: unknown) => { agent.run = { token: 't', symbol: 'AUS200', analyses: new Map(), watch: true, mode: 'live', screen }; return agent.callTool('watch_market', { symbol }); };
    expect((await look('$TNY.AX', agent.watchScreen())).looking_at).toBe('$TNY.AX'); await expect(look('$CBA.AX', agent.watchScreen())).rejects.toThrow(/favourites|broker/); await expect(look('$TNY.AX', undefined)).rejects.toThrow(/favourites|broker/); // only what the screen matches, and only when it was handed over
    const s = await call('screen_markets', { universe: 'shares-asx-all', tf: 'W', rules: ['high-20'], sector: 'materials' });
    expect(s.matches.map((m: any) => m.symbol)).toEqual(['$BHP.AX']); expect(s.matches[0].name).toBe('BHP Group');
    expect((await call('get_share_details', { ticker: 'BHP.AX' })).sector).toBe('Materials');
    expect((await call('get_holdings', {}, true)).note).toContain('replay');
  });
});
