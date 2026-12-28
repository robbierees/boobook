import type { IndicatorPlugin } from '../api';
import { ema } from '../math';

/** MACD: the gap between a fast and a slow average, with its own signal line. Values only use candles up to each bar. */
const plugin: IndicatorPlugin = {
  id: 'macd',
  name: 'MACD',
  params: [
    { key: 'fast', label: 'Fast length', type: 'number', default: 12, min: 2, max: 200 },
    { key: 'slow', label: 'Slow length', type: 'number', default: 26, min: 3, max: 400 },
    { key: 'signal', label: 'Signal length', type: 'number', default: 9, min: 2, max: 100 },
    { key: 'color', label: 'MACD colour', type: 'color', default: '#4fc3f7' },
    { key: 'signalColor', label: 'Signal colour', type: 'color', default: '#ffb74d' },
  ],
  compute: ({ candles, params }) => {
    const fast = Number(params.fast) || 12, slow = Number(params.slow) || 26, sig = Number(params.signal) || 9;
    const closes = candles.map((c) => c.close);
    const f = ema(closes, fast), s = ema(closes, slow);
    const macd = closes.map((_, i) => f[i] - s[i]);
    const start = macd.findIndex((v) => Number.isFinite(v));
    const signal: number[] = macd.map(() => NaN);
    if (start >= 0) { const e = ema(macd.slice(start), sig); for (let i = 0; i < e.length; i++) signal[start + i] = e[i]; }
    const pts = (v: number[]) => candles.map((c, i) => ({ time: c.time, value: v[i] })).filter((p) => Number.isFinite(p.value));
    return {
      lines: [
        { name: `MACD ${fast} ${slow}`, color: String(params.color), pane: 'sub', points: pts(macd) },
        { name: `Signal ${sig}`, color: String(params.signalColor), pane: 'sub', points: pts(signal) },
      ],
      guides: [0],
    };
  },
};
export default plugin;
