import { describe, expect, it } from 'vitest';
import { indicatorHit } from '../shared/alerts';

const flat = (n: number, v: number) => new Array<number>(n).fill(v);
describe('indicator alerts', () => {
  it('EMA 20/50 cross fires only on the candle where it crosses', () => {
    const down = Array.from({ length: 80 }, (_, i) => 200 - i); // falling: EMA20 below EMA50
    const series = [...down]; let fired = -1;
    for (let k = 0; k < 60; k++) { series.push(series[series.length - 1] + 3); if (indicatorHit('ema_cross_up', series)) { expect(fired).toBe(-1); fired = k; } }
    expect(fired).toBeGreaterThan(0);
    expect(indicatorHit('ema_cross_down', series)).toBe(false);
  });
  it('RSI cross above a level fires once', () => {
    const series = Array.from({ length: 40 }, (_, i) => 100 + (i % 2 ? 1 : -1)); let count = 0;
    for (let k = 0; k < 20; k++) { series.push(series[series.length - 1] + 2); if (indicatorHit('rsi_above', series, 70)) count++; }
    expect(count).toBe(1);
  });
  it('nothing fires on flat prices or too little data', () => {
    for (const c of ['rsi_above', 'rsi_below', 'ema_cross_up', 'ema_cross_down', 'macd_cross_up', 'macd_cross_down', 'price_above_ema', 'price_below_ema'] as const) { expect(indicatorHit(c, flat(120, 50))).toBe(false); expect(indicatorHit(c, [1, 2])).toBe(false); }
  });
  it('close above an EMA fires on the crossing candle', () => {
    const series = [...Array.from({ length: 70 }, (_, i) => 300 - i)];
    expect(indicatorHit('price_above_ema', series, 20)).toBe(false);
    series.push(series[series.length - 1] + 40);
    expect(indicatorHit('price_above_ema', series, 20)).toBe(true);
  });
});

import { verdictFor } from '../shared/scoring';
describe('AI track record verdict', () => {
  const g = (n: number, rate: number, base: number) => ({ calls: n, ai: { n, rate, win: Math.round(n * rate), loss: n - Math.round(n * rate), neither: 0, untested: 0, pending: 0 }, baseline: { n: n * 50, rate: base, win: 0, loss: 0, neither: 0, untested: 0, pending: 0 } });
  it('refuses to judge small samples', () => { expect(verdictFor(g(12, 0.9, 0.4))).toMatch(/noise/); });
  it('does not claim an edge inside the luck range', () => { expect(verdictFor(g(40, 0.5, 0.45))).toMatch(/No proven edge/); });
  it('reports a clear edge and a clear shortfall', () => { expect(verdictFor(g(400, 0.6, 0.45))).toMatch(/better than random/); expect(verdictFor(g(400, 0.3, 0.45))).toMatch(/WORSE/); });
});

import vp, { profile } from '../shared/indicators/plugins/volume-profile';
describe('volume profile', () => {
  const mk = (low: number, high: number, volume: number, time = 0) => ({ time, open: low, close: high, low, high, volume });
  it('puts the busiest price where the volume was, and the value area around it', () => {
    const p = profile([mk(100, 110, 10), mk(104, 106, 500), mk(104, 106, 500), mk(90, 100, 10)], 20)!;
    expect(p.pocPrice).toBeGreaterThan(104); expect(p.pocPrice).toBeLessThan(106.01);
    expect(p.val).toBeGreaterThanOrEqual(103.9); expect(p.vah).toBeLessThanOrEqual(106.1);
    expect(p.bins.reduce((a, b) => a + b, 0)).toBeCloseTo(1020, 6); // no volume lost or invented
  });
  it('returns nothing for flat or empty data and never looks past the candles given', () => {
    expect(profile([], 10)).toBeNull(); expect(profile([mk(5, 5, 9)], 10)).toBeNull();
    const cs = Array.from({ length: 60 }, (_, i) => mk(100 + i, 102 + i, 5, i * 60));
    const out = vp.compute({ symbol: 'X', tf: '1m', candles: cs, params: { bars: 30, rows: 10, width: 35, color: '#fff', levels: true }, other: () => [], session: { tz: 'UTC', open: '10:00', close: '16:00' } });
    expect(out.boxes!.every((b) => b.from === cs[30].time && b.bottom >= 130 - 1e-9)).toBe(true);
    expect(out.levels!.map((l) => l.label)).toEqual(['POC', 'VAH', 'VAL']);
  });
});

