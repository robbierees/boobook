// The Interactive Brokers connection, against a pretend gateway that answers the way their own public pages show. No network, no account.
// A pass here means "matches the documents", never "proven on a real account". Every price is made up.
import { afterAll, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.MYCHARTS_DATA = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'mycharts-ibkr-')); });
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import https from 'node:https';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import ibkr from '../brokers/ibkr';
import { BrokerFeed, brokerFaults, type BrokerFetch } from '../server/feed/broker';
import { hereFetch, ownProgram } from '../server/feed/herefetch';
import { checkBroker } from '../server/brokercheck';
import { brokerList, reaches } from '../server/brokers';
import { DATA } from '../server/store';

afterAll(() => { fs.rmSync(DATA, { recursive: true, force: true }); });
const r3 = (v: number) => Math.round(v * 1000) / 1000, at = (t: number) => r3(40 + 2 * Math.sin(t / 90000) + 0.3 * Math.sin(t / 2100)), now = () => Date.now() / 1000;
const say = (body: unknown, status = 200) => ({ status, ok: status < 300, text: async () => JSON.stringify(body), headers: { get: () => null } });
const LEN: Record<string, number> = { '1min': 60, '5min': 300, '15min': 900, '30min': 1800, '1d': 86400, '1w': 604800, '1m': 2592000 };
function gateway(o: { signedIn?: boolean; competing?: boolean; kind?: string; longest?: number } = {}) {
  const s = { signedIn: o.signedIn ?? true, competing: !!o.competing, kind: o.kind ?? 'R', dead: false }, calls: string[] = [], asked = new Map<string, number>(), periods: string[] = []; let accounts = 0, portfolio = 0;
  const f: BrokerFetch = async (url, init) => {
    const u = new URL(url), p = u.pathname.replace('/v1/api', ''), q = u.searchParams; calls.push(`${init.method} ${u.host}${p}`); expect(u.pathname.startsWith('/v1/api/')).toBe(true); if (s.dead) throw new Error('refused');
    if (p === '/iserver/auth/status') return say({ authenticated: s.signedIn, connected: s.signedIn, competing: s.competing, message: '' }); if (!s.signedIn) return say({ error: 'not authenticated' }, 401);
    if (p === '/tickle') return say({}); if (p === '/iserver/accounts') { accounts++; return say({ accounts: ['DU1234567'], aliases: {}, selectedAccount: 'DU1234567' }); }
    if (p === '/portfolio/accounts') { portfolio++; return say([{ id: 'DU1234567', accountId: 'DU1234567', currency: 'AUD', type: 'INDIVIDUAL' }]); } if (p.startsWith('/portfolio/') && !portfolio) return say({ error: 'call accounts first' }, 400);
    if (p === '/trsrv/stocks') { const all: Record<string, unknown> = { BHP: [{ name: 'BHP GROUP LTD', assetClass: 'STK', contracts: [{ conid: 9, exchange: 'NYSE' }, { conid: 1, exchange: 'ASX' }] }], CBA: [{ name: 'COMMONWEALTH BANK', assetClass: 'STK', contracts: [{ conid: 2, exchange: 'ASX' }] }], AAPL: [{ name: 'APPLE INC', assetClass: 'STK', contracts: [{ conid: 3, exchange: 'NASDAQ' }] }] }; return say(Object.fromEntries(q.get('symbols')!.split(',').map((x) => [x, all[x] || []]))); }
    const info = p.match(/^\/iserver\/contract\/(\d+)\/info$/); if (info) return say({ con_id: info[1], company_name: 'X', currency: info[1] === '3' || info[1] === '9' ? 'USD' : 'AUD', rules: { increment: '0.01' } });
    if (p === '/iserver/marketdata/snapshot') { if (!accounts) return say({ error: 'call accounts first' }, 400); return say(q.get('conids')!.split(',').map((id) => { const n = (asked.get(id) || 0) + 1; asked.set(id, n); const v = r3(at(Math.floor(now() / 2) * 2) + (n % 2) * 0.002); /* the made-up price is flat at some times of day, so nudge it: this must never depend on when it is run */ return n === 1 ? { conid: +id, _updated: 1 } : { conid: +id, '31': s.kind === 'C' ? `C${v}` : String(v), '84': String(r3(v - 0.01)), '86': String(r3(v + 0.01)), '6509': s.kind === 'C' ? 'RpB' : `${s.kind}pB` }; })); }
    if (p === '/iserver/marketdata/history') {
      const span = q.get('period')!.match(/^(\d+)([dwm])$/)!, long = +span[1], step = LEN[q.get('bar')!]; periods.push(`${q.get('bar')} ${q.get('period')}`); if (o.longest && span[2] === 'd' && long > o.longest) return say({ error: 'period too long' }, 500);
      const from = now() - long * (span[2] === 'd' ? 86400 : span[2] === 'w' ? 604800 : 2592000), out = [], off = step === 604800 ? 345600 : 0;
      for (let t = Math.ceil((from - off) / step) * step + off; t <= now(); t += step) { const pts = []; for (let x = t; x <= Math.min(t + step - 60, now()); x += step > 14400 ? 900 : 60) pts.push(at(x)); out.push({ o: pts[0], c: pts[pts.length - 1], h: Math.max(...pts), l: Math.min(...pts), v: 5, t: t * 1000 }); }
      return say({ symbol: 'BHP', data: out.slice(-1000), points: out.length });
    }
    if (p === '/portfolio/DU1234567/ledger') return say({ BASE: { netliquidationvalue: 10500, unrealizedpnl: 500, currency: 'BASE' }, AUD: {} });
    if (p === '/portfolio/DU1234567/positions/0') return say([{ conid: 1, assetClass: 'STK', position: 100, avgPrice: 38.5, currency: 'AUD', ticker: 'BHP' }, { conid: 77, assetClass: 'OPT', position: 1, avgPrice: 2, currency: 'USD' }]);
    return say({ error: `nothing at ${p}` }, 404);
  };
  return { f, s, calls, periods };
}
const feedOf = (f: BrokerFetch, keys: Record<string, string> = {}, clock?: () => number) => new BrokerFeed({ id: 'ibkr', name: ibkr.name, load: async () => ({ ...ibkr, every: 1, speed: { candles: 500, other: 500 } }), keys: () => keys, proven: () => false, mine: new Set<string>(), fetch: f, now: clock });
const WANT = { want: 'BHP, CBA.AX, AAPL.US' };

