import { beforeAll, describe, expect, it } from 'vitest';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { analyse, findSwings, DEFAULT_ENGINE } from '../shared/engine';
import { TF_SECONDS } from '../shared/timeframes';
import { MockFeed } from '../server/feed/mock';
import type { Candle, Tf } from '../shared/types';
import { baselineFor, scoreCall } from '../shared/scoring';

const NOW = Date.UTC(2026, 10, 13, 4, 2) / 1000;
async function closed(tf: Tf, count: number, symbol = 'AUS200') {
  const f = new MockFeed(); f.now = () => NOW;
  const c = await f.history(symbol, tf, NOW, count + 1);
  return c.filter((x) => x.time + TF_SECONDS[tf] <= NOW).slice(-count);
}

describe('measuring engine: swings', () => {
  it('finds an obvious swing high and records when it was CONFIRMED, not just when it happened', () => {
    const highs = [10, 11, 12, 13, 20, 13, 12, 11, 10, 9];
    const c: Candle[] = highs.map((h, i) => ({ time: i * 900, open: h - 1, high: h, low: h - 2, close: h - 1, volume: 1 }));
    const sw = findSwings(c, '15m', 3).filter((s) => s.kind === 'high');
    expect(sw).toHaveLength(1);
    expect(sw[0].index).toBe(4);
    expect(sw[0].time).toBe(4 * 900);
    expect(sw[0].confirmedIndex).toBe(7);
    expect(sw[0].confirmedAt).toBe(7 * 900 + 900); // close of the 3rd candle after it
    // one candle earlier it must NOT be known yet
    expect(findSwings(c.slice(0, 7), '15m', 3).filter((s) => s.kind === 'high')).toHaveLength(0);
    expect(findSwings(c.slice(0, 8), '15m', 3).filter((s) => s.kind === 'high')).toHaveLength(1);
  });
});

describe('no-future-candles rule', () => {
  for (const tf of ['15m', '1h', 'D'] as Tf[]) {
    it(`${tf}: what is known at any moment never changes when later candles arrive`, async () => {
      const all = await closed(tf, 400);
      const full = findSwings(all, tf, 3);
      expect(full.length).toBeGreaterThan(10);
      for (let k = 60; k <= all.length; k += 17) {
        const prefix = findSwings(all.slice(0, k), tf, 3);
        const shouldKnow = full.filter((s) => s.confirmedIndex <= k - 1);
        expect(prefix.map((s) => s.id)).toEqual(shouldKnow.map((s) => s.id)); // nothing extra, nothing missing
        const lastClose = all[k - 1].time + TF_SECONDS[tf];
        for (const s of prefix) expect(s.confirmedAt).toBeLessThanOrEqual(lastClose);
      }
    });

    it(`${tf}: every measured result only uses candles that existed, and is identical whatever happens next`, async () => {
      const all = await closed(tf, 400);
      let total = 0;
      for (let k = 120; k <= all.length; k += 40) {
        const prefix = all.slice(0, k);
        const a = analyse(prefix, tf, DEFAULT_ENGINE);
        const lastTime = prefix[k - 1].time, lastClose = lastTime + TF_SECONDS[tf];
        for (const m of a.measures) {
          total++;
          expect(m.confirmedAt).toBeLessThanOrEqual(lastClose);
          for (const an of m.anchors) expect(an.time).toBeLessThanOrEqual(lastTime);
          expect(m.score).toBeGreaterThanOrEqual(0); expect(m.score).toBeLessThanOrEqual(100);
          expect(m.reasons.length).toBeGreaterThan(0);
          expect(Number.isFinite(m.invalidation)).toBe(true);
          expect(m.touches).toBeGreaterThanOrEqual(1);
        }
        // poison the future: wildly different candles after k must not change the answer for the first k
        const poisoned = [...prefix, ...all.slice(k).map((c) => ({ ...c, open: c.open * 3, high: c.high * 9, low: c.low / 9, close: c.close * 3 }))];
        const b = analyse(poisoned.slice(0, k), tf, DEFAULT_ENGINE);
        expect(JSON.stringify(b.measures)).toBe(JSON.stringify(a.measures));
      }
      expect(total).toBeGreaterThan(20);
    });
  }

  it('finds a hand-built double top and puts the invalidation above it', () => {
    const path: number[] = [];
    const leg = (from: number, to: number, n: number) => { for (let i = 1; i <= n; i++) path.push(from + ((to - from) * i) / n); };
    leg(100, 100, 20); leg(100, 130, 10); leg(130, 112, 8); leg(112, 130.5, 8); leg(130.5, 105, 10);
    const c: Candle[] = path.map((p, i) => ({ time: i * 3600, open: i ? path[i - 1] : p, high: Math.max(p, i ? path[i - 1] : p) + 0.5, low: Math.min(p, i ? path[i - 1] : p) - 0.5, close: p, volume: 1 }));
    const a = analyse(c, '1h', DEFAULT_ENGINE);
    const dt = a.measures.find((m) => m.type === 'double-top');
    expect(dt).toBeTruthy();
    expect(dt!.direction).toBe('down');
    expect(dt!.invalidation).toBeGreaterThan(130.5);
    expect(dt!.anchors).toHaveLength(3);
    expect(dt!.reasons.join(' ')).toContain('confirmed');
  });
});

