import type { IndicatorPlugin, MarkOut } from '../api';
import { num, col, int } from '../make';
import { toPoints } from '../math';
import { closes, sma } from '../standard';

// Two plain averages, with a mark where the quick one crosses the slow one on a finished candle. Our own code.
const plugin: IndicatorPlugin = {
  id: 'ma-cross', name: 'Moving average crossover',
  params: [num('a', 'Quick length', 9, 1, 400), num('b', 'Slow length', 21, 2, 400), col('fast', 'Quick colour', '#4fc3f7'), col('slow', 'Slow colour', '#ffb74d'), col('up', 'Cross up colour', '#3ee08f'), col('down', 'Cross down colour', '#ff6b81')],
  compute: ({ candles: c, params: p }) => {
    const v = closes(c), f = sma(v, int(p.a, 9)), s = sma(v, int(p.b, 21, 2)), marks: MarkOut[] = [];
    for (let i = 1; i < c.length - 1; i++) {
      const now = f[i] - s[i], was = f[i - 1] - s[i - 1];
      if (now > 0 && was <= 0) marks.push({ time: c[i].time, price: c[i].low, text: 'Cross up', color: String(p.up), above: false });
      else if (now < 0 && was >= 0) marks.push({ time: c[i].time, price: c[i].high, text: 'Cross down', color: String(p.down), above: true });
    }
    return { lines: [{ name: 'Quick average', color: String(p.fast), pane: 'main', points: toPoints(c, f) }, { name: 'Slow average', color: String(p.slow), pane: 'main', points: toPoints(c, s) }], marks: marks.slice(-200) };
  },
};
export default plugin;
