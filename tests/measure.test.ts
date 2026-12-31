import { describe, expect, it } from 'vitest';
import { hitTest, measureOf, segments, spanText, type View } from '../web/src/draw';
import { TOOL } from '../shared/drawtools';
import type { Drawing } from '../shared/types';

const v: View = { x: (t) => t, y: (p) => 1000 - p, w: 800, h: 600 };
const ruler = (a: [number, number], b: [number, number]): Drawing => ({ id: 'm', owner: 'user', symbol: 'X', type: 'measure', points: [{ time: a[0], price: a[1] }, { time: b[0], price: b[1] }], createdTf: '15m' });

describe('the measuring ruler', () => {
  it('needs two clicks', () => expect(TOOL.measure.n).toBe(2));
  it('works out the change, the per cent and the time, up and down', () => {
    const up = measureOf(ruler([100, 200], [1000, 250]))!;
    expect(up.change).toBe(50); expect(up.pct).toBeCloseTo(25, 6); expect(up.seconds).toBe(900); expect(up.up).toBe(true);
    const down = measureOf(ruler([100, 200], [50, 150]))!;
    expect(down.change).toBe(-50); expect(down.pct).toBeCloseTo(-25, 6); expect(down.seconds).toBe(-50); expect(down.up).toBe(false);
    expect(measureOf({ ...ruler([1, 1], [2, 2]), type: 'trend' })).toBeNull();
  });
  it('writes time spans in plain words', () => {
    expect(spanText(45 * 60)).toBe('45m');
    expect(spanText(3 * 3600 + 5 * 60)).toBe('3h 5m');
    expect(spanText(2 * 86400 + 6 * 3600)).toBe('2d 6h');
    expect(spanText(-(15 * 86400))).toBe('2w 1d');
  });
  it('is a box you can grab by an edge, a corner or its inside', () => {
    const d = ruler([100, 200], [300, 400]);
    expect(segments(d, v)).toHaveLength(4);
    expect(hitTest([d], v, 100, 800)).toEqual({ id: 'm', point: 0 });
    expect(hitTest([d], v, 300, 600)).toEqual({ id: 'm', point: 1 });
    expect(hitTest([d], v, 200, 700)).toEqual({ id: 'm', point: null });
    expect(hitTest([d], v, 500, 100)).toBeNull();
  });
});
