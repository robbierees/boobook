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
});
