import type { IndicatorPlugin } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { sessionsBetween } from '../../sessions';

// Time-weighted average price: the plain average of each candle's (open + high + low + close) / 4 since the session opened. Our own code.
const plugin: IndicatorPlugin = {
  id: 'twap', name: 'Session TWAP (time-weighted average)',
  params: [{ key: 'color', label: 'Colour', type: 'color', default: '#ffb74d' }],
  compute: ({ candles, tf, params, session }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return { lines: [] };
    const sess = sessionsBetween(candles[0].time, candles[candles.length - 1].time, session.tz, session.open, session.close), by = new Map<number, { time: number; value: number }[]>();
    let si = 0, sum = 0, n = 0;
    for (const c of candles) {
      while (si < sess.length && sess[si].open <= c.time) { si++; sum = 0; n = 0; }
      if (!si) continue;
      sum += (c.open + c.high + c.low + c.close) / 4; n++;
      const open = sess[si - 1].open; if (!by.has(open)) by.set(open, []);
      by.get(open)!.push({ time: c.time, value: sum / n });
    }
    return { lines: [...by.entries()].slice(-60).map(([open, points]) => ({ name: `TWAP from ${open}`, title: 'TWAP', color: String(params.color), pane: 'main' as const, points })) };
  },
};
export default plugin;
