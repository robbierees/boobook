import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// The FEED DOWN warning: prices went quiet for longer than the limit WHILE the market is open.
let app: any;
beforeAll(async () => {
  process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-stale-'));
  const { App } = await import('../server/app');
  app = new App(); app.feed.stop();
});
afterAll(() => { vi.useRealTimers(); });

const at = (iso: string, quietSeconds: number, state = 'live') => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
  app.feed.status = () => ({ mode: 'ctrader', state, detail: '', lastTickAt: Date.now() - quietSeconds * 1000, marketOpen: true, stale: false });
  return app.status();
};

describe('FEED DOWN warning', () => {
  it('warns when prices are quiet for longer than the limit while the market is open', () => {
    expect(at('2026-12-16T03:00:00Z', 31).stale).toBe(true); // Wednesday, default limit 30 s
    expect(at('2026-12-16T03:00:00Z', 300, 'reconnecting').stale).toBe(true);
  });
  it('does not warn while prices are still arriving', () => {
    expect(at('2026-12-16T03:00:00Z', 5).stale).toBe(false);
  });
  it('does not warn at the weekend, when no prices are expected', () => {
    const s = at('2026-12-19T12:00:00Z', 3600); // Saturday
    expect(s.marketOpen).toBe(false);
    expect(s.stale).toBe(false);
  });
  it('follows the limit set in Settings', () => {
    app.setState('settings', { ...app.settings, staleSeconds: 120 });
    expect(at('2026-12-16T03:00:00Z', 60).stale).toBe(false);
    expect(at('2026-12-16T03:00:00Z', 121).stale).toBe(true);
  });
  it('refuses a badly shaped save instead of wiping what is in memory', () => {
    const before = app.drawings;
    expect(() => app.setState('drawings', undefined)).toThrow();
    expect(() => app.setState('workspace', [1, 2])).toThrow();
    expect(app.drawings).toBe(before);
  });
});

// Index markets shut for a break every day. The broker gives each market's hours as seconds from Sunday 00:00 in its own time zone.
describe('a market\'s own trading hours', () => {
  it('knows a daily break from an open session, in the broker\'s time zone and across daylight saving', async () => {
    const { sessionOpenSince } = await import('../shared/sessions');
    // Monday 18:00 to Tuesday 17:00 New York time
    const h = { tz: 'America/New_York', intervals: [{ start: 86400 + 18 * 3600, end: 2 * 86400 + 17 * 3600 }] };
    const t = (iso: string) => Date.parse(iso) / 1000;
    expect(sessionOpenSince(h, t('2026-12-29T22:05:00Z'))).toBeNull(); // Tuesday 17:05 New York (winter): in the break
    expect(sessionOpenSince(h, t('2026-12-29T21:59:00Z'))).toBe(t('2026-12-28T23:00:00Z')); // open since Monday 18:00 New York
    expect(sessionOpenSince(h, t('2026-07-07T21:05:00Z'))).toBeNull(); // Tuesday 17:05 New York (summer)
    expect(sessionOpenSince(h, t('2026-07-07T20:59:00Z'))).toBe(t('2026-07-06T22:00:00Z'));
  });
  it('does not warn while every watched market is in its daily break', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-29T22:05:00Z'));
    app.feed.status = () => ({ mode: 'ctrader', state: 'live', detail: '', lastTickAt: Date.now() - 300_000, marketOpen: false, stale: false });
    expect(app.status().stale).toBe(false);
  });
  it('gives the market a moment after it reopens, then warns if prices still do not come', () => {
    vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-29T23:00:10Z'));
    const quiet = (sinceOpen: number) => { app.feed.status = () => ({ mode: 'ctrader', state: 'live', detail: '', lastTickAt: Date.now() - 3_600_000, marketOpen: true, openSince: Date.now() - sinceOpen * 1000, stale: false }); return app.status().stale; };
    expect(quiet(10)).toBe(false);
    expect(quiet(app.settings.staleSeconds + 15)).toBe(true);
  });
});
