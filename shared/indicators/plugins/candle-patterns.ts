import type { IndicatorPlugin, MarkOut } from '../api';
import { findCandlePatterns } from '../../engine/patterns';

// Candlestick patterns, marked on the candle that completes each one: reversals (hammer, engulfing, stars...),
// continuation bars (marubozu, inside and outside bars) and indecision (doji, spinning top).
// Closed candles only. A pattern says what just happened; it is not a signal by itself.
const plugin: IndicatorPlugin = {
  id: 'candle-patterns',
  name: 'Candlestick patterns',
  params: [
    { key: 'reversal', label: 'Reversal patterns (hammer, engulfing, stars, soldiers...)', type: 'boolean', default: true },
    { key: 'continuation', label: 'Marubozu, inside and outside bars', type: 'boolean', default: false },
    { key: 'indecision', label: 'Doji and spinning tops', type: 'boolean', default: false },
    { key: 'max', label: 'Most marks shown', type: 'number', default: 60, min: 5, max: 300 },
    { key: 'up', label: 'Bullish colour', type: 'color', default: '#00e676' },
    { key: 'down', label: 'Bearish colour', type: 'color', default: '#ff5252' },
    { key: 'neutral', label: 'Neutral colour', type: 'color', default: '#ffd54f' },
  ],
  compute: ({ candles, params }) => {
    const c = candles.slice(0, -1);
    const marks: MarkOut[] = findCandlePatterns(c).filter((p) => !!params[p.group]).slice(-Math.max(5, Math.round(Number(params.max)) || 60)).map((p) => ({
      time: c[p.index].time, price: p.direction === 'down' ? c[p.index].high : c[p.index].low, above: p.direction === 'down',
      text: p.short, color: String(params[p.direction]),
    }));
    return { marks };
  },
};
export default plugin;
