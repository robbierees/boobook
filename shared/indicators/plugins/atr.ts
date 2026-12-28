import type { IndicatorPlugin } from '../api';
import { atr } from '../math';

const plugin: IndicatorPlugin = {
  id: 'atr',
  name: 'ATR',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 1, max: 200 },
    { key: 'color', label: 'Colour', type: 'color', default: '#80cbc4' },
  ],
  compute: ({ candles, params }) => {
    const period = Number(params.period) || 14;
    const v = atr(candles, period);
    const points = candles.map((c, i) => ({ time: c.time, value: v[i] })).filter((p) => Number.isFinite(p.value));
    return { lines: [{ name: `ATR ${period}`, color: String(params.color), pane: 'sub', points }] };
  },
};
export default plugin;
