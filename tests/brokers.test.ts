// Drop-in broker connections and the broker check, run against a made-up broker. No network and no real account.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.MYCHARTS_DATA = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'mycharts-brokers-')); });
import fs from 'node:fs';
import path from 'node:path';
import example from '../brokers/mybroker.example';
import bitstamp from '../brokers/bitstamp';
import { BrokerFeed, brokerAllows, brokerFaults, type BrokerFetch, type BrokerFile } from '../server/feed/broker';
import { checkBroker, checkOrders } from '../server/brokercheck';
import { brokerList, findBrokers, ownFeed, reaches, readBroker, saveBrokerKeys } from '../server/brokers';
import { DATA } from '../server/store';

const KEY = 'secret-word-9'; const STEP: Record<string, number> = { M1: 60, M5: 300, M15: 900, H1: 3600, H4: 14400, D1: 86400, W1: 604800 };
const at = (t: number) => 1.1 + 0.02 * Math.sin(t / 50000) + 0.003 * Math.sin(t / 1700), r5 = (v: number) => Math.round(v * 1e5) / 1e5;
interface Twist { demo?: boolean; endTimes?: boolean; future?: boolean; noStop?: boolean; dropTarget?: boolean; wontClose?: boolean; swapped?: boolean; reply?: (m: string, p: string) => { status: number; body: unknown } | undefined }
/** A pretend broker that behaves like the example file expects, with ways to misbehave. */
function pretend(x: Twist = {}) {
  const calls: string[] = [], heads: Record<string, string>[] = []; let seq = 100, token = 't1'; const pos: any[] = [], ord: any[] = [];
  const candle = (s: number, step: number) => { const p = []; for (let t = s; t <= s + step - 60; t += Math.max(60, step / 60 >= 240 ? 900 : 60)) p.push(r5(at(t))); return { o: p[0], h: Math.max(...p), l: Math.min(...p), c: p[p.length - 1], v: 5 }; };
  const f: BrokerFetch = async (url, init) => {
    const u = new URL(url), p = u.pathname, m = init.method, b = init.body ? JSON.parse(init.body) : {}; calls.push(`${m} ${p}`); heads.push(init.headers);
    const say = (body: unknown, status = 200) => ({ status, ok: status < 300, text: async () => JSON.stringify(body) }), odd = x.reply?.(m, p); if (odd) return say(odd.body, odd.status);
    if (p === '/v1/session') return b.key === KEY ? say({ token }) : say({ message: `bad key ${b.key}` }, 401);
    if (init.headers.Authorization !== `Bearer ${token}`) return say({}, 401);
    if (p === '/v1/markets') return say([{ market: 'EURUSD', name: 'Euro', decimals: 5, base: 'EUR', currency: 'USD', minSize: 1000, maxSize: 1e6, sizeStep: 1000 }, { market: 'AUDUSD', name: 'Aussie', decimals: 5, base: 'AUD', currency: 'USD', minSize: 1000, maxSize: 1e6, sizeStep: 1000 }]);
    if (p.startsWith('/v1/candles/')) { const step = STEP[u.searchParams.get('size')!], to = Math.min(x.future ? Infinity : +u.searchParams.get('before')!, Date.now() / 1000 + 1), out = [], anchor = step === 604800 ? 4 * 86400 : 0; for (let t = Math.floor((to - 1 - anchor) / step) * step + anchor; out.length < +u.searchParams.get('limit')!; t -= step) out.unshift({ start: new Date((t + (x.endTimes ? step - 0 : 0)) * 1000).toISOString(), ...candle(t, step) }); return say(x.endTimes ? out.slice(0, -1) : out); }
    if (p === '/v1/prices') { const q = r5(at(Math.floor(Date.now() / 60000) * 60)); return say(u.searchParams.get('markets')!.split(',').map((s) => ({ market: s, bid: x.swapped ? q + 0.001 : q, ask: r5(q + 0.0001), status: 'OPEN' }))); }
    const id = p.split('/').pop(), of = p.includes('/orders') ? ord : pos;
    if (m === 'GET') return say(p.endsWith('/positions') ? pos : p.endsWith('/orders') ? ord : { type: x.demo === false ? 'LIVE' : 'DEMO', balance: 5000, currency: 'AUD', profit: 0 });
    if (m === 'POST') { of.push({ id: ++seq, market: b.market, direction: b.direction, size: b.size, level: b.level ?? r5(at(Date.now() / 1000)), stop: x.noStop ? null : b.stop, limit: b.limit, tag: b.tag, type: b.type, created: new Date().toISOString() }); return say({ id: seq, status: 'OK' }); }
    const i = of.findIndex((t) => String(t.id) === id); if (m === 'PUT') { of[i].stop = b.stop; of[i].limit = x.dropTarget ? null : b.limit; } else if (!x.wontClose) of.splice(i, 1); return say({ status: 'OK' });
  };
  return { f, calls, heads, pos, ord, newToken: () => { token = 't2'; } };
}
const feedOf = (f: BrokerFetch, o: { b?: Partial<BrokerFile>; keys?: Record<string, string>; proven?: boolean } = {}) => { const mine = new Set<string>(); return new BrokerFeed({ id: 'mybroker', name: 'My Broker', load: async () => ({ ...example, speed: { candles: 1000, other: 1000 }, ...o.b }) as BrokerFile, keys: () => o.keys || { apiKey: KEY, account: 'A1', type: 'Demo' }, proven: () => !!o.proven, mine, fetch: f }); };
const plan = { type: 'limit', symbol: 'EURUSD', side: 'buy', volume: 1000, entry: 1, stopLoss: 0.9, takeProfit: 1.2 } as never;
const tries = (x: Twist, b?: Partial<BrokerFile>) => { const s = pretend(x); return { s, o: { fetch: s.f, make: (_: string, f: BrokerFetch) => feedOf(f, { b }), patience: 6000, settle: 1500, tradingOn: () => true, passed: () => undefined } }; };
const line = (c: { items: { id: string; state: string }[] }, id: string) => c.items.find((i) => i.id === id)?.state;

