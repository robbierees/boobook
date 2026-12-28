import type { IndicatorPlugin } from '../api';
import { num, col, stretches } from '../make';
import { psar } from '../extra';

// Parabolic SAR (Wilder): a trailing stop that speeds up as the trend runs. Under price = up-trend; it flips when price touches it.
const plugin: IndicatorPlugin = {
  id: 'psar', name: 'Parabolic SAR',
  params: [num('step', 'Step', 0.02, 0.001, 0.2), num('max', 'Maximum', 0.2, 0.01, 1), col('upColor', 'Up-trend colour', '#3ee08f'), col('downColor', 'Down-trend colour', '#ff6b81')],
  compute: ({ candles, params }) => ({ lines: stretches(candles, psar(candles, Number(params.step) || 0.02, Number(params.max) || 0.2), 'SAR', String(params.upColor), String(params.downColor), true) }),
};
export default plugin;