import { finished } from '../shared/timeframes';
import tl, { carryDown, CARRY, choose } from '../shared/indicators/plugins/trendlines';
describe('trend lines match across timeframes', () => {
  // daily candles with a weekend gap: Mon-Fri, then Mon-Fri
  const day = 86400, days = [0, 1, 2, 3, 4, 7, 8, 9, 10, 11].map((d) => ({ time: d * day, open: 1, high: 1, low: 1, close: 1, volume: 1 }));
  it('a carried line passes through the same price at each higher candle, even across a weekend', () => {
    const pts = carryDown(days, { time: 0, price: 100 }, { time: 2 * day, price: 104 }, day);
    expect(pts[0]).toEqual({ time: 0, price: 100 });
    expect(pts.find((p) => p.time === 4 * day)!.price).toBe(108);
    expect(pts.find((p) => p.time === 7 * day)!.price).toBe(110); // Monday is one candle after Friday, not three days
    expect(pts[pts.length - 1]).toEqual({ time: 12 * day, price: 120 });
  });
  it('returns nothing when the anchors are not in the candles, and asks only for higher timeframes', () => {
    expect(carryDown(days, { time: 5, price: 1 }, { time: 2 * day, price: 2 }, day)).toEqual([]);
    expect(tl.needs!({ carry: true }, '15m')).toEqual(['W', 'D']); // weekly and daily only, unless switched off
    expect(tl.needs!({ carry: true, majorOnly: false }, '15m')).toEqual(CARRY);
    expect(tl.needs!({ carry: true }, 'D')).toEqual(['W', 'D']);
    expect(tl.needs!({ carry: true }, 'W')).toEqual(['W']);
    expect(tl.needs!({ carry: false }, '15m')).toEqual([]);
  });
});
describe('which trend lines one chart shows', () => {
  const line = (tf: string, side: string, now: number, start = now) => ({ tf, side, touches: 3, rising: true, dashed: false, anchors: [{ time: 0, price: start }, { time: 50, price: now }], pts: [{ time: 0, price: start }, { time: 100, price: now }], now }) as never;
  const all = [line('W', 'support', 70), line('D', 'resistance', 104), line('4h', 'support', 96), line('4h', 'resistance', 108), line('1h', 'support', 98)], names = (sec: number, l = all) => choose(l, sec, 100, 10).map((x) => `${x.tf} ${x.side}`);
  it('never more than four, the 1-hour ahead of the 4-hour, and a far-off weekly line stays off the 15-minute', () => {
    expect(names(14400, all.slice(0, 4))).toEqual(['W support', 'D resistance', '4h support', '4h resistance']);
    expect(names(3600)).toEqual(['W support', 'D resistance', '1h support', '4h resistance']);
    expect(names(900)).toEqual(['D resistance', '1h support', '4h resistance']);
  });
  it('drops a smaller line that runs along a bigger one, but not one that only crosses it', () => {
    expect(names(3600, [line('D', 'support', 95, 90), line('1h', 'support', 95.5, 90.5)])).toEqual(['D support']);
    expect(names(3600, [line('D', 'support', 95, 90), line('1h', 'support', 95.5, 80)])).toEqual(['D support', '1h support']);
  });
});
describe('the same line on the daily chart and the charts below it', () => {
  it('with the 4-hour and 1-hour lines on: solid from three touches, dashed at two, and the 15-minute never makes one of its own', () => {
    const wave = (touch: number[], sec: number) => Array.from({ length: 160 }, (_, i) => { const near = Math.min(...touch.map((t) => Math.abs(i - t))), o = 100 + 0.2 * i + Math.min(6, near); return { time: i * sec, open: o, close: o + 0.1, high: o + 0.4, low: o - 0.2, volume: 10 }; });
    const session = { tz: 'UTC', open: '10:00', close: '16:00' }, params = { max: 1, carry: true, majorOnly: false, minScore: 0, labels: false, colorW: 'w', colorD: 'd', color4h: '4', color1h: '1' };
    const run = (tf: '15m' | '4h', h4: any[]) => tl.compute({ symbol: 'X', tf, candles: tf === '4h' ? h4 : wave([20, 70, 120], 900), params, other: ((t: string) => (t === '4h' ? h4 : [])) as never, session }).segments!;
    const three = wave([20, 80, 140], 14400), two = wave([20, 120], 14400);
    expect(run('4h', three).length).toBeGreaterThan(0); expect(run('4h', three).every((x) => !x.dashed)).toBe(true);
    const thin = run('4h', two); expect(thin.length).toBeGreaterThan(0); expect(thin.every((x) => x.dashed)).toBe(true); expect(run('15m', two).every((x) => x.dashed && x.noDots)).toBe(true);
    const low = run('15m', three); expect(low.length).toBeGreaterThan(0); expect(low.every((x) => x.noDots)).toBe(true); // only the 4-hour line, carried down
  });
  it('uses a higher candle the moment it has finished, never one still forming', () => {
    const h = [0, 3600, 7200].map((time) => ({ time }));
    expect(finished(h, '1h', [{ time: 10800 }])).toHaveLength(3); // the third hour is over: it counts
    expect(finished(h, '1h', [{ time: 9900 }])).toHaveLength(2); // still inside the third hour
    expect(finished(h, '1h', h)).toHaveLength(2); // the 1-hour chart itself: its last candle is the live one
    expect(finished([], '1h', h)).toEqual([]);
  });
  it('the 15-minute shows both 1-hour lines: rising support and falling resistance', () => {
    // price squeezed between a rising floor and a falling ceiling, touching each in turn
    const h1 = Array.from({ length: 160 }, (_, i) => { const lo = 100 + 0.1 * i, hi = 140 - 0.1 * i, f = (1 - Math.cos((Math.PI * i) / 15)) / 2, o = lo + 0.4 + (hi - lo - 0.8) * f; return { time: i * 3600, open: o, close: o + 0.05, high: o + 0.4, low: o - 0.4, volume: 10 }; });
    const m15 = h1.flatMap((x) => [0, 1, 2, 3].map((q) => ({ ...x, time: x.time + q * 900 })));
    const s = tl.compute({ symbol: 'X', tf: '15m', candles: m15, params: { max: 1, carry: true, majorOnly: false, minScore: 0, labels: false, colorW: 'w', colorD: 'd', color4h: '4', color1h: '1' }, other: ((t: string) => (t === '1h' ? h1 : [])) as never, session: { tz: 'UTC', open: '10:00', close: '16:00' } }).segments!;
    const named = s.filter((x) => x.label === '1h trend'); expect(named.map((x) => x.color)).toEqual(['1', '1']); // both sides, in the 1-hour colour
    const slope = (x: (typeof s)[number]) => Math.sign(x.to.price - x.from.price); expect(named.map(slope).sort()).toEqual([-1, 1]);
  });
  it('the daily chart shows the line that lower charts carry down, at the same prices', () => {
    const day = 86400;
    // a steady rise that comes back to the same rising line every 20 days: a clean line with many touches
    const D = Array.from({ length: 200 }, (_, i) => { const o = 100 + 0.5 * i + 6 * Math.abs(Math.sin((Math.PI * i) / 20)); return { time: i * day, open: o, close: o + 0.1, high: o + 0.4, low: o - 0.2, volume: 10 }; });
    const H = D.flatMap((d) => Array.from({ length: 24 }, (_, h) => ({ ...d, time: d.time + h * 3600 })));
    const params = { max: 2, carry: true, carryMax: 1, minScore: 0, labels: false, colorW: 'w', colorD: 'd', color4h: '4', color1h: '1' }, session = { tz: 'UTC', open: '10:00', close: '16:00' };
    const other = (t: string) => (t === 'D' ? D : []);
    const onD = tl.compute({ symbol: 'X', tf: 'D', candles: D.slice(-120), params, other: other as never, session }).segments!;
    const onH = tl.compute({ symbol: 'X', tf: '1h', candles: H.slice(-300), params, other: other as never, session }).segments!.filter((s) => s.noDots);
    expect(onH.length).toBeGreaterThan(0); // the made-up data has a clear daily line
    const first = onD[0], slope = (first.to.price - first.from.price) / ((first.to.time - first.from.time) / day);
    expect([onH[0].from.time, onH[0].from.price]).toEqual([first.from.time, first.from.price]);
    expect(onH.length).toBeGreaterThan(5);
    for (const s of onH) expect(s.from.price).toBeCloseTo(first.from.price + slope * ((s.from.time - first.from.time) / day), 6);
  });
});