describe('the one gate every request goes through', () => {
  it('lets through only what is on the list, and orders only when they are unlocked', () => {
    expect(brokerAllows(example, 'GET', '/v1/candles/EURUSD', false)).toBe(true); expect(brokerAllows(example, 'GET', '/v1/candles/EURUSD/more', false)).toBe(false); expect(brokerAllows(example, 'GET', '/v1/candles/../accounts', false)).toBe(false);
    expect(brokerAllows(example, 'POST', '/v1/accounts/A1/orders', false)).toBe(false); expect(brokerAllows(example, 'POST', '/v1/accounts/A1/orders', true)).toBe(true); expect(brokerAllows(example, 'POST', '/v1/withdrawals', true)).toBe(false);
  });
  it('never moves money, even when a file lists it', () => {
    const b = { ...example, orders: [...example.orders, 'POST /v1/withdrawals'] } as BrokerFile; expect(brokerAllows(b, 'POST', '/v1/withdrawals', true)).toBe(false); expect(brokerFaults(b, 'mybroker').join()).toMatch(/moving money/);
  });
  it('says what is wrong with a file', () => {
    expect(brokerFaults(example, 'mybroker')).toEqual([]); expect(brokerFaults(bitstamp, 'bitstamp')).toEqual([]); expect(brokerFaults(undefined, 'x').length).toBe(1);
    expect(brokerFaults({ ...example, reads: [...example.reads, 'POST /v1/orders'] } as BrokerFile, 'mybroker').join()).toMatch(/belongs under "orders"/); expect(brokerFaults({ ...example, close: undefined } as BrokerFile, 'mybroker').join()).toMatch(/needs all of/);
    expect(brokerFaults({ ...example, sockets: ['ws://prices.example.com'] } as BrokerFile, 'mybroker').join()).toMatch(/wss/);
  });
  it('refuses files that go around it', () => {
    for (const s of ["import fs from 'node:fs';", "const a = await import('x')", "fetch('https://x')", 'new WebSocket("x")', 'process.env.HOME', "require('fs')", 'globalThis.fetch', "export { a } from './b'"]) expect(reaches(s).length, s).toBeGreaterThan(0);
    for (const f of ['bitstamp.ts', 'mybroker.example.ts']) expect(reaches(fs.readFileSync(path.join('brokers', f), 'utf8'))).toEqual([]);
  });
});

