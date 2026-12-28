import type { IndicatorPlugin, SegmentOut } from '../api';
import { findSwings } from '../../engine';
import { findStructure } from '../../engine/structure';

// Break of structure (BOS) and change of character (CHoCH). A line runs from the swing that was broken
// to the candle that closed beyond it. BOS = a break with the trend; CHoCH = the first break against it.
// Closed candles only, so a label never appears and then disappears.
const plugin: IndicatorPlugin = {
  id: 'structure',
  name: 'Market structure (BOS and CHoCH)',
  params: [
    { key: 'strength', label: 'Swing strength (candles each side)', type: 'number', default: 5, min: 2, max: 20 },
    { key: 'max', label: 'Most breaks shown', type: 'number', default: 8, min: 1, max: 40 },
    { key: 'chochOnly', label: 'Show only changes of character', type: 'boolean', default: false },
    { key: 'up', label: 'Upward break colour', type: 'color', default: '#00e676' },
    { key: 'down', label: 'Downward break colour', type: 'color', default: '#ff5252' },
  ],
  compute: ({ candles, tf, params }) => {
    const c = candles.slice(0, -1);
    if (c.length < 30) return {};
    const n = Math.max(2, Math.min(20, Math.round(Number(params.strength)) || 5));
    const all = findStructure(c, findSwings(c, tf, n)).filter((b) => !params.chochOnly || b.kind === 'CHoCH');
    const segments: SegmentOut[] = all.slice(-Math.max(1, Math.round(Number(params.max)) || 8)).map((b) => ({
      from: { time: b.swing.time, price: b.swing.price }, to: { time: b.time, price: b.swing.price },
      color: String(b.direction === 'up' ? params.up : params.down), label: `${b.kind} ${b.direction === 'up' ? '▲' : '▼'}`, noDots: true,
    }));
    return { segments };
  },
};
export default plugin;
