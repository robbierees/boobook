// Free crypto prices: a stand-in for Binance's public data answers, so nothing here touches the internet.
import { describe, expect, it } from 'vitest';
import { CryptoFeed, cryptoAllowed, CRYPTO_INTERVAL, type CryptoFetch, type SocketLike } from '../server/feed/crypto';

const INFO = { symbols: [
  { symbol: 'ETHUSDT', status: 'TRADING', baseAsset: 'ETH', quoteAsset: 'USDT', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01000000' }, { filterType: 'LOT_SIZE', minQty: '0.00010000', stepSize: '0.00010000' }] },
  { symbol: 'BTCUSDT', status: 'TRADING', baseAsset: 'BTC', quoteAsset: 'USDT', filters: [{ filterType: 'PRICE_FILTER', tickSize: '0.01000000' }, { filterType: 'LOT_SIZE', minQty: '0.00001000', stepSize: '0.00001000' }] },
  { symbol: 'ETHBTC', status: 'TRADING', baseAsset: 'ETH', quoteAsset: 'BTC', filters: [] },
  { symbol: 'OLDUSDT', status: 'BREAK', baseAsset: 'OLD', quoteAsset: 'USDT', filters: [] },
] };
const row = (t: number, o: string, h: string, l: string, c: string, v = '12.5') => [t * 1000, o, h, l, c, v, t * 1000 + 59999, '0', 1, '0', '0', '0'];
function fake(opts: { status?: number; klines?: unknown[] } = {}) {
  const calls: { path: string; q: URLSearchParams }[] = [];
  const socks: { url: string; fire: (ev: string, arg?: unknown) => void; closed: boolean }[] = [];
  const fetchImpl: CryptoFetch = async (url) => {
    const u = new URL(url); calls.push({ path: u.pathname, q: u.searchParams });
    const json = (b: unknown, status = 200) => ({ status, ok: status < 300, json: async () => b });
    if (opts.status) return json({ msg: 'no' }, opts.status);
    if (u.pathname === '/api/v3/exchangeInfo') return json(INFO);
    if (u.pathname === '/api/v3/klines') return json(opts.klines || []);
    if (u.pathname === '/api/v3/ticker/bookTicker') return json({ symbol: 'BTCUSDT', bidPrice: '64000.10', askPrice: '64000.20' });
    return json({ bids: [['64000.10', '0.5'], ['64000.00', '1.2']], asks: [['64000.20', '0.7']] });
  };
  const socket = (url: string): SocketLike => {
    const h: Record<string, ((a?: unknown) => void)[]> = {};
    const s = { url, closed: false, fire: (ev: string, arg?: unknown) => (h[ev] || []).forEach((f) => f(arg)) };
    socks.push(s);
    return { on: (ev, fn) => { (h[ev] ||= []).push(fn); }, close: () => { if (!s.closed) { s.closed = true; s.fire('close'); } } };
  };
  return { calls, socks, fetchImpl, socket };
}
const kline = (t: number, o: string, c: string) => JSON.stringify({ e: 'kline', s: 'BTCUSDT', k: { t: t * 1000, o, c, h: c, l: o, v: '3', x: false } });

describe('free crypto prices', () => {
  it('only ever reads four public addresses', () => {
    for (const p of ['/api/v3/exchangeInfo', '/api/v3/klines', '/api/v3/ticker/bookTicker', '/api/v3/depth']) expect(cryptoAllowed('GET', p)).toBe(true);
    for (const p of ['/api/v3/order', '/api/v3/account', '/sapi/v1/capital/withdraw/apply', '/api/v3/klines/../order']) expect(cryptoAllowed('GET', p)).toBe(false);
    expect(cryptoAllowed('POST', '/api/v3/klines')).toBe(false);
  });

  it('lists dollar-priced markets that are trading, with Bitcoin first, and cannot trade', async () => {
    const net = fake(); const feed = new CryptoFeed(net.fetchImpl, net.socket);
    await feed.start();
    expect(feed.status()).toMatchObject({ mode: 'crypto', state: 'live', marketOpen: true });
    expect((await feed.symbols()).map((s) => [s.name, s.digits])).toEqual([['BTCUSDT', 2], ['ETHUSDT', 2]]);
    expect(feed.viewOnly).toBe(true);
    await expect(feed.placeOrder({} as any)).rejects.toThrow(/no account/);
    await expect(feed.closeOwn('p1')).rejects.toThrow(/no account/);
    expect(await feed.trades()).toMatchObject({ positions: [], deals: [] });
    expect(await feed.volumeRules('btcusdt')).toEqual({ min: 0.00001, step: 0.00001, digits: 2 });
    feed.stop();
  });

  it('reads candles with Binance\'s own field names and timeframe codes', async () => {
    const net = fake({ klines: [row(1700000000, '100', '110', '95', '105'), row(1700000900, '105', '108', '104', '107')] });
    const feed = new CryptoFeed(net.fetchImpl, net.socket, () => 1800000000000);
    await feed.start();
    const got = await feed.history('BTCUSDT', '15m', 1700001800, 5000);
    expect(got).toEqual([{ time: 1700000000, open: 100, high: 110, low: 95, close: 105, volume: 12.5 }, { time: 1700000900, open: 105, high: 108, low: 104, close: 107, volume: 12.5 }]);
    const c = net.calls.at(-1)!;
    expect(c.path).toBe('/api/v3/klines');
    expect(Object.fromEntries(c.q)).toEqual({ symbol: 'BTCUSDT', interval: '15m', limit: '1000', endTime: '1700001799999' });
    expect(CRYPTO_INTERVAL).toEqual({ '1m': '1m', '5m': '5m', '15m': '15m', '30m': '30m', '1h': '1h', '2h': '2h', M: '1M', '4h': '4h', D: '1d', W: '1w' });
    await expect(feed.history('AUS200', '15m', 1700001800, 10)).rejects.toThrow(/not a crypto market/);
    feed.stop();
  });

  it('streams the live candle, reconnects after a drop, and closes the stream when the chart goes away', async () => {
    const net = fake(); const feed = new CryptoFeed(net.fetchImpl, net.socket);
    const bars: any[] = [], ticks: any[] = []; let reconnected = 0;
    feed.on('bar', (s, tf, b) => bars.push([s, tf, b.time, b.close])); feed.on('tick', (s, p) => ticks.push([s, p])); feed.on('reconnected', () => reconnected++);
    feed.subscribe('BTCUSDT', '1h'); feed.subscribe('AUS200', '1h'); // asked for before the market list has arrived
    await feed.start();
    expect(net.socks.map((s) => s.url)).toEqual(['wss://data-stream.binance.vision:443/ws/btcusdt@kline_1h']);
    net.socks[0].fire('message', kline(1700000000, '64000', '64010.5'));
    expect(bars).toEqual([['BTCUSDT', '1h', 1700000000, 64010.5]]); expect(ticks).toEqual([['BTCUSDT', 64010.5]]);
    net.socks[0].fire('message', 'not json');
    net.socks[0].closed = true; net.socks[0].fire('close');
    expect(feed.status().state).toBe('reconnecting');
    await new Promise((r) => setTimeout(r, 1100));
    expect(net.socks.length).toBe(2);
    net.socks[1].fire('message', kline(1700003600, '64010', '64020'));
    expect(reconnected).toBe(1); expect(feed.status().state).toBe('live');
    feed.unsubscribe('BTCUSDT', '1h');
    expect(net.socks[1].closed).toBe(true);
    await new Promise((r) => setTimeout(r, 1100));
    expect(net.socks.length).toBe(2);
    feed.stop();
  });

  it('gives the spread and the order book, and explains a blocked region', async () => {
    const net = fake(); const feed = new CryptoFeed(net.fetchImpl, net.socket);
    await feed.start();
    expect(await feed.quote('BTCUSDT')).toEqual({ bid: 64000.1, ask: 64000.2 });
    const d = await feed.depth('BTCUSDT');
    expect(d.bids).toEqual([{ price: 64000.1, size: 0.5 }, { price: 64000, size: 1.2 }]); expect(d.ask).toBe(64000.2);
    feed.stop();
    const blocked = new CryptoFeed(fake({ status: 451 }).fetchImpl, net.socket);
    await expect(blocked.start()).rejects.toThrow(/not available from your region/);
    expect(blocked.status().state).toBe('down');
  });
});
