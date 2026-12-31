import { describe, expect, it } from 'vitest';
import * as L from 'trading-signals';
import { defaultParams, type IndicatorPlugin } from '../shared/indicators/api';
import type { Candle } from '../shared/types';

// Our hand-written indicators checked, candle by candle, against the independently written and tested
// trading-signals library. If the two ever disagree, one of them is wrong, and this test says which indicator.
let p = 7000, seed = 3; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const candles: Candle[] = Array.from({ length: 700 }, (_, i) => { const o = p; p += (rnd() - 0.48) * 40; return { time: 1700000000 + i * 900, open: o, high: Math.max(o, p) + rnd() * 15, low: Math.min(o, p) - rnd() * 15, close: p, volume: 100 + Math.round(rnd() * 900) }; });
type Lib = { inputShape: string; add(x: never): unknown };
/** The library's answer at every candle: a number, or one number per named field. */
function lib(ind: unknown): Record<string, Map<number, number>> {
  const out: Record<string, Map<number, number>> = {}, i = ind as Lib;
  for (const c of candles) {
    let r: unknown = null;
    try { r = i.add((i.inputShape === 'price' ? c.close : c) as never); } catch { r = null; }
    const put = (k: string, v: unknown) => { if (typeof v === 'number' && Number.isFinite(v)) (out[k] ||= new Map()).set(c.time, v); };
    if (typeof r === 'number') put('value', r); else if (r && typeof r === 'object') for (const [k, v] of Object.entries(r)) put(k, v);
  }
  return out;
}
async function ours(id: string, params: Record<string, number | string | boolean> = {}) {
  const pl = (await import(`../shared/indicators/plugins/${id}.ts`)).default as IndicatorPlugin;
  return pl.compute({ symbol: 'T', tf: '15m', candles, params: { ...defaultParams(pl), ...params }, other: () => [], session: { tz: 'Australia/Sydney', open: '10:00', close: '16:00' } }).lines!;
}
/** Each of our lines, in order, must equal the named library field on the last 150 candles.
 *  (Only the last stretch is compared because the two start their running averages differently: ours start from a
 *  plain average of the first candles, as TradingView does; the library starts from the first price. After a few
 *  hundred candles the two are the same number.) */
