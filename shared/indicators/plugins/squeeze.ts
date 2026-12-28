import type { IndicatorPlugin, LineOut } from '../api';
import { num, col, int } from '../make';
import { toPoints } from '../math';
import { squeeze } from '../extra';

// Squeeze momentum: the line is momentum. The marks on the zero line show when the market is "in a squeeze"
// (Bollinger bands inside the Keltner channel): quiet and coiled. The move that follows a squeeze is the one watched.
const plugin: IndicatorPlugin = {
  id: 'squeeze', name: 'Squeeze momentum',
  params: [num('period', 'Length', 20, 5, 200), num('bb', 'Bollinger width', 2, 0.5, 5), num('kc', 'Keltner width', 1.5, 0.5, 5), col('color', 'Momentum colour', '#4fc3f7'), col('on', 'Squeeze colour', '#ffd54f')],
  compute: ({ candles, params }) => {
    const s = squeeze(candles, int(params.period, 20, 5, 200), Number(params.bb) || 2, Number(params.kc) || 1.5);
    const lines: LineOut[] = [{ name: 'Squeeze momentum', color: String(params.color), pane: 'sub', points: toPoints(candles, s.mom) }];
    let cur: LineOut | null = null; const marks: LineOut[] = [];
    for (let i = 0; i < candles.length; i++) {
      if (!s.on[i] || !Number.isFinite(s.mom[i])) { cur = null; continue; }
      if (!cur) { cur = { name: `In a squeeze from ${candles[i].time}`, title: 'In a squeeze', color: String(params.on), pane: 'sub', points: [] }; marks.push(cur); }
      cur.points.push({ time: candles[i].time, value: 0 });
    }
    return { lines: [...lines, ...marks.slice(-40)], guides: [0] };
  },
};
export default plugin;
