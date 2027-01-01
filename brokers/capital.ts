// Capital.com, written from its official API pages (open-api.capital.com). Charts, live prices, your account and orders.
// Practice first: in Capital.com's settings, switch to your demo account, turn on two-factor sign-in, then make an API key with its own password.
// An API key there can always trade: Capital.com has no read-only kind. Boobook keeps orders locked until the order test passes.
import type { BrokerFile, BrokerKit, BrokerMarket, BrokerTrade } from '../server/feed/broker';

const n = Number, utc = (s: string) => Math.floor(Date.parse(/[zZ]$/.test(s) ? s : `${s}Z`) / 1000), stamp = (t: number) => new Date(t * 1000).toISOString().slice(0, 19);
const places = (x: unknown) => { const s = String(x ?? ''); return s.includes('e-') ? n(s.split('e-')[1]) : (s.split('.')[1] || '').length; }, mid = (p: any) => (n(p.bid) + n(p.ask)) / 2;
const SECONDS: Record<string, number> = { MINUTE: 60, MINUTE_5: 300, MINUTE_15: 900, MINUTE_30: 1800, HOUR: 3600, HOUR_4: 14400, DAY: 86400, WEEK: 604800 };

/** Capital.com answers an order with a reference, and says what became of it on a second address. No answer there = unclear, never "failed". */
async function outcome(kit: BrokerKit, r: any): Promise<any> {
  if (!r?.dealReference) throw new Error('no reference came back');
  for (let i = 0; i < 6; i++) {
    let c: any = null; try { c = await kit.get(`/api/v1/confirms/${r.dealReference}`); } catch (e) { if ((e as { status?: number }).status !== 404) throw e; } // not written down yet
    if (c?.dealStatus === 'ACCEPTED') return c; if (c?.dealStatus) throw kit.refused(`Capital.com refused it${c.rejectReason || c.reason ? `: ${c.rejectReason || c.reason}` : ''}`);
    await new Promise((go) => setTimeout(go, 400));
  }
  throw new Error('Capital.com has not said what became of it');
}

