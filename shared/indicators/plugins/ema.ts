import type { IndicatorPlugin } from '../api';
import type { Tf } from '../../types';
import { ema, mapToChart } from '../math';

// EMA. "Calculated on" lets you overlay e.g. the 15-minute or 60-minute EMA on any other timeframe.
const plugin: IndicatorPlugin = {
  id: 'ema',
  name: 'EMA',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 20, min: 1, max: 500 },
    { key: 'source', label: 'Calculated on', type: 'select', default: 'chart', options: ['chart', '15m', '1h'] },
    { key: 'color', label: 'Colour', type: 'color', default: '#ffb74d' },
  ],
  needs: (p, tf) => (p.source !== 'chart' && p.source !== tf ? [p.source as Tf] : []),
  compute: ({ candles, tf, params, other }) => {
    const period = Number(params.period) || 20;
    const color = String(params.color);
    const src = String(params.source);
    if (src === 'chart' || src === tf) {
      const v = ema(candles.map((c) => c.close), period);
      const points = candles.map((c, i) => ({ time: c.time, value: v[i] })).filter((p) => Number.isFinite(p.value));
      return { lines: [{ name: `EMA ${period}`, color, pane: 'main', points }] };
    }
    const sc = other(src as Tf);
    const v = ema(sc.map((c) => c.close), period);
    return { lines: [{ name: `EMA ${period} (${src})`, color, pane: 'main', points: mapToChart(candles, tf, sc, src as Tf, v), dashed: true }] };
  },
};
export default plugin;
