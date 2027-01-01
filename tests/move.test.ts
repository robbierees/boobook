// Moving Boobook from a PC to a rented server: two real copies are started, one the way a PC runs it and one the way the server installer
// sets it up (behind the private sign-in link). One backup file is carried across. Everything in it is made up. Fake prices, no network.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { BACKUP_PARTS } from '../shared/backup';
import { SCREEN_RULES } from '../shared/screener';
import { DEFAULT_PLAN } from '../shared/plan';

const HOST = '203-0-113-25.sslip.io', KEY = crypto.randomBytes(32).toString('hex'), home = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-move-')), kids: ChildProcess[] = [], T = 1750000000;
interface Copy { port: number; dir: string; host: string; origin: string; cookie?: string }
const freePort = () => new Promise<number>((ok) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = (s.address() as net.AddressInfo).port; s.close(() => ok(p)); }); });
const ask = (c: Copy, method: string, url: string, body?: unknown) => new Promise<{ status: number; json: any; cookie?: string }>((ok, no) => {
  const text = body === undefined ? undefined : JSON.stringify(body), r = http.request({ host: '127.0.0.1', port: c.port, method, path: url, headers: { host: c.host, origin: c.origin, 'x-my-charts': '1', ...(c.cookie ? { cookie: c.cookie } : {}), ...(text ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } : {}) } }, (s) => { let t = ''; s.on('data', (d) => { t += d; }); s.on('end', () => { let json: any = null; try { json = JSON.parse(t); } catch { /* a page */ } ok({ status: s.statusCode || 0, json, cookie: s.headers['set-cookie']?.[0]?.split(';')[0] }); }); });
  r.on('error', no); r.end(text);
});
async function start(name: string, env: Record<string, string>, files: Record<string, unknown> = {}): Promise<Copy> {
  const dir = path.join(home, name), port = await freePort(), web = env.MYCHARTS_PUBLIC_HOST; fs.mkdirSync(dir, { recursive: true }); for (const [f, v] of Object.entries(files)) fs.writeFileSync(path.join(dir, f), typeof v === 'string' ? v : JSON.stringify(v));
  const clean = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(MYCHARTS_|VITEST|NODE_ENV)/.test(k))), kid = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'server/index.ts'], { env: { ...clean, ...env, MYCHARTS_DATA: dir, MYCHARTS_PORT: String(port) }, stdio: 'ignore' }); kids.push(kid);
  const c: Copy = { port, dir, host: web || `127.0.0.1:${port}`, origin: web ? `https://${web}` : `http://127.0.0.1:${port}` };
  for (let i = 0; i < 150; i++) { try { await ask(c, 'GET', '/login'); return c; } catch { await new Promise((r) => setTimeout(r, 200)); } } throw new Error(`${name} did not start`);
}

