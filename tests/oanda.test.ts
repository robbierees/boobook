// The OANDA connection, tested against recorded sample answers in the shapes OANDA's own documentation gives.
// No network and no real account are used.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { OandaFeed, oandaAllowed, readOandaCreds, GRANULARITY, type FetchLike } from '../server/feed/oanda';
import { saveKeys, setupStatus } from '../server/setup';
import type { Candle } from '../shared/types';

const ACCOUNT = '101-011-1234567-001', TOKEN = 'fake-token-123'; // made up, and kept short so the copy script's secret scan does not mistake it for a real one
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function keysFile(extra = '') {
  const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bb-oanda-')), 'keys.env');
  fs.writeFileSync(f, `OANDA_ACCESS_TOKEN=${TOKEN}\nOANDA_ACCOUNT_ID=${ACCOUNT}\n${extra}`);
  return f;
}

const INSTRUMENTS = { instruments: [
  { name: 'EUR_USD', type: 'CURRENCY', displayName: 'EUR/USD', pipLocation: -4, displayPrecision: 5, tradeUnitsPrecision: 0, minimumTradeSize: '1', maximumOrderUnits: '100000000' },
  { name: 'AU200_AUD', type: 'CFD', displayName: 'Australia 200', pipLocation: 0, displayPrecision: 1, tradeUnitsPrecision: 1, minimumTradeSize: '0.1', maximumOrderUnits: '2000' },
], lastTransactionID: '6356' };
const candle = (time: number, o: number, h: number, l: number, c: number, complete = true, volume = 10) => ({ complete, volume, time: `${time}.000000000`, mid: { o: String(o), h: String(h), l: String(l), c: String(c) } });
const price = (instrument: string, bid: string, ask: string, time: number, tradeable = true) => JSON.stringify({ type: 'PRICE', instrument, time: `${time}.123456789`, tradeable, bids: [{ price: bid, liquidity: 10000000 }, { price: '1.10000', liquidity: 10000000 }], asks: [{ price: ask, liquidity: 10000000 }], closeoutBid: bid, closeoutAsk: ask });

/** A stand-in for the internet: answers from the tables below and remembers everything it was asked. */
function fakeOanda(opts: { status?: number; candles?: (q: URLSearchParams, instrument: string) => unknown[]; account?: unknown } = {}) {
  const calls: { url: string; path: string; q: URLSearchParams; headers: Record<string, string> }[] = [];
  const stream: { push: (line: string) => void; end: () => void } = { push: () => undefined, end: () => undefined };
  const fetchImpl: FetchLike = async (url, init) => {
    const u = new URL(url);
    calls.push({ url, path: u.pathname, q: u.searchParams, headers: init?.headers || {} });
    const json = (body: unknown, status = 200) => ({ status, ok: status >= 200 && status < 300, json: async () => body });
    if (opts.status) return json({ errorMessage: 'Insufficient authorization to perform request.' }, opts.status);
    if (u.pathname.endsWith('/pricing/stream')) {
      const queue: string[] = []; let wake: (() => void) | null = null, done = false;
      stream.push = (line) => { queue.push(line + '\n'); wake?.(); };
      stream.end = () => { done = true; wake?.(); };
      init?.signal?.addEventListener('abort', () => { done = true; wake?.(); });
      return { status: 200, ok: true, json: async () => ({}), body: { getReader: () => ({ read: async () => { while (!queue.length && !done) await new Promise<void>((r) => { wake = r; }); return queue.length ? { done: false, value: queue.shift() } : { done: true, value: undefined }; } }) } };
    }
    if (u.pathname.endsWith('/instruments')) return json(INSTRUMENTS);
    if (u.pathname.endsWith('/candles')) { const ins = u.pathname.split('/')[5]; return json({ instrument: ins, granularity: u.searchParams.get('granularity'), candles: opts.candles ? opts.candles(u.searchParams, ins) : [] }); }
    if (u.pathname.endsWith('/pricing')) return json({ prices: [JSON.parse(price(u.searchParams.get('instruments')!, '1.13015', '1.13028', 1700000000))], time: '1700000000.000000000' });
    return json({ account: opts.account || {}, lastTransactionID: '6356' });
  };
  return { fetchImpl, calls, stream };
}

