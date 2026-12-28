import type { IndicatorPlugin, SegmentOut } from '../api';
import { rsi, ema } from '../math';
import { findSwings } from '../../engine';
import { findDivergences } from '../../engine/patterns';

// Divergence: price and momentum disagreeing between two swings. Regular divergence (price makes a lower low
// but momentum a higher low, or the mirror at highs) hints at a turn. Hidden divergence hints the trend carries on.
// Drawn on the price chart between the two swings, once the second swing is confirmed.
const plugin: IndicatorPlugin = {
  id: 'divergence',
  name: 'Divergence (RSI or MACD)',
  params: [
    { key: 'source', label: 'Measured with', type: 'select', default: 'RSI 14', options: ['RSI 14', 'MACD 12 26'] },
    { key: 'strength', label: 'Swing strength (candles each side)', type: 'number', default: 5, min: 2, max: 20 },
    { key: 'hidden', label: 'Show hidden divergence too', type: 'boolean', default: false },
    { key: 'max', label: 'Most shown', type: 'number', default: 8, min: 1, max: 40 },
    { key: 'up', label: 'Bullish colour', type: 'color', default: '#00e676' },
    { key: 'down', label: 'Bearish colour', type: 'color', default: '#ff5252' },
  ],
  compute: ({ candles, tf, params }) => {
    const c = candles.slice(0, -1);
    if (c.length < 50) return {};
    const cl = c.map((x) => x.close), macd = String(params.source).startsWith('MACD');
    const f = ema(cl, 12), s = ema(cl, 26), osc = macd ? cl.map((_, i) => f[i] - s[i]) : rsi(cl, 14);
    const all = findDivergences(findSwings(c, tf, Math.max(2, Math.min(20, Math.round(Number(params.strength)) || 5))), osc).filter((d) => params.hidden || d.kind === 'regular');
    const segments: SegmentOut[] = all.slice(-Math.max(1, Math.round(Number(params.max)) || 8)).map((d) => ({
      from: { time: d.a.time, price: d.a.price }, to: { time: d.b.time, price: d.b.price }, color: String(d.direction === 'up' ? params.up : params.down),
      label: `${d.kind === 'hidden' ? 'Hidden ' : ''}${d.direction === 'up' ? 'bull' : 'bear'} div (${macd ? 'MACD' : 'RSI'})`,
    }));
    return { segments };
  },
};
export default plugin;