describe.concurrent('a broker made from one file', () => {
  it('connects, builds the timeframes the broker does not have, and turns prices into moving candles', async () => {
    const s = pretend(), f = feedOf(s.f), bars: any[] = []; f.on('bar', (_s, tf, b) => bars.push([tf, b])); await f.start(); expect(f.status().state).toBe('live'); expect(f.viewOnly).toBe(true);
    const now = Math.floor(Date.now() / 1000), h2 = await f.history('EURUSD', '2h', now, 10), h1 = await f.history('EURUSD', '1h', now, 40); expect(h2.length).toBe(10);
    for (const c of h2.slice(0, -1)) { const l = h1.filter((x) => x.time >= c.time && x.time < c.time + 7200); expect(l.length).toBe(2); expect(c.high).toBe(Math.max(...l.map((x) => x.high))); expect(c.open).toBe(l[0].open); expect(c.close).toBe(l[1].close); }
    expect((await f.history('EURUSD', 'M', now, 6)).length).toBe(6); expect((await f.history('EURUSD', '15m', now, 1200)).length).toBe(1200); // more than one answer holds
    f.subscribe('EURUSD', '1m'); await new Promise((r) => setTimeout(r, 2500)); expect(bars.length).toBeGreaterThan(0); expect(bars[0][0]).toBe('1m'); f.stop(); expect(f.status().state).toBe('stopped');
  });
  it('signs in again once when the session ends, and says LOGIN EXPIRED without showing the key when it cannot', async () => {
    const s = pretend(), f = feedOf(s.f); await f.start(); s.newToken(); expect((await f.quote('AUDUSD')).bid).toBeGreaterThan(1); f.stop();
    const g = feedOf(pretend().f, { keys: { apiKey: 'wrong-word-7', account: 'A1' } }); await g.start(); expect(g.status().state).toBe('login-expired'); expect(JSON.stringify(g.status())).not.toContain('wrong-word-7'); g.stop();
    const h = feedOf(pretend().f, { keys: { account: 'A1' } }); await h.start(); expect(h.status().detail).toMatch(/API key/); h.stop();
  });
  it('says in plain words when the broker cannot be reached', async () => { const f = feedOf(async () => { throw new TypeError('fetch failed'); }); await f.start(); expect(f.status()).toMatchObject({ state: 'reconnecting', detail: 'Could not reach My Broker at demo-api.example.com' }); f.stop(); });
  it('only talks to https addresses', async () => { const s = pretend(), f = feedOf(s.f, { b: { base: 'http://api.example.com' } }); await f.start(); expect(f.status().state).toBe('down'); expect(s.calls).toEqual([]); f.stop(); });
  it('keeps every order locked until Trading is on and the file has passed its order test', async () => {
    const s = pretend(), sent = () => s.calls.filter((c) => /^(PUT|DELETE)|POST .*(orders|positions)/.test(c)).length;
    const off = feedOf(s.f, { proven: true }); await off.start(); await expect(off.placeOrder(plan)).rejects.toThrow(/switched off/); await expect(off.closeOwn('p1')).rejects.toThrow(/switched off/); off.stop();
    const un = feedOf(s.f); await un.start(); un.trading = true; await expect(un.placeOrder(plan)).rejects.toThrow(/view-only/); un.stop(); expect(sent()).toBe(0);
    const f = feedOf(s.f, { proven: true }); await f.start(); f.trading = true; const r = await f.placeOrder(plan); expect(r.orderId).toBe('o101'); expect((await f.trades()).positions[0]).toMatchObject({ label: 'Boobook', stopLoss: 0.9 }); f.stop();
  });
  it('leaves your other trades alone, and never sends an order twice when the answer is lost', async () => {
    const s = pretend(); s.pos.push({ id: 7, market: 'EURUSD', direction: 'BUY', size: 1000, level: 1.1, stop: 1, limit: 1.2, tag: 'mine', created: new Date().toISOString() });
    const f = feedOf(s.f, { proven: true }); await f.start(); f.trading = true; await expect(f.closeOwn('p7')).rejects.toThrow(); expect(s.pos.length).toBe(1); f.manageOthers = true; await f.closeOwn('p7'); expect(s.pos.length).toBe(0); f.stop();
    const l = pretend({ reply: (m, p) => (m === 'POST' && p.endsWith('/orders') ? { status: 502, body: {} } : undefined) }), g = feedOf(l.f, { proven: true }); await g.start(); g.trading = true; const e = await g.placeOrder(plan).catch((x) => x); expect(e.name + e.message).toMatch(/may or may not/); expect(l.calls.filter((c) => c.endsWith('/orders') && c.startsWith('POST')).length).toBe(1); g.stop();
    const n = pretend({ reply: (m, p) => (m === 'POST' && p.endsWith('/orders') ? { status: 200, body: { status: 'REJECTED', reason: 'too small' } } : undefined) }), k = feedOf(n.f, { proven: true }); await k.start(); k.trading = true; await expect(k.placeOrder(plan)).rejects.toThrow(/refused the order: too small/); k.stop();
  });
});

