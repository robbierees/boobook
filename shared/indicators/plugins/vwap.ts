import type { IndicatorPlugin } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { CASH_START, DAY_START, sessionStarts } from '../../sessions';

// Session VWAP: restarts when the market's own trading day does, as TradingView's does. Index CFDs have no real traded volume, so this
// is weighted by TICK volume (number of price updates) and is labelled that way.
const plugin: IndicatorPlugin = {
  id: 'vwap',
  name: 'Session VWAP (tick volume)',
  params: [
    { key: 'starts', label: 'Starts again with', type: 'select', default: DAY_START, options: [DAY_START, CASH_START] },
    { key: 'color', label: 'Colour', type: 'color', default: '#f48fb1' },
  ],
  needs: () => ['D'], needsCount: 5,
  compute: ({ candles, tf, params, session, other }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return { lines: [] };
    // One line per session, so the restart at each open is a clean break and not a false vertical jump.
    const startOf = sessionStarts(candles, params.starts, other('D'), session), bySession = new Map<number, { time: number; value: number }[]>();
    let pv = 0, vol = 0, sum = 0, n = 0, points: { time: number; value: number }[] = [];
    for (const c of candles) {
      const open = startOf(c.time); if (open === undefined) continue;
      if (!bySession.has(open)) { bySession.set(open, points = []); pv = 0; vol = 0; sum = 0; n = 0; }
      const w = c.volume > 0 ? c.volume : 0, typical = (c.high + c.low + c.close) / 3; // crypto trades in fractions of a coin: a small volume is real
      pv += typical * w; vol += w; sum += typical; n++;
      points.push({ time: c.time, value: vol > 0 ? pv / vol : sum / n });
    }
    const recent = [...bySession.entries()].slice(-60); // each line is named by its session's opening time, so it never changes
    return { lines: recent.map(([open, points]) => ({ name: `VWAP (tick vol) from ${open}`, title: 'VWAP (tick vol)', color: String(params.color), pane: 'main' as const, points })) };
  },
};
export default plugin;
