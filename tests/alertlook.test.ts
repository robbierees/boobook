import { describe, expect, it } from 'vitest';
import { alertsWaiting } from '../server/watch';
import { alertReady, hasRoom, needsOf, roomAhead } from '../shared/wake';
import type { Candle } from '../shared/types';

const a = (symbol: string, triggeredAt: number, owner = 'ai') => ({ symbol, owner, active: false, triggeredAt });
const c = (time: number, close: number, wide = 1): Candle => ({ time, open: close, high: close + wide, low: close - wide, close, volume: 1 });
describe("AI looks started by its own alerts", () => {
  it('looks at one market once an hour at most, and does not hold up other markets', () => {
    const looked = new Map([['DIS', 1020]]), names = (l: any[], now: number) => alertsWaiting(l, looked, now).map((x) => x.symbol);
    expect(names([a('DIS', 1010)], 9000)).toEqual([]);                          // that touch has had its look
    expect(names([a('DIS', 1200), a('AUS200', 1205)], 1210)).toEqual(['AUS200']); // a second touch minutes later waits
    expect(names([a('DIS', 1200)], 1020 + 3600)).toEqual(['DIS']);
    expect(names([a('X', 1000)], 1000 + 8 * 3600 + 1)).toEqual([]);              // waited too long
  });
  it("ignores the user's own alerts and ones not touched yet", () => {
    expect(alertsWaiting([a('DIS', 1010, 'user'), { ...a('DIS', 1010), active: true }], new Map(), 1100)).toEqual([]);
  });
  it('reads what the AI was waiting for, from what it said or from its note', () => {
    expect(needsOf({ needs: 'close_below', note: 'a 15m close above' })).toBe('close_below');
    expect(needsOf({ note: 'Check for a 15m close back above 2687.3 that holds' })).toBe('close_above');
    expect(needsOf({ note: 'has a 15m candle closed above the zone and held it' })).toBe('close_above');
    expect(needsOf({ note: 'check for a sweep or rejection with a 15m/1h close back below' })).toBe('close_below');
    expect(needsOf({ note: 'rejected (15m close back down)' })).toBe('close_below');
    expect(needsOf({ note: 'dip into support: check for a hold and turn' })).toBe('candle_done');
    expect(needsOf({ note: 'watch for news close by' })).toBe('candle_done');
  });
  it('waits for the candle to close where it was asked to: a spike through the level is not enough', () => {
    const al = { price: 136.01, needs: 'close_above' as const, triggeredAt: 9500 }; // touched during the 9000 candle
    expect(alertReady(al, [c(8100, 136.5)], 9700)).toBe('wait');                       // that candle closed before the touch
    expect(alertReady(al, [c(8100, 135), c(9000, 135.8)], 9910)).toBe('wait');         // spiked, closed back under
    expect(alertReady(al, [c(9000, 135.8), c(9900, 136.2)], 10810)).toBe('look');      // the next one closed above
    expect(alertReady({ ...al, needs: 'close_below' }, [c(9000, 135.8)], 9910)).toBe('look');
    expect(alertReady({ ...al, needs: 'candle_done' }, [c(9000, 135.8)], 9910)).toBe('look');
    expect(alertReady(al, [c(9900, 137)], 9500 + 8 * 3600 + 1)).toBe('drop');
    expect(alertReady(al, [], 9910)).toBe('wait');
  });
  it('measures clear room to the first level in the way, in hourly candles', () => {
    const h1 = Array.from({ length: 40 }, (_, i) => c(i * 3600, 100)), ref = (side: 'support' | 'resistance', bottom: number, top: number) => ({ kind: 'zone' as const, tf: '1h' as const, side, top, bottom, label: '' }); // each candle is 2 tall
    expect(roomAhead([ref('resistance', 103, 104), ref('resistance', 101, 101.5), ref('support', 99.5, 99.8)], h1, 100, true)).toBeCloseTo(0.5);
    expect(roomAhead([ref('resistance', 99, 101)], h1, 100, true)).toBe(0);           // standing inside it
    expect(roomAhead([ref('resistance', 98, 99)], h1, 100, true)).toBe(null);         // already through it
    expect(roomAhead([ref('support', 95, 96)], h1, 100, false)).toBeCloseTo(2);
    expect([0.5, 1, null, undefined].map(hasRoom)).toEqual([false, true, true, true]);
  });
});
