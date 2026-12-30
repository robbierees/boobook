import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Phone notifications and the journal, with the outside notification service replaced by a recorder.
let app: any, watch: any; const sent: { url: string; body: string; title: string }[] = [];


beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-watch-'));
  const { App } = await import('../server/app');
  const { Watch } = await import('../server/watch');
  app = new App();
  watch = new Watch(app, async (url: string, init: any) => { sent.push({ url, body: String(init.body), title: init.headers.Title }); return { ok: true, status: 200 }; });
});

describe('phone notifications', () => {
  it('sends nothing to the phone while switched off (the default), and still marks the alert as reached', async () => {
    expect(app.settings.push.enabled).toBe(false);
    app.setState('alerts', [{ id: 'a1', symbol: 'AUS200', kind: 'price', price: 100, active: true }]);
    app.emit('bar', 'AUS200', '5m', { close: 99, time: 1 }); app.emit('bar', 'AUS200', '5m', { close: 101, time: 2 });
    expect(await watch.push('x', 'y')).toBe(false);
    expect(sent).toHaveLength(0);
    expect(app.alerts[0]).toMatchObject({ active: false, hitAt: 100 });
    app.setState('alerts', [{ id: 'a2', symbol: 'AUS200', kind: 'price', price: 100, active: true }]);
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
    app.setState('alerts', [{ id: 'a2', symbol: 'AUS200', kind: 'price', price: 100, active: true }]);
    app.emit('bar', 'AUS200', '5m', { close: 99, time: 5 }); app.emit('bar', 'AUS200', '5m', { close: 101, time: 6 });
    await new Promise((r) => setTimeout(r, 20));
    expect(sent).toHaveLength(1); // the same alert is never sent twice
    app.setState('alerts', [{ id: 'a2', symbol: 'AUS200', kind: 'price', price: 100, active: true, armedAt: 7 }]);
    app.emit('bar', 'AUS200', '5m', { close: 99, time: 7 }); await new Promise((r) => setTimeout(r, 20)); expect(sent).toHaveLength(2); // switched back on by its owner: it counts again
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

describe('alerts on shares', () => {
  it('reads the latest daily close, notes it on the first look, and fires once when the price crosses', async () => {
    let close = 58;
    app.shares.candles = async () => [{ time: 1, open: 1, high: 1, low: 1, close: 57, volume: 1 }, { time: 2, open: 1, high: 1, low: 1, close, volume: 1 }];
    app.setState('alerts', [{ id: 's1', symbol: '$BHP.AX', kind: 'price', price: 60, active: true, note: 'breakout' }]);
    const before = sent.length;
    await watch.alerts.checkShares();
    expect(app.alerts[0]).toMatchObject({ active: true, seen: 58 }); expect(sent.length).toBe(before); // first look never fires
    await watch.alerts.checkShares(); expect(sent.length).toBe(before); // same price: nothing
    close = 61; await watch.alerts.checkShares(); await new Promise((r) => setTimeout(r, 20));
    expect(app.alerts[0].active).toBe(false); expect(app.alerts[0].triggeredAt).toBeGreaterThan(0);
    expect(sent.length).toBe(before + 1); expect(sent[sent.length - 1].body).toContain('BHP.AX reached 60'); expect(sent[sent.length - 1].body).toContain('breakout');
    close = 59; await watch.alerts.checkShares(); expect(sent.length).toBe(before + 1); // a finished alert stays quiet
  });
  it('never asks the broker feed for a share', () => {
    app.setState('alerts', [{ id: 's2', symbol: '$AAPL', kind: 'price', price: 1, active: true }]);
    let asked = ''; const real = app.feed.subscribe.bind(app.feed);
    app.feed.subscribe = (s: string, tf: any) => { asked += s; return real(s, tf); };
    watch.alerts.syncSubs();
    expect(asked).not.toContain('$');
    app.feed.subscribe = real;
  });
});

describe('phone messages when the service is busy', () => {
  it('keeps a refused message and sends it on a later try', async () => {
    const { backupRequest } = await import('../server/watch');
    const real = watch.post; let status = 429; const tried: string[] = [];
    watch.post = async (url: string, init: any) => { tried.push(String(init.body)); return { ok: status === 200, status }; };
    watch.sentAt = [];
    expect(await watch.push('Busy test', 'first')).toBe(true); // queued counts as handled
    expect(watch.queued()).toBe(1); expect(watch.lastPushError).toContain('429');
    await watch.retryWaiting(); expect(tried).toHaveLength(1); // not due yet
    watch.waiting[0].next = 0; await watch.retryWaiting();
    expect(tried).toHaveLength(2); expect(watch.queued()).toBe(1); expect(watch.waiting[0].tries).toBe(2); // still refused: waits longer
    status = 200; watch.waiting[0].next = 0; await watch.retryWaiting();
    expect(watch.queued()).toBe(0); expect(tried[2]).toBe('first'); expect(watch.lastPushError).toBe('');
    // gives up after the last retry
    status = 500; await watch.push('Busy test', 'second'); watch.waiting[0].tries = 5; watch.waiting[0].next = 0; await watch.retryWaiting();
    expect(watch.queued()).toBe(0);
    watch.post = real;
    // the backup channel takes over when the first one refuses
    expect(backupRequest('https://discord.com/api/webhooks/1/abc', 'T', 'B')!.init.body).toBe(JSON.stringify({ content: 'T\nB' }));
    expect(backupRequest('https://hooks.slack.com/services/a/b/c', 'T', 'B')!.init.body).toBe(JSON.stringify({ text: 'T\nB' }));
    expect(backupRequest('https://example.com/hook', 'T', 'B')).toBeNull(); expect(backupRequest('http://discord.com/api/webhooks/1/abc', 'T', 'B')).toBeNull(); expect(backupRequest('', 'T', 'B')).toBeNull();
    app.setState('settings', { ...app.settings, push: { ...app.settings.push, backupUrl: 'https://discord.com/api/webhooks/1/abc' } });
    expect(app.settings.push.backupUrl).toContain('discord.com');
    const urls: string[] = [];
    watch.post = async (url: string) => { urls.push(url.includes('discord') ? 'backup' : 'ntfy'); return { ok: url.includes('discord'), status: url.includes('discord') ? 204 : 429 }; };
    watch.sentAt = [];
    expect(await watch.push('Via backup', 'x')).toBe(true); expect(urls).toEqual(['ntfy', 'backup']); expect(watch.queued()).toBe(0);
    app.setState('settings', { ...app.settings, push: { ...app.settings.push, backupUrl: 'https://evil.example/x' } });
    expect(app.settings.push.backupUrl).toBe('');
    watch.post = real;
  });
});

describe('scan events are bundled', () => {
  it('puts a round of new events in one message', async () => {
    const { scanBundle } = await import('../server/watch');
    expect(scanBundle([{ symbol: 'HK50', tf: '15m', text: 'Flag (bull)' }])).toEqual({ title: 'HK50 15m', body: 'Flag (bull)' });
    expect(scanBundle([{ symbol: 'HK50', tf: '15m', text: 'Flag (bull)' }, { symbol: 'HK50', tf: '1h', text: 'Breakout' }])).toEqual({ title: 'HK50: 2 new events', body: '15m: Flag (bull)\n1h: Breakout' });
    const many = Array.from({ length: 14 }, (_, i) => ({ symbol: i % 2 ? 'HK50' : 'JPN225', tf: '15m', text: `event ${i}` })), m = scanBundle(many);
    expect(m.title).toBe('14 new events on 2 markets'); expect(m.body.split('\n')).toHaveLength(13); expect(m.body).toContain('JPN225 15m: event 0'); expect(m.body.endsWith('and 2 more')).toBe(true);
  });
});
