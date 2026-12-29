import type { IndicatorPlugin } from '../api';
import { toPoints, wma } from '../math';

/** Hull moving average (Alan Hull): a fast average that lags far less than an EMA. WMA(2*WMA(n/2) - WMA(n), sqrt(n)). */
export function hull(closes: number[], n: number): number[] {
  // half and square-root lengths are rounded DOWN, as TradingView and the trading-signals library do, so an odd length gives the same line as theirs
  const half = wma(closes, Math.max(1, Math.floor(n / 2))), full = wma(closes, n);
  const raw = closes.map((_, i) => 2 * half[i] - full[i]);
  const start = raw.findIndex((v) => Number.isFinite(v));
  const out = closes.map(() => NaN);
  if (start < 0) return out;
  const w = wma(raw.slice(start), Math.max(1, Math.floor(Math.sqrt(n))));
  for (let i = 0; i < w.length; i++) out[start + i] = w[i];
  return out;
}
const plugin: IndicatorPlugin = {
  id: 'hull',
  name: 'Hull moving average',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 55, min: 4, max: 400 },
    { key: 'color', label: 'Colour', type: 'color', default: '#ff9de2' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(4, Math.round(Number(params.period) || 55));
    return { lines: [{ name: `HMA ${n}`, color: String(params.color), pane: 'main', points: toPoints(candles, hull(candles.map((c) => c.close), n)) }] };
  },
};
export default plugin;
