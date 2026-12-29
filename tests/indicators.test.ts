import { describe, expect, it } from 'vitest';
import { atr, ema, mapToChart, rsi } from '../shared/indicators/math';
import { aggregate } from '../shared/timeframes';
import { MockFeed } from '../server/feed/mock';
import type { Candle, Tf } from '../shared/types';
import type { IndicatorPlugin } from '../shared/indicators/api';
import { defaultParams } from '../shared/indicators/api';
import emaP from '../shared/indicators/plugins/ema';
import atrP from '../shared/indicators/plugins/atr';
import rsiP from '../shared/indicators/plugins/rsi';
import vwapP from '../shared/indicators/plugins/vwap';
import prevP from '../shared/indicators/plugins/prev-levels';
import firstP from '../shared/indicators/plugins/first-hour';
import smaP from '../shared/indicators/plugins/sma';
import hullP, { hull } from '../shared/indicators/plugins/hull';
import donchianP from '../shared/indicators/plugins/donchian';
import keltnerP from '../shared/indicators/plugins/keltner';
import supertrendP, { supertrend } from '../shared/indicators/plugins/supertrend';
import trendFilterP from '../shared/indicators/plugins/trend-filter';
import maRibbonP from '../shared/indicators/plugins/ma-ribbon';
import bandBreakoutP from '../shared/indicators/plugins/band-breakout';
import percentTrailP from '../shared/indicators/plugins/percent-trail';
import linregTrendP from '../shared/indicators/plugins/linreg-trend';
import trendScoreP from '../shared/indicators/plugins/trend-score';
import ichimokuP from '../shared/indicators/plugins/ichimoku';
import pivotsP, { pivots } from '../shared/indicators/plugins/pivots';
import stochasticP, { stochastic } from '../shared/indicators/plugins/stochastic';
import adxP, { adx } from '../shared/indicators/plugins/adx';
import cciP, { cci } from '../shared/indicators/plugins/cci';
import williamsP from '../shared/indicators/plugins/williams-r';
import { sma, wma, highest, lowest } from '../shared/indicators/math';
import gapP from '../shared/indicators/plugins/gap';

const session = { tz: 'Australia/Sydney', open: '10:00', close: '16:00' };
const NOW = Date.UTC(2026, 10, 13, 4, 2) / 1000; // Fri 13 Nov 2026, inside the ASX session

const feeds = new Map<number, MockFeed>();
async function data(tf: Tf, count: number, now = NOW) {
  let f = feeds.get(now);
  if (!f) { f = new MockFeed(); f.now = () => now; feeds.set(now, f); }
  return f.history('AUS200', tf, now + 86400, count);
}

describe('indicator maths', () => {
  it('EMA matches a hand calculation', () => {
    const v = ema([1, 2, 3, 4, 5, 6], 3); // seed = average of first 3 = 2, k = 0.5
    expect(v.slice(0, 2).every(Number.isNaN)).toBe(true);
    expect(v.slice(2)).toEqual([2, 3, 4, 5]);
  });
  it('RSI is 100 for a straight rise, 0 for a straight fall, 50 for equal ups and downs', () => {
    expect(rsi([1, 2, 3, 4, 5, 6, 7, 8], 5).at(-1)).toBe(100);
    expect(rsi([8, 7, 6, 5, 4, 3, 2, 1], 5).at(-1)).toBe(0);
    expect(rsi([10, 11, 10, 11, 10, 11, 10], 6).at(-1)).toBeCloseTo(50, 5);
  });
  it('ATR equals the range when every candle has the same range and no gaps', () => {
    const c: Candle[] = Array.from({ length: 30 }, (_, i) => ({ time: i * 300, open: 100, high: 102, low: 98, close: 100, volume: 1 }));
    expect(atr(c, 14).at(-1)).toBeCloseTo(4, 10);
    expect(Number.isNaN(atr(c, 14)[13])).toBe(true);
  });
});

