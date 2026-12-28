import type { IndicatorPlugin } from '../api';

/** Bollinger Bands: a moving average with a band either side, set by how much price has been moving. */
const plugin: IndicatorPlugin = {
  id: 'bollinger',
  name: 'Bollinger Bands',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 2, max: 400 },
    { key: 'mult', label: 'Band width (standard deviations)', type: 'number', default: 2, min: 0.5, max: 5 },
    { key: 'color', label: 'Colour', type: 'color', default: '#90caf9' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 20)), k = Number(params.mult) || 2;
    const mid: { time: number; value: number }[] = [], up: typeof mid = [], lo: typeof mid = [];
    let sum = 0, sq = 0;
    for (let i = 0; i < candles.length; i++) {
      const x = candles[i].close; sum += x; sq += x * x;
      if (i >= n) { const y = candles[i - n].close; sum -= y; sq -= y * y; }
      if (i < n - 1) continue;
      const m = sum / n, sd = Math.sqrt(Math.max(0, sq / n - m * m)), t = candles[i].time;
      mid.push({ time: t, value: m }); up.push({ time: t, value: m + k * sd }); lo.push({ time: t, value: m - k * sd });
    }
    const color = String(params.color);
    return { lines: [
      { name: `BB mid ${n}`, color, pane: 'main', points: mid, dashed: true },
      { name: 'BB upper', color, pane: 'main', points: up },
      { name: 'BB lower', color, pane: 'main', points: lo },
    ] };
  },
};
export default plugin;
