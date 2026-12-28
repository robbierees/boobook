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
    const points: { time: number; value: number }[] = [];
    let si = 0, pv = 0, vol = 0, active = -1;
    for (const c of candles) {
      while (si < sess.length && sess[si].open <= c.time) { active = si; si++; pv = 0; vol = 0; }
      if (active < 0) continue;
      const w = Math.max(c.volume, 1);
      pv += ((c.high + c.low + c.close) / 3) * w;
      vol += w;
      points.push({ time: c.time, value: pv / vol });
    }
    return { lines: [{ name: 'VWAP (tick vol)', color: String(params.color), pane: 'main', points }] };
  },
};
export default plugin;
