// The screener rules, on hand-made prices where the right answer is obvious, plus the server scan on fake prices.
import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { cleanRules, SCREEN_RULES, screenFilter, screenOne, type ScreenRow } from '../shared/screener';
import { MockFeed } from '../server/feed/mock';

const DAY = 86400;
const bars = (closes: number[]): Candle[] => closes.map((c, i) => ({ time: i * DAY, open: closes[i - 1] ?? c, high: Math.max(c, closes[i - 1] ?? c) + 0.5, low: Math.min(c, closes[i - 1] ?? c) - 0.5, close: c, volume: 1 }));
const later = (c: Candle[]) => c[c.length - 1].time + 10 * DAY; // every candle is finished
const hits = (closes: number[]) => screenOne('X', 'Indices', bars(closes), 'D', later(bars(closes)))!.hits;

describe('screener rules', () => {
  it('a steady rise: above the 200 average, strong up-trend, new highs, overbought, and none of the down rules', () => {
    const h = hits(Array.from({ length: 330 }, (_, i) => 100 + i));
    for (const id of ['above-200', 'strong-up', 'high-20', 'high-100', 'rsi-high']) expect(h).toContain(id);
    for (const id of ['below-200', 'strong-down', 'low-20', 'low-100', 'rsi-low', 'death', 'st-down', 'big-down']) expect(h).not.toContain(id);
  });
  it('a steady fall is the mirror image', () => {
    const h = hits(Array.from({ length: 330 }, (_, i) => 500 - i));
    for (const id of ['below-200', 'strong-down', 'low-20', 'low-100', 'rsi-low']) expect(h).toContain(id);
    for (const id of ['above-200', 'strong-up', 'high-20', 'rsi-high']) expect(h).not.toContain(id);
  });
  it('a flat market that jumps: big up candle, band breakout just started, supertrend flips up', () => {
    const flat = Array.from({ length: 300 }, (_, i) => 100 + (i % 2 ? 0.3 : -0.3));
    const h = hits([...flat, 112]);
    for (const id of ['big-up', 'band-start', 'high-100']) expect(h).toContain(id);
    expect(hits([...flat, 88])).toEqual(expect.arrayContaining(['big-down', 'low-100']));
    expect(hits(flat)).not.toContain('big-up');
  });
  it('a quick average crossing a slow one is caught for 3 candles, then forgotten', () => {
    const base = [...Array.from({ length: 80 }, (_, i) => 200 - i), ...Array.from({ length: 40 }, (_, i) => 121 + i * 3)];
    const at = (n: number) => hits(base.slice(0, n));
    const first = Array.from({ length: 40 }, (_, k) => 81 + k).find((n) => at(n).includes('cross-up'))!;
    expect(first).toBeGreaterThan(81);
    expect(at(first + 2)).toContain('cross-up'); expect(at(first + 3)).not.toContain('cross-up');
    expect(at(first)).not.toContain('cross-down');
  });
  it('the candle still forming is left out, and too few candles gives no row', () => {
    const c = bars([...Array.from({ length: 60 }, () => 100), 130]);
    const now = c[c.length - 1].time + 100; // the last candle has only just opened
    const row = screenOne('X', 'Indices', c, 'D', now)!;
    expect(row.close).toBe(100); expect(row.hits).not.toContain('big-up'); expect(row.time).toBe(c[c.length - 2].time);
    expect(screenOne('X', 'Indices', c, 'D', later(c))!.hits).toContain('big-up');
    expect(screenOne('X', 'Indices', bars([1, 2, 3]), 'D', 1e12)).toBeNull();
  });
  it('trend scan: a strong run at a new high is a buy signal; the same run just under the high is "close to a signal"', () => {
    const base = Array.from({ length: 260 }, (_, i) => 50 + i * 0.05), run = Array.from({ length: 20 }, (_, i) => 64 + i * 1.2); // +30% and more in 20 candles
    const atHigh = hits([...base, ...run]);
    for (const id of ['strong-run', 'high-20', 'above-200']) expect(atHigh).toContain(id);
    expect(atHigh).not.toContain('near-high');
    const dipped = hits([...base, ...run, run[run.length - 1] * 0.97]);
    for (const id of ['strong-run', 'near-high', 'above-200']) expect(dipped).toContain(id);
    expect(dipped).not.toContain('high-20');
    expect(hits([...base, ...run, run[run.length - 1] * 0.9])).not.toContain('near-high');
    expect(hits(Array.from({ length: 330 }, (_, i) => 100 + i * 0.1))).not.toContain('strong-run');
  });
  it('gives the numbers for the table', () => {
    const r = screenOne('X', 'Forex', bars(Array.from({ length: 330 }, (_, i) => 100 + i)), 'D', 1e12)!;
    expect(r).toMatchObject({ symbol: 'X', section: 'Forex', close: 429, score: 100 });
    expect(r.changePct).toBeCloseTo(100 / 428, 2); expect(r.rsi).toBeGreaterThan(70); expect(r.atrPct).toBeGreaterThan(0);
  });
  it('filters by every rule or any rule, and throws away rule names it does not know', () => {
    const rows = [{ symbol: 'A', hits: ['above-200', 'high-20'] }, { symbol: 'B', hits: ['above-200'] }, { symbol: 'C', hits: [] }] as ScreenRow[];
    expect(screenFilter(rows, ['above-200', 'high-20']).map((r) => r.symbol)).toEqual(['A']);
    expect(screenFilter(rows, ['above-200', 'high-20'], 'any').map((r) => r.symbol)).toEqual(['A', 'B']);
    expect(screenFilter(rows, []).length).toBe(3);
    expect(cleanRules(['high-20', 'rm -rf', 'high-20', 7])).toEqual(['high-20']); expect(cleanRules('high-20')).toEqual([]);
    expect(new Set(SCREEN_RULES.map((r) => r.id)).size).toBe(SCREEN_RULES.length);
  });
  it('only ever reports rule ids that exist, on a few thousand fake candles', async () => {
    const feed = new MockFeed(); await feed.start();
    const ids = new Set(SCREEN_RULES.map((r) => r.id)), now = Math.floor(Date.now() / 1000);
    for (const tf of ['15m', 'D'] as const) for (const s of ['AUS200', 'US500']) {
      const row = screenOne(s, 'Indices', await feed.history(s, tf, now, 330), tf, now)!;
      expect(row).not.toBeNull(); for (const h of row.hits) expect(ids.has(h)).toBe(true);
      expect(row.hits.includes('above-200') && row.hits.includes('below-200')).toBe(false);
    }
    feed.stop();
  });
});
