import { describe, expect, it } from 'vitest';
import { magnet, SNAPS, snapTo } from '../shared/magnet';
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
  it('takes the real peak, not the ordinary candle beside it', () => {
    const k = c.map((q, i) => ({ ...q, high: [60, 66, 74, 66, 60][i - 8] ?? 60 })), near = (x: number, y: number) => tap(x, y, [], 14, k);
    expect(near(105, 27)).toEqual({ time: 600, price: 74 }); expect(near(110, 34)).toEqual({ time: 660, price: 66 }); // right on the smaller one is still the smaller one
  });
  it('a level running past does not pull a line off a candle tip', () => { expect(tap(102, 22, [83])).toEqual({ time: 600, price: 80 }); expect(tap(150, 12, [90])).toEqual({ time: 900, price: 90 }); });
  it('never lands further away than its reach', () => { for (let x = 0; x < 190; x += 7) for (let y = 0; y < 100; y += 3) { const p = tap(x, y, [90, 33]); const d = p.time === Math.round(x / 10) * 60 ? Math.min(Math.hypot(v.x(p.time) - x, v.y(p.price) - y), Math.abs(v.y(p.price) - y)) : Math.hypot(v.x(p.time) - x, v.y(p.price) - y); expect(d).toBeLessThanOrEqual(14.001); } });
  it('snaps only to what the chart shows', () => { const on = (x: number, y: number, style: string) => magnet({ time: 600, price: 100 - y }, x, y, c, [], v, 14, snapTo(style)); expect(on(100, 22, 'line')).toEqual({ time: 600, price: 78 }); expect(on(100, 45, 'line')).toEqual({ time: 600, price: 52 }); expect(on(100, 22, 'heikin').price).toBe(80); expect(on(100, 48, 'candles').price).toBe(52); });
  it('never for plans or notes', () => { for (const t of ['long', 'short', 'text', 'cursor']) expect(SNAPS).not.toContain(t); });
});
