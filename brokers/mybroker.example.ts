// A COMPLETE EXAMPLE, orders included. "My Broker" is made up: its addresses and field names are placeholders.
//
// To connect a real broker: copy this file to data/brokers/<name>.ts (lower-case letters and digits), set `id` to the same name, and
// replace every address and field with what THE BROKER'S OWN OFFICIAL API PAGES say. Do not guess. Then open Settings, Connections in
// Boobook, type the keys there, and press "Check this connection". For a view-only connection delete everything under ORDERS.
//
// Rules Boobook enforces: one file, no imports except types, every request through `kit`, only the addresses listed below, https only.
// Boobook does the rest for you: live candles, missing timeframes, reconnecting, speed limits, and keeping orders locked.
import type { BrokerFile, BrokerPrice, BrokerTrade } from '../server/feed/broker'; // from data/brokers it is '../../server/feed/broker'; either works

const n = Number, secs = (iso: string) => Math.floor(Date.parse(iso) / 1000);
const price = (x: any): BrokerPrice => ({ symbol: x.market, bid: n(x.bid), ask: n(x.ask), open: x.status !== 'CLOSED' });

export default {
  id: 'mybroker', name: 'My Broker', about: 'An example that is not a real broker.', by: 'Your name', docs: 'https://developer.example.com/docs',
  // What the person types in Settings. Secret ones show as dots. `options` makes a drop-down; the first is used until they choose.
  keys: [
    { id: 'apiKey', label: 'API key', hint: 'From your broker\'s website, API settings' },
    { id: 'account', label: 'Account number', secret: false },
    { id: 'type', label: 'Account type', options: ['Demo', 'Live'] },
  ],
  base: (keys) => (keys.type === 'Live' ? 'https://api.example.com' : 'https://demo-api.example.com'),
  headers: (kit) => ({ Authorization: `Bearer ${kit.session.token || ''}` }),
  // Leave signIn out if the key itself goes in the headers. `kit.full` also gives the answer's headers: some brokers put the token there.
  async signIn(kit) { const r = await kit.send('POST', '/v1/session', { key: kit.keys.apiKey }); kit.session.token = r.token; },

  // Every request this file may send. A star is one part of the address. Anything not listed is refused before it leaves the computer.
  reads: ['POST /v1/session', 'GET /v1/markets', 'GET /v1/candles/*', 'GET /v1/prices', 'GET /v1/accounts/*', 'GET /v1/accounts/*/positions', 'GET /v1/accounts/*/orders'],
  speed: { candles: 2, other: 5 }, // requests a second. Stay under the broker's own limit
  timeframes: { '1m': 'M1', '5m': 'M5', '15m': 'M15', '1h': 'H1', '4h': 'H4', D: 'D1', W: 'W1' }, // the broker's names. 30m, 2h and M are built for you
  maxCandles: 500, candlesFrom: 'mid', starters: ['EURUSD'],

  async markets(kit) {
    return (await kit.get('/v1/markets')).map((m: any) => ({ symbol: m.market, about: m.name, digits: m.decimals, base: m.base, currency: m.currency, min: n(m.minSize), max: n(m.maxSize), step: n(m.sizeStep) }));
  },
  // Times must be when a candle STARTS, in Unix seconds, UTC. `to` means "only candles that start before this".
  async candles(kit, q) {
    const l = await kit.get(`/v1/candles/${q.symbol}`, { size: q.name, before: q.to, limit: q.count });
    return l.map((c: any) => ({ time: secs(c.start), open: n(c.o), high: n(c.h), low: n(c.l), close: n(c.c), volume: n(c.v) }));
  },
  // Asked every `every` seconds (2 unless you say). If the broker has a price stream, add `sockets` and a `stream` function instead.
  async prices(kit, symbols) { return (await kit.get('/v1/prices', { markets: symbols.join(',') })).map(price); },

  async account(kit) {
    const at = `/v1/accounts/${kit.keys.account}`, [a, positions, orders] = [await kit.get(at), await kit.get(`${at}/positions`), await kit.get(`${at}/orders`)];
    const trade = (kind: 'position' | 'order') => (t: any): BrokerTrade => ({ id: String(t.id), kind, symbol: t.market, side: t.direction === 'BUY' ? 'buy' : 'sell', volume: n(t.size), price: n(t.level), stopLoss: t.stop == null ? undefined : n(t.stop), takeProfit: t.limit == null ? undefined : n(t.limit), openedAt: secs(t.created), label: t.tag, ...(kind === 'order' ? { orderType: t.type === 'STOP' ? 'stop' as const : 'limit' as const } : {}) });
    return { demo: a.type === 'DEMO', balance: n(a.balance), currency: a.currency, openProfit: n(a.profit), trades: [...positions.map(trade('position')), ...orders.map(trade('order'))] }; // `demo` must come from the broker, never from what was typed
  },

  // ---- ORDERS. Locked until the owner switches Trading on AND this exact file passes "Test orders" on a demo account.
  orders: ['POST /v1/accounts/*/positions', 'POST /v1/accounts/*/orders', 'PUT /v1/accounts/*/positions/*', 'PUT /v1/accounts/*/orders/*', 'DELETE /v1/accounts/*/positions/*', 'DELETE /v1/accounts/*/orders/*'],
  async place(kit, o) { // always send the stop with the order, and the tag, so Boobook can tell its own trades from yours
    const waiting = o.type !== 'market', r = await kit.send('POST', `/v1/accounts/${kit.keys.account}/${waiting ? 'orders' : 'positions'}`, { market: o.symbol, direction: o.side === 'buy' ? 'BUY' : 'SELL', size: o.volume, stop: o.stopLoss, limit: o.takeProfit, tag: o.tag, ...(waiting ? { type: o.type.toUpperCase(), level: o.entry } : {}) });
    if (r.status === 'REJECTED') throw kit.refused(`My Broker refused the order: ${r.reason}`); // a clear no. Anything unclear is treated as "may have gone through"
    return waiting ? { filled: false, orderId: String(r.id) } : { filled: true, tradeId: String(r.id) };
  },
  async change(kit, t, c) { // some brokers remove a stop or target you leave out, so send both, changed or not
    await kit.send('PUT', `/v1/accounts/${kit.keys.account}/${t.kind === 'order' ? 'orders' : 'positions'}/${t.id}`, { stop: c.stopLoss ?? t.stopLoss, limit: c.takeProfit ?? t.takeProfit });
  },
  async close(kit, t, volume) { await kit.send('DELETE', `/v1/accounts/${kit.keys.account}/${t.kind === 'order' ? 'orders' : 'positions'}/${t.id}`, volume === undefined ? undefined : { size: volume }); },
} satisfies BrokerFile;
