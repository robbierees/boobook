import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Phone notifications and the journal, with the outside notification service replaced by a recorder.
let app: any, watch: any; const sent: { url: string; body: string; title: string }[] = [];
let clients = false;

beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-watch-'));
  const { App } = await import('../server/app');
  const { Watch } = await import('../server/watch');
  app = new App();
  watch = new Watch(app, () => clients, async (url: string, init: any) => { sent.push({ url, body: String(init.body), title: init.headers.Title }); return { ok: true, status: 200 }; });
});

describe('phone notifications', () => {
  it('sends nothing while switched off (the default)', async () => {
    expect(app.settings.push.enabled).toBe(false);
    app.setState('alerts', [{ id: 'a1', symbol: 'AUS200', kind: 'price', price: 100, active: true }]);
    app.emit('bar', 'AUS200', '5m', { close: 99, time: 1 }); app.emit('bar', 'AUS200', '5m', { close: 101, time: 2 });
    expect(await watch.push('x', 'y')).toBe(false);
    expect(sent).toHaveLength(0);
    expect(app.alerts[0].active).toBe(true);
  });
  it('makes a private channel name when switched on, and sends an alert once when price crosses', async () => {
    app.setState('settings', { ...app.settings, push: { ...app.settings.push, enabled: true } });
    watch.ensureTopic();
    expect(app.settings.push.topic).toMatch(/^boobook-[0-9a-f]{24}$/);
    app.emit('bar', 'AUS200', '5m', { close: 99, time: 3 }); app.emit('bar', 'AUS200', '5m', { close: 101, time: 4 });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1);
    expect(sent[0].url).toBe(`https://ntfy.sh/${app.settings.push.topic}`);
    expect(sent[0].body).toContain('AUS200 reached 100');
    expect(app.alerts[0].active).toBe(false); // no screen open, so the server switches the alert off
    app.setState('alerts', [{ id: 'a1', symbol: 'AUS200', kind: 'price', price: 100, active: true }]);
    app.emit('bar', 'AUS200', '5m', { close: 99, time: 5 }); app.emit('bar', 'AUS200', '5m', { close: 101, time: 6 });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1); // the same alert is never sent twice
  });
  it('never sends balances, keys or account details', () => {
    for (const s of sent) expect(`${s.title} ${s.body}`).not.toMatch(/balance|token|password|account/i);
  });
});

describe('journal', () => {
  it('logs an entry with its conditions, then its result when it closes', async () => {
    const t = Math.floor(Date.now() / 1000) - 7200;
    await watch.syncJournal({ at: t, positions: [], deals: [{ id: 'd1', positionId: 'p1', symbol: 'AUS200', side: 'buy', volume: 1, price: 8000, time: t, closing: false }] });
    let j = watch.journal();
    expect(j.open).toBe(1); expect(j.entries[0].ctx).not.toBeNull(); expect(j.entries[0].ctx.trend1h).toMatch(/up|down|flat/);
    await watch.syncJournal({ at: t, positions: [], deals: [{ id: 'd2', positionId: 'p1', symbol: 'AUS200', side: 'sell', volume: 1, price: 8025, time: t + 3600, closing: true, entryPrice: 8000 }] });
    j = watch.journal();
    expect(j.closed).toBe(1); expect(j.entries[0].points).toBe(25); expect(j.overall.wonPct).toBe(100);
    await watch.syncJournal({ at: t, positions: [], deals: [{ id: 'd2', positionId: 'p1', symbol: 'AUS200', side: 'sell', volume: 1, price: 9999, time: t + 3600, closing: true }] });
    expect(watch.journal().entries[0].points).toBe(25); // a fill already logged is not counted again
  });
});
