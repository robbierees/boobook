import { describe, expect, it } from 'vitest';
import { withLiveBar } from '../shared/timeframes';
import type { Candle } from '../shared/types';

const bar = (time: number, close: number): Candle => ({ time, open: close, high: close + 1, low: close - 1, close, volume: 1 });
const DAY = 86400;

describe('today\'s candle is on the end of history from the start', () => {
  const hist = [bar(1 * DAY, 10), bar(2 * DAY, 11), bar(3 * DAY, 12)];

  it('adds the forming candle when history stops at the last finished one', () => {
    const out = withLiveBar(hist, bar(4 * DAY, 13), 99 * DAY, 500);
    expect(out.map((c) => c.time)).toEqual([1 * DAY, 2 * DAY, 3 * DAY, 4 * DAY]);
    expect(out[3].close).toBe(13);
    expect(hist).toHaveLength(3); // the original list is not changed
  });

  it('replaces the last candle when history already has the same one', () => {
    const out = withLiveBar(hist, bar(3 * DAY, 12.5), 99 * DAY, 500);
    expect(out).toHaveLength(3);
    expect(out[2].close).toBe(12.5);
  });

  it('keeps to the number of candles asked for', () => {
    expect(withLiveBar(hist, bar(4 * DAY, 13), 99 * DAY, 3).map((c) => c.time)).toEqual([2 * DAY, 3 * DAY, 4 * DAY]);
  });

  it('never adds a candle at or after the requested end, an older one, or one onto nothing', () => {
    expect(withLiveBar(hist, bar(4 * DAY, 13), 4 * DAY, 500)).toBe(hist);   // scrolling back in time
    expect(withLiveBar(hist, bar(2 * DAY, 99), 99 * DAY, 500)).toBe(hist);  // stale live candle
    expect(withLiveBar([], bar(4 * DAY, 13), 99 * DAY, 500)).toEqual([]);
    expect(withLiveBar(hist, undefined, 99 * DAY, 500)).toBe(hist);
  });
});
