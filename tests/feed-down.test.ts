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
