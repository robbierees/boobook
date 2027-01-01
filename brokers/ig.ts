// IG, written from its official API pages (labs.ig.com). Charts, prices and your account. View-only on purpose: IG's pages do not say
// plainly enough what one contract of each market is worth, and a wrong guess there would make every trade the wrong size.
//
// IG lets an API key read 10,000 candles a WEEK and make 30 requests a minute. So Boobook keeps every candle it has read and only reads
// the charts you open, prices come every few seconds rather than every tick, and scans of many markets do not run on this connection.
// IG has no list of everything it offers, so you say which markets you want. IG share trading accounts are not supported by its API, only CFDs.
import type { BrokerFile, BrokerMarket, BrokerTrade } from '../server/feed/broker';

const n = Number, utc = (s: string) => Math.floor(Date.parse(`${String(s).replace(/\//g, '-').replace(' ', 'T').replace(/:(\d{3})$/, '.$1').replace(/[zZ]$/, '')}Z`) / 1000), stamp = (t: number) => new Date(t * 1000).toISOString().slice(0, 19);
const SECONDS: Record<string, number> = { MINUTE: 60, MINUTE_5: 300, MINUTE_15: 900, MINUTE_30: 1800, HOUR: 3600, HOUR_2: 7200, HOUR_4: 14400, DAY: 86400, WEEK: 604800, MONTH: 2678400 };
const VERSION: [RegExp, string][] = [[/^\/session$/, '2'], [/^\/prices\//, '3'], [/^\/(markets|positions|workingorders)$/, '2']];
const WANT = 'AUD/USD, EUR/USD, GBP/USD, Australia 200, US 500, Spot Gold';

export default {
  id: 'ig', name: 'IG', about: 'CFDs on forex, indices, shares and commodities. Charts, prices every few seconds and your account. View-only. IG limits how much price history you can read each week, so only the charts you open are read. Written from IG\'s official pages. Not yet proven on a real account.', by: 'Boobook', docs: 'https://labs.ig.com/rest-trading-api-reference.html',
  keys: [
    { id: 'login', label: 'IG username', secret: false },
    { id: 'password', label: 'IG password' },
    { id: 'key', label: 'API key', hint: 'IG, My account, Settings, API keys' },
    { id: 'type', label: 'Account type', options: ['Demo', 'Live'] },
    { id: 'want', label: 'Markets to list', hint: WANT, secret: false, optional: true },
  ],
  base: (keys) => (keys.type === 'Live' ? 'https://api.ig.com/gateway/deal' : 'https://demo-api.ig.com/gateway/deal'),
  headers: (kit, r) => ({ Accept: 'application/json; charset=UTF-8', 'X-IG-API-KEY': kit.keys.key, Version: VERSION.find(([p]) => p.test(r.path))?.[1] || '1', ...(kit.session.cst ? { CST: kit.session.cst, 'X-SECURITY-TOKEN': kit.session.token } : {}) }),
  async signIn(kit) {
    const r = await kit.full('POST', '/session', { identifier: kit.keys.login, password: kit.keys.password }), cst = r.header('CST'), token = r.header('X-SECURITY-TOKEN'); if (!cst || !token) throw new Error('IG signed in but sent no session');
    kit.session.cst = cst; kit.session.token = token; kit.session.acct = String(r.body.currentAccountId || ''); kit.session.tz = String(Math.ceil(Math.abs(n(r.body.timezoneOffset) || 0)));
  },
  reads: ['POST /session', 'GET /accounts', 'GET /markets', 'GET /prices/*', 'GET /positions', 'GET /workingorders'],
  speed: { candles: 2, other: 2, minute: 27 }, scarce: true, every: 6,
  timeframes: { '1m': 'MINUTE', '5m': 'MINUTE_5', '15m': 'MINUTE_15', '30m': 'MINUTE_30', '1h': 'HOUR', '2h': 'HOUR_2', '4h': 'HOUR_4', D: 'DAY', W: 'WEEK', M: 'MONTH' },
  maxCandles: 500, candlesFrom: 'mid', starters: ['AUDUSD', 'EURUSD'],

  async markets(kit) {
    const words = [...new Set((kit.keys.want || WANT).split(',').map((w) => w.trim()).filter(Boolean))].slice(0, 12), codes: string[] = [];
    for (const w of words) for (const m of ((await kit.get('/markets', { searchTerm: w, pageSize: 20 })).markets || []).filter((x: any) => (x.expiry === '-' || x.expiry === 'DFB') && !/^(OPT_|BINARY|BUNGEE|KNOCKOUTS|SPRINT)/.test(x.instrumentType)).slice(0, 4)) if (!codes.includes(m.epic)) codes.push(m.epic);
    for (const p of (await kit.get('/positions')).positions || []) if (!codes.includes(p.market.epic)) codes.unshift(p.market.epic); // always list what you already hold
    if (!codes.length) throw new Error('IG found no markets with those names'); const out: BrokerMarket[] = [], used = new Set<string>();
    for (const d of (await kit.get('/markets', { epics: codes.slice(0, 50).join(','), filter: 'ALL' })).marketDetails || []) {
      const i = d.instrument, pair = i.type === 'CURRENCIES' && /^([A-Z]{3})\/([A-Z]{3})\b/.exec(i.name), plain = pair ? pair[1] + pair[2] : String(i.name).replace(/\(.*?\)/g, '').replace(/[^A-Za-z0-9]/g, '') || i.epic; let symbol = plain; for (let k = 2; used.has(symbol); k++) symbol = `${plain}${k}`; used.add(symbol);
      out.push({ symbol, about: i.name, digits: n(d.snapshot.decimalPlacesFactor), currency: pair ? pair[2] : i.currencies?.[0]?.code, ...(pair && symbol === plain ? { base: pair[1] } : {}), own: { epic: i.epic } });
    }
    return out;
  },
  async candles(kit, q) { // asked by count for the newest ones. For older ones by time, a little wide, because IG reads those times in the account's own time zone
    const s = SECONDS[q.name], pad = s < 86400 ? n(kit.session.tz || 0) * 3600 : 0, dp = kit.market(q.symbol).digits, at = `/prices/${kit.market(q.symbol).own!.epic}`, got = new Map<number, any>(); let end = q.to, span = q.count;
    if (q.newest) for (const c of (await kit.get(at, { resolution: q.name, max: q.count, pageSize: 0 })).prices || []) got.set(utc(c.snapshotTimeUTC), c);
    else for (let i = 0; i < 3 && !got.size; i++) { for (const c of (await kit.get(at, { resolution: q.name, from: stamp(end - span * s - pad), to: stamp(end + pad), pageSize: 0 })).prices || []) if (utc(c.snapshotTimeUTC) < q.to) got.set(utc(c.snapshotTimeUTC), c); end -= span * s; span = Math.max(span, Math.ceil(3 * 86400 / s)); }
    const r = (p: any) => +((n(p.bid) + n(p.ask)) / 2).toFixed(dp), whole = (p: any) => p?.bid != null && p?.ask != null;
    return [...got].filter(([, c]) => whole(c.openPrice) && whole(c.closePrice) && whole(c.highPrice) && whole(c.lowPrice)).map(([time, c]) => { const open = r(c.openPrice), close = r(c.closePrice); return { time, open, close, high: Math.max(r(c.highPrice), open, close), low: Math.min(r(c.lowPrice), open, close), volume: n(c.lastTradedVolume) || 0 }; }).sort((a, b) => a.time - b.time);
  },
  async prices(kit, symbols) {
    const name = new Map(symbols.map((s) => [kit.market(s).own!.epic, s]));
    return ((await kit.get('/markets', { epics: [...name.keys()].slice(0, 50).join(','), filter: 'SNAPSHOT_ONLY' })).marketDetails || []).map((d: any) => ({ symbol: name.get(d.instrument.epic)!, bid: n(d.snapshot.bid), ask: n(d.snapshot.offer), open: d.snapshot.marketStatus === 'TRADEABLE' }));
  },
  async account(kit) {
    const a = ((await kit.get('/accounts')).accounts || []).find((x: any) => x.accountId === kit.session.acct); if (!a) throw new Error('IG did not say which account is in use');
    const level = (x: unknown) => (x == null ? undefined : n(x)), trade = (kind: 'position' | 'order') => (x: any): BrokerTrade => { const m = x.market || x.marketData, p = x.position || x.workingOrderData, waiting = kind === 'order', buy = p.direction === 'BUY', at = n(waiting ? p.orderLevel : p.level), off = (d: unknown, k: number) => (d == null ? undefined : at + k * Math.abs(n(d)));
      return { id: String(p.dealId), kind, symbol: m.instrumentName, side: buy ? 'buy' : 'sell', volume: n(waiting ? p.orderSize : p.size), price: at, ...(waiting ? { stopLoss: off(p.stopDistance, buy ? -1 : 1), takeProfit: off(p.limitDistance, buy ? 1 : -1), orderType: p.orderType === 'STOP' ? 'stop' : 'limit' } : { stopLoss: level(p.stopLevel), takeProfit: level(p.limitLevel) }), openedAt: utc(p.createdDateUTC), label: m.epic }; };
    const all = [...((await kit.get('/positions')).positions || []).map(trade('position')), ...((await kit.get('/workingorders')).workingOrders || []).map(trade('order'))];
    const name = new Map(kit.all().map((m) => [m.own?.epic, m.symbol])); for (const t of all) { t.symbol = name.get(t.label) || t.symbol; t.label = undefined; }
    return { demo: kit.keys.type !== 'Live', balance: n(a.balance.balance), currency: a.currency, openProfit: n(a.balance.profitLoss), trades: all };
  },
} satisfies BrokerFile;
