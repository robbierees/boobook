import type { IndicatorPlugin } from '../api';
import { num, col, int } from '../make';
import { pivotPoints } from '../standard';

// Pivot highs and lows: the most extreme candle of ten each side, with its price. Drawn once the candles after it have closed. Our own code.
const plugin: IndicatorPlugin = {
  id: 'pivot-hl', name: 'Pivot highs and lows',
  params: [num('n', 'Candles each side', 10, 1, 100), col('high', 'High colour', '#ff8a80'), col('low', 'Low colour', '#80e8a6')],
  compute: ({ candles, params: p }) => {
    const c = candles.slice(0, -1), tidy = (x: number) => String(Number(x.toPrecision(6)));
    return { marks: pivotPoints(c, int(p.n, 10, 1, 100)).slice(-100).map((f) => ({ time: c[f.index].time, price: f.price, text: tidy(f.price), color: String(f.high ? p.high : p.low), above: f.high })) };
  },
};
export default plugin;
