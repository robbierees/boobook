// The account's own money: exchange rates, position size, the risk limit and the daily loss limit.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { conversionLegs, currencyName, openProfitOf, rateOf, sizeFor, type Pair } from '../shared/money';
import { checkAmend, planOrder } from '../shared/orders';
import { RateLimiter } from '../server/feed/allowlist';
import { CTraderFeed } from '../server/feed/ctrader';

const PAIRS: Pair[] = [
  { symbol: 'AUDUSD', base: 'AUD', quote: 'USD' }, { symbol: 'EURUSD', base: 'EUR', quote: 'USD' }, { symbol: 'USDJPY', base: 'USD', quote: 'JPY' },
  { symbol: 'USDHKD', base: 'USD', quote: 'HKD' }, { symbol: 'EURAUD', base: 'EUR', quote: 'AUD' }, { symbol: 'US500', base: 'US500', quote: 'USD' }, { symbol: 'AUS200', base: 'AUS200', quote: 'AUD' },
];
const PRICES: Record<string, number> = { AUDUSD: 0.65, EURUSD: 1.17, USDJPY: 156, USDHKD: 7.8, EURAUD: 1.8 };
const rate = async (from: string, to = 'AUD') => { const l = conversionLegs(PAIRS, from, to); return l ? rateOf(l, async (s) => PRICES[s]) : null; };

describe('exchange rate to the account currency (Australian dollar account)', () => {
  it('matches rates worked out by hand', async () => {
    expect(await rate('AUD')).toBe(1); // AUS200
    expect(await rate('USD')).toBeCloseTo(1 / 0.65, 10); // US500, EURUSD: one US dollar is 1.538 Australian
    expect(await rate('EUR')).toBe(1.8); // straight from EURAUD
    expect(await rate('JPY')).toBeCloseTo(1 / 156 / 0.65, 10); // no AUDJPY in the list: yen to US dollar to Australian dollar
    expect(await rate('HKD')).toBeCloseTo(1 / 7.8 / 0.65, 10);
  });
  it('gives nothing rather than guess when there is no route or no price', async () => {
    expect(await rate('ZAR')).toBeNull(); expect(conversionLegs(PAIRS, '', 'AUD')).toBeNull();
    await expect(rateOf([{ symbol: 'AUDUSD', invert: true }], async () => 0)).rejects.toThrow('AUDUSD');
  });
  it('names a currency by what most pairs call it', () => {
    const p = [{ symbol: 'HKTECH', base: '50', quote: '9' }, { symbol: 'USDHKD', base: '7', quote: '9' }, { symbol: 'EURHKD', base: '3', quote: '9' }];
    expect(currencyName(p, '9')).toBe('HKD'); expect(currencyName(p, '7')).toBe('USD'); expect(currencyName(p, '77')).toBeUndefined();
    expect(currencyName(p.slice(0, 2), '9')).toBeUndefined(); // a tie: no name rather than a wrong one
  });
  it('never treats an index as a currency pair', () => { expect(conversionLegs([{ symbol: 'US500', base: 'USD', quote: 'AUD' }], 'USD', 'AUD')).toBeNull(); });
});

describe('size', () => {
  it('is rounded down to the broker step and allows for the exchange rate', () => {
    // risk 100 AUD, stop 20 points away. AUS200: 5 units. US500 at 1.5385: 100 / 30.77 = 3.25, so 3.2.
    expect(sizeFor(100, 20, 1, 0.1)).toBe(5); expect(sizeFor(100, 20, 1 / 0.65, 0.1)).toBe(3.2);
    // USDJPY, stop 0.5 yen away, 0.00986 AUD per yen: 100 / 0.00493 = 20280 units, in steps of 1000
    expect(sizeFor(100, 0.5, 1 / 156 / 0.65, 1000)).toBe(20000);
    expect(sizeFor(1, 20, 1, 0.1)).toBe(0);
  });
  it('is unknown without a rate', () => { expect(sizeFor(100, 20, undefined)).toBeUndefined(); expect(sizeFor(undefined, 20, 1)).toBeUndefined(); expect(sizeFor(100, 0, 1)).toBeUndefined(); });
});

describe('the risk limit is in account money', () => {
  const cfg = { enabled: true, maxRiskPct: 1, maxOpen: 3 }, rules = { min: 0.1, max: 1e6, step: 0.1, digits: 1 }, quote = { bid: 6000, ask: 6001 };
  const req = { symbol: 'US500', side: 'buy' as const, volume: 4, entry: 6001, stopLoss: 5981, takeProfit: 6041 };
  it('refuses a US trade that only looks small enough in US dollars', () => { // 20 x 4 = 80 USD = 0.8%, but 123.08 AUD = 1.23% of 10,000 AUD
    expect(planOrder(req, quote, { cfg, rules, balance: 10000, openCount: 0, rate: 1 }).ok).toBe(true);
    expect(planOrder(req, quote, { cfg, rules, balance: 10000, openCount: 0, rate: 1 / 0.65 })).toMatchObject({ ok: false });
    const ok = planOrder({ ...req, volume: 3.2 }, quote, { cfg, rules, balance: 10000, openCount: 0, rate: 1 / 0.65 });
    expect(ok.ok).toBe(true); if (ok.ok) { expect(ok.risk).toBeCloseTo(98.46, 2); expect(ok.reward).toBeCloseTo(196.92, 2); }
  });
  it('lets a yen trade through that looks far too big in yen', () => {
    const r = planOrder({ symbol: 'USDJPY', side: 'buy', volume: 20000, entry: 156, stopLoss: 155.5, takeProfit: 157 }, { bid: 155.99, ask: 156 }, { cfg, rules: { min: 1000, step: 1000, digits: 3 }, balance: 10000, openCount: 0, rate: 1 / 156 / 0.65 });
    expect(r.ok).toBe(true); if (r.ok) expect(r.riskPctOfBalance).toBeCloseTo(0.986, 3);
  });
  it('refuses when the rate is missing or nonsense', () => { for (const rate of [undefined, 0, -1, NaN]) expect(planOrder(req, quote, { cfg, rules, balance: 10000, openCount: 0, rate }).ok).toBe(false); });
  it('moving a stop: converts, refuses without a rate, but never blocks making it safer', () => {
    const t = { side: 'buy' as const, volume: 4, price: 6001, kind: 'position' as const, stopLoss: 5950 }, o = { cfg, digits: 1, balance: 10000 };
    expect(checkAmend(t, 5940, 6100, quote, { ...o, rate: 1 / 0.65 }).ok).toBe(false);
    expect(checkAmend(t, 5940, 6100, quote, o).ok).toBe(false);
    expect(checkAmend(t, 5960, 6100, quote, { ...o, rate: 1 / 0.65 }).ok).toBe(true); // still over the limit, but closer than before
    expect(checkAmend(t, 5960, 6100, quote, o).ok).toBe(true);
  });
});