const candle = (time: number) => ({ time, price: 50 });
const PAPER = { id: 'p1', symbol: 'AUS200', section: 'Indices', direction: 'long', grade: 'B', met: 5, of: 8, missing: ['value'], at: T, from: T, entry: 100, stop: 90, target: 120, risk: 10, status: 'win', checkedAt: T, r: 2, closedAt: T + 900 };
const JOURNAL = [{ id: 'j-own-1', time: T + 120, symbol: 'AUS200', tf: '15m', side: 'long', result: 'win', r: 2, setup: 'retest', note: 'Waited for the close', shot: false }, { id: 't-acc-9', time: T + 60, symbol: 'AUS200', tf: '', side: 'long', result: 'win', r: 1.5, setup: '', note: '', shot: false, auto: { account: 'acc', pos: '9', entry: 100, size: 1, exits: { c1: { size: 1, price: 115, time: T + 3600 } }, stop: 90, exit: 115, done: true } }];
const TRACK = [{ id: 't-1', code: 'ABC', time: T, headline: 'Drilling results', project: 'North', intercepts: '10 m at 2 g/t', note: '', rating: 3 }], AI = { id: 'c1', runId: 'r1', at: T, symbol: 'AUS200', direction: 'long', picked: true, note: 'clean retest', same: PAPER };
let pc: Copy, server: Copy, before: any, after: any, reply: any;
beforeAll(async () => {
  [pc, server] = await Promise.all([
    start('pc', {}, { 'myjournal.json': JOURNAL, 'paper.json': [PAPER], 'drilltrack.json': TRACK, 'aijournal.json': [AI], 'keys.env': 'SOME_SECRET=do-not-carry\n' }),
    start('server', { MYCHARTS_PUBLIC_HOST: HOST, MYCHARTS_ACCESS_KEY_HASH: crypto.createHash('sha256').update(KEY).digest('hex'), MYCHARTS_REMEMBER_FEED: '1' }),
  ]);
  const boot = (await ask(pc, 'GET', '/api/boot')).json, put = async (k: string, value: unknown) => { const r = await ask(pc, 'PUT', `/api/state/${k}`, { value }); expect([k, r.status, r.json?.error]).toEqual([k, 200, undefined]); };
  await put('settings', { ...boot.settings, watchlist: ['AUS200', 'XAUUSD'], listName: 'My list', push: { ...boot.settings.push, topic: 'my-private-channel' }, trading: { ...boot.settings.trading, enabled: true } });
  await put('workspace', { ...boot.workspace, learnt: ['first-lesson'] });
  await put('drawings', [{ id: 'd1', owner: 'user', symbol: 'AUS200', type: 'trend', points: [candle(T), candle(T + 900)], text: 'mine' }]);
  await put('alerts', [{ id: 'a1', symbol: 'AUS200', kind: 'price', price: 1, active: true }]);
  await put('templates', { Clean: { indicators: [] } }); await put('plan', { ...DEFAULT_PLAN, rules: 'Only after the open' }); await put('playbook', [{ id: 'b1', title: 'Retest', body: 'Wait for it', updatedAt: T }]); await put('aiNotes', ['Trades the open']);
  await ask(pc, 'POST', '/api/notes', { symbol: 'AUS200', text: 'Gaps on Mondays' }); await ask(pc, 'POST', '/api/holdings/import', { holdings: [{ ticker: 'BHP.AX', qty: 100, cost: 40, bought: '2025-03-10' }] });
  const scan = await ask(pc, 'POST', '/api/scans', { scan: { name: 'Evening', universe: 'favourites', tf: 'D', rules: [SCREEN_RULES[0].id], time: '17:30' } }); expect([scan.status, scan.json?.error]).toEqual([200, undefined]);
  before = (await ask(pc, 'GET', '/api/backup')).json;
  const opened = await ask(server, 'GET', `/k/${KEY}`); server.cookie = opened.cookie;
  reply = (await ask(server, 'POST', '/api/backup/restore', { backup: JSON.parse(JSON.stringify(before)), parts: BACKUP_PARTS.map(([k]) => k) })).json;
  after = (await ask(server, 'GET', '/api/backup')).json;
}, 60000);
afterAll(async () => { await Promise.all(kids.map((k) => new Promise<void>((ok) => { k.once('exit', () => ok()); k.kill(); setTimeout(ok, 3000); }))); try { fs.rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* Windows may still hold a file */ } });

describe('moving from a PC to a rented server with the backup file', () => {
  it('needs the private link first', async () => { expect(server.cookie).toBeTruthy(); expect((await ask({ ...server, cookie: undefined }, 'GET', '/api/backup')).status).toBe(401); });
  it('brings in every part and skips nothing', () => { expect(reply.error).toBeUndefined(); expect(reply.skipped).toEqual([]); expect(reply.done.length).toBe(BACKUP_PARTS.length); });
  it('everything reads the same on the server as it did on the PC', () => {
    const same = (k: string) => expect([k, after.parts[k]]).toEqual([k, before.parts[k]]);
    for (const k of ['workspace', 'drawings', 'alerts', 'templates', 'plan', 'playbook', 'aiNotes', 'myjournal', 'paper', 'marketNotes', 'drilltrack', 'aijournal']) same(k);
    for (const k of ['drilltrack', 'aijournal', 'scans', 'holdings']) expect([k, before.parts[k].length, after.parts[k].length]).toEqual([k, 1, 1]); expect(after.parts.scans[0]).toMatchObject({ name: 'Evening', time: '17:30' });
    expect(before.parts.myjournal.length).toBe(2); expect(after.parts.holdings).toMatchObject([{ ticker: 'BHP.AX', qty: 100, cost: 40, bought: '2025-03-10' }]); expect(after.parts.settings.watchlist).toEqual(['AUS200', 'XAUUSD']); expect(after.parts.settings.listName).toBe('My list');
  });
  it('says so when an entry in the file is damaged, and keeps the good ones', async () => {
    const r = (await ask(server, 'POST', '/api/backup/restore', { backup: { ...before, parts: { myjournal: [{ id: 'x' }, ...JOURNAL] } }, parts: ['myjournal'] })).json; expect(r.skipped).toEqual([expect.stringMatching(/^1 entry in Trade journal/)]); expect((await ask(server, 'GET', '/api/backup')).json.parts.myjournal.length).toBe(2);
  });
  it('never carries keys or the phone channel, and trading stays off', async () => {
    const text = JSON.stringify(before); expect(text).not.toMatch(/do-not-carry|my-private-channel/); const s = (await ask(server, 'GET', '/api/boot')).json.settings; expect(s.trading.enabled).toBe(false); expect(s.push.topic).not.toBe('my-private-channel');
  });
});
