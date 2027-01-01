// The ready-made broker files, each run through the same check a person gets, against a pretend broker that answers the way that broker's own
// official pages show. No network, no real account. A pass here means "matches the documents", never "proven on a real account".
import { afterAll, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.MYCHARTS_DATA = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'mycharts-ready-')); });
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import capital from '../brokers/capital';
import ig from '../brokers/ig';
import mt5 from '../brokers/mt5';
import { BrokerFeed, brokerFaults, type BrokerFetch, type BrokerFile } from '../server/feed/broker';
import { checkBroker, checkOrders } from '../server/brokercheck';
import { brokerList, reaches } from '../server/brokers';
import { DATA } from '../server/store';
import type { Candle } from '../shared/types';

const at = (t: number) => 1.1 + 0.02 * Math.sin(t / 50000) + 0.003 * Math.sin(t / 1700), r5 = (v: number) => Math.round(v * 1e5) / 1e5, iso = (t: number) => new Date(t * 1000).toISOString().slice(0, 19), now = () => Date.now() / 1000;
const bar = (t: number, step: number) => { const p = []; for (let u = t; u <= Math.min(t + step - 60, now()); u += step > 14400 ? 900 : 60) p.push(r5(at(u))); const q = (v: number) => ({ bid: v, ask: r5(v + 0.0001), lastTraded: null }); return { openPrice: q(p[0]), closePrice: q(p[p.length - 1]), highPrice: q(Math.max(...p)), lowPrice: q(Math.min(...p)), lastTradedVolume: 9, snapshotTimeUTC: iso(t), snapshotTime: iso(t + 36000) }; };
const say = (body: unknown, status = 200, headers: Record<string, string> = {}) => ({ status, ok: status < 300, text: async () => JSON.stringify(body), headers: { get: (n: string) => headers[n.toUpperCase()] ?? null } });
const line = (c: { items: { id: string; state: string }[] }, id: string) => c.items.find((i) => i.id === id)?.state;
const feedOf = (b: BrokerFile, keys: Record<string, string>, f: BrokerFetch, o: { proven?: boolean; kept?: Map<string, Candle[]>; clock?: () => number } = {}) => { const mine = new Set<string>(), kept = o.kept || new Map<string, Candle[]>(); return new BrokerFeed({ id: b.id, name: b.name, load: async () => ({ ...b, speed: { candles: 500, other: 500 } }), keys: () => keys, proven: () => !!o.proven, mine, fetch: f, now: o.clock, kept: { read: (k) => kept.get(k) || [], write: (k, l) => { kept.set(k, l); } } }); };
const opts = (make: (f: BrokerFetch) => BrokerFeed, fetch: BrokerFetch) => ({ fetch, make: (_: string, f: BrokerFetch) => make(f), patience: 9000, settle: 3000, tradingOn: () => true, passed: () => undefined });
afterAll(() => { fs.rmSync(DATA, { recursive: true, force: true }); });

