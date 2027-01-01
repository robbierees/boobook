// The trend-following pack: each rule checked on hand-made prices where the right answer is obvious.
import { describe, expect, it } from 'vitest';
import type { Candle } from '../shared/types';
import { bandBreakout, linreg, percentTrail, ribbon, RIBBON_FAST, RIBBON_SLOW, spread, trendFilter, trendScore } from '../shared/indicators/trend';
import { defaultParams } from '../shared/indicators/api';
import bandP from '../shared/indicators/plugins/band-breakout';
import filterP from '../shared/indicators/plugins/trend-filter';
import ribbonP from '../shared/indicators/plugins/ma-ribbon';
import scoreP from '../shared/indicators/plugins/trend-score';

const bars = (closes: number[]): Candle[] => closes.map((c, i) => ({ time: i * 900, open: closes[i - 1] ?? c, high: Math.max(c, closes[i - 1] ?? c) + 0.5, low: Math.min(c, closes[i - 1] ?? c) - 0.5, close: c, volume: 1 }));
const run = (p: any, candles: Candle[], over = {}) => p.compute({ symbol: 'X', tf: '15m', candles, params: { ...defaultParams(p), ...over }, other: () => [], session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } });

describe('trend-following pack', () => {
  it('spread is the standard deviation of the last N values', () => {
    const s = spread([2, 4, 4, 4, 5, 5, 7, 9], 8);
    expect(s[6]).toBeNaN(); expect(s[7]).toBeCloseTo(2, 10);
  });

  it('trend filter: up while the close is above the long average, and the buffer stops it flipping on a touch', () => {
    const up = bars(Array.from({ length: 60 }, (_, i) => 100 + i)), f = trendFilter(up, 20);
    expect(f[18].value).toBeNaN(); expect(f[19].value).toBeCloseTo(109.5, 10); expect(f.at(-1)!.dir).toBe(1);
    const turn = bars([...Array.from({ length: 40 }, (_, i) => 100 + i), ...Array.from({ length: 30 }, (_, i) => 139 - i * 3)]);
    const t = trendFilter(turn, 20);
    expect(t[39].dir).toBe(1); expect(t.at(-1)!.dir).toBe(-1);
    const flipAt = t.findIndex((x, i) => i > 39 && x.dir === -1);
    expect(turn[flipAt].close).toBeLessThan(t[flipAt].value); expect(turn[flipAt - 1].close).toBeGreaterThanOrEqual(t[flipAt - 1].value);
    // a close 1% under the line does not flip a filter with a 2% buffer
    const flat = bars([...Array(30).fill(100), 99.2, 99.2, 99.2]);
    expect(trendFilter(flat, 20).at(-1)!.dir).toBe(-1);
    expect(trendFilter(flat, 20, 'sma', 2).at(-1)!.dir).toBe(1);
    const marks = run(filterP, turn, { period: 20 }).marks;
    expect(marks.map((m: any) => m.text)).toEqual(['Trend down']); expect(marks[0].time).toBe(turn[flipAt].time);
  });

  it('ribbon: twelve averages, the quick group above the slow group in a steady rise', () => {
    const c = bars(Array.from({ length: 150 }, (_, i) => 100 + i * 0.5));
    const q = ribbon(c, RIBBON_FAST), s = ribbon(c, RIBBON_SLOW);
    expect(q.length + s.length).toBe(12);
    expect(Math.min(...q.map((v) => v.at(-1)!))).toBeGreaterThan(Math.max(...s.map((v) => v.at(-1)!)));
    expect(s[5][58]).toBeNaN(); expect(Number.isFinite(s[5][59])).toBe(true);
    const out = run(ribbonP, c);
    expect(out.lines.length).toBe(12); expect(new Set(out.lines.map((l: any) => l.name)).size).toBe(12);
  });

  it('band breakout: starts on a close through the far band, ends on a close back through the near band, and ignores the wicks', () => {
    const wobble = Array.from({ length: 40 }, (_, i) => 100 + (i % 2 ? 1 : -1));
    const closes = [...wobble, 110, 112, 114, 116, 118, 120, 119, 100, 95];
    const c = bars(closes); c[30].high = 150; // a spike that does not close up there is not a breakout
    const b = bandBreakout(c, 20, 3, 1);
    expect(b.upper[39]).toBeCloseTo(103, 10); expect(b.lower[39]).toBeCloseTo(99, 10);
    expect(b.events.map((e) => [e.i, e.kind])).toEqual([[40, 'start-up'], [48, 'end-up']]);
    expect(b.state.slice(38, 49)).toEqual([0, 0, 1, 1, 1, 1, 1, 1, 1, 1, 0]); // the fall to 100 is still above the near band, the close at 95 is not
    expect(c[47].close).toBeGreaterThan(b.lower[47]); expect(c[48].close).toBeLessThan(b.lower[48]);
    expect(run(bandP, c, { period: 20 }).marks.map((m: any) => m.text)).toEqual(['Up-trend starts']); // the last candle has not closed yet, so its mark waits
    expect(run(bandP, bars([...closes, 94]), { period: 20 }).marks.map((m: any) => [m.time, m.text, m.above])).toEqual([[40 * 900, 'Up-trend starts', false], [48 * 900, 'Up-trend ends', true]]);
    // the mirror side only when asked for
    const down = bars([...wobble, 90, 88, 86, 100, 104]);
    expect(bandBreakout(down, 20, 3, 1).events).toEqual([]);
    expect(bandBreakout(down, 20, 3, 1, true).events.map((e) => e.kind)).toEqual(['start-down', 'end-down']);
    expect(run(bandP, down, { period: 20, shorts: true }).lines.length).toBe(5);
  });

  it('percentage trailing stop: only ever tightens, and flips on a close through it', () => {
    const c = bars([100, 110, 120, 115, 109, 107, 100, 90, 95, 99.1]);
    const t = percentTrail(c, 10);
    expect(t.map((x) => +x.value.toFixed(2))).toEqual([90, 99, 108, 108, 108, 117.7, 110, 99, 99, 89.19]);
    expect(t.map((x) => x.dir)).toEqual([1, 1, 1, 1, 1, -1, -1, -1, -1, 1]);
  });

  it('straight-line fit: exact on a straight line, with the right slope', () => {
    const r = linreg(Array.from({ length: 30 }, (_, i) => 50 + 2 * i), 10);
    expect(r.value[8]).toBeNaN(); expect(r.value[29]).toBeCloseTo(108, 8); expect(r.slope[29]).toBeCloseTo(2, 8);
    expect(linreg(Array.from({ length: 30 }, (_, i) => 50 - i), 10).slope[29]).toBeCloseTo(-1, 8);
  });

  it('trend score: 100 in a steady rise, 0 in a steady fall, and always one of six values', () => {
    const up = bars(Array.from({ length: 200 }, (_, i) => 100 + i)), dn = bars(Array.from({ length: 200 }, (_, i) => 400 - i));
    expect(trendScore(up, 20, 60, 40).at(-1)).toBe(100); expect(trendScore(dn, 20, 60, 40).at(-1)).toBe(0);
    expect(trendScore(up, 20, 60, 40)[50]).toBeNaN();
    const mixed = bars(Array.from({ length: 300 }, (_, i) => 100 + 10 * Math.sin(i / 9) + i * 0.02));
    for (const v of trendScore(mixed, 20, 60, 40)) if (Number.isFinite(v)) expect([0, 20, 40, 60, 80, 100]).toContain(v);
    const out = run(scoreP, up, { fast: 20, slow: 60, look: 40 });
    expect(out.guides).toEqual([20, 80]); expect(out.lines[0].pane).toBe('sub');
  });
});
