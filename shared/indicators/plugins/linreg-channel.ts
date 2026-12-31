import type { IndicatorPlugin, SegmentOut } from '../api';
import { num, col, int } from '../make';
import { closes, regressionChannel } from '../standard';

// Linear regression channel: the best straight line through the last N closes, with a line a set number of usual distances each side.
// It is fitted again as each candle closes, so the whole channel moves with price. Our own code.
const plugin: IndicatorPlugin = {
  id: 'linreg-channel', name: 'Linear regression channel',
  params: [num('n', 'Length', 100, 3, 1000), num('mult', 'Channel width', 2, 0.1, 10), col('color', 'Middle colour', '#ffffff'), col('band', 'Edge colour', '#4fc3f7')],
  compute: ({ candles, params: p }) => {
    const c = candles.slice(0, -1), n = int(p.n, 100, 3, 1000), r = regressionChannel(closes(c), n); if (!r) return {};
    const at = (off: number, color: unknown, label: string): SegmentOut => ({ from: { time: c[c.length - n].time, price: r.from + off }, to: { time: c[c.length - 1].time, price: r.to + off }, color: String(color), label, noDots: true, width: 1 }), d = (Number(p.mult) || 2) * r.dev;
    return { segments: [at(0, p.color, `Fit ${Math.round(100 * Math.abs(r.r))}%`), at(d, p.band, ''), at(-d, p.band, '')] };
  },
};
export default plugin;