// ---- Capital.com, from open-api.capital.com
const CAP = { login: 'me@example.com', key: 'capital-key-123', password: 'capital-pass-123', type: 'Demo' };
function capitalSite() {
  const calls: string[] = [], pos: any[] = [], ord: any[] = [], deals = new Map<string, any>(); let seq = 100; const STEP: Record<string, number> = { MINUTE: 60, MINUTE_5: 300, MINUTE_15: 900, MINUTE_30: 1800, HOUR: 3600, HOUR_4: 14400, DAY: 86400, WEEK: 604800 };
  const mk = (epic: string) => { const q = r5(at(Math.floor(now() / 60) * 60)); return { epic, symbol: `${epic.slice(0, 3)}/${epic.slice(3)}`, instrumentName: `${epic} pair`, instrumentType: 'CURRENCIES', marketStatus: 'TRADEABLE', lotSize: 1, bid: q, offer: r5(q + 0.0001), tickSize: 0.00001, pipPosition: 4 }; };
  const done = (id: string, status: string) => { const ref = `o_${++seq}`; deals.set(ref, { dealStatus: 'ACCEPTED', status: 'OPEN', dealReference: ref, dealId: `d${seq}`, affectedDeals: [{ dealId: id, status }] }); return say({ dealReference: ref }); };
  const f: BrokerFetch = async (url, init) => {
    const u = new URL(url), p = u.pathname.replace('/api/v1', ''), m = init.method, b = init.body ? JSON.parse(init.body) : {}, h = init.headers; calls.push(`${m} ${u.host}${p}`);
    if (m === 'POST' && p === '/session') return h['X-CAP-API-KEY'] === CAP.key && b.identifier === CAP.login && b.password === CAP.password ? say({ currentAccountId: 'A1' }, 200, { CST: 'cst-token-1', 'X-SECURITY-TOKEN': 'sec-token-1' }) : say({ errorCode: 'error.invalid.details' }, 401);
    if (h.CST !== 'cst-token-1' || h['X-SECURITY-TOKEN'] !== 'sec-token-1') return say({ errorCode: 'error.null.client.token' }, 401);
    if (p === '/session') return say({ accountId: 'A1', currency: 'AUD' });
    if (p === '/accounts') return say({ accounts: [{ accountId: 'A0', currency: 'EUR', balance: { balance: 1, deposit: 1, profitLoss: 0 } }, { accountId: 'A1', currency: 'AUD', balance: { balance: 92.89, deposit: 90.38, profitLoss: 2.51, available: 64.66 } }] });
    if (p === '/markets') return say({ markets: (u.searchParams.get('epics')?.split(',') || ['AUDUSD', 'EURUSD']).map(mk) });
    if (p.startsWith('/markets/')) return say({ instrument: { epic: p.slice(9), currency: 'USD', lotSize: 1 }, dealingRules: { minDealSize: { value: 100 }, maxDealSize: { value: 1e6 }, minSizeIncrement: { value: 100 } }, snapshot: { decimalPlacesFactor: 5, marketStatus: 'TRADEABLE' } });
    if (p.startsWith('/prices/')) { const s = STEP[u.searchParams.get('resolution')!], off = s === 604800 ? 345600 : 0, a = Date.parse(u.searchParams.get('from') + 'Z') / 1000, z = Math.min(now(), Date.parse(u.searchParams.get('to') + 'Z') / 1000), out = []; for (let t = Math.ceil((a - off) / s) * s + off; t <= z; t += s) out.push(bar(t, s)); expect(out.length).toBeLessThanOrEqual(1000); return out.length ? say({ prices: out }) : say({ errorCode: 'error.prices.not-found' }, 404); }
    if (p.startsWith('/confirms/')) { const d = deals.get(p.slice(10)); return d ? say(d) : say({ errorCode: 'error.not-found.dealReference' }, 404); }
    if (p === '/positions' && m === 'GET') return say({ positions: pos.map((x) => ({ position: x, market: { epic: x.epic } })) });
    if (p === '/workingorders' && m === 'GET') return say({ workingOrders: ord.map((x) => ({ workingOrderData: x, marketData: {} })) });
    const id = `d${++seq}`, when = iso(now());
    if (m === 'POST' && p === '/positions') { pos.push({ dealId: id, workingOrderId: `w${seq}`, epic: b.epic, size: b.size, direction: b.direction, level: mk(b.epic).offer, stopLevel: b.stopLevel, profitLevel: b.profitLevel, createdDateUTC: when, currency: 'USD' }); return done(id, 'OPENED'); }
    if (m === 'POST') { ord.push({ dealId: id, epic: b.epic, orderSize: b.size, direction: b.direction, orderLevel: b.level, orderType: b.type, stopDistance: r5(b.stopLevel - b.level), profitDistance: r5(b.profitLevel - b.level), createdDateUTC: when }); return done(id, 'OPENED'); }
    const of = p.startsWith('/positions/') ? pos : ord, i = of.findIndex((x) => x.dealId === p.split('/')[2]); if (i < 0) return say({ errorCode: 'error.not-found.dealId' }, 404);
    if (m === 'DELETE') { const [x] = of.splice(i, 1); return done(x.dealId, 'DELETED'); }
    if (of === pos) { Object.assign(pos[i], b); return done(pos[i].dealId, 'AMENDED'); }
    const x = { ...ord[i], dealId: id, stopDistance: r5(b.stopLevel - ord[i].orderLevel), profitDistance: r5(b.profitLevel - ord[i].orderLevel) }; ord[i] = x; return done(id, 'OPENED'); // placed again, with a new number
  };
  return { f, calls, pos, ord, deals };
}
describe('Capital.com', () => {
  it('passes the whole connection check without sending an order, and talks to the practice address', async () => {
    const s = capitalSite(), c = await checkBroker('capital', opts((f) => feedOf(capital, CAP, f), s.f)); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass');
    expect(s.calls.some((x) => /^(PUT|DELETE)|POST .*(positions|workingorders)/.test(x))).toBe(false); expect(s.calls.every((x) => x.includes('demo-api-capital.backend-capital.com'))).toBe(true);
  }, 40000);
  it('passes the order test, following a waiting order that gets a new number when it is changed', async () => {
    const s = capitalSite(), c = await checkOrders('capital', opts((f) => feedOf(capital, CAP, f), s.f)); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass'); expect([s.pos.length, s.ord.length]).toEqual([0, 0]);
  }, 40000);
  it('takes the running profit out of the balance, as the published example adds it in, and knows a trade that came from its own waiting order', async () => {
    const s = capitalSite(), f = feedOf(capital, CAP, s.f, { proven: true }); f.trading = true; await f.start(); const r = await f.placeOrder({ type: 'limit', symbol: 'AUDUSD', side: 'sell', volume: 100, entry: 1.3, stopLoss: 1.35, takeProfit: 1.2 } as never);
    const t = await f.trades(); expect(t.balance).toBeCloseTo(90.38); expect(t.openProfit).toBeCloseTo(2.51); expect(t.positions[0]).toMatchObject({ kind: 'order', side: 'sell', stopLoss: 1.35, takeProfit: 1.2, label: 'Boobook' });
    const o = s.ord.pop(); s.pos.push({ dealId: 'new1', workingOrderId: o.dealId, epic: 'AUDUSD', size: 100, direction: 'SELL', level: 1.3, createdDateUTC: iso(now()) }, { dealId: 'else', workingOrderId: 'x9', epic: 'AUDUSD', size: 100, direction: 'SELL', level: 1.3, createdDateUTC: iso(now()) }); expect(r.orderId).toBe(`o${o.dealId}`);
    const p = (await f.trades()).positions; expect(p.find((x) => x.id === 'pnew1')!.label).toBe('Boobook'); expect(p.find((x) => x.id === 'pelse')!.label).toBeUndefined(); await expect(f.closeOwn('pnew1', 50)).rejects.toThrow(/whole trade/); expect(s.pos.length).toBe(2); f.stop();
  }, 20000);
  it('says a refused order was refused, and an order with no outcome is unclear', async () => {
    const s = capitalSite(); let how = 'REJECTED'; const f = feedOf(capital, CAP, async (u, i) => (u.includes('/confirms/') ? (how === 'REJECTED' ? say({ dealStatus: 'REJECTED', status: 'REJECTED' }) : say({}, 404)) : s.f(u, i)), { proven: true }); f.trading = true; await f.start();
    const plan = { type: 'market', symbol: 'AUDUSD', side: 'buy', volume: 100, entry: 1.1, stopLoss: 1, takeProfit: 1.2 } as never; await expect(f.placeOrder(plan)).rejects.toThrow(/refused/); how = 'LOST'; await expect(f.placeOrder(plan)).rejects.toThrow(/may or may not/); f.stop();
  }, 20000);
});

