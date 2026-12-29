import type { IndicatorPlugin } from '../api';
import { num, col, stretches } from '../make';
import { percentTrail } from '../trend';

// Percentage trailing stop: a stop that follows the highest close by a fixed percentage and never moves back.
// The simplest way to stay in a trend until it actually turns. Use a wide setting (15 to 25) on daily or weekly charts.
const plugin: IndicatorPlugin = {
  id: 'percent-trail', name: 'Percentage trailing stop',
  params: [num('pct', 'Distance (%)', 10, 0.1, 60), col('upColor', 'Up-trend colour', '#3ee08f'), col('downColor', 'Down-trend colour', '#ff6b81')],
  compute: ({ candles, params }) => ({ lines: stretches(candles, percentTrail(candles, Number(params.pct) || 10), 'Trailing stop', String(params.upColor), String(params.downColor), true) }),
};
export default plugin;
