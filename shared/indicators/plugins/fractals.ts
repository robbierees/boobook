import type { IndicatorPlugin } from '../api';
import { num, col, int } from '../make';
import { fractals } from '../standard';

// Bill Williams' fractals: a high with two lower highs each side, or a low with two higher lows. Drawn once the candles after it have closed. Our own code.
const plugin: IndicatorPlugin = {
  id: 'fractals', name: 'Williams fractals',
  params: [num('n', 'Candles each side', 2, 2, 20), col('up', 'High colour', '#3ee08f'), col('down', 'Low colour', '#ff6b81')],
  compute: ({ candles, params: p }) => {
    const c = candles.slice(0, -1);
    return { marks: fractals(c, int(p.n, 2, 2, 20)).slice(-200).map((f) => ({ time: c[f.index].time, price: f.high ? c[f.index].high : c[f.index].low, text: 'F', color: String(f.high ? p.up : p.down), above: f.high })) };
  },
};
export default plugin;