export default {
  id: 'capital', name: 'Capital.com', about: 'Shares, indices, forex, commodities and crypto as CFDs. Charts, live prices, your account and orders. Written from Capital.com\'s official pages. Not yet proven on a real account: try your demo account first.', by: 'Boobook', docs: 'https://open-api.capital.com/',
  keys: [
    { id: 'login', label: 'Email you sign in with', secret: false },
    { id: 'key', label: 'API key', hint: 'Capital.com, Settings, API integrations' },
    { id: 'password', label: 'API key password', hint: 'The one you chose for the key, not your sign-in one' },
    { id: 'type', label: 'Account type', options: ['Demo', 'Live'] },
  ],
  base: (keys) => (keys.type === 'Live' ? 'https://api-capital.backend-capital.com' : 'https://demo-api-capital.backend-capital.com'),
  headers: (kit, r): Record<string, string> => (r.path === '/api/v1/session' && r.method === 'POST' ? { 'X-CAP-API-KEY': kit.keys.key } : { CST: kit.session.cst || '', 'X-SECURITY-TOKEN': kit.session.token || '' }),
  async signIn(kit) {
    const r = await kit.full('POST', '/api/v1/session', { identifier: kit.keys.login, password: kit.keys.password, encryptedPassword: false }), cst = r.header('CST'), token = r.header('X-SECURITY-TOKEN');
    if (!cst || !token) throw new Error('Capital.com signed in but sent no session'); kit.session.cst = cst; kit.session.token = token;
  },
  reads: ['POST /api/v1/session', 'GET /api/v1/session', 'GET /api/v1/accounts', 'GET /api/v1/markets', 'GET /api/v1/markets/*', 'GET /api/v1/prices/*', 'GET /api/v1/positions', 'GET /api/v1/workingorders', 'GET /api/v1/confirms/*'],
  speed: { candles: 3, other: 5 }, // its limit is 10 a second
  timeframes: { '1m': 'MINUTE', '5m': 'MINUTE_5', '15m': 'MINUTE_15', '30m': 'MINUTE_30', '1h': 'HOUR', '4h': 'HOUR_4', D: 'DAY', W: 'WEEK' },
  maxCandles: 1000, candlesFrom: 'mid', every: 1, starters: ['AUDUSD', 'EURUSD', 'GOLD', 'US500'],

  async markets(kit) {
    return ((await kit.get('/api/v1/markets')).markets || []).filter((m: any) => m.epic).map((m: any): BrokerMarket => {
      const pair = m.instrumentType === 'CURRENCIES' && /^([A-Z]{3})\/?([A-Z]{3})$/.exec(String(m.symbol || m.epic));
      return { symbol: m.epic, about: m.instrumentName, digits: Math.min(8, Math.max(places(m.tickSize), places(m.bid), places(m.offer))), ...(pair ? { base: pair[1], currency: pair[2] } : {}) };
    });
  },
  async more(kit, symbol) { // one unit moves your money by the price move, in the market's own currency (its own examples work out that way)
    const m = await kit.get(`/api/v1/markets/${symbol}`), d = m.dealingRules || {};
    return { digits: n(m.snapshot.decimalPlacesFactor), currency: m.instrument.currency, min: n(d.minDealSize?.value), max: n(d.maxDealSize?.value), step: n(d.minSizeIncrement?.value), lot: n(m.instrument.lotSize) || 1 };
  },
  async candles(kit, q) { // it takes a stretch of time, so nights and weekends mean looking further back until there are enough
    const s = SECONDS[q.name], got = new Map<number, any>(), dp = kit.market(q.symbol).digits; let end = q.to, span = Math.min(900, Math.max(30, q.count + 10));
    for (let i = 0; i < 6 && got.size < q.count; i++) {
      let l: any[] = []; try { l = (await kit.get(`/api/v1/prices/${q.symbol}`, { resolution: q.name, from: stamp(end - span * s), to: stamp(end), max: 1000 })).prices || []; } catch (e) { if ((e as { status?: number }).status !== 404) throw e; } // nothing in that stretch
      for (const c of l) got.set(utc(c.snapshotTimeUTC), c); end -= span * s; span = Math.min(900, span * 3);
    }
    const r = (p: any) => +mid(p).toFixed(dp); // high and low are worked out apart, so rounding can never put one inside the candle
    return [...got].map(([time, c]) => { const open = r(c.openPrice), close = r(c.closePrice); return { time, open, close, high: Math.max(r(c.highPrice), open, close), low: Math.min(r(c.lowPrice), open, close), volume: n(c.lastTradedVolume) || 0 }; }).filter((c) => c.time < q.to).sort((a, b) => a.time - b.time).slice(-q.count);
  },
  async prices(kit, symbols) {
    const out = []; for (let i = 0; i < symbols.length; i += 50) for (const m of (await kit.get('/api/v1/markets', { epics: symbols.slice(i, i + 50).join(',') })).markets || []) out.push({ symbol: m.epic, bid: n(m.bid), ask: n(m.offer), open: m.marketStatus === 'TRADEABLE' });
    return out;
  },

  async account(kit) {
    const who = await kit.get('/api/v1/session'), a = ((await kit.get('/api/v1/accounts')).accounts || []).find((x: any) => x.accountId === who.accountId); if (!a) throw new Error('Capital.com did not say which account is in use');
    const open = ((await kit.get('/api/v1/positions')).positions || []).map(({ position: p, market: m }: any): BrokerTrade => ({ id: String(p.dealId), kind: 'position', symbol: m.epic, side: p.direction === 'BUY' ? 'buy' : 'sell', volume: n(p.size), price: n(p.level), stopLoss: p.stopLevel == null ? undefined : n(p.stopLevel), takeProfit: p.profitLevel == null ? undefined : n(p.profitLevel), openedAt: utc(p.createdDateUTC), fromOrder: p.workingOrderId ? String(p.workingOrderId) : undefined, trailing: p.trailingStop === true }));
    const wait = ((await kit.get('/api/v1/workingorders')).workingOrders || []).map(({ workingOrderData: w }: any): BrokerTrade => {
      const buy = w.direction === 'BUY', at = n(w.orderLevel), dp = Math.max(places(w.orderLevel), places(w.stopDistance), places(w.profitDistance)), away = (d: unknown, k: number) => (d == null ? undefined : +(at + k * Math.abs(n(d))).toFixed(dp)); // it lists distances, not prices
      return { id: String(w.dealId), kind: 'order', symbol: w.epic, side: buy ? 'buy' : 'sell', volume: n(w.orderSize), price: at, stopLoss: w.stopLevel != null ? n(w.stopLevel) : away(w.stopDistance, buy ? -1 : 1), takeProfit: w.profitLevel != null ? n(w.profitLevel) : away(w.profitDistance, buy ? 1 : -1), openedAt: utc(w.createdDateUTC), orderType: w.orderType === 'STOP' ? 'stop' : 'limit' };
    });
    return { demo: kit.keys.type !== 'Live', balance: n(a.balance.balance) - n(a.balance.profitLoss), currency: a.currency, openProfit: n(a.balance.profitLoss), trades: [...open, ...wait] }; // demo accounts live at their own address, and only that address accepted this sign-in
  },

  orders: ['POST /api/v1/positions', 'PUT /api/v1/positions/*', 'DELETE /api/v1/positions/*', 'POST /api/v1/workingorders', 'PUT /api/v1/workingorders/*', 'DELETE /api/v1/workingorders/*'],
  async place(kit, o) {
    const waiting = o.type !== 'market', c = await outcome(kit, await kit.send('POST', waiting ? '/api/v1/workingorders' : '/api/v1/positions', { epic: o.symbol, direction: o.side === 'buy' ? 'BUY' : 'SELL', size: o.volume, stopLevel: o.stopLoss, profitLevel: o.takeProfit, ...(waiting ? { type: o.type.toUpperCase(), level: o.entry } : {}) }));
    const id = String((c.affectedDeals || []).find((d: any) => d.status === 'OPENED')?.dealId || c.dealId); return waiting ? { filled: false, orderId: id } : { filled: true, tradeId: id };
  },
  async change(kit, t, c) { // both are sent, changed or not, so one never goes missing. Changing a waiting order places it again, so its number can change
    const r = await outcome(kit, await kit.send('PUT', `/api/v1/${t.kind === 'order' ? 'workingorders' : 'positions'}/${t.id}`, { stopLevel: c.stopLoss ?? t.stopLoss, profitLevel: c.takeProfit ?? t.takeProfit }));
    if (t.kind === 'order') return { id: String((r.affectedDeals || []).find((d: any) => d.status === 'OPENED')?.dealId || r.dealId || t.id) };
  },
  async close(kit, t, volume) {
    if (volume !== undefined) throw kit.refused('Capital.com can only close the whole trade, not part of it.');
    await outcome(kit, await kit.send('DELETE', `/api/v1/${t.kind === 'order' ? 'workingorders' : 'positions'}/${t.id}`));
  },
} satisfies BrokerFile;