// ---- IG, from labs.ig.com
const IG = { login: 'someone', key: 'ig-key-12345', password: 'ig-pass-12345', type: 'Demo', want: 'AUD/USD, EUR/USD' };
function igSite() {
  const STEP: Record<string, number> = { MINUTE: 60, MINUTE_5: 300, MINUTE_15: 900, MINUTE_30: 1800, HOUR: 3600, HOUR_2: 7200, HOUR_4: 14400, DAY: 86400, WEEK: 604800, MONTH: 2592000 }, calls: string[] = [], versions: Record<string, string> = {}, s = { points: 0, reads: 0 };
  const det = (e: string) => { const q = r5(at(Math.floor(now() / 60) * 60)), pair = e === 'CS.D.AUDUSD.TEST.IP' ? 'AUD/USD' : 'EUR/USD'; return { instrument: { epic: e, name: pair, type: 'CURRENCIES', expiry: '-', currencies: [{ code: 'USD' }] }, snapshot: { bid: q, offer: r5(q + 0.0001), marketStatus: 'TRADEABLE', decimalPlacesFactor: 5 } }; };
  const f: BrokerFetch = async (url, init) => {
    const u = new URL(url), p = u.pathname.replace('/gateway/deal', ''), h = init.headers, b = init.body ? JSON.parse(init.body) : {}; calls.push(`${init.method} ${u.host}${p}`); versions[p.split('/')[1]] = h.Version; if (h['X-IG-API-KEY'] !== IG.key) return say({ errorCode: 'error.security.api-key-invalid' }, 403);
    if (init.method === 'POST') return b.identifier === IG.login && b.password === IG.password ? say({ currentAccountId: 'Z1', timezoneOffset: 10 }, 200, { CST: 'ig-cst-1', 'X-SECURITY-TOKEN': 'ig-sec-1' }) : say({ errorCode: 'error.security.invalid-details' }, 401); if (h.CST !== 'ig-cst-1') return say({}, 401);
    if (p === '/markets' && u.searchParams.get('searchTerm')) { const e = u.searchParams.get('searchTerm')!.replace('/', ''); return say({ markets: [{ epic: `CS.D.${e}.TEST.IP`, expiry: '-', instrumentType: 'CURRENCIES' }, { epic: `OP.D.${e}.X.IP`, expiry: 'JAN-27', instrumentType: 'OPT_CURRENCIES' }] }); }
    if (p === '/markets') return say({ marketDetails: u.searchParams.get('epics')!.split(',').map(det) });
    if (p === '/accounts') return say({ accounts: [{ accountId: 'Z1', currency: 'AUD', balance: { balance: 1000, profitLoss: -5 } }] });
    if (p === '/positions') return say({ positions: [{ position: { dealId: 'D1', size: 2, direction: 'SELL', level: 1.1, stopLevel: 1.2, limitLevel: null, createdDateUTC: '2026-12-30T01:02:03' }, market: { epic: 'CS.D.AUDUSD.TEST.IP', instrumentName: 'AUD/USD' } }] });
    if (p === '/workingorders') return say({ workingOrders: [{ workingOrderData: { dealId: 'D2', orderSize: 1, direction: 'BUY', orderLevel: 1, stopDistance: 0.1, limitDistance: 0.2, orderType: 'LIMIT', createdDateUTC: '2026-12-30T01:02:03' }, marketData: { epic: 'CS.D.AUDUSD.TEST.IP', instrumentName: 'AUD/USD' } }] });
    const q = u.searchParams, st = STEP[q.get('resolution')!], off = st === 604800 ? 345600 : 0, out = []; let z = now(), a = -Infinity, most = 1e9; expect(q.get('pageSize')).toBe('0'); if (q.get('max')) most = +q.get('max')!; else { z = Math.min(z, Date.parse(q.get('to') + 'Z') / 1000 - 36000); a = Date.parse(q.get('from') + 'Z') / 1000 - 36000; } // those two are read in the account's own time
    for (let t = Math.floor((z - off) / st) * st + off; t >= a && out.length < most; t -= st) out.unshift(bar(t, st)); s.points += out.length; s.reads++; return say({ prices: out, metadata: { allowance: { remainingAllowance: 10000 - s.points, totalAllowance: 10000 } } });
  };
  return { f, calls, versions, s };
}
describe('IG', () => {
  it('passes the whole connection check, view-only, with the version number each address needs', async () => {
    const s = igSite(), c = await checkBroker('ig', { ...opts((f) => feedOf({ ...ig, every: 1 }, IG, f), s.f), patience: 12000 }); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass'); expect(s.versions).toMatchObject({ session: '2', prices: '3', markets: '2', positions: '2', workingorders: '2', accounts: '1' });
    expect(s.calls.filter((x) => x.startsWith('POST')).every((x) => x.endsWith('/session'))).toBe(true); expect(s.s.points).toBeLessThan(1500);
  }, 40000);
  it('never reads a candle twice: a chart opened again costs next to nothing, even after a restart', async () => {
    const s = igSite(), kept = new Map<string, Candle[]>(), a = feedOf(ig, IG, s.f, { kept }); await a.start(); const first = await a.history('AUDUSD', '15m', Math.floor(now()) + 60, 200, true), cost = s.s.points; expect(first.length).toBe(200); expect(cost).toBe(200);
    await a.history('AUDUSD', '15m', Math.floor(now()) + 60, 200, true); expect(s.s.points).toBe(cost); a.stop();
    const b = feedOf(ig, IG, s.f, { kept }); await b.start(); const again = await b.history('AUDUSD', '15m', Math.floor(now()) + 60, 200, true); expect(s.s.points - cost).toBeLessThan(6); const was = new Map(first.slice(0, -1).map((x) => [x.time, x])), both = again.slice(0, -1).filter((x) => was.has(x.time)); expect(both.length).toBeGreaterThan(195); for (const x of both) expect(x).toEqual(was.get(x.time));
    const older = await b.history('AUDUSD', '15m', again[0].time, 100, true); expect(older.length).toBe(100); expect(older[99].time).toBe(again[0].time - 900); for (let i = 1; i < older.length; i++) expect(older[i].time - older[i - 1].time).toBe(900); b.stop();
  }, 20000);
  it('does not spend the allowance on background scans', async () => {
    const s = igSite(), f = feedOf(ig, IG, s.f); await f.start(); for (const u of [false, 'soon'] as const) await expect(f.history('AUDUSD', '1h', Math.floor(now()) + 60, 300, u)).rejects.toThrow(/only the charts you open/); expect(s.s.reads).toBe(0);
    await f.history('AUDUSD', '1h', Math.floor(now()) + 60, 50, true); expect((await f.history('AUDUSD', '1h', Math.floor(now()) + 60, 300, false)).length).toBe(50); expect(s.s.reads).toBe(1); f.stop();
  }, 20000);
  it('reads trades and waiting orders with their stops', async () => {
    const s = igSite(), f = feedOf(ig, IG, s.f); await f.start(); const t = await f.trades(); expect(t.positions).toMatchObject([{ id: 'pD1', symbol: 'AUDUSD', side: 'sell', volume: 2, stopLoss: 1.2 }, { id: 'oD2', symbol: 'AUDUSD', side: 'buy', stopLoss: 0.9, takeProfit: 1.2, orderType: 'limit' }]); expect(f.viewOnly).toBe(true); f.stop();
  });
});