describe('replay sees nothing after the replay moment', () => {
  let app: any;
  beforeAll(async () => {
    process.env.MYCHARTS_DATA = fs.mkdtempSync(path.join(os.tmpdir(), 'mycharts-test-'));
    const { App } = await import('../server/app');
    app = new App();
    app.feed.stop();
  });
  for (const tf of ['15m', '1h', '4h', 'D', 'W'] as Tf[]) {
    it(`${tf}: candles "as of" a past moment equal what a feed whose clock stopped at that moment shows`, async () => {
      const cursor = Date.UTC(2026, 9, 21, 3, 20) / 1000; // Wed 21 Oct 2026 03:20 UTC, mid-candle on every timeframe
      const asOf: Candle[] = await app.candlesAsOf('AUS200', tf, cursor, 50);
      const frozen = new MockFeed(); frozen.now = () => cursor;
      const truth = await frozen.history('AUS200', tf, cursor, 50);
      expect(asOf.length).toBeGreaterThan(10);
      for (const c of asOf) expect(c.time).toBeLessThan(cursor);
      // finished candles are identical
      const dur = TF_SECONDS[tf];
      for (const c of asOf.filter((x) => x.time + dur <= cursor)) expect(truth.find((t) => t.time === c.time)).toEqual(c);
      // the candle that was still forming contains nothing from after the cursor
      const forming = asOf.find((x) => x.time + dur > cursor);
      const real = truth.find((x) => x.time + dur > cursor)!;
      if (forming) {
        expect(forming.open).toBe(real.open);
        expect(forming.high).toBeLessThanOrEqual(real.high);
        expect(forming.low).toBeGreaterThanOrEqual(real.low);
      }
      // and the engine, given replay data, reports nothing confirmed after the cursor
      const a = await app.measure('AUS200', tf, cursor);
      for (const m of a.measures) { expect(m.confirmedAt).toBeLessThanOrEqual(cursor); for (const an of m.anchors) expect(an.time).toBeLessThan(cursor); }
    });
  }
});

describe('scorecard rules', () => {
  const bar = (h: number, l: number): Candle => ({ time: 0, open: l, high: h, low: l, close: h, volume: 1 });
  it('win, loss, both-in-one-candle = loss, untested, neither, pending', () => {
    expect(scoreCall(100, 95, 'up', [bar(101, 99), bar(106, 100)], 20, 1)).toBe('win');
    expect(scoreCall(100, 95, 'up', [bar(101, 99), bar(102, 94)], 20, 1)).toBe('loss');
    expect(scoreCall(100, 95, 'up', [bar(106, 94)], 20, 1)).toBe('loss');
    expect(scoreCall(100, 95, 'up', Array(20).fill(bar(120, 110)), 20, 1)).toBe('untested');
    expect(scoreCall(100, 95, 'up', Array(20).fill(bar(101, 99)), 20, 1)).toBe('neither');
    expect(scoreCall(100, 95, 'up', [bar(101, 99)], 20, 1)).toBe('pending');
    expect(scoreCall(100, 105, 'down', [bar(101, 99), bar(100, 94)], 20, 1)).toBe('win');
    expect(scoreCall(100, 95, 'neutral', [bar(101, 99)], 20, 1)).toBe('unscored');
  });
  it('only the horizon counts, and the random baseline is repeatable', () => {
    expect(scoreCall(100, 95, 'up', [...Array(20).fill(bar(101, 99)), bar(110, 100)], 20, 1)).toBe('neither');
    const after = Array.from({ length: 20 }, (_, i) => bar(100 + i, 98 + i));
    expect(baselineFor('seed', 100, 2, 5, after, 20, 1, 20)).toEqual(baselineFor('seed', 100, 2, 5, after, 20, 1, 20));
  });
});
