import type { IndicatorPlugin } from '../api';
import type { Candle } from '../../types';
import { sma, toPoints } from '../math';

/** Commodity Channel Index (Donald Lambert): how far the typical price is from its average, in units of its usual spread. */
export function cci(c: Candle[], n: number): number[] {
  const tp = c.map((x) => (x.high + x.low + x.close) / 3), avg = sma(tp, n);
  return tp.map((v, i) => {
    if (!Number.isFinite(avg[i])) return NaN;
    let dev = 0; for (let j = i - n + 1; j <= i; j++) dev += Math.abs(tp[j] - avg[i]);
    dev /= n;
    return dev ? (v - avg[i]) / (0.015 * dev) : 0;
  });
}
const plugin: IndicatorPlugin = {
  id: 'cci',
  name: 'CCI (commodity channel index)',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 200 },
    { key: 'color', label: 'Colour', type: 'color', default: '#ffd54f' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 20));
    return { lines: [{ name: `CCI ${n}`, color: String(params.color), pane: 'sub', points: toPoints(candles, cci(candles, n)) }], guides: [-100, 100] };
  },
};
export default plugin;
