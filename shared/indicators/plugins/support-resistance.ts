import type { IndicatorPlugin } from '../api';
import { finished } from '../../timeframes';
import { realLevels } from '../../engine/reallevels';

// Support and resistance: the few prices where the 4-hour and 1-hour charts clearly turned. They are always worked out
// from those two charts, so every timeframe shows the very same lines, and they are the ones the breakout messages use.
const plugin: IndicatorPlugin = {
  id: 'support-resistance',
  name: 'Support and resistance (4-hour and 1-hour)',
  group: 'Structure',
  about: 'The prices where the 4-hour and 1-hour charts really turned. The same lines on every timeframe, and the ones breakout messages use.',
  params: [
    { key: 'max', label: 'Most lines to show', type: 'number', default: 8, min: 1, max: 8 },
    { key: 'labels', label: 'Show labels', type: 'boolean', default: true },
    { key: 'color', label: 'Line colour', type: 'color', default: '#ffd166' },
  ],
  needs: () => ['4h', '1h'],
  needsCount: 301,
  compute: ({ candles, tf, params, other }) => {
    if (!candles.length) return {};
    // the newest candle of each may still be forming, so it is left out: a line never moves because of an unfinished candle
    const h4 = finished(other('4h'), '4h', candles).slice(-200), h1 = finished(other('1h'), '1h', candles).slice(-300), price = candles[candles.length - 1].close;
    return { levels: realLevels(h4, h1).slice(0, Math.max(1, Math.min(8, Number(params.max) || 8))).map((l) => ({
      price: l.price, from: candles[0].time, color: String(params.color), solid: true,
      label: params.labels === false || ['D', 'W', 'M'].includes(tf) ? '' /* the lines sit too close together there for words */ : price >= l.price ? 'Support' : 'Resistance',
    })) };
  },
};
export default plugin;
