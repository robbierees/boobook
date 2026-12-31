import type { IndicatorPlugin, SegmentOut } from '../api';
import { num, col, int } from '../make';
import { atr, zigzag } from '../standard';

// Zigzag: joins the swings that turn by enough to matter. Every leg but the newest is settled; the newest is dashed, because a
// further high or low can still move its end. Our own code.
const plugin: IndicatorPlugin = {
  id: 'zigzag', name: 'Zigzag',
  params: [num('dev', 'Smallest turn in % (0 = three ATRs)', 0, 0, 50), num('depth', 'Candles in a swing', 10, 2, 100), col('color', 'Colour', '#4fc3f7')],
  compute: ({ candles, params: p }) => {
    const c = candles.slice(0, -1), A = atr(c, 14), dev = Math.max(0, Number(p.dev) || 0);
    const z = zigzag(c, Math.max(1, Math.floor(int(p.depth, 10, 2, 100) / 2)), (i) => (dev ? dev / 100 : (3 * (A[i] || 0)) / Math.abs(c[i].close || 1)));
    const segments: SegmentOut[] = [];
    for (let i = 1; i < z.length; i++) segments.push({ from: { time: c[z[i - 1].index].time, price: z[i - 1].price }, to: { time: c[z[i].index].time, price: z[i].price }, color: String(p.color), label: '', noDots: true, dashed: i === z.length - 1 });
    return { segments: segments.slice(-150) };
  },
};
export default plugin;