describe('public indicator maths', () => {
  const flat = (n: number, f: (i: number) => Partial<Candle>): Candle[] => Array.from({ length: n }, (_, i) => ({ time: i * 300, open: 100, high: 101, low: 99, close: 100, volume: 1, ...f(i) }));
  it('SMA, WMA, highest and lowest match hand calculations', () => {
    expect(sma([1, 2, 3, 4, 5], 3).slice(2)).toEqual([2, 3, 4]);
    expect(wma([1, 2, 3], 3)[2]).toBeCloseTo((1 * 1 + 2 * 2 + 3 * 3) / 6, 10);
    expect(highest([1, 5, 2, 3], 2).slice(1)).toEqual([5, 5, 3]);
    expect(lowest([4, 1, 2, 3], 2).slice(1)).toEqual([1, 1, 2]);
  });
  it('Hull average hugs a straight line far closer than a plain average does', () => {
    const line = Array.from({ length: 60 }, (_, i) => 100 + i * 2);
    // by hand for length 16 on a slope of 2: it trails the line by two thirds of a candle (4/3 points); a plain average trails by 7.5 candles (15 points)
    expect(hull(line, 16).at(-1)).toBeCloseTo(218 - 4 / 3, 6);
    expect(sma(line, 16).at(-1)).toBeCloseTo(218 - 15, 6);
  });
  it('classic pivots match the textbook formulas', () => {
    const v = pivots(110, 90, 100);
    expect(v).toEqual({ P: 100, R1: 110, S1: 90, R2: 120, S2: 80, R3: 130, S3: 70 });
  });
  it('Stochastic is 100 at the top of the range and 0 at the bottom', () => {
    const up = flat(30, (i) => ({ high: 100 + i, low: 99 + i, close: 100 + i }));
    expect(stochastic(up, 14, 1, 3).k.at(-1)).toBe(100);
    const down = flat(30, (i) => ({ high: 201 - i, low: 200 - i, close: 200 - i }));
    expect(stochastic(down, 14, 1, 3).k.at(-1)).toBe(0);
  });
  it('ADX is high in a steady trend with +DI above -DI, and CCI is zero when price never moves', () => {
    const up = flat(80, (i) => ({ open: 100 + i, high: 101.5 + i, low: 99.5 + i, close: 101 + i }));
    const v = adx(up, 14);
    expect(v.adx.at(-1)!).toBeGreaterThan(90);
    expect(v.plus.at(-1)!).toBeGreaterThan(v.minus.at(-1)!);
    expect(cci(flat(40, () => ({})), 20).at(-1)).toBe(0);
  });
  it('Supertrend sits below price in a rise, above it in a fall, and flips when price breaks through', () => {
    const rise = flat(60, (i) => ({ open: 100 + i, high: 101 + i, low: 99 + i, close: 100.5 + i }));
    const r = supertrend(rise, 10, 3).at(-1)!;
    expect(r.dir).toBe(1); expect(r.value).toBeLessThan(rise.at(-1)!.close);
    const turn = [...rise, ...flat(40, (i) => ({ time: (60 + i) * 300, open: 160 - i * 3, high: 161 - i * 3, low: 157 - i * 3, close: 157.5 - i * 3 }))];
    const t = supertrend(turn, 10, 3).at(-1)!;
    expect(t.dir).toBe(-1); expect(t.value).toBeGreaterThan(turn.at(-1)!.close);
  });
});

