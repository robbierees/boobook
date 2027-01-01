// Interactive Brokers, written from its own public pages (interactivebrokers.github.io/cpwebapi). ASX and US shares and ETFs: charts,
// prices and your account. View-only on purpose: nobody has proven it on a real account yet, and real shares are no place to find out.
//
// How it connects: Interactive Brokers gives you a small free program, the Client Portal Gateway, that runs on your own computer. You sign
// in to it in your browser, with your phone to confirm. Boobook talks to that program. It never sees your username or password.
// Their rules, kept here: sign in again every day; one sign-in at a time, so opening their app elsewhere ends this one; at most 10 requests
// a second; at most 1,000 candles for each timeframe; live prices need their own paid subscription, otherwise they are 15 to 20 minutes late.
import type { BrokerFile, BrokerKit, BrokerMarket, BrokerTrade } from '../server/feed/broker';

const n = Number, nap = (ms: number) => new Promise((go) => setTimeout(go, ms)), places = (x: unknown) => (String(x ?? '').split('.')[1] || '').length;
const port = (keys: Record<string, string>) => (/^\d{2,5}$/.test(keys.port || '') ? keys.port : '5000'), WANT = 'BHP, CBA, CSL, VAS';
const signHere = (keys: Record<string, string>) => `Open https://localhost:${port(keys)} in the browser on this computer and sign in to Interactive Brokers. Boobook then connects by itself within a minute`;
/** A price as text. A "C" in front means yesterday's close and an "H" means trading has halted. */
const price = (x: unknown) => { const s = String(x ?? '').replace(/,/g, ''), m = s.match(/^([CH]?)(\d*\.?\d+)$/); return m ? { v: n(m[2]), mark: m[1] } : null; };
const US = /^(NASDAQ|NYSE|ARCA|AMEX|BATS|ISLAND)\b/;

/** What is remembered while signed in: prices already asked for, and the last candles of each chart. Gone with the session. */
interface Memory { warm: Set<string>; bars: Map<string, { at: number; list: any[]; whole: boolean }>; longest: Map<string, number>; busy: number }
const memories = new WeakMap<object, Memory>();
const memory = (kit: BrokerKit): Memory => { let m = memories.get(kit.session); if (!m) { m = { warm: new Set(), bars: new Map(), longest: new Map(), busy: 0 }; memories.set(kit.session, m); } return m; };

/** Makes sure the gateway is running, signed in, and not pushed out by a sign-in somewhere else. */
async function awake(kit: BrokerKit): Promise<void> {
  const ask = async () => {
    try { return await kit.send('POST', '/iserver/auth/status'); }
    catch (e) { const s = (e as { status?: number }).status; if (s === 401 || s === 403) return {}; if (s === undefined && /Could not reach/.test((e as Error).message)) throw new Error(`The Interactive Brokers gateway is not running on this computer. Start it, then sign in at https://localhost:${port(kit.keys)}. If your Boobook is on a rented server, this connection is not for you: it needs Boobook on your own PC or Mac`); throw e; }
  };
  let s = await ask(); if (s.authenticated) return;
  if (s.connected && !s.competing) { await kit.send('POST', '/iserver/reauthenticate'); for (let i = 0; i < 4 && !s.authenticated; i++) { await nap(1000); s = await ask(); } if (s.authenticated) return; }
  throw new Error(s.competing ? 'You are signed in to Interactive Brokers somewhere else, and it allows one at a time. Sign out there first' : signHere(kit.keys));
}
/** period to ask for: [for a whole chart, for just the newest candles]. The most that stays under 1,000 candles. */
const SPAN: Record<string, { most: number; few: number; unit: string }> = { '1min': { most: 2, few: 1, unit: 'd' }, '5min': { most: 12, few: 1, unit: 'd' }, '15min': { most: 38, few: 1, unit: 'd' }, '30min': { most: 76, few: 2, unit: 'd' }, '1d': { most: 1000, few: 5, unit: 'd' }, '1w': { most: 792, few: 3, unit: 'w' }, '1m': { most: 182, few: 3, unit: 'm' } };

async function shares(kit: BrokerKit): Promise<any[]> { // 30 to a page
  const out: any[] = []; for (let page = 0; page < 20; page++) { const l = await kit.get(`/portfolio/${kit.session.acct}/positions/${page}`); if (!Array.isArray(l)) break; out.push(...l); if (l.length < 30) break; }
  return out.filter((p) => p.assetClass === 'STK' && n(p.position));
}

