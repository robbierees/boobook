import type { IndicatorPlugin, SegmentOut, BoxOut } from '../api';
import { findSwings } from '../../engine';
import { findHarmonics } from '../../engine/patterns';

// Harmonic patterns: Gartley, Bat, Butterfly and Crab. Five swings (X, A, B, C, D) whose legs sit at set
// Fibonacci ratios of each other. The pattern is complete at D, which is where a turn is looked for.
const plugin: IndicatorPlugin = {
  id: 'harmonics',
  name: 'Harmonic patterns (Gartley, Bat, Butterfly, Crab)',
  params: [
    { key: 'strength', label: 'Swing strength (candles each side)', type: 'number', default: 4, min: 2, max: 20 },
    { key: 'tol', label: 'How exact the ratios must be (lower = stricter)', type: 'number', default: 0.06, min: 0.01, max: 0.2 },
    { key: 'max', label: 'Most patterns shown', type: 'number', default: 3, min: 1, max: 10 },
    { key: 'up', label: 'Bullish colour', type: 'color', default: '#00e676' },
    { key: 'down', label: 'Bearish colour', type: 'color', default: '#ff5252' },
  ],
  compute: ({ candles, tf, params }) => {
    const c = candles.slice(0, -1);
    if (c.length < 40) return {};
    const found = findHarmonics(findSwings(c, tf, Math.max(2, Math.min(20, Math.round(Number(params.strength)) || 4))), Number(params.tol) || 0.06).slice(-Math.max(1, Math.round(Number(params.max)) || 3));
    const segments: SegmentOut[] = [], boxes: BoxOut[] = [];
    for (const h of found) {
      const color = String(h.direction === 'up' ? params.up : params.down), p = h.points;
      for (let i = 0; i < 4; i++) segments.push({ from: { time: p[i].time, price: p[i].price }, to: { time: p[i + 1].time, price: p[i + 1].price }, color, label: i === 3 ? `${h.name} ${h.direction === 'up' ? '▲' : '▼'} D` : 'XABC'[i + 1] });
      // the two dashed sides that make the familiar "M" or "W" shape
      for (const [a, b] of [[0, 2], [2, 4]]) segments.push({ from: { time: p[a].time, price: p[a].price }, to: { time: p[b].time, price: p[b].price }, color, label: '', noDots: true });
    }
    return { segments, boxes };
  },
};
export default plugin;
