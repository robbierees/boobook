import type { IndicatorPlugin } from '../api';
import { highest, lowest, toPoints } from '../math';

/** Donchian channel: the highest high and lowest low of the last N candles. A close outside it is a breakout. */
const plugin: IndicatorPlugin = {
  id: 'donchian',
  name: 'Donchian channel',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 400 },
    { key: 'color', label: 'Colour', type: 'color', default: '#80deea' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 20)), color = String(params.color);
    const up = highest(candles.map((c) => c.high), n), lo = lowest(candles.map((c) => c.low), n);
    return { lines: [
      { name: `Donchian high ${n}`, color, pane: 'main', points: toPoints(candles, up) },
      { name: 'Donchian low', color, pane: 'main', points: toPoints(candles, lo) },
      { name: 'Donchian mid', color, pane: 'main', points: toPoints(candles, up.map((v, i) => (v + lo[i]) / 2)), dashed: true },
    ] };
  },
};
export default plugin;