export default {
  id: 'ibkr', name: 'Interactive Brokers', by: 'Boobook', docs: 'https://interactivebrokers.github.io/cpwebapi/quickstart',
  about: 'ASX and US shares and ETFs. Charts, prices and your account. View-only. Only for Boobook on your own PC or Mac, not on a rented server. It needs Interactive Brokers\' free gateway program running on that same computer, and you sign in there once a day, so Boobook never sees your password. Live ASX prices need their paid subscription. Without it, prices are 15 to 20 minutes late. Not yet proven on a real account.',
  keys: [
    { id: 'want', label: 'Shares to list', hint: `${WANT}, AAPL.US`, secret: false, optional: true },
    { id: 'port', label: 'Gateway port', hint: '5000 unless you changed it', secret: false, optional: true },
  ],
  base: (keys) => `https://localhost:${port(keys)}/v1/api`, outside: signHere,
  reads: ['POST /iserver/auth/status', 'POST /iserver/reauthenticate', 'POST /tickle', 'GET /iserver/accounts', 'GET /trsrv/stocks', 'GET /iserver/contract/*/info', 'GET /iserver/marketdata/snapshot', 'GET /iserver/marketdata/history', 'GET /portfolio/accounts', 'GET /portfolio/*/ledger', 'GET /portfolio/*/positions/*'],
  speed: { candles: 2, other: 5 }, every: 3, candlesFrom: 'last', maxCandles: 1000, starters: ['BHP.AX', 'CBA.AX'],
  timeframes: { '1m': '1min', '5m': '5min', '15m': '15min', '30m': '30min', D: '1d', W: '1w', M: '1m' }, // hours are built from half hours, so they start where the market's own day does

  async signIn(kit) {
    await awake(kit); await kit.get('/iserver/accounts'); // it must be asked before any price
    const l = await kit.get('/portfolio/accounts'), a = (Array.isArray(l) ? l : []).find((x: any) => x.accountId) ; if (!a) throw new Error('Interactive Brokers sent no account');
    kit.session.acct = String(a.accountId); kit.session.money = String(a.currency || '');
  },
  async beat(kit) { await kit.send('POST', '/tickle'); await awake(kit); },

  async markets(kit) {
    const words = [...new Set((kit.keys.want || WANT).split(/[\s,;]+/).map((w) => w.trim().toUpperCase()).filter(Boolean))].slice(0, 60).map((w) => ({ code: w.replace(/\.(AX|ASX|US)$/, ''), us: /\.US$/.test(w) })).filter((w) => /^[A-Z0-9]{1,6}$/.test(w.code));
    const ids = new Map<string, { code: string; us: boolean; name?: string }>(), lost: string[] = [];
    const codes = [...new Set(words.map((w) => w.code))], found = codes.length ? await kit.get('/trsrv/stocks', { symbols: codes.join(',') }) : {};
    for (const w of words) { let hit = false; for (const s of found?.[w.code] || []) for (const c of s.contracts || []) if (!hit && (w.us ? US.test(c.exchange) : c.exchange === 'ASX')) { hit = true; ids.set(String(c.conid), { ...w, name: s.name }); } if (!hit) lost.push(w.code); }
    for (const p of await shares(kit)) if (!ids.has(String(p.conid)) && (p.currency === 'AUD' || p.currency === 'USD')) ids.set(String(p.conid), { code: String(p.ticker || p.contractDesc).split(' ')[0], us: p.currency === 'USD', name: p.name }); // always list what you already hold
    const out: BrokerMarket[] = [], used = new Set<string>();
    for (const [id, w] of ids) {
      const i = await kit.get(`/iserver/contract/${id}/info`), symbol = `${w.code}.${w.us ? 'US' : 'AX'}`; if (i.currency !== (w.us ? 'USD' : 'AUD') || used.has(symbol)) { lost.push(w.code); continue; } used.add(symbol); // the currency proves it is the right listing
      out.push({ symbol, about: w.name || i.company_name || i.companyName, digits: Math.min(4, Math.max(2, places(i.rules?.increment))), currency: i.currency, min: 1, step: 1, lot: 1, own: { conid: id } });
    }
    if (!out.length) throw new Error(`Interactive Brokers found none of these shares: ${lost.join(', ')}`); return out;
  },

  async candles(kit, q) { // it only answers "the last so many days", so a chart is asked for whole, kept a few seconds, and cut to size
    const m = memory(kit), span = SPAN[q.name], conid = kit.market(q.symbol).own!.conid, key = `${conid}|${q.name}`, cut = (l: any[]) => l.filter((c) => c.time < q.to).slice(-q.count);
    const read = async (long: number) => {
      while (m.busy >= 4) await nap(50); m.busy++; // five at once is its limit
      try { return (((await kit.get('/iserver/marketdata/history', { conid, period: `${long}${span.unit}`, bar: q.name, outsideRth: 'false' })).data || []) as any[]).map((c) => ({ c, time: Math.floor(n(c.t) > 1e11 ? n(c.t) / 1000 : n(c.t)) })).filter(({ c, time }) => time > 0 && [c.o, c.h, c.l, c.c].every((x) => n(x) > 0)).map(({ c, time }) => ({ time, open: n(c.o), high: n(c.h), low: n(c.l), close: n(c.c), volume: n(c.v) || 0 })).sort((a, b) => a.time - b.time); }
      finally { m.busy--; }
    };
    const had = m.bars.get(key); if (had?.whole && Date.now() - had.at < (q.newest ? 5000 : 60000)) return cut(had.list);
    if (q.newest && q.count <= 3) { const l = await read(span.few); if (cut(l).length >= q.count) return cut(l); }
    for (let long = m.longest.get(q.name) || span.most; ; long = Math.floor(long / 2)) {
      try { const list = await read(long); m.longest.set(q.name, long); m.bars.set(key, { at: Date.now(), list, whole: true }); if (m.bars.size > 60) m.bars.delete(m.bars.keys().next().value!); return cut(list); }
      catch (e) { const s = (e as { status?: number }).status; if (!(s === 400 || s === 500) || long <= span.few * 2) throw e; } // longer than it allows for this candle: ask for half
    }
  },
  async prices(kit, symbols) { // the first question about a share only starts its prices, so a new one is asked again a moment later
    const m = memory(kit), name = new Map(symbols.slice(0, 100).map((s) => [kit.market(s).own!.conid, s])), ids = [...name.keys()]; let l: any[] = [];
    for (let i = 0; i < 4; i++) { l = await kit.get('/iserver/marketdata/snapshot', { conids: ids.join(','), fields: '31,84,86,6509' }); if (!Array.isArray(l)) l = []; if (l.length && l.every((x) => price(x['31']) || /^N/.test(x['6509'] || '') || m.warm.has(String(x.conid)))) break; await nap(500); }
    for (const id of ids) m.warm.add(id);
    if (l.length && l.every((x) => /^N/.test(x['6509'] || ''))) throw new Error('Your Interactive Brokers account has no price subscription for these shares. Add one in their Client Portal');
    return l.flatMap((x) => {
      const symbol = name.get(String(x.conid)), last = price(x['31']), bid = price(x['84']), ask = price(x['86']), kind = String(x['6509'] || ''); if (!symbol || !last || /^N/.test(kind)) return [];
      const two = bid && ask && bid.v > 0 && ask.v >= bid.v; return [{ symbol, last: last.v, bid: two ? bid.v : last.v, ask: two ? ask.v : last.v, open: !last.mark && !/^[ZY]/.test(kind), late: /^[DY]/.test(kind) }];
    });
  },

  async account(kit) {
    const id = kit.session.acct, b = (await kit.get(`/portfolio/${id}/ledger`))?.BASE, currency = kit.session.money; if (!b) throw new Error('Interactive Brokers sent no balance');
    const name = new Map(kit.all().map((m) => [m.own?.conid, m.symbol]));
    return { demo: /^DU/.test(id), currency, balance: +(n(b.netliquidationvalue) - n(b.unrealizedpnl)).toFixed(2), openProfit: n(b.unrealizedpnl), netting: true, // practice accounts are the ones that start with DU
      trades: (await shares(kit)).filter((p) => name.has(String(p.conid))).map((p): BrokerTrade => ({ id: String(p.conid), kind: 'position', symbol: name.get(String(p.conid))!, side: n(p.position) > 0 ? 'buy' : 'sell', volume: Math.abs(n(p.position)), price: n(p.avgPrice), openedAt: 0 })) }; // it does not say when they were bought
  },
} satisfies BrokerFile;