describe('OANDA: only reading is allowed', () => {
  it('allows the five read requests and nothing else', () => {
    for (const p of [`/v3/accounts/${ACCOUNT}`, `/v3/accounts/${ACCOUNT}/instruments`, `/v3/accounts/${ACCOUNT}/pricing`, `/v3/accounts/${ACCOUNT}/pricing/stream`, `/v3/accounts/${ACCOUNT}/instruments/EUR_USD/candles`]) expect(oandaAllowed('GET', p)).toBe(true);
    // placing, changing and closing are all blocked, whatever the method
    for (const m of ['POST', 'PUT', 'PATCH', 'DELETE']) for (const p of [`/v3/accounts/${ACCOUNT}/orders`, `/v3/accounts/${ACCOUNT}/trades/12/close`, `/v3/accounts/${ACCOUNT}/positions/EUR_USD/close`, `/v3/accounts/${ACCOUNT}/configuration`, `/v3/accounts/${ACCOUNT}`]) expect(oandaAllowed(m, p)).toBe(false);
    for (const p of [`/v3/accounts/${ACCOUNT}/orders`, `/v3/accounts/${ACCOUNT}/trades`, `/v3/accounts/${ACCOUNT}/transactions`, `/v3/accounts`, `/v3/accounts/${ACCOUNT}/instruments/EUR_USD/candles/../../orders`]) expect(oandaAllowed('GET', p)).toBe(false);
  });
  it('refuses every order method and says it is view-only', async () => {
    const { fetchImpl, calls } = fakeOanda();
    const feed = new OandaFeed(keysFile(), fetchImpl);
    await feed.start();
    expect(feed.viewOnly).toBe(true);
    const before = calls.length;
    await expect(feed.placeOrder({} as any)).rejects.toThrow(/view-only/);
    await expect(feed.closeOwn('p1')).rejects.toThrow(/view-only/);
    await expect(feed.amendOwn('p1', 1, 2)).rejects.toThrow(/view-only/);
    expect(calls.length).toBe(before); // nothing was sent
    expect(calls.every((c) => oandaAllowed('GET', c.path))).toBe(true);
    feed.stop();
  });
});

describe('OANDA: markets and candles', () => {
  it('reads the keys file and lists the markets', async () => {
    const f = keysFile('OANDA_ENV=live\n');
    expect(readOandaCreds(f)).toEqual({ token: TOKEN, account: ACCOUNT, env: 'live' });
    const { fetchImpl, calls } = fakeOanda();
    const feed = new OandaFeed(keysFile(), fetchImpl);
    await feed.start();
    expect(feed.status().state).toBe('live');
    expect(await feed.symbols()).toEqual([{ name: 'AU200_AUD', description: 'Australia 200 · CFD', digits: 1 }, { name: 'EUR_USD', description: 'EUR/USD · Forex', digits: 5 }]);
    expect(calls[0].url).toBe(`https://api-fxpractice.oanda.com/v3/accounts/${ACCOUNT}/instruments`); // practice is the default
    expect(calls[0].headers.Authorization).toBe(`Bearer ${TOKEN}`);
    expect(calls[0].headers['Accept-Datetime-Format']).toBe('UNIX');
    feed.stop();
  });
  it('turns OANDA candles into Boobook candles, oldest first', async () => {
    const now = 1_700_000_000_000;
    const { fetchImpl, calls } = fakeOanda({ candles: () => [candle(1699999200, 1.1, 1.1012, 1.0995, 1.10057), candle(1699998300, 1.09, 1.1, 1.089, 1.1), candle(1700000100, 1.2, 1.2, 1.2, 1.2)] });
    const feed = new OandaFeed(keysFile(), fetchImpl, () => now);
    await feed.start();
    const got = await feed.history('EUR_USD', '15m', 1700000000, 300);
    expect(got).toEqual<Candle[]>([{ time: 1699998300, open: 1.09, high: 1.1, low: 1.089, close: 1.1, volume: 10 }, { time: 1699999200, open: 1.1, high: 1.1012, low: 1.0995, close: 1.10057, volume: 10 }]); // the one starting after `to` is left out
    const c = calls.at(-1)!;
    expect(c.path).toBe(`/v3/accounts/${ACCOUNT}/instruments/EUR_USD/candles`);
    expect(Object.fromEntries(c.q)).toEqual({ price: 'M', granularity: 'M15', count: '300' }); // "up to now": no end time, because OANDA refuses one in the future
    await feed.history('EUR_USD', 'W', 1600000000, 999999);
    expect(Object.fromEntries(calls.at(-1)!.q)).toEqual({ price: 'M', granularity: 'W', count: '5000', to: '1600000000' }); // capped at OANDA's maximum
    expect(Object.values(GRANULARITY)).toEqual(['M1', 'M5', 'M15', 'H1', 'H4', 'D', 'W']);
    feed.stop();
  });
  it("finds OANDA's market for Boobook's usual names", async () => {
    const { fetchImpl, calls } = fakeOanda();
    const feed = new OandaFeed(keysFile(), fetchImpl);
    await feed.start();
    await feed.history('AUS200', '1h', 1, 5);
    expect(calls.at(-1)!.path).toContain('/instruments/AU200_AUD/candles');
    await feed.history('EURUSD', '1h', 1, 5);
    expect(calls.at(-1)!.path).toContain('/instruments/EUR_USD/candles');
    await expect(feed.history('NOPE', '1h', 1, 5)).rejects.toThrow(/not a market/);
    feed.stop();
  });
});

