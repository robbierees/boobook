// Bitstamp: real crypto prices, no account and no key. Bitstamp is a crypto exchange; this uses only its public price pages, so it is
// view-only. It is also the smallest complete example of a broker file. Written from https://www.bitstamp.net/api/
import type { BrokerFile, BrokerPrice } from '../server/feed/broker';

const code = (symbol: string) => symbol.toLowerCase().replace(/[^a-z0-9]/g, '');
const n = Number;

export default {
  id: 'bitstamp', name: 'Bitstamp', about: 'Real crypto prices from the Bitstamp exchange. No account and no key needed. View-only.', by: 'Boobook', docs: 'https://www.bitstamp.net/api/',
  keys: [],
  base: 'https://www.bitstamp.net',
  reads: ['GET /api/v2/markets/', 'GET /api/v2/ohlc/*/', 'GET /api/v2/ticker/', 'GET /api/v2/ticker/*/', 'GET /api/v2/order_book/*/'],
  speed: { candles: 4, other: 5 },
  timeframes: { '1m': '60', '5m': '300', '15m': '900', '30m': '1800', '1h': '3600', '2h': '7200', '4h': '14400', D: '86400' }, // weeks and months are built from days
  maxCandles: 1000, candlesFrom: 'last', every: 2, starters: ['BTCUSD', 'ETHUSD', 'XRPUSD', 'SOLUSD', 'LTCUSD'],

  async markets(kit) {
    const all: any[] = await kit.get('/api/v2/markets/');
    return all.filter((m) => m.market_type === 'SPOT' && m.trading === 'Enabled').map((m) => ({ symbol: String(m.market_symbol).toUpperCase(), about: m.description || m.name, digits: n(m.counter_decimals), base: m.base_currency, currency: m.counter_currency, min: n(m.minimum_order_amount) || undefined, step: 10 ** -n(m.base_decimals) }));
  },
  async candles(kit, q) {
    const r = await kit.get(`/api/v2/ohlc/${code(q.symbol)}/`, { step: q.name, limit: q.count, end: q.to - 1 });
    return r.data.ohlc.map((c: any) => ({ time: n(c.timestamp), open: n(c.open), high: n(c.high), low: n(c.low), close: n(c.close), volume: n(c.volume) }));
  },
  async prices(kit, symbols) {
    const read = (t: any, symbol: string): BrokerPrice => ({ symbol, bid: n(t.bid), ask: n(t.ask), last: n(t.last) });
    if (symbols.length <= 3) return Promise.all(symbols.map(async (s) => read(await kit.get(`/api/v2/ticker/${code(s)}/`), s)));
    const all: any[] = await kit.get('/api/v2/ticker/'), by = new Map(all.map((t) => [code(String(t.pair || t.market)), t]));
    return symbols.filter((s) => by.has(code(s))).map((s) => read(by.get(code(s)), s));
  },
  async depth(kit, symbol) {
    const d = await kit.get(`/api/v2/order_book/${code(symbol)}/`, { group: 1 }), side = (l: string[][]) => l.slice(0, 20).map(([p, s]) => ({ price: n(p), size: n(s) }));
    return { bids: side(d.bids), asks: side(d.asks), note: 'Bitstamp order book' };
  },
} satisfies BrokerFile;
