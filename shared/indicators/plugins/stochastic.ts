import type { IndicatorPlugin } from '../api';
import type { Candle } from '../../types';
import { highest, lowest, sma, toPoints } from '../math';

/** Stochastic oscillator (George Lane): where the close sits inside the recent high-low range, 0 to 100. */
export function stochastic(c: Candle[], n: number, smooth: number, d: number): { k: number[]; d: number[] } {
  const hh = highest(c.map((x) => x.high), n), ll = lowest(c.map((x) => x.low), n);
  const raw = c.map((x, i) => (Number.isFinite(hh[i]) ? (hh[i] === ll[i] ? 50 : (100 * (x.close - ll[i])) / (hh[i] - ll[i])) : NaN));
  const k = sma(raw, smooth);
  return { k, d: sma(k, d) };
}
const plugin: IndicatorPlugin = {
  id: 'stochastic',
  name: 'Stochastic',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200 },
    { key: 'smooth', label: 'Smoothing', type: 'number', default: 3, min: 1, max: 50 },
    { key: 'signal', label: 'Signal length', type: 'number', default: 3, min: 1, max: 50 },
    { key: 'color', label: 'Main line colour', type: 'color', default: '#4fc3f7' },
    { key: 'signalColor', label: 'Signal colour', type: 'color', default: '#ffb74d' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.round(Number(params.period) || 14), s = Math.round(Number(params.smooth) || 3), d = Math.round(Number(params.signal) || 3);
    const v = stochastic(candles, n, s, d);
    return { lines: [
      { name: `Stoch %K ${n}`, color: String(params.color), pane: 'sub', points: toPoints(candles, v.k) },
      { name: `%D ${d}`, color: String(params.signalColor), pane: 'sub', points: toPoints(candles, v.d) },
    ], guides: [20, 80] };
  },
};
export default plugin;
