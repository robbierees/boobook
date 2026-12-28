import type { IndicatorPlugin } from '../api';
import { atr, ema, toPoints } from '../math';

/** Keltner channel: an EMA with a band either side set by the average true range. */
const plugin: IndicatorPlugin = {
  id: 'keltner',
  name: 'Keltner channel',
  params: [
    { key: 'period', label: 'Average length', type: 'number', default: 20, min: 2, max: 400 },
    { key: 'atrPeriod', label: 'ATR length', type: 'number', default: 10, min: 1, max: 200 },
    { key: 'mult', label: 'Band width (× ATR)', type: 'number', default: 2, min: 0.5, max: 6 },
    { key: 'color', label: 'Colour', type: 'color', default: '#ce93d8' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 20)), an = Math.max(1, Math.round(Number(params.atrPeriod) || 10)), k = Number(params.mult) || 2, color = String(params.color);
    const mid = ema(candles.map((c) => c.close), n), a = atr(candles, an);
    return { lines: [
      { name: `Keltner mid ${n}`, color, pane: 'main', points: toPoints(candles, mid), dashed: true },
      { name: 'Keltner upper', color, pane: 'main', points: toPoints(candles, mid.map((m, i) => m + k * a[i])) },
      { name: 'Keltner lower', color, pane: 'main', points: toPoints(candles, mid.map((m, i) => m - k * a[i])) },
    ] };
  },
};
export default plugin;