describe('Interactive Brokers', () => {
  it('is a proper view-only broker file, and is listed', () => { expect(brokerFaults(ibkr, 'ibkr')).toEqual([]); expect(reaches(fs.readFileSync('brokers/ibkr.ts', 'utf8'))).toEqual([]); expect('orders' in ibkr).toBe(false); expect(ibkr.reads.some((r) => /orders|\/reply|whatif|DELETE|PUT/.test(r))).toBe(false); });
  it('shows up in Connections', async () => { expect((await brokerList()).some((b) => b.id === 'ibkr' && !b.fault)).toBe(true); });
  it('passes the whole connection check and only ever talks to this computer', async () => {
    const g = gateway(), c = await checkBroker('ibkr', { fetch: g.f, make: (_, f) => feedOf(f, WANT), patience: 9000 }); expect(c.items.filter((i) => i.state !== 'ok')).toEqual([]); expect(c.verdict).toBe('pass'); expect(g.calls.every((x) => x.split(' ')[1].startsWith('localhost:5000/'))).toBe(true);
  }, 40000);
  it('picks the ASX listing for a plain code and the US one for .US, never the wrong one', async () => {
    const g = gateway(), f = feedOf(g.f, WANT); await f.start(); expect((await f.symbols()).map((s) => s.name)).toEqual(['AAPL.US', 'BHP.AX', 'CBA.AX']);
    const t = await f.trades(); expect(t).toMatchObject({ accountKind: 'demo', currency: 'AUD', balance: 10000, openProfit: 500, netting: true }); expect(t.positions).toMatchObject([{ symbol: 'BHP.AX', side: 'buy', volume: 100, price: 38.5 }]); expect(f.viewOnly).toBe(true); f.stop();
  });
  it('asks for a shorter stretch when the gateway says a period is too long', async () => { const g = gateway({ longest: 40 }), f = feedOf(g.f, WANT); await f.start(); const l = await f.history('BHP.AX', '30m', Math.floor(now()) + 60, 300, true); expect(l.length).toBe(300); expect(g.periods).toEqual(['30min 76d', '30min 38d']); f.stop(); });
  it('waits for the sign-in instead of giving up, says what to do, and connects by itself after', async () => {
    let t = Date.now(); const g = gateway({ signedIn: false }), f = feedOf(g.f, { port: '5055' }, () => t); await f.start(); expect(f.status()).toMatchObject({ state: 'reconnecting' }); expect(f.status().detail).toMatch(/https:\/\/localhost:5055.*sign in/);
    g.s.signedIn = true; t += 3000; await vi.waitFor(() => expect(f.status().state).toBe('live'), { timeout: 6000 });
    g.s.signedIn = false; t += 61000; await vi.waitFor(() => expect(f.status().state).toBe('reconnecting'), { timeout: 6000 }); expect(f.status().detail).toMatch(/sign in/); g.s.signedIn = true; t += 61000; await vi.waitFor(() => expect(f.status().state).toBe('live'), { timeout: 6000 }); f.stop();
  }, 20000);
  it('says plainly when the gateway is not running, or the person is signed in elsewhere', async () => {
    const a = gateway(); a.s.dead = true; const f = feedOf(a.f); await f.start(); expect(f.status().detail).toMatch(/gateway is not running on this computer/); f.stop();
    const b = gateway({ signedIn: false, competing: true }), h = feedOf(b.f); await h.start(); expect(h.status().detail).toMatch(/signed in to Interactive Brokers somewhere else/); expect(b.calls.some((c) => /reauthenticate/.test(c))).toBe(false); h.stop();
  });
  it('the connection check says so straight away when the gateway is not there', async () => {
    const g = gateway(); g.s.dead = true; const t = Date.now(), c = await checkBroker('ibkr', { fetch: g.f, make: (_, f) => feedOf(f) }); expect(c.verdict).not.toBe('pass'); expect(JSON.stringify(c.items)).toMatch(/gateway is not running on this computer/); expect(JSON.stringify(c.items)).toMatch(/then press Check again/); expect(Date.now() - t).toBeLessThan(4000);
  });
  it('marks late prices as late and never draws one into a live candle', async () => {
    const g = gateway({ kind: 'D' }), f = feedOf(g.f, WANT), bars: number[] = []; let ticks = 0; await f.start(); f.on('tick', () => { ticks++; }); f.on('bar', () => bars.push(Date.now())); f.subscribe('BHP.AX', '1m'); await vi.waitFor(() => expect(ticks).toBeGreaterThan(1), { timeout: 9000 }); expect(f.status().late).toBe(true); expect(bars.length).toBeLessThan(3); f.stop();
  }, 15000);
  it('knows a closed market and a missing price subscription', async () => {
    const g = gateway({ kind: 'C' }), f = feedOf(g.f, WANT); await f.start(); f.subscribe('BHP.AX', 'D'); await vi.waitFor(() => expect(f.status().marketOpen).toBe(false), { timeout: 6000 }); expect(f.status().late).toBeUndefined(); f.stop();
    const h = feedOf(gateway({ kind: 'N' }).f, WANT); await h.start(); await expect(h.quote('BHP.AX')).rejects.toThrow(); h.stop();
  }, 15000);
});

