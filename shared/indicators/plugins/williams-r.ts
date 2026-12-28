import type { IndicatorPlugin } from '../api';
import { highest, lowest, toPoints } from '../math';

/** Williams %R (Larry Williams): where the close sits in the recent range, from 0 (at the high) to -100 (at the low). */
const plugin: IndicatorPlugin = {
  id: 'williams-r',
  name: 'Williams %R',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200 },
    { key: 'color', label: 'Colour', type: 'color', default: '#b39ddb' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 14));
    const hh = highest(candles.map((c) => c.high), n), ll = lowest(candles.map((c) => c.low), n);
    const v = candles.map((c, i) => (Number.isFinite(hh[i]) ? (hh[i] === ll[i] ? -50 : (-100 * (hh[i] - c.close)) / (hh[i] - ll[i])) : NaN));
    return { lines: [{ name: `%R ${n}`, color: String(params.color), pane: 'sub', points: toPoints(candles, v) }], guides: [-80, -20] };
  },
};
export default plugin;