describe.concurrent('the broker check', () => {
  it('passes a good connection without sending a single order', async () => {
    const { s, o } = tries({}), c = await checkBroker('mybroker', o); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass'); expect(line(c, 'locked')).toBe('ok'); expect(s.calls.filter((x) => /^(PUT|DELETE)|POST .*(orders|positions)/.test(x))).toEqual([]);
  });
  it('catches candles stamped with their end, prices the wrong way round, and answers that show the future', async () => {
    const a = await checkBroker('mybroker', tries({ endTimes: true }).o); expect(a.verdict).toBe('fail'); expect([line(a, 'candles'), line(a, 'times')]).toContain('bad');
    const b = await checkBroker('mybroker', tries({ swapped: true }).o); expect(line(b, 'price')).toBe('bad');
    const c = await checkBroker('mybroker', tries({ future: true }, { candles: async (kit, q) => (await example.candles(kit as never, { ...q, to: Math.floor(Date.now() / 1000) + 60 })) }).o); expect(c.verdict).toBe('fail');
  });
  it('unlocks orders only after a full demo run that leaves nothing behind', async () => {
    let unlocked = 0; const { s, o } = tries({}), c = await checkOrders('mybroker', { ...o, passed: () => { unlocked++; } }); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass'); expect(unlocked).toBe(1); expect([s.pos.length, s.ord.length]).toEqual([0, 0]);
  });
  it('sends nothing on a live account or with Trading off', async () => {
    for (const x of [{ demo: false, on: true }, { demo: true, on: false }]) { const { s, o } = tries({ demo: x.demo }), c = await checkOrders('mybroker', { ...o, tradingOn: () => x.on, passed: () => { throw new Error('must not pass'); } }); expect(c.verdict).toBe('fail'); expect(s.calls.filter((k) => /^(PUT|DELETE)|POST .*(orders|positions)/.test(k))).toEqual([]); }
  });
  it('fails a broker that loses the stop or the target, or will not close', async () => {
    const no = { passed: () => { throw new Error('must not pass'); } }; const [a, b, c] = await Promise.all([{ noStop: true }, { dropTarget: true }, { wontClose: true }].map((x) => { const t = tries(x); return checkOrders('mybroker', { ...t.o, ...no }).then((r) => ({ r, s: t.s })); }));
    expect(line(a.r, 'place')).toBe('bad'); expect(a.s.ord.length).toBe(0); expect(line(b.r, 'change')).toBe('bad'); expect(line(c.r, 'cancel')).toBe('bad'); expect(line(c.r, 'left')).toBe('bad'); for (const x of [a, b, c]) expect(x.r.verdict).toBe('fail');
  });
});

describe('finding files and keeping keys', () => {
  const dir = path.join(DATA, 'brokers'), mine = path.join(dir, 'testbroker.ts'), src = fs.readFileSync('brokers/mybroker.example.ts', 'utf8').replace("id: 'mybroker'", "id: 'testbroker'").replace("'../server/feed/broker'", "'../../server/feed/broker'");
  beforeEach(() => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(mine, src); }); afterAll(() => { fs.rmSync(mine, { force: true }); fs.rmSync(path.join(dir, 'broken.ts'), { force: true }); });
  it('finds a file dropped into your own folder, says when one is broken, and never shows a key', async () => {
    fs.writeFileSync(path.join(dir, 'broken.ts'), 'export default { id: '); expect(findBrokers().map((b) => b.id)).toEqual(expect.arrayContaining(['testbroker', 'broken', 'bitstamp'])); expect(findBrokers().some((b) => b.id.startsWith('mybroker'))).toBe(false);
    expect(await saveBrokerKeys('testbroker', { apiKey: KEY, account: 'A1', nonsense: 'x' })).toBeNull(); const l = await brokerList(), t = l.find((b) => b.id === 'testbroker')!; expect(t).toMatchObject({ mine: true, ready: true, orders: true, passed: undefined }); expect(l.find((b) => b.id === 'broken')!.fault).toBeTruthy(); expect(JSON.stringify(l)).not.toContain(KEY);
    expect(await saveBrokerKeys('testbroker', { type: 'Whatever' })).toMatch(/not one of the choices/); const f = ownFeed('testbroker', pretend().f); await f.start(); expect(f.status().state).toBe('live'); expect(f.viewOnly).toBe(true); f.stop();
  });
  it('sees a changed file as a different one, so it has to pass again', async () => { const a = (await readBroker('testbroker')).hash; fs.writeFileSync(mine, src + '\n// changed'); expect((await readBroker('testbroker')).hash).not.toBe(a); });
});