const key = path.join(DATA, 'k.pem'), cert = path.join(DATA, 'c.pem'); fs.mkdirSync(DATA, { recursive: true });
const made = spawnSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-keyout', key, '-out', cert, '-days', '1', '-subj', '/CN=test'], { timeout: 20000, env: { ...process.env, MSYS_NO_PATHCONV: '1' } }).status === 0;
describe('a program on this computer with its own certificate', () => {
  it('is the only thing allowed past the certificate check', async () => {
    expect(['https://localhost:5000/a', 'https://127.0.0.1/a', 'https://localhost.evil.com/a', 'https://example.com/a', 'http://localhost/a'].map(ownProgram)).toEqual([true, true, false, false, false]); await expect(hereFetch('https://example.com/', { method: 'GET', headers: {}, signal: AbortSignal.timeout(1000), redirect: 'error' })).rejects.toThrow(/only for a program on this computer/);
  });
  it.skipIf(!made)('is really reached over https, and a redirect elsewhere is refused', async () => {
    const srv = https.createServer({ key: fs.readFileSync(key), cert: fs.readFileSync(cert) }, (q, s) => { if (q.url === '/go') { s.writeHead(302, { location: 'https://example.com' }); s.end(); return; } let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { s.writeHead(200, { 'x-a': 'b' }); s.end(JSON.stringify({ got: b, method: q.method })); }); }); await new Promise<void>((r) => srv.listen(0, '127.0.0.1', r)); const base = `https://127.0.0.1:${(srv.address() as AddressInfo).port}`, go = (p: string) => hereFetch(base + p, { method: 'POST', headers: {}, body: '{"é":1}', signal: AbortSignal.timeout(5000), redirect: 'error' });
    const r = await go('/x'); expect(r.status).toBe(200); expect(JSON.parse(await r.text())).toEqual({ got: '{"é":1}', method: 'POST' }); expect(r.headers?.get('X-A')).toBe('b'); await expect(go('/go')).rejects.toThrow(/another address/); srv.close();
  });
});