describe('indicators never repaint closed bars', () => {
  const plugins: [IndicatorPlugin, Record<string, unknown>][] = [
    [emaP, {}], [emaP, { source: '15m' }], [emaP, { source: '1h' }], [atrP, {}], [rsiP, {}], [vwapP, {}], [prevP, {}], [firstP, {}], [gapP, {}],
    [trendFilterP, {}], [trendFilterP, { buffer: 0.2 }], [maRibbonP, {}], [bandBreakoutP, { period: 40, enter: 2, shorts: true }], [percentTrailP, { pct: 1 }], [linregTrendP, {}], [trendScoreP, { fast: 20, slow: 60, look: 40 }],
    [smaP, {}], [hullP, {}], [donchianP, {}], [keltnerP, {}], [supertrendP, {}], [ichimokuP, {}], [pivotsP, {}], [stochasticP, {}], [adxP, {}], [cciP, {}], [williamsP, {}],
  ];
  for (const tf of ['5m', '15m', '1h'] as Tf[]) {
    for (const [plugin, over] of plugins) {
      it(`${plugin.id}${over.source ? ' on ' + over.source : ''} @ ${tf}: values on finished candles do not change as new candles arrive`, async () => {
        const params = { ...defaultParams(plugin), ...over } as Record<string, number | string | boolean>;
        const need = plugin.needs?.(params, tf) || [];
        // both runs start from the same first candle, so the only difference is the extra candles that arrived later
        const startOf = new Map<Tf, number>();
        const run = async (now: number, first: boolean) => {
          const get = async (t: Tf, n: number) => {
            const c = await data(t, n + (first ? 0 : 80), now);
            if (first) startOf.set(t, c[0].time);
            return c.filter((x) => x.time >= startOf.get(t)!);
          };
          const candles = await get(tf, 800);
          const others = new Map<Tf, Candle[]>();
          for (const t of need) others.set(t, await get(t, 300));
          return { candles, out: plugin.compute({ symbol: 'AUS200', tf, candles, params, other: (t) => others.get(t) || [], session }) };
        };
        const early = await run(NOW - 5 * 3600, true);
        const late = await run(NOW, false);
        const closedBefore = early.candles[early.candles.length - 1].time; // the last (forming) early candle is excluded
        let compared = 0;
        for (const l of early.out.lines || []) {
          const later = new Map((late.out.lines || []).find((x) => x.name === l.name)!.points.map((p) => [p.time, p.value]));
          for (const p of l.points) {
            if (p.time >= closedBefore || !later.has(p.time)) continue;
            expect(later.get(p.time)).toBeCloseTo(p.value, 8);
            compared++;
          }
        }
        for (const lv of early.out.levels || []) {
          if (lv.from >= closedBefore) continue;
          expect((late.out.levels || []).some((x) => x.label === lv.label && x.from === lv.from && Math.abs(x.price - lv.price) < 1e-9)).toBe(true);
          compared++;
        }
        expect(compared).toBeGreaterThan(0);
      });
    }
  }

  it('a higher-timeframe value only appears on a chart bar once that higher-timeframe bar has closed', async () => {
    const five = await data('5m', 600);
    const h1 = aggregate(five, '1h');
    const v = h1.map((_, i) => i); // value = index of the 1h bar
    const mapped = mapToChart(five.slice(0, -1), '5m', h1, '1h', v);
    for (const p of mapped) {
      const idx = Math.round(p.value);
      expect(h1[idx].time + 3600).toBeLessThanOrEqual(p.time + 300); // the source bar had finished by then
    }
  });

  it('first-hour range only shows after the first hour is over', async () => {
    const c = await data('5m', 400);
    const out = firstP.compute({ symbol: 'AUS200', tf: '5m', candles: c, params: defaultParams(firstP), other: () => [], session });
    expect(out.levels!.length).toBeGreaterThan(0);
    for (const lv of out.levels!) {
      const hour = c.filter((x) => x.time >= lv.from - 3600 && x.time < lv.from);
      const expected = lv.label === '1H High' ? Math.max(...hour.map((x) => x.high)) : Math.min(...hour.map((x) => x.low));
      expect(lv.price).toBe(expected);
    }
  });

  it('VWAP is labelled as tick volume', () => {
    expect(vwapP.name.toLowerCase()).toContain('tick volume');
  });
});
