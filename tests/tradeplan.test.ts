import { describe, expect, it } from 'vitest';
import { flip, movePart, newPlan, planNow, setMultiple, sizeWords, swingStop } from '../shared/tradeplan';
import { hitTest, planOf, type View } from '../web/src/draw';
import type { Candle, Drawing, Point } from '../shared/types';

const buy: Point[] = [{ time: 0, price: 100 }, { time: 10, price: 98 }, { time: 10, price: 104 }];
const sell: Point[] = [{ time: 0, price: 100 }, { time: 10, price: 102 }, { time: 10, price: 96 }];
const prices = (p: Point[]) => p.map((x) => x.price);
const bar = (time: number, low: number, high: number): Candle => ({ time, open: low, high, low, close: high, volume: 1 });
const draw = (type: 'long' | 'short', points: Point[]): Drawing => ({ id: 'p', owner: 'user', symbol: 'X', type, points, createdTf: '15m' });

describe('dragging a plan', () => {
  it('moving the stop keeps the target at the same multiple of the risk', () => {
    expect(prices(movePart('long', buy, 'stop', 97, 1))).toEqual([100, 97, 106]);
    expect(prices(movePart('short', sell, 'stop', 103, 1))).toEqual([100, 103, 94]);
  });
  it('moving the entry leaves the stop and carries the target', () => {
    expect(prices(movePart('long', buy, 'entry', 101, 1))).toEqual([101, 98, 107]);
    expect(prices(movePart('short', sell, 'entry', 99, 1))).toEqual([99, 102, 93]);
  });
  it('moving the target moves nothing else, and the middle moves everything', () => {
    expect(prices(movePart('long', buy, 'target', 110, 1))).toEqual([100, 98, 110]);
    expect(prices(movePart('short', sell, 'all', 90, 1))).toEqual([90, 92, 86]);
  });
  it('never lets a line cross to the wrong side of the entry', () => {
    for (const [type, pts, wild] of [['long', buy, 150], ['long', buy, 50], ['short', sell, 150], ['short', sell, 50]] as const)
      for (const part of ['entry', 'stop', 'target'] as const) expect(planOf(draw(type, movePart(type, pts, part, wild, 1)))!.valid, `${type} ${part} ${wild}`).toBe(true);
    expect(movePart('long', buy, 'stop', Number.NaN, 1)).toEqual(buy);
  });
  it('sets the target to a multiple, and flips with the same distances', () => {
    expect(prices(setMultiple('long', buy, 3, 1))).toEqual([100, 98, 106]);
    expect(prices(setMultiple('short', sell, 1, 1))).toEqual([100, 102, 98]);
    const f = flip(draw('long', buy)); expect(f.type).toBe('short'); expect(prices(f.points)).toEqual([100, 102, 96]);
  });
});

describe('a new plan', () => {
  it('opens out valid on both sides, at twice the risk', () => {
    const c = Array.from({ length: 20 }, (_, i) => bar(i, 99, 101));
    for (const side of ['long', 'short'] as const) { const p = planOf(draw(side, newPlan(side, 100, 0, c, 900, 2)))!; expect(p.valid).toBe(true); expect(p.rr).toBeCloseTo(2); expect(p.risk).toBeCloseTo(3); }
    expect(planOf(draw('long', newPlan('long', 100, 0, [], 900, 2)))!.valid).toBe(true);
  });
  it('finds the last turning low that still holds, and ignores a broken one', () => {
    const lows = [100, 98, 95, 98, 100, 101, 99, 97, 99, 101, 102], c = lows.map((l, i) => bar(i, l, l + 2));
    expect(swingStop('long', 101, c, 1)).toBeCloseTo(97 - 0.2);
    const broken = [...c, bar(11, 96, 98), bar(12, 98, 100), bar(13, 99, 101)];
    expect(swingStop('long', 101, broken, 1)).toBeCloseTo(96 - 0.2, 0);
    expect(swingStop('long', 90, c, 1)).toBeNull();
    const flipped = c.map((x) => ({ ...x, high: 200 - x.low, low: 200 - x.high })); expect(swingStop('short', 99, flipped, 1)).toBeCloseTo(103.2);
  });
});

describe('what price is doing to it', () => {
  it('says now, waiting, or out of date', () => {
    expect(planNow('long', buy, 100.05).kind).toBe('now');
    expect(planNow('long', buy, 99)).toMatchObject({ kind: 'waits', way: 'rise' }); expect(planNow('long', buy, 101)).toMatchObject({ kind: 'waits', way: 'fall' });
    expect(planNow('long', buy, 97.9).kind).toBe('past-stop'); expect(planNow('long', buy, 104).kind).toBe('past-target');
    expect(planNow('short', sell, 102).kind).toBe('past-stop'); expect(planNow('short', sell, 95).kind).toBe('past-target');
  });
  it('says the size in lots only when the broker gives a lot', () => {
    expect(sizeWords(320000, 100000)).toBe('3.2 lots (320,000 units)'); expect(sizeWords(100000, 100000)).toBe('1 lot (100,000 units)');
    expect(sizeWords(3, 1)).toBe('3 units'); expect(sizeWords(1)).toBe('1 unit');
  });
});

describe('picking a plan up', () => {
  const v: View = { x: (t) => t * 10, y: (p) => (110 - p) * 10, w: 1000, h: 400 }, d = draw('long', [{ time: 0, price: 100 }, { time: 40, price: 98 }, { time: 40, price: 104 }]);
  it('takes any part of a line, the tab at its end, or the middle', () => {
    expect(hitTest([d], v, 200, 101)).toEqual({ id: 'p', point: 0 }); expect(hitTest([d], v, 200, 121)).toEqual({ id: 'p', point: 1 });
    expect(hitTest([d], v, 415, 60)).toEqual({ id: 'p', point: 2 }); expect(hitTest([d], v, 200, 80)).toEqual({ id: 'p', point: null });
    expect(hitTest([d], v, 600, 80)).toBeNull(); expect(hitTest([d], v, 200, 200)).toBeNull();
  });
});
