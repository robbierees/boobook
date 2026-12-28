import { describe, expect, it } from 'vitest';
import { CandleBuilder, aggregate, bucketStart, closedOnly, mergeCandles, TF_SECONDS } from '../shared/timeframes';
import { MockFeed } from '../server/feed/mock';
import type { Candle } from '../shared/types';

const T0 = Date.UTC(2026, 10, 10, 3, 0, 0) / 1000; // Tue 10 Nov 2026 03:00 UTC

describe('candle building', () => {
  it('builds a candle from ticks and closes it when the next period starts', () => {
    const b = new CandleBuilder('5m');
    b.onTick(T0 + 1, 100); b.onTick(T0 + 60, 105); b.onTick(T0 + 120, 98);
    const r = b.onTick(T0 + 299, 101);
    expect(r.bar).toEqual({ time: T0, open: 100, high: 105, low: 98, close: 101, volume: 4 });
    expect(r.closed).toBeNull();
    const next = b.onTick(T0 + 300, 102);
    expect(next.closed).toEqual({ time: T0, open: 100, high: 105, low: 98, close: 101, volume: 4 });
    expect(next.bar).toEqual({ time: T0 + 300, open: 102, high: 102, low: 102, close: 102, volume: 1 });
  });

  it('ignores a late tick that belongs to an older candle', () => {
    const b = new CandleBuilder('5m');
    b.onTick(T0 + 301, 50);
    const r = b.onTick(T0 + 10, 999);
    expect(r.bar.high).toBe(50);
  });

  it('aggregates 5m candles into 15m and 1h correctly', () => {
    const five: Candle[] = Array.from({ length: 12 }, (_, i) => ({ time: T0 + i * 300, open: 10 + i, high: 12 + i, low: 9 + i, close: 11 + i, volume: 10 }));
    const m15 = aggregate(five, '15m');
    expect(m15).toHaveLength(4);
    expect(m15[0]).toEqual({ time: T0, open: 10, high: 14, low: 9, close: 13, volume: 30 });
    const h1 = aggregate(five, '1h');
    expect(h1).toEqual([{ time: T0, open: 10, high: 23, low: 9, close: 22, volume: 120 }]);
  });

  it('aligns 4h / daily / weekly buckets to the 22:00 UTC trading-day roll', () => {
    const t = Date.UTC(2026, 10, 11, 5, 30) / 1000; // Wed 05:30 UTC
    expect(new Date(bucketStart(t, 'D') * 1000).toISOString()).toBe('2026-11-10T22:00:00.000Z');
    expect(new Date(bucketStart(t, '4h') * 1000).toISOString()).toBe('2026-11-11T02:00:00.000Z');
    expect(new Date(bucketStart(t, 'W') * 1000).toISOString()).toBe('2026-11-08T22:00:00.000Z'); // Sunday
  });

  it('mock feed: higher timeframes are exactly the sum of their 5m candles', async () => {
    const feed = new MockFeed();
    const now = Date.UTC(2026, 10, 12, 6, 7) / 1000;
    feed.now = () => now;
    const h1 = await feed.history('AUS200', '1h', now, 30);
    const five = await feed.history('AUS200', '5m', now, 30 * 12 + 12);
    const rebuilt = aggregate(five, '1h');
    for (const c of h1.slice(-20)) expect(rebuilt.find((x) => x.time === c.time)).toEqual(c);
    // every candle is well formed and times strictly increase
    for (let i = 0; i < five.length; i++) {
      const c = five[i];
      expect(c.high).toBeGreaterThanOrEqual(Math.max(c.open, c.close));
      expect(c.low).toBeLessThanOrEqual(Math.min(c.open, c.close));
      if (i) expect(c.time).toBeGreaterThan(five[i - 1].time);
    }
  });

  it('closedOnly drops the candle that is still forming', () => {
    const c: Candle[] = [0, 1, 2].map((i) => ({ time: T0 + i * 900, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
    expect(closedOnly(c, '15m', T0 + 2 * 900 + 10)).toHaveLength(2);
    expect(closedOnly(c, '15m', T0 + 3 * 900)).toHaveLength(3);
  });
});

describe('reconnect backfill', () => {
  it('fills candles missed during an outage with no gaps and no duplicates', async () => {
    const feed = new MockFeed();
    let now = Date.UTC(2026, 10, 12, 2, 0) / 1000; // Thursday, market open
    feed.now = () => now;
    const before = await feed.history('AUS200', '5m', now + 300, 50); // what the chart had when the feed dropped
    const lastSeen = before[before.length - 1].time;
    now += 47 * 60; // 47 minutes offline
    const fresh = await feed.history('AUS200', '5m', now + 300, 50); // what the chart asks for after reconnecting
    const merged = mergeCandles(before, fresh);
    const times = merged.map((c) => c.time);
    expect(new Set(times).size).toBe(times.length);
    for (let i = 1; i < times.length; i++) expect(times[i] - times[i - 1]).toBe(TF_SECONDS['5m']); // no hole anywhere
    expect(times[times.length - 1]).toBe(bucketStart(now, '5m'));
    // the candle that was still forming when the feed dropped has been replaced by its finished version
    const truth = await feed.history('AUS200', '5m', lastSeen + 300, 1);
    expect(merged.find((c) => c.time === lastSeen)).toEqual(truth[0]);
    expect(merged.length).toBeGreaterThan(before.length);
  });
});