describe('OANDA: live prices', () => {
  it('updates the forming candle from the stream and asks OANDA where a new candle starts', async () => {
    let now = 1_700_000_030_000; // 30 seconds into the 1-minute candle that starts at 1_700_000_000
    let latest = [candle(1699999940, 1.1, 1.1, 1.1, 1.1), candle(1700000000, 1.13, 1.13, 1.13, 1.13, false, 3)];
    const { fetchImpl, calls, stream } = fakeOanda({ candles: () => latest });
    const feed = new OandaFeed(keysFile(), fetchImpl, () => now);
    const bars: Candle[] = [], ticks: [string, number][] = [];
    feed.on('bar', (_s, _tf, b: Candle) => bars.push(b));
    feed.on('tick', (s: string, p: number) => ticks.push([s, p]));
    await feed.start();
    feed.subscribe('EUR_USD', '1m');
    await sleep(700); // the first read of the candle, and the stream opening
    expect(bars.at(-1)).toMatchObject({ time: 1700000000, close: 1.13 });
    expect(calls.some((c) => c.url.startsWith('https://stream-fxpractice.oanda.com/') && c.q.get('instruments') === 'EUR_USD')).toBe(true);

    stream.push(JSON.stringify({ type: 'HEARTBEAT', time: '1700000031.000000000' }));
    stream.push(price('EUR_USD', '1.13100', '1.13120', 1700000032));
    await sleep(30);
    expect(ticks).toEqual([['EUR_USD', 1.1311]]); // the midpoint
    expect(bars.at(-1)).toEqual({ time: 1700000000, open: 1.13, high: 1.1311, low: 1.13, close: 1.1311, volume: 4 });
    expect(feed.status()).toMatchObject({ mode: 'oanda', state: 'live', marketOpen: true });

    // a price while the market is shut is not a tick
    stream.push(price('EUR_USD', '1.20000', '1.20020', 1700000033, false));
    await sleep(30);
    expect(ticks.length).toBe(1);
    expect(feed.status().marketOpen).toBe(false);

    // the next minute begins: the finished candle is re-read from OANDA, then the new one starts
    now = 1_700_000_061_000;
    latest = [candle(1700000000, 1.13, 1.1315, 1.1299, 1.1312, true, 9), candle(1700000060, 1.1312, 1.1312, 1.1312, 1.1312, false, 1)];
    stream.push(price('EUR_USD', '1.13110', '1.13130', 1700000061));
    await sleep(700);
    expect(bars.slice(-2)).toEqual([{ time: 1700000000, open: 1.13, high: 1.1315, low: 1.1299, close: 1.1312, volume: 9 }, { time: 1700000060, open: 1.1312, high: 1.1312, low: 1.1312, close: 1.1312, volume: 1 }]);
    expect(await feed.quote('EUR_USD')).toEqual({ bid: 1.1311, ask: 1.1313 });
    const d = await feed.depth('EUR_USD');
    expect(d.bids[0]).toEqual({ price: 1.1311, size: 10000000 }); expect(d.asks.length).toBe(1);
    feed.stop();
    expect(feed.status().state).toBe('stopped');
  }, 10000);
});

describe('OANDA: the account, read only', () => {
  it('shows the balance, open trades with their stop and target, and waiting orders', async () => {
    const account = { id: ACCOUNT, currency: 'AUD', balance: '10250.5000', NAV: '10262.1', trades: [
      { id: '6368', instrument: 'EUR_USD', price: '1.13200', openTime: '1699990000.000000000', state: 'OPEN', initialUnits: '-1000', currentUnits: '-600', unrealizedPL: '11.6', stopLossOrderID: '6370', takeProfitOrderID: '6369' },
    ], orders: [
      { id: '6369', type: 'TAKE_PROFIT', tradeID: '6368', price: '1.12000', state: 'PENDING', createTime: '1699990000.000000000' },
      { id: '6370', type: 'STOP_LOSS', tradeID: '6368', price: '1.14000', state: 'PENDING', createTime: '1699990000.000000000' },
      { id: '6375', type: 'LIMIT', instrument: 'AU200_AUD', units: '2', price: '8000.0', state: 'PENDING', createTime: '1699995000.000000000' },
    ] };
    const { fetchImpl, calls } = fakeOanda({ account });
    const feed = new OandaFeed(keysFile(), fetchImpl, () => 1_700_000_000_000);
    await feed.start();
    const t = await feed.trades();
    expect(calls.at(-1)!.path).toBe(`/v3/accounts/${ACCOUNT}`);
    expect(t.balance).toBe(10250.5); expect(t.accountKind).toBe('demo'); expect(t.deals).toEqual([]);
    expect(t.positions).toEqual([
      { id: 'o6375', kind: 'order', symbol: 'AU200_AUD', side: 'buy', volume: 2, price: 8000, openedAt: 1699995000, orderType: 'limit' },
      { id: 'p6368', kind: 'position', symbol: 'EUR_USD', side: 'sell', volume: 600, price: 1.132, stopLoss: 1.14, takeProfit: 1.12, openedAt: 1699990000 },
    ]);
    expect(await feed.volumeRules('AU200_AUD')).toEqual({ min: 0.1, max: 2000, step: 0.1, digits: 1 });
    feed.stop();
  });
});

