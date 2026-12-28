import type { IndicatorPlugin } from '../api';
import { num, col, int, stretches } from '../make';
import { chandelier } from '../extra';

// Chandelier exit: a trailing stop hung a multiple of ATR below the highest high (longs) or above the lowest low (shorts).
const plugin: IndicatorPlugin = {
  id: 'chandelier', name: 'Chandelier exit',
  params: [num('period', 'Length', 22, 2, 200), num('mult', 'Distance (× ATR)', 3, 0.5, 10), col('upColor', 'Long stop colour', '#3ee08f'), col('downColor', 'Short stop colour', '#ff6b81')],
  compute: ({ candles, params }) => ({ lines: stretches(candles, chandelier(candles, int(params.period, 22, 2, 200), Number(params.mult) || 3), 'Chandelier', String(params.upColor), String(params.downColor)) }),
};
export default plugin;
