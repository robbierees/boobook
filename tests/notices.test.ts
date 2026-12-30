import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// In-app notifications: kept whether or not the phone is on, never twice, and a tap carries only a random id.
let app: any, watch: any, N: any; const sent: { body: string; headers: any }[] = [], told: any[] = [];
beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-notices-'));
  const { App } = await import('../server/app'); const { Watch } = await import('../server/watch'); N = await import('../server/notices');
  app = new App(); app.feed.stop();
  watch = new Watch(app, async (_u: string, init: any) => { sent.push({ body: String(init.body), headers: init.headers }); return { ok: true, status: 200 }; });
  watch.notices.onChange = (n: any) => told.push(n);
});
const go = { symbol: 'AUS200', side: 'long' as const, entry: 100, stop: 90, target: 120 };

describe('in-app notifications', () => {
  it('are kept with the phone switched off, once for each key', async () => {
    expect(await watch.push('AUS200 LONG', 'body', 'k1', true, go)).toBe(false); await watch.push('AUS200 LONG', 'body', 'k1', true, go);
    const v = watch.notices.view(); expect(v.list).toHaveLength(1); expect(v.list[0]).toMatchObject({ title: 'AUS200 LONG', urgent: true, go }); expect(sent).toHaveLength(0); expect(told).toHaveLength(1);
  });
  it('a price alert is kept too, even with alerts to the phone unticked', async () => {
    app.setState('settings', { ...app.settings, push: { ...app.settings.push, alerts: false } });
    app.setState('alerts', [{ id: 'a1', symbol: 'AUS200', kind: 'price', price: 100, active: true }]);
    app.emit('bar', 'AUS200', '5m', { close: 99, time: 1 }); app.emit('bar', 'AUS200', '5m', { close: 101, time: 2 }); await new Promise((r) => setTimeout(r, 20));
    expect(watch.notices.view().list[0]).toMatchObject({ title: 'AUS200 alert' }); expect(sent).toHaveLength(0);
  });
  it('the phone message opens the same notice, and the link gives nothing away', async () => {
    app.setState('settings', { ...app.settings, push: { ...app.settings.push, enabled: true } }); watch.ensureTopic(); watch.publicHost = 'charts.example.com';
    expect(await watch.push('AUS200 LONG', 'body', 'k2', true, go)).toBe(true);
    const n = watch.notices.view().list[0], link = sent[0].headers.Click; expect(link).toBe(`https://charts.example.com/?n=${n.id}`); expect(N.isNoticeId(n.id)).toBe(true); expect(n.id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/); // the address and a random code, nothing else
    watch.publicHost = undefined; await watch.push('x', 'y', 'k3'); expect('Click' in sent[1].headers).toBe(false); // a home PC has no address to open
  });
  it('is marked read, cleared, capped, and still there after a restart', () => {
    const b = watch.notices; b.seen(); expect(b.view().seenAt).toBeGreaterThanOrEqual(b.view().list[0].time); expect(told.at(-1)).toBeNull();
    for (let i = 0; i < 130; i++) b.add(`t${i}`, 'b'); expect(b.view().list).toHaveLength(N.NOTICES_KEPT); expect(b.view().list[0].title).toBe('t129');
    expect(new N.Notices().view().list[0].title).toBe('t129'); b.clear(); expect(b.view().list).toHaveLength(0); expect(new N.Notices().add('again', 'b', 'k1')).toBeNull();
  });
  it('only a real id is taken from an address', () => { for (const x of ['', null, '../x', 'a; Path=/', '<script>', `${'a'.repeat(36)}`]) expect(N.isNoticeId(x)).toBe(false); });
});
