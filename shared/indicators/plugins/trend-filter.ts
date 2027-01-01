import type { IndicatorPlugin, MarkOut } from '../api';
import { num, col, int, stretches } from '../make';
import { trendFilter } from '../trend';

// Trend filter: one long average, green while price is above it and red while below. The classic rule of trend followers:
// only take buys while the market is above its long average, and stand aside (or only sell) while it is below.
const plugin: IndicatorPlugin = {
  id: 'trend-filter', name: 'Trend filter (long average)',
  params: [
    num('period', 'Length', 200, 5, 400),
    { key: 'kind', label: 'Average type', type: 'select', default: 'simple', options: ['simple', 'exponential'] },
    num('buffer', 'Buffer either side (%)', 0, 0, 10),
    { key: 'marks', label: 'Mark each change of trend', type: 'boolean', default: true },
    col('upColor', 'Up-trend colour', '#3ee08f'), col('downColor', 'Down-trend colour', '#ff6b81'),
  ],
  compute: ({ candles, params }) => {
    const len = int(params.period, 200, 5, 400);
    const f = trendFilter(candles, len, params.kind === 'exponential' ? 'ema' : 'sma', Number(params.buffer) || 0);
    const marks: MarkOut[] = [];
    if (params.marks !== false) for (let i = 1; i < candles.length - 1; i++) { // the newest candle has not closed, so a mark on it could vanish
      if (!Number.isFinite(f[i].value) || !Number.isFinite(f[i - 1].value) || f[i].dir === f[i - 1].dir) continue;
      const up = f[i].dir === 1;
      marks.push({ time: candles[i].time, price: up ? candles[i].low : candles[i].high, text: up ? 'Trend up' : 'Trend down', color: String(up ? params.upColor : params.downColor), above: !up });
    }
    return { lines: stretches(candles, f, `Trend filter ${len}`, String(params.upColor), String(params.downColor)), marks: marks.slice(-40) };
  },
};
export default plugin;
