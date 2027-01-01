// Our own three indicators: Trend agreement, Held levels and Day stretch. Made-up candles only.
import { describe, expect, it } from 'vitest';
import trend from '../shared/indicators/plugins/trend-agreement';
import held from '../shared/indicators/plugins/held-levels';
import stretch from '../shared/indicators/plugins/day-stretch';
import { defaultParams, type IndicatorPlugin } from '../shared/indicators/api';
import { scoredZones, stretchRank } from '../shared/engine/boobook';
import { TF_SECONDS } from '../shared/timeframes';
import type { Candle, Tf } from '../shared/types';

const T0 = Date.UTC(2024, 0, 1) / 1000;
let seed = 5; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const m15: Candle[] = []; { let p = 100; for (let i = 0; i < 96 * 120; i++) { const open = p; p += (rnd() - 0.5) * 0.4 + 0.08 * Math.sin(i / 900); m15.push({ time: T0 + i * 900, open, close: p, high: Math.max(open, p) + rnd() * 0.1, low: Math.min(open, p) - rnd() * 0.1, volume: 1 }); } }
const build = (c: Candle[], tf: Tf) => { const s = TF_SECONDS[tf], out: Candle[] = []; for (const x of c) { const t = Math.floor(x.time / s) * s, l = out[out.length - 1]; if (l?.time === t) { l.high = Math.max(l.high, x.high); l.low = Math.min(l.low, x.low); l.close = x.close; } else out.push({ ...x, time: t }); } return out; };
/** The chart as it stood when `n` 15-minute candles existed, the last of them still forming. */
const at = (p: IndicatorPlugin, tf: Tf, n: number, noToday = false) => { const c = m15.slice(0, n); return p.compute({ symbol: 'X', tf, candles: build(c, tf), params: defaultParams(p), session: { tz: 'UTC', open: '00:00', close: '23:59' }, other: (t) => { const o = build(c, t); return noToday && t === 'D' ? o.slice(0, -1) : o; } }); };
const colours = (n: number) => { const m = new Map<number, string>(); for (const l of at(trend, '1h', n).lines!) for (const q of l.points) m.set(q.time, `${l.title} ${q.value.toFixed(6)}`); return m; };

describe('our own indicators', () => {
  it('Trend agreement never recolours a closed candle', () => {
    const late = colours(96 * 118), seenTitles = new Set<string>(); let n = 0;
    for (let k = 96 * 60; k < 96 * 117; k += 331) { const now = colours(k), times = [...now.keys()].sort((a, b) => a - b).slice(-12, -1); for (const t of times) { expect(late.get(t)).toBe(now.get(t)); seenTitles.add(late.get(t)!.replace(/ [\d.-]+$/, '')); n++; } }
    expect(n).toBeGreaterThan(100); expect([...seenTitles].sort()).toEqual(['All down', 'All up', 'No agreement']);
  });
  it('Held levels do not move while a candle is still forming, and the record adds up', () => {
    const a = at(held, '15m', 96 * 100 + 1).boxes!, b = at(held, '15m', 96 * 100 + 9).boxes!; expect(a.length).toBeGreaterThan(0); expect(a.length).toBeLessThanOrEqual(4); expect(new Set(b.map((x) => x.label))).toEqual(new Set(a.map((x) => x.label)));
    for (const z of scoredZones(build(m15, '4h'), '4h')) { expect(z.top).toBeGreaterThan(z.bottom); expect(z.score).toBe(Math.round((100 * (z.held + 1)) / (z.held + z.broke + 2))); }
  });
  it('Held levels count closes, not touches', () => {
    const c: Candle[] = [], bar = (close: number, low = close - 0.5, high = close + 0.5) => c.push({ time: T0 + c.length * 86400, open: close, close, low, high, volume: 1 });
    for (let k = 0; k < 6; k++) { for (const x of [110, 108, 106, 104, 102]) bar(x); bar(101.2, 100); for (const x of [102, 104, 106, 108, 110, 112]) bar(x); } // six dips to 100, each closing back above
    const z = scoredZones(c, 'D').find((x) => x.bottom <= 100 && x.top >= 100)!; expect(z.broke).toBe(0); expect(z.held).toBe(6);
    for (const x of [108, 104, 100, 96, 92, 90]) bar(x); expect(scoredZones(c, 'D').find((x) => x.bottom <= 100 && x.top >= 100)!.broke).toBe(1);
  });
  it('Day stretch is the share of the last 60 days that had moved less by the same hour', () => {
    const n = 96 * 100 + 4 * 10, pts = at(stretch, '15m', n).lines![0].points, h = build(m15.slice(0, n), '1h'), day = (d: number) => h.slice(d * 24, d * 24 + 24), move = (d: number, k: number) => day(d)[k].close - day(d)[0].open;
    const k = 7, past = Array.from({ length: 60 }, (_, i) => move(40 + i, k)), less = past.filter((x) => Math.abs(x) < Math.abs(move(100, k))).length, want = Math.sign(move(100, k)) * 100 * less / 60;
    expect(pts.find((q) => q.time === T0 + 100 * 86400 + k * 3600 + 2700)!.value).toBeCloseTo(want, 6); expect(stretchRank(-3, [1, -2, 2, -5])).toBe(-75);
  });
  it('Day stretch reads the same when the running daily candle is not handed over, and never changes afterwards', () => {
    const n = 96 * 100 + 4 * 10, a = at(stretch, '15m', n).lines![0].points, b = at(stretch, '15m', n, true).lines![0].points; expect(b.slice(-20)).toEqual(a.slice(-20));
    const late = new Map(at(stretch, '15m', 96 * 104).lines![0].points.map((q) => [q.time, q.value])); for (const q of a.slice(-40, -1)) expect(late.get(q.time)).toBeCloseTo(q.value, 9);
    expect(at(stretch, 'D', n).lines).toBeUndefined();
  });
  it('none of them claims to predict', () => { for (const p of [trend, held, stretch]) expect(p.about).toMatch(/does not predict|not a forecast/); });
});