const CASES: [string, () => unknown, string[], number?][] = [
  ['rsi', () => new L.RSI(14), ['value']],
  ['atr', () => new L.ATR(14), ['value']],
  ['macd', () => new L.MACD(new L.EMA(12), new L.EMA(26), new L.EMA(9)), ['macd', 'signal']],
  ['ema', () => new L.EMA(20), ['value']],
  ['sma', () => new L.SMA(50), ['value']],
  ['bollinger', () => new L.BollingerBands(20, 2), ['middle', 'upper', 'lower']],
  ['adx', () => new L.ADX(14), ['value']],
  ['cci', () => new L.CCI(20), ['value']],
  ['stochastic', () => new L.StochasticOscillator({ kPeriod: 14, kSlowingPeriod: 3, dPeriod: 3 }), ['stochK', 'stochD']],
  ['williams-r', () => new L.WilliamsR(14), ['value']],
  ['mfi', () => new L.MFI(14), ['value']],
  ['roc', () => new L.ROC(12), ['value'], 100], // ours is in per cent, the library's a fraction
  ['tsi', () => new L.TSI({ longPeriod: 25, shortPeriod: 13 }), ['value']],
  ['dema', () => new L.DEMA(21), ['value']],
  ['tema', () => new L.TEMA(21), ['value']],
  ['hull', () => new L.HMA(55), ['value']],
  ['aroon', () => new L.Aroon(25), ['aroonUp', 'aroonDown']],
  ['cmf', () => new L.CMF(20), ['value']],
  ['awesome', () => new L.AO(5, 34), ['value']],
  ['keltner', () => new L.KeltnerChannels({ emaInterval: 20, atrInterval: 10, multiplier: 2 }), ['middle', 'upper', 'lower']],
  ['donchian', () => new L.DonchianChannels(20), ['upper', 'lower', 'middle']],
  ['vortex', () => new L.VortexIndicator(14), ['plus', 'minus']],
  ['choppiness', () => new L.CHOP(14), ['value']],
  ['connors-rsi', () => new L.ConnorsRSI({ rsiInterval: 3, streakRsiInterval: 2, percentRankInterval: 100 }), ['value']],
  ['fisher', () => new L.FisherTransform(9), ['value']],
  ['ultimate', () => new L.UltimateOscillator({ shortPeriod: 7, mediumPeriod: 14, longPeriod: 28 }), ['value']],
  ['wave-trend', () => new L.WaveTrend({ channelInterval: 10, averageInterval: 21 }), ['wt1', 'wt2']],
  ['vwma', () => new L.VWMA(20), ['value']],
  ['ad-line', () => new L.AD(), ['value']],
  ['kama', () => new L.KAMA(10), ['value']],
  ['obv', () => new L.OBV(2), ['value']],
];
describe('our indicators agree with the trading-signals library', () => {
  for (const [id, make, fields, scale = 1] of CASES) {
    it(id, async () => {
      const mine = await ours(id), theirs = lib(make());
      fields.forEach((f, k) => {
        const pts = mine[k].points.slice(-150); expect(pts.length).toBe(150);
        for (const pt of pts) { const t = theirs[f].get(pt.time)! * scale; expect(Math.abs(pt.value - t)).toBeLessThanOrEqual(1e-6 * Math.max(1, Math.abs(t))); }
      });
    });
  }
  it('the Hull average also agrees at an even length', async () => {
    const mine = (await ours('hull', { period: 20 }))[0].points.slice(-100), theirs = lib(new L.HMA(20)).value;
    for (const pt of mine) expect(pt.value).toBeCloseTo(theirs.get(pt.time)!, 6);
  });
  it('Ichimoku: all four lines, with the cloud drawn 26 candles ahead counting the candle itself', async () => {
    const mine = await ours('ichimoku'), theirs = lib(new L.IchimokuCloud());
    const check = (k: number, f: string, ahead: number) => { const pts = mine[k].points.slice(-150); for (const pt of pts) { const t = theirs[f].get(pt.time - ahead * 900); if (t !== undefined) expect(pt.value).toBeCloseTo(t, 6); } expect(pts.length).toBe(150); };
    check(0, 'conversion', 0); check(1, 'base', 0); check(2, 'spanA', 25); check(3, 'spanB', 25);
  });
  it('Bollinger band width', async () => {
    const mine = (await ours('bb-width'))[0].points.slice(-150), theirs = lib(new L.BollingerBandsWidth(new L.BollingerBands(20, 2))).value;
    for (const pt of mine) expect(pt.value).toBeCloseTo(theirs.get(pt.time)! * 100, 6);
  });
  it('the straight-line trend ends where the library says the fitted line ends', async () => {
    const mine = (await ours('linreg-trend')).flatMap((l) => l.points).slice(-150), reg = new L.LinearRegression(50);
    const at = new Map<number, number>();
    for (const c of candles) { try { const r = reg.add(c.close) as { intercept: number; slope: number } | null; if (r) at.set(c.time, r.intercept + r.slope * 49); } catch { /* still warming up */ } }
    for (const pt of mine) expect(pt.value).toBeCloseTo(at.get(pt.time)!, 6);
  });
  it('squeeze momentum', async () => {
    const mine = (await ours('squeeze')).filter((l) => !/In a squeeze/.test(l.name)).flatMap((l) => l.points).slice(-150), theirs = lib(new L.TTMSqueeze({ bbInterval: 20, bbMultiplier: 2, kcInterval: 20, kcMultiplier: 1.5 })).momentum;
    for (const pt of mine) expect(pt.value).toBeCloseTo(theirs.get(pt.time)!, 6);
  });
  it('Supertrend', async () => {
    const mine = (await ours('supertrend')).flatMap((l) => l.points).filter((q) => q.time >= candles[550].time), theirs = lib(new L.SuperTrend({ interval: 10, multiplier: 3 })).supertrend;
    expect(mine.length).toBeGreaterThan(100);
    for (const pt of mine) expect(pt.value).toBeCloseTo(theirs.get(pt.time)!, 6);
  });
  it('Stochastic RSI %K, and %D is the plain average of the last three %K', async () => {
    const [k, d] = await ours('stoch-rsi'), s = new L.StochasticRSI(14, undefined, { k: new L.SMA(3), d: new L.SMA(3) }) as unknown as { add(x: number): unknown; smoothing: { k: { getResultOrThrow(): number } } };
    const theirs = new Map<number, number>();
    for (const c of candles) { try { s.add(c.close); theirs.set(c.time, s.smoothing.k.getResultOrThrow() * 100); } catch { /* still warming up */ } }
    for (const pt of k.points.slice(-150)) expect(pt.value).toBeCloseTo(theirs.get(pt.time)!, 6);
    const K = new Map(k.points.map((q) => [q.time, q.value]));
    for (const pt of d.points.slice(-150)) expect(pt.value).toBeCloseTo((K.get(pt.time)! + K.get(pt.time - 900)! + K.get(pt.time - 1800)!) / 3, 6);
  });
});

describe('indicators with no library to compare against, worked out again by hand from their published rule', () => {
  it('session VWAP is the volume-weighted typical price since the session opened', async () => {
    for (const line of await ours('vwap')) {
      const from = line.points[0].time, to = line.points[line.points.length - 1].time; let pv = 0, v = 0;
      for (const c of candles) if (c.time >= from && c.time <= to) { pv += ((c.high + c.low + c.close) / 3) * c.volume; v += c.volume; }
      expect(line.points[line.points.length - 1].value).toBeCloseTo(pv / v, 6);
    }
  });
  it('TD Sequential marks a 9 on exactly the ninth close in a row beyond the close four candles earlier', async () => {
    const { tdSequential } = await import('../shared/engine/patterns');
    const mine = tdSequential(candles).filter((t) => t.phase === 'setup' && t.count === 9).map((t) => `${t.index}${t.side}`);
    const hand: string[] = []; let n = 0, dir = 0;
    for (let i = 4; i < candles.length; i++) { const d = candles[i].close < candles[i - 4].close ? -1 : candles[i].close > candles[i - 4].close ? 1 : 0; if (d !== 0 && d === dir) n++; else { dir = d; n = d === 0 ? 0 : 1; } if (n === 9) hand.push(`${i}${dir < 0 ? 'buy' : 'sell'}`); }
    expect(mine.length).toBeGreaterThan(10); expect(mine).toEqual(hand);
  });
  it('classic pivot points follow the floor-trader formula', async () => {
    const { pivots } = await import('../shared/indicators/plugins/pivots');
    const v = pivots(110, 90, 100); // high 110, low 90, close 100
    expect(v).toEqual({ P: 100, R1: 110, S1: 90, R2: 120, S2: 80, R3: 130, S3: 70 });
  });
});
