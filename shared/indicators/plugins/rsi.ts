import type { IndicatorPlugin } from '../api';
import { rsi } from '../math';

const plugin: IndicatorPlugin = {
  id: 'rsi',
  name: 'RSI',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200 },
    { key: 'color', label: 'Colour', type: 'color', default: '#ce93d8' },
  ],
  compute: ({ candles, params }) => {
    const period = Number(params.period) || 14;
    const v = rsi(candles.map((c) => c.close), period);
    const points = candles.map((c, i) => ({ time: c.time, value: v[i] })).filter((p) => Number.isFinite(p.value));
    return { lines: [{ name: `RSI ${period}`, color: String(params.color), pane: 'sub', points }], guides: [30, 70] };
  },
};
export default plugin;