describe('OANDA: sign-in problems', () => {
  it('says so when no details have been added', async () => {
    const empty = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bb-oanda-')), 'keys.env');
    const { fetchImpl, calls } = fakeOanda();
    const feed = new OandaFeed(empty, fetchImpl);
    await feed.start();
    expect(feed.status()).toMatchObject({ state: 'login-expired' });
    expect(feed.status().detail).toMatch(/Add your access token/);
    expect(calls.length).toBe(0);
    await expect(feed.symbols()).rejects.toThrow('LOGIN EXPIRED');
  });
  it('tries a refused token once more, then stops, and never leaks it', async () => {
    const { fetchImpl, calls } = fakeOanda({ status: 401 });
    const feed = new OandaFeed(keysFile(), fetchImpl);
    await feed.start();
    expect(calls.length).toBe(2); // the first try, then one more after re-reading the keys file
    expect(feed.status().state).toBe('login-expired');
    expect(feed.status().detail).toMatch(/refused the access token/);
    await sleep(600);
    expect(calls.length).toBe(2); // no retry loop
    let said = '';
    try { await feed.history('EUR_USD', '1h', 1, 5); } catch (e) { said = String((e as Error).message); }
    expect(said).toBe('LOGIN EXPIRED');
    expect(JSON.stringify(feed.status()) + said).not.toContain(TOKEN);
    feed.stop();
  });
  it("passes on OANDA's own reason for other errors, without the token or account number", async () => {
    const { fetchImpl } = fakeOanda();
    const feed = new OandaFeed(keysFile(), fetchImpl);
    await feed.start();
    (feed as any).fetchImpl = async () => ({ status: 400, ok: false, json: async () => ({ errorMessage: "Invalid value specified for 'granularity'" }) });
    let said = '';
    try { await feed.history('EUR_USD', '1h', 1, 5); } catch (e) { said = String((e as Error).message); }
    expect(said).toBe("OANDA answered 400: Invalid value specified for 'granularity'");
    expect(said).not.toContain(TOKEN); expect(said).not.toContain(ACCOUNT);
    feed.stop();
  });
});

describe('OANDA: saving the details', () => {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bb-oanda-keys-')), 'keys.env');
  it('saves them in the private file and reports only yes or no', () => {
    expect(setupStatus('', file)).toMatchObject({ oandaReady: false, oandaEnv: 'practice' });
    expect(saveKeys('', { oandaAccount: '12345' }, file)).toMatch(/looks like/);
    expect(saveKeys('', { oandaEnv: 'demo' }, file)).toMatch(/practice or live/);
    expect(saveKeys('', { oandaToken: TOKEN, oandaAccount: ACCOUNT, oandaEnv: 'practice' }, file)).toBeNull();
    const st = setupStatus('', file);
    expect(st).toMatchObject({ oanda: { token: true, account: true }, oandaReady: true, oandaEnv: 'practice', brokerReady: false });
    expect(JSON.stringify(st)).not.toContain(TOKEN); expect(JSON.stringify(st)).not.toContain(ACCOUNT);
    expect(readOandaCreds(file)).toEqual({ token: TOKEN, account: ACCOUNT, env: 'practice' });
  });
  it("works beside a cTrader key file that belongs to another program, without touching or copying it", () => {
    const mine = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'bb-oanda-keys-')), 'keys.env');
    expect(saveKeys('C:/somewhere/else/.env', { clientId: 'abc' }, mine)).toMatch(/another program/);
    expect(saveKeys('C:/somewhere/else/.env', { oandaToken: TOKEN, oandaAccount: ACCOUNT, oandaEnv: 'live', clientId: 'abc', accessToken: 'ct-token', env: 'live' }, mine)).toBeNull();
    const text = fs.readFileSync(mine, 'utf8');
    expect(text).toContain('OANDA_ENV=live'); expect(text).not.toMatch(/CTRADER|ct-token|=abc$/m);
    expect(setupStatus('C:/somewhere/else/.env', mine)).toMatchObject({ own: false, oandaReady: true, brokerReady: false });
  });
});
