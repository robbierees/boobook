import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { App } from '../server/app';
import { RateLimiter } from '../server/feed/allowlist';
import { mergeCandles } from '../shared/timeframes';
import type { Candle, Tf } from '../shared/types';
import { CandleTimer } from '../web/src/candleTimer';
import { forgetAll, freshen, keepAnswer, keepChart, lastAnswer, lastChart } from '../web/src/remember';

const H = 3600, NOW = 1_790_000_000 - (1_790_000_000 % H) + 600; // ten minutes into an hour
const bar = (time: number, close: number): Candle => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1 });
const hours = (n: number, end = NOW - 600) => Array.from({ length: n }, (_, i) => bar(end - (n - 1 - i) * H, 100 + i));

/** The real candle code of the app on a pretend broker that counts what it is asked for. */
function rig(state = 'live', finishedOnly = false) {
  const calls: { symbol: string; tf: Tf; count: number; urgent?: boolean }[] = [], app: any = Object.create(App.prototype); EventEmitter.call(app);
  Object.assign(app, { settings: { feedMode: 'ctrader' }, histCache: new Map(), recent: new Map(), recentBusy: new Map(), liveBars: new Map(), tickAt: new Map() });
  app.feed = { status: () => ({ state }), history: async (symbol: string, tf: Tf, to: number, count: number, urgent?: boolean) => { calls.push({ symbol, tf, count, urgent }); return hours(1300, (Math.floor(Date.now() / 1000 / H) - (finishedOnly ? 1 : 0)) * H).filter((c) => c.time < to).slice(-count); } };
  const live = (close: number, time = NOW - 600) => app.liveBars.set('AUS200|1h', { bar: bar(time, close), at: Date.now() });
  return { app: app as App, calls, live, chart: (s = 'AUS200') => (app as App).candles(s, '1h', Date.now() / 1000 + 864000, 600, true, true) };
}
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(NOW * 1000); forgetAll(); });
afterEach(() => { vi.useRealTimers(); });

describe('candles already held on the server', () => {
  it('opening the same chart again, and its indicators, needs one broker request in all', async () => {
    const r = rig(); r.live(555); const a = await r.chart(); vi.advanceTimersByTime(60000); r.live(777);
    const b = await r.chart(); expect(r.calls).toHaveLength(1); expect(a).toHaveLength(600); expect(b).toHaveLength(600); expect(b[599].close).toBe(777); expect(b[598]).toEqual(a[598]);
    const c = await r.app.closedCandles('AUS200', '1h', 400); expect(r.calls).toHaveLength(1); expect(c).toHaveLength(400); expect(c[399].time).toBe(NOW - 600 - H); // the forming candle is never given to them
  });
  it('works the same on a broker that only sends finished candles', async () => {
    const r = rig('live', true); await r.chart(); vi.advanceTimersByTime(40 * 60000); const quiet = await r.chart(); expect(r.calls).toHaveLength(1); expect(quiet[599].time).toBe(NOW - 600 - H);
    r.live(777); const b = await r.chart(); expect(r.calls).toHaveLength(1); expect(b[599]).toMatchObject({ time: NOW - 600, close: 777 }); expect((await r.app.closedCandles('AUS200', '1h', 400))[399].time).toBe(NOW - 600 - H);
    vi.advanceTimersByTime(11 * 60000); const c = await r.app.closedCandles('AUS200', '1h', 400); expect(r.calls).toHaveLength(2); expect(c[399].time).toBe(NOW - 600);
  });
  it('a candle the broker had not finished yet is asked for again a minute later, not an hour later', async () => {
    const r = rig('live', true), full = (r.app as any).feed.history; (r.app as any).feed.history = async (...a: unknown[]) => (await full(...a)).slice(0, -1); await r.chart(); (r.app as any).feed.history = full;
    vi.advanceTimersByTime(61000); expect((await r.app.closedCandles('AUS200', '1h', 400))[399].time).toBe(NOW - 600 - H);
  });
  it('charts likely to be opened next go ahead of the scans, and behind what is on screen', async () => {
    vi.useRealTimers(); const went: string[] = [], l = new RateLimiter(1, () => t, async (ms) => { t += ms; }); let t = 0; const go = (n: string, u?: boolean | 'soon') => l.wait(u).then(() => { went.push(n); });
    await Promise.all([go('first'), go('scan'), go('next', 'soon'), go('screen', true)]); expect(went).toEqual(['first', 'screen', 'next', 'scan']);
  });
  it('asks again as soon as a candle has finished', async () => {
    const r = rig(); r.live(1); await r.chart(); vi.advanceTimersByTime(51 * 60000); await r.app.closedCandles('AUS200', '1h', 400); expect(r.calls).toHaveLength(2);
  });
  it('asks again when a new candle has begun early', async () => { const r = rig(); await r.chart(); r.live(5, NOW + 60); await r.app.closedCandles('AUS200', '1h', 100); expect(r.calls).toHaveLength(2); });
  it('without a live candle the forming one is not trusted for longer than 15 seconds', async () => {
    const r = rig(); await r.chart(); vi.advanceTimersByTime(20000); const p = r.chart(); await vi.advanceTimersByTimeAsync(700); await p; expect(r.calls).toHaveLength(2);
  });
  it('waits a moment for the live candle of a chart that has just been opened, rather than asking the broker', async () => {
    const r = rig(); await r.chart(); vi.advanceTimersByTime(20000); const p = r.chart(); await vi.advanceTimersByTimeAsync(200); r.live(888); (r.app as any).emit('bar', 'AUS200', '1h', bar(NOW - 600, 888)); expect((await p)[599].close).toBe(888); expect(r.calls).toHaveLength(1);
  });
  it('never mixes markets, never answers with old candles when the broker is gone', async () => {
    const r = rig(); r.live(1); await r.chart(); await r.chart('US500'); expect(r.calls.map((c) => c.symbol)).toEqual(['AUS200', 'US500']);
    (r.app as any).feed.status = () => ({ state: 'down' }); await r.app.closedCandles('AUS200', '1h', 100); expect(r.calls).toHaveLength(3);
  });
  it('two asks at the same moment share one request, but a person never waits behind a background read', async () => {
    const r = rig(); await Promise.all([r.chart(), r.chart()]); expect(r.calls).toHaveLength(1);
    const q = rig(); await Promise.all([q.app.candles('AUS200', '1h', NOW + 864000, 600, false, false, true), q.chart()]); expect(q.calls.map((c) => c.urgent)).toEqual([false, true]);
  });
  it('what a caller does to its candles never reaches the next caller', async () => { const r = rig(); r.live(1); const a = await r.chart(); a[0].close = -1; a.length = 3; const b = await r.chart(); expect(b).toHaveLength(600); expect(b[0].close).not.toBe(-1); });
  it('background scans of hundreds of markets are not kept', async () => { const r = rig(); await r.app.closedCandles('AUS200', '1h', 600); expect((r.app as any).recent.size).toBe(0); expect(r.calls[0].count).toBe(601); });
});

