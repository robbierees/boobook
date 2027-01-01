// The owner's own AI program reading Boobook: what it may do, what it may never do, and the real program an AI starts.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
vi.hoisted(() => { process.env.MYCHARTS_DATA = require('node:fs').mkdtempSync(require('node:path').join(require('node:os').tmpdir(), 'mycharts-reader-')); });
vi.setConfig({ testTimeout: 40000 });
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { Agent } from '../server/agent';
import { App } from '../server/app';
import { Reader } from '../server/reader';
import { DATA } from '../server/store';

let app: App, agent: Agent, r: Reader, srv: http.Server, port = 0; const FILE = path.join(DATA, 'reader.json'), key = () => JSON.parse(fs.readFileSync(FILE, 'utf8')).key as string;
beforeAll(async () => {
  app = new App(); agent = new Agent(app, 0, () => { /* no screen */ }); await vi.waitFor(async () => expect((await app.feed.symbols()).length).toBeGreaterThan(0));
  srv = http.createServer((q, s) => { const c: Buffer[] = []; q.on('data', (d) => c.push(d)); q.on('end', async () => { const b = JSON.parse(Buffer.concat(c).toString() || '{}'); if (!r.ok(q.headers['x-reader-key'])) { s.writeHead(403); s.end('{}'); return; } s.writeHead(200); try { s.end(JSON.stringify(q.url!.endsWith('/list') ? { tools: r.list() } : { result: await r.call(b.name, b.args) })); } catch (e) { s.end(JSON.stringify({ error: (e as Error).message })); } }); });
  await new Promise<void>((ok) => srv.listen(0, '127.0.0.1', ok)); port = (srv.address() as { port: number }).port; r = new Reader(app, agent, port);
});
afterAll(() => { srv.close(); app.feed.stop(); fs.rmSync(DATA, { recursive: true, force: true }); });
/** Talks to the real program the way an AI program does. */
const ask = async (...msgs: object[]) => { const k = spawn(process.execPath, ['server/mcp-boobook.mjs'], { env: { ...process.env } }); let out = ''; k.stdout.on('data', (d) => { out += d; }); for (const [i, m] of msgs.entries()) k.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: i + 1, ...m }) + '\n'); k.stdin.end(); await new Promise((ok) => k.on('close', ok)); return out.trim().split('\n').map((l) => JSON.parse(l)).sort((a, b) => a.id - b.id); };

describe('your own AI reading Boobook', () => {
  it('finds a market by what people call it', async () => { r.set({ on: true }); const all = (await app.feed.symbols()).map((s) => s.name), has = all.find((n) => /XAU|AUS200/.test(n))!; expect(JSON.stringify(await r.call('find_market', { words: /XAU/.test(has) ? 'gold' : 'asx' }))).toContain(has); r.set({ on: false }); });
  it('is off until switched on, answers nobody while off, and a new key is made each time', async () => {
    expect(r.on).toBe(false); expect(r.ok('')).toBe(false); expect(r.ok(undefined)).toBe(false); await expect(r.call('about_boobook')).rejects.toThrow(/switched off/); expect(fs.existsSync(FILE)).toBe(false);
    expect((await ask({ method: 'tools/call', params: { name: 'about_boobook' } }))[0].result.content[0].text).toMatch(/not sharing/);
    r.set({ on: true }); const a = key(); expect(a.length).toBe(64); expect(r.ok(a)).toBe(true); expect(r.ok(`${a.slice(0, -1)}x`)).toBe(false); r.set({ on: false }); expect(r.ok(a)).toBe(false); expect(fs.existsSync(FILE)).toBe(false); r.set({ on: true }); expect(key()).not.toBe(a); expect(r.ok(a)).toBe(false);
  });
  it('has reading tools only: nothing that trades, alerts, draws, remembers or changes a setting', async () => {
    const names = r.list().map((t) => t.name); expect(new Set(names).size).toBe(names.length); expect(names.filter((n) => /^(set|add|edit|remove|delete|save|toggle|report|paper|pass|watch|place|close|amend|order)_/.test(n))).toEqual([]); for (const t of r.list() as any[]) { expect(t.annotations.readOnlyHint).toBe(true); expect(t.inputSchema.type, t.name).toBe('object'); } // an AI program throws the whole list away if one lacks this
    for (const bad of ['set_alert', 'add_drawing', 'save_note', 'set_chart', 'toggle_indicator', 'report_setup', 'paper_pick', 'remove_alert', 'place_order', 'get_bot_trades', '__proto__']) await expect(r.call(bad, { market: 'AUS200' })).rejects.toThrow(/no such tool/);
  });
  it('changes nothing when every tool is used', async () => {
    const was = JSON.stringify([app.settings, app.workspace, app.drawings, app.alerts, app.aiNotes, app.plan]), sent = vi.spyOn(app.feed as any, 'placeOrder' in app.feed ? 'placeOrder' : 'stop'), m = { market: 'AUS200', timeframe: '1h' };
    for (const [n, a] of [['see_chart', m], ['read_candles', m], ['read_measures', m], ['get_key_levels', m], ['read_drawings', m], ['get_price', m], ['grade_setup', { ...m, direction: 'long' }], ['list_alerts', {}], ['list_library', {}], ['find_market', { words: 'aus' }]] as const) expect(JSON.stringify(await r.call(n, a)).length).toBeGreaterThan(20);
    expect(JSON.stringify([app.settings, app.workspace, app.drawings, app.alerts, app.aiNotes, app.plan])).toBe(was); expect(sent).not.toHaveBeenCalled(); expect(agent.busy()).toBe(false); expect(app.runsToday()).toBe(0);
  });
  it('keeps the account private until it is shared as well', async () => {
    for (const n of ['get_my_trades', 'get_my_journal', 'get_holdings']) { expect(r.list().some((t) => t.name === n)).toBe(false); await expect(r.call(n)).rejects.toThrow(/not shared their account/); }
    r.set({ account: true }); expect(await r.call('get_my_trades')).toHaveProperty('open'); r.set({ account: false }); await expect(r.call('get_my_trades')).rejects.toThrow(/not shared/);
  });
  it('says plainly when a market does not exist, and when prices are only for practice', async () => {
    await expect(r.call('get_price', { market: 'NOPE' })).rejects.toThrow(/find_market/); await expect(r.call('see_chart', { timeframe: '1h' })).rejects.toThrow(/which market/); expect(await r.call('about_boobook')).toMatchObject({ real_prices: expect.stringMatching(/^NO/), account_shared: false });
  });
  it('works through the real program an AI starts: hello, the list, and a chart picture', async () => {
    const [hi, list, pic, odd] = await ask({ method: 'initialize', params: { protocolVersion: '2025-06-18' } }, { method: 'tools/list' }, { method: 'tools/call', params: { name: 'see_chart', arguments: { market: 'AUS200', timeframe: '1h' } } }, { method: 'nothing/here' });
    expect(hi.result.serverInfo.name).toBe('boobook'); expect(list.result.tools.length).toBe(r.list().length); expect(pic.result.isError).toBe(false); const img = pic.result.content.find((c: any) => c.type === 'image'); expect(Buffer.from(img.data, 'base64').subarray(1, 4).toString()).toBe('PNG'); expect(odd.error.code).toBe(-32601);
  });
  it('can never be switched on for a copy on the web', () => { const w = new Reader(app, agent, 1, false); w.set({ on: true }); expect(w.on).toBe(false); expect(w.ok(key())).toBe(false); });
});
