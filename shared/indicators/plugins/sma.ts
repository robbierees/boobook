import type { IndicatorPlugin } from '../api';
import { sma, toPoints } from '../math';

/** Simple moving average: the plain average of the last N closes. */
const plugin: IndicatorPlugin = {
  id: 'sma',
  name: 'SMA (simple moving average)',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 50, min: 2, max: 500 },
    { key: 'color', label: 'Colour', type: 'color', default: '#fff176' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 50));
    return { lines: [{ name: `SMA ${n}`, color: String(params.color), pane: 'main', points: toPoints(candles, sma(candles.map((c) => c.close), n)) }] };
  },
};
export default plugin;
