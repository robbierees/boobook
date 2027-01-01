// MetaTrader 5, for any broker that offers it (Vantage, Pepperstone, IC Markets and many more). MetaTrader has no web address of its own, so
// a small program, brokers/mt5-bridge.py, runs next to it on the same Windows PC and passes on prices, candles, your account and orders.
// How to start it is at the top of that file. Written from MetaQuotes' official pages (mql5.com/en/docs/python_metatrader5).
import type { BrokerFile, BrokerKit, BrokerMarket, BrokerTrade } from '../server/feed/broker';

const lotOf = (kit: BrokerKit, s: string) => { const l = kit.market(s).lot; if (!l) throw kit.refused(`${s} works out its profit in a way Boobook does not trade yet.`); return l; };
const lots = (kit: BrokerKit, s: string, units: number) => +(units / lotOf(kit, s)).toFixed(8);

export default {
  id: 'mt5', name: 'MetaTrader 5', about: 'Any broker on MetaTrader 5, such as Vantage, Pepperstone or IC Markets. Windows only. Open MetaTrader 5, then start brokers/mt5-bridge.py, which shows the key to type here. Not yet proven on a real account: try your demo account first.', by: 'Boobook', docs: 'https://www.mql5.com/en/docs/python_metatrader5',
  keys: [{ id: 'key', label: 'Key', hint: 'Shown in the MetaTrader link window' }, { id: 'port', label: 'Port', hint: '4781', secret: false, optional: true }],
  base: (keys) => `http://127.0.0.1:${/^\d{2,5}$/.test(keys.port || '') ? keys.port : 4781}`,
  headers: (kit) => ({ 'X-Boobook-Key': kit.keys.key }),
  reads: ['GET /v1/markets', 'GET /v1/prices', 'GET /v1/candles', 'GET /v1/account'],
  speed: { candles: 20, other: 20 }, every: 1, // it is on this computer
  timeframes: { '1m': 'M1', '5m': 'M5', '15m': 'M15', '30m': 'M30', '1h': 'H1', '2h': 'H2', '4h': 'H4', D: 'D1', W: 'W1', M: 'MN1' },
  maxCandles: 5000, candlesFrom: 'bid', starters: ['AUDUSD', 'EURUSD', 'XAUUSD'],

  async markets(kit) {
    return (await kit.get('/v1/markets')).map((m: any): BrokerMarket => ({ symbol: m.symbol, about: m.about, digits: m.digits, currency: m.currency, ...(m.pair ? { base: m.base } : {}), ...(m.lot ? { lot: m.lot, min: m.min * m.lot, max: m.max * m.lot, step: m.step * m.lot } : {}) }));
  },
  async candles(kit, q) { return (await kit.get('/v1/candles', { symbol: q.symbol, tf: q.name, to: q.to, count: q.count })).map(([time, open, high, low, close, volume]: number[]) => ({ time, open, high, low, close, volume })); },
  async prices(kit, symbols) { return (await kit.get('/v1/prices', { symbols: symbols.join('|') })).map((p: any) => ({ symbol: p.symbol, bid: p.bid, ask: p.ask, open: p.age !== null && p.age < 300 })); }, // no price for 5 minutes = shut

  async account(kit) {
    const a = await kit.get('/v1/account'), lot = (s: string) => { try { return kit.market(s).lot || 1; } catch { return 1; } };
    return { demo: a.demo === true, balance: a.balance, currency: a.currency, openProfit: a.profit, netting: a.netting, trades: a.trades.map((t: any): BrokerTrade => ({ id: String(t.id), kind: t.kind, symbol: t.symbol, side: t.side, volume: +(t.lots * lot(t.symbol)).toFixed(6), price: t.price, stopLoss: t.sl || undefined, takeProfit: t.tp || undefined, openedAt: t.at, label: t.tag, orderType: t.type, fromOrder: t.from ? String(t.from) : undefined })) }; // 0 means none
  },

  orders: ['POST /v1/orders', 'PUT /v1/orders/*', 'PUT /v1/positions/*', 'DELETE /v1/orders/*', 'DELETE /v1/positions/*'],
  async place(kit, o) {
    const waiting = o.type !== 'market', r = await kit.send('POST', '/v1/orders', { symbol: o.symbol, side: o.side, type: o.type, lots: lots(kit, o.symbol, o.volume), entry: o.entry, sl: o.stopLoss, tp: o.takeProfit, tag: o.tag });
    return waiting ? { filled: false, orderId: String(r.id) } : { filled: true, tradeId: String(r.id) };
  },
  async change(kit, t, c) { await kit.send('PUT', `/v1/${t.kind === 'order' ? 'orders' : 'positions'}/${t.id}`, { sl: c.stopLoss ?? t.stopLoss ?? 0, tp: c.takeProfit ?? t.takeProfit ?? 0 }); }, // one left out would be removed
  async close(kit, t, volume) { await kit.send('DELETE', `/v1/${t.kind === 'order' ? 'orders' : 'positions'}/${t.id}`, volume === undefined ? {} : { lots: lots(kit, t.symbol, volume) }); },
} satisfies BrokerFile;
