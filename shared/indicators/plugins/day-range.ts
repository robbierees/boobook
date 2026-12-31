import type { IndicatorPlugin } from '../api';
import { num, col, int } from '../make';
import { mapToChart, toPoints } from '../math';
import { dayRange } from '../standard';

// Average daily range: the plain average of high less low over the last N days, shown on any chart. Our own code.
const plugin: IndicatorPlugin = {
  id: 'day-range', name: 'Average daily range (ADR)',
  params: [num('n', 'Days', 14, 2, 200), col('color', 'Colour', '#4fc3f7')],
  needs: (_, tf) => (tf === 'D' || tf === 'W' ? [] : ['D']),
  compute: ({ candles, tf, params, other }) => {
    const n = int(params.n, 14, 2, 200), src = tf === 'D' || tf === 'W' ? null : other('D');
    return { lines: [{ name: tf === 'W' ? 'Average weekly range' : 'Average daily range', color: String(params.color), pane: 'sub', points: src ? mapToChart(candles, tf, src, 'D', dayRange(src, n)) : toPoints(candles, dayRange(candles, n)) }] };
  },
};
export default plugin;