describe('what the screen remembers', () => {
  it('gives a chart back for half an hour, and only the same source, market and timeframe', () => {
    keepChart('ctrader|AUS200|15m', hours(5)); expect(lastChart('ctrader|AUS200|15m', 900)).toHaveLength(5);
    for (const k of ['mock|AUS200|15m', 'ctrader|US500|15m', 'ctrader|AUS200|1h']) expect(lastChart(k, 900)).toBeNull();
    vi.advanceTimersByTime(31 * 60000); expect(lastChart('ctrader|AUS200|15m', 900)).toBeNull();
  });
  it('fresh candles win, and a chart never gets a hole', () => {
    const old = hours(5); expect(freshen(old, [bar(old[4].time, 999), bar(old[4].time + H, 5)], mergeCandles).map((c) => c.close)).toEqual([100, 101, 102, 103, 999, 5]);
    const far = [bar(old[4].time + 50 * H, 1)]; expect(freshen(old, far, mergeCandles)).toBe(far);
  });
  it('keeps answers for five minutes, never prices or depth', () => {
    keepAnswer('/api/levels?symbol=AUS200', { a: 1 }); keepAnswer('/api/depth?symbol=AUS200', { a: 1 }); keepAnswer('/api/trades', {});
    expect(lastAnswer('/api/levels?symbol=AUS200')).toEqual({ a: 1 }); expect(lastAnswer('/api/levels?symbol=US500')).toBeNull(); expect(lastAnswer('/api/depth?symbol=AUS200')).toBeNull(); expect(lastAnswer('/api/trades')).toBeNull();
    vi.advanceTimersByTime(301000); expect(lastAnswer('/api/levels?symbol=AUS200')).toBeNull();
  });
});

describe('a chart that has been left', () => {
  it('stops its countdown, so nothing goes on working for it', () => {
    vi.stubGlobal('window', globalThis); let drawn = 0;
    const t = new CandleTimer(() => ({ on: true, symbol: 'AUS200', tf: '1h', last: NOW - 600, tickAt: Date.now() }));
    t.attached({ series: { dataByIndex: () => ({ close: 5 }), priceToCoordinate: () => 50, getPane: () => ({ getHeight: () => 300 }) }, requestUpdate: () => { drawn++; } } as never);
    vi.advanceTimersByTime(3000); expect(drawn).toBeGreaterThan(1); t.detached(); const was = drawn; vi.advanceTimersByTime(10000); expect(drawn).toBe(was); vi.unstubAllGlobals();
  });
});
