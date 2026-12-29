import type { IndicatorPlugin } from '../api';
import { num, col, int, stretches } from '../make';
import { linreg } from '../trend';

// Straight-line trend: the end point of the best-fit straight line through the last N closes, redrawn each candle.
// Green while that line slopes up, red while it slopes down. Turns sooner than a plain average of the same length.
const plugin: IndicatorPlugin = {
  id: 'linreg-trend', name: 'Straight-line trend (linear regression)',
  params: [num('period', 'Length', 50, 5, 400), col('upColor', 'Rising colour', '#3ee08f'), col('downColor', 'Falling colour', '#ff6b81')],
  compute: ({ candles, params }) => {
    const len = int(params.period, 50, 5, 400), r = linreg(candles.map((c) => c.close), len);
    let dir: 1 | -1 = 1;
    const v = candles.map((_, i) => { if (Number.isFinite(r.slope[i]) && r.slope[i] !== 0) dir = r.slope[i] > 0 ? 1 : -1; return { value: r.value[i], dir }; });
    return { lines: stretches(candles, v, `Straight-line trend ${len}`, String(params.upColor), String(params.downColor)) };
  },
};
export default plugin;