describe('open profit', () => {
  it('closes a buy at the bid and a sell at the ask', () => {
    expect(openProfitOf({ side: 'buy', volume: 2, price: 100 }, { bid: 99, ask: 100 }, 1.5)).toBe(-3);
    expect(openProfitOf({ side: 'sell', volume: 2, price: 100 }, { bid: 99, ask: 101 }, 1.5)).toBe(-3);
  });
});

describe('two queues', () => {
  it('a chart on screen overtakes waiting scans, and the limit per second still holds', async () => {
    let now = 0; const order: string[] = [], at: number[] = [];
    const rl = new RateLimiter(2, () => now, async (ms) => { await new Promise((r) => setImmediate(r)); now += ms; });
    const go = (name: string, urgent = false) => rl.wait(urgent).then(() => { order.push(name); at.push(now); });
    const all = [...['s1', 's2', 's3', 's4', 's5'].map((n) => go(n)), go('chart1', true), go('chart2', true)];
    await Promise.all(all);
    expect(order).toEqual(['s1', 's2', 'chart1', 'chart2', 's3', 's4', 's5']);
    for (let i = 2; i < at.length; i++) expect(at[i] - at[i - 2]).toBeGreaterThanOrEqual(1000);
  });
});

describe('daily loss limit counts open trades', () => {
  let app: any;
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-money-')); vi.resetModules();
    const { App } = await import('../server/app'); app = new App(); app.feed.stop();
  });
  const setUp = (balance: number, bid: number, priced = true) => {
    app.tradesCache = null; app.openCache = null;
    app.feed.trades = async () => ({ positions: [{ id: 'p1', kind: 'position', symbol: 'US500', side: 'buy', volume: 10, price: 6000, openedAt: 1 }, { id: 'o1', kind: 'order', symbol: 'US500', side: 'buy', volume: 99, price: 1, openedAt: 1 }], deals: [], at: 1, balance });
    app.feed.quote = async () => { if (!priced) throw new Error('closed'); return { bid, ask: bid + 1 }; };
    app.feed.moneyRate = async () => ({ rate: 1.5 });
  };
  it('goes up and down with the open trade, from where the day started', async () => {
    setUp(10000, 5990); // starts 150 down on the trade: worth 9,850
    expect(await app.planDay()).toMatchObject({ lossPct: 0, openCounted: true });
    setUp(10000, 5960); // 600 down: worth 9,400. Lost today: 450 of 9,850
    expect((await app.planDay()).lossPct).toBeCloseTo((450 / 9850) * 100, 6);
    setUp(10000, 6100); expect((await app.planDay()).lossPct).toBe(0);
  });
  it('says so when an open trade cannot be priced, and still counts closed losses', async () => {
    setUp(9700, 0, false);
    const d = await app.planDay();
    expect(d.openCounted).toBe(false); expect(d.lossPct).toBeCloseTo(3, 6);
  });
  it('uses the broker\'s own figure when it sends one', async () => { expect(await app.openProfit({ positions: [], openProfit: -12.5 })).toBe(-12.5); });
});

describe('cTrader: currencies come from the symbol list and the account', () => {
  it('works out the rate for a US market on an Australian account and names both currencies', async () => {
    const f: any = new CTraderFeed('nowhere.env', () => { throw new Error('no network in tests'); });
    f.state = 'live';
    const add = (name: string, id: number, base: string, quote: string, px: number) => { f.symbolsByName.set(name, { id, info: { name, digits: 2 }, base, quote }); f.symbolsById.set(id, name); f.spotSubs.add(id); f.bids.set(id, px * 1e5); f.asks.set(id, px * 1e5); };
    add('AUDUSD', 1, '4', '7', 0.65); add('US500', 2, '90', '7', 6000); add('AUS200', 3, '91', '4', 8700);
    const asked: number[] = []; f.request = async (t: number) => { asked.push(t); return { trader: { depositAssetId: 4 } }; };
    const m = await f.moneyRate('US500');
    expect(m.rate).toBeCloseTo(1 / 0.65, 6); expect(m).toMatchObject({ from: 'USD', to: 'AUD' });
    expect((await f.moneyRate('AUS200')).rate).toBe(1);
    expect(await f.moneyRate('NOPE')).toBeNull();
    expect(new Set(asked)).toEqual(new Set([2121])); // the account message already allowed; nothing new is sent
  });
});
