import type { IndicatorPlugin } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { sessionsBetween } from '../../sessions';

// Session VWAP: restarts at each cash-session open. Index CFDs have no real traded volume, so this
// is weighted by TICK volume (number of price updates) and is labelled that way.
const plugin: IndicatorPlugin = {
  id: 'vwap',
  name: 'Session VWAP (tick volume)',
  params: [{ key: 'color', label: 'Colour', type: 'color', default: '#f48fb1' }],
  compute: ({ candles, tf, params, session }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return { lines: [] };
    const sess = sessionsBetween(candles[0].time, candles[candles.length - 1].time, session.tz, session.open, session.close);
    // One line per session, so the restart at each open is a clean break and not a false vertical jump.
    const bySession = new Map<number, { time: number; value: number }[]>();
    let si = 0, pv = 0, vol = 0, active = -1;
    for (const c of candles) {
      while (si < sess.length && sess[si].open <= c.time) { active = si; si++; pv = 0; vol = 0; }
      if (active < 0) continue;
      const w = Math.max(c.volume, 1);
      pv += ((c.high + c.low + c.close) / 3) * w;
      vol += w;
      const open = sess[active].open;
      if (!bySession.has(open)) bySession.set(open, []);
      bySession.get(open)!.push({ time: c.time, value: pv / vol });
    }
    const recent = [...bySession.entries()].slice(-60); // each line is named by its session's opening time, so it never changes
    return { lines: recent.map(([open, points]) => ({ name: `VWAP (tick vol) from ${open}`, title: 'VWAP (tick vol)', color: String(params.color), pane: 'main' as const, points })) };
  },
};
export default plugin;
