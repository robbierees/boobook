import type { IndicatorPlugin } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { CASH_START, DAY_START, sessionStarts } from '../../sessions';

// Time-weighted average price: the plain average of each candle's (open + high + low + close) / 4 since the market's trading day began. Our own code.
const plugin: IndicatorPlugin = {
  id: 'twap', name: 'Session TWAP (time-weighted average)',
  params: [{ key: 'starts', label: 'Starts again with', type: 'select', default: DAY_START, options: [DAY_START, CASH_START] }, { key: 'color', label: 'Colour', type: 'color', default: '#ffb74d' }],
  needs: () => ['D'], needsCount: 5,
  compute: ({ candles, tf, params, session, other }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return { lines: [] };
    const startOf = sessionStarts(candles, params.starts, other('D'), session), by = new Map<number, { time: number; value: number }[]>();
    let sum = 0, n = 0, points: { time: number; value: number }[] = [];
    for (const c of candles) {
      const open = startOf(c.time); if (open === undefined) continue;
      if (!by.has(open)) { by.set(open, points = []); sum = 0; n = 0; }
      sum += (c.open + c.high + c.low + c.close) / 4; n++;
      points.push({ time: c.time, value: sum / n });
    }
    return { lines: [...by.entries()].slice(-60).map(([open, points]) => ({ name: `TWAP from ${open}`, title: 'TWAP', color: String(params.color), pane: 'main' as const, points })) };
  },
};
export default plugin;
