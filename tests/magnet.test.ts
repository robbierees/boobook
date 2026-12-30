import { describe, expect, it } from 'vitest';
import { magnet, SNAPS } from '../shared/magnet';
import type { Candle } from '../shared/types';

// ten pixels a candle, one pixel a point of price (price 100 is at y = 0, going down)
const c: Candle[] = Array.from({ length: 20 }, (_, i) => ({ time: i * 60, open: 50, high: 60, low: 40, close: 52, volume: 1 })); c[10] = { ...c[10], high: 80, low: 20 };
const v = { x: (t: number) => (t / 60) * 10, y: (p: number) => 100 - p };
const tap = (x: number, y: number, levels: number[] = [], reach = 14, candles = c) => magnet({ time: Math.round(x / 10) * 60, price: 100 - y }, x, y, candles, levels, v, reach);

describe('the magnet', () => {
  it('pulls a near miss on to the high or the low of the candle', () => { expect(tap(102, 25)).toEqual({ time: 600, price: 80 }); expect(tap(97, 74)).toEqual({ time: 600, price: 20 }); });
  it('reaches a neighbouring candle when the tap landed one across', () => expect(tap(109, 18)).toEqual({ time: 600, price: 80 }));
  it('leaves a tap in open space alone', () => expect(tap(150, 5)).toEqual({ time: 900, price: 95 }));
  it('a finger gets more reach than a mouse', () => { expect(tap(150, 20)).toEqual({ time: 900, price: 80 }); expect(tap(150, 20, [], 26)).toEqual({ time: 900, price: 60 }); });
  it('a high wins a near tie with a close', () => { const k = [{ ...c[0], open: 30, close: 57, high: 60, low: 20 }]; expect(tap(0, 42, [], 14, k)).toEqual({ time: 0, price: 60 }); });
  it('snaps to a support or resistance line and keeps the time', () => { expect(tap(150, 6, [90])).toEqual({ time: 900, price: 90 }); expect(tap(150, 40, [90])).toEqual({ time: 900, price: 60 }); });
  it('works past the last candle and with no candles', () => { expect(tap(400, 12, [90])).toEqual({ time: 2400, price: 90 }); expect(tap(10, 10, [], 14, [])).toEqual({ time: 60, price: 90 }); });
  it('never for plans or notes', () => { for (const t of ['long', 'short', 'text', 'cursor']) expect(SNAPS).not.toContain(t); });
});