// ---- MetaTrader 5: the real link program, run with a pretend MetaTrader package
const py = ['python', 'python3'].find((p) => { try { return spawnSync(p, ['-c', 'import sys;sys.exit(sys.version_info<(3,8))'], { timeout: 15000 }).status === 0; } catch { return false; } });
describe.skipIf(!py)('MetaTrader 5', () => {
  const kids: ChildProcess[] = []; let next = 47810 + Math.floor(Math.random() * 900); afterAll(() => { for (const k of kids) k.kill(); });
  const run = async (args: string[] = [], env: Record<string, string> = {}) => {
    const port = next++, data = fs.mkdtempSync(path.join(DATA, 'mt5-')), k = spawn(py!, ['brokers/mt5-bridge.py', ...args], { env: { ...process.env, PYTHONPATH: path.resolve('tests/fake-mt5'), PYTHONDONTWRITEBYTECODE: '1', BOOBOOK_MT5_PORT: String(port), MYCHARTS_DATA: data, ...env } }); kids.push(k); let said = '';
    await new Promise<void>((ok, no) => { k.stdout!.on('data', (d) => { said += d; if (/Ctrl\+C/.test(said)) ok(); }); k.stderr!.on('data', (d) => { said += d; }); k.on('exit', () => no(new Error(said))); });
    const key = fs.readFileSync(path.join(data, 'mt5-bridge-key.txt'), 'utf8'); expect(said).toContain(key); return { port, key, data, said };
  };
  const real: BrokerFetch = (u, i) => fetch(u, i) as never, hit = async (b: { port: number }, h: Record<string, string>, p = '/v1/account') => (await fetch(`http://127.0.0.1:${b.port}${p}`, { headers: h })).status;
  it('passes the whole connection check and turns the broker\'s clock into the right time', async () => {
    const b = await run(), c = await checkBroker('mt5', opts((f) => feedOf(mt5, { key: b.key, port: String(b.port) }, f), real)); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass'); expect(b.said).toMatch(/DEMO account, reading only/);
    const f = feedOf(mt5, { key: b.key, port: String(b.port) }, real); await f.start(); const l = await f.history('EURUSD.a', '1h', Math.floor(now()) + 60, 3); expect(l[2].time).toBe(Math.floor(now() / 3600) * 3600); expect(await f.volumeRules('EURUSD.a')).toMatchObject({ min: 1000, step: 1000, lot: 100000 }); expect((await f.volumeRules('SPI.fut')).min).toBeUndefined(); f.stop();
  }, 60000);
  it('passes the order test when orders are allowed, and refuses every order when they are not', async () => {
    const b = await run(['--orders']), c = await checkOrders('mt5', opts((f) => feedOf(mt5, { key: b.key, port: String(b.port) }, f), real)); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass');
    const r = await run(), f = feedOf(mt5, { key: r.key, port: String(r.port) }, real, { proven: true }); f.trading = true; await f.start(); await expect(f.placeOrder({ type: 'market', symbol: 'EURUSD.a', side: 'buy', volume: 1000, entry: 1, stopLoss: 0.9, takeProfit: 1.2 } as never)).rejects.toThrow(/reading only/); f.stop();
  }, 60000);
  it('turns away web pages, wrong keys and wrong addresses, and never runs the order test on a live account', async () => {
    const b = await run(['--orders'], { FAKE_MT5_LIVE: '1' }), ok = { 'X-Boobook-Key': b.key }; expect(await hit(b, ok)).toBe(200); expect(await hit(b, {})).toBe(401); expect(await hit(b, { 'X-Boobook-Key': 'x' })).toBe(401); expect(await hit(b, { ...ok, Origin: 'https://example.com' })).toBe(403); expect(await hit(b, ok, '/v1/../secrets')).toBe(404);
    const c = await checkOrders('mt5', opts((f) => feedOf(mt5, { key: b.key, port: String(b.port) }, f), real)); expect(line(c, 'demo')).toBe('bad'); expect(c.items.length).toBe(2);
  }, 30000);
  it('says so, rather than guessing, when no live price has shown the broker\'s clock', async () => {
    const b = await run([], { FAKE_MT5_SHUT: '1', FAKE_MT5_AHEAD: '5000' }), f = feedOf(mt5, { key: b.key, port: String(b.port) }, real); await f.start(); await expect(f.history('EURUSD.a', '1h', Math.floor(now()) + 60, 3)).rejects.toThrow(/clock is not known/); f.stop();
  }, 30000);
});

describe('every ready-made file', () => {
  it('follows the rules, says it is unproven, and shows up in Settings', async () => {
    for (const b of [capital, ig, mt5] as BrokerFile[]) { expect(brokerFaults(b, b.id)).toEqual([]); expect(reaches(fs.readFileSync(`brokers/${b.id}.ts`, 'utf8'))).toEqual([]); expect(b.about).toMatch(/Not yet proven on a real account/); }
    const l = await brokerList(); expect(l.map((x) => x.id)).toEqual(expect.arrayContaining(['bitstamp', 'capital', 'ig', 'mt5'])); expect(l.find((x) => x.id === 'ig')!.orders).toBe(false); expect(l.every((x) => !x.fault)).toBe(true);
  });
});
