import type { IndicatorPlugin, LevelOut } from '../api';
import type { Tf } from '../../types';
import { TF_SECONDS } from '../../timeframes';

/** Classic floor-trader pivot points from the previous finished candle (high, low, close). */
export function pivots(h: number, l: number, c: number) {
  const p = (h + l + c) / 3;
  return { P: p, R1: 2 * p - l, S1: 2 * p - h, R2: p + (h - l), S2: p - (h - l), R3: h + 2 * (p - l), S3: l - 2 * (h - p) };
}
export const PIVOT_KINDS = ['Classic', 'Fibonacci', 'Woodie', 'Camarilla', 'DeMark'] as const;
/** The same idea by five published methods. `o` and `c` belong to the finished candle, `now` is the new one's open (Woodie). */
export function pivotSet(kind: string, o: number, h: number, l: number, c: number, now: number): Partial<ReturnType<typeof pivots>> & { P: number; R1: number; S1: number } {
  const r = h - l, k = pivots(h, l, c);
  if (kind === 'Fibonacci') return { P: k.P, R1: k.P + 0.382 * r, S1: k.P - 0.382 * r, R2: k.P + 0.618 * r, S2: k.P - 0.618 * r, R3: k.P + r, S3: k.P - r };
  if (kind === 'Woodie') { const p = (h + l + 2 * now) / 4; return { P: p, R1: 2 * p - l, S1: 2 * p - h, R2: p + r, S2: p - r, R3: h + 2 * (p - l), S3: l - 2 * (h - p) }; }
  if (kind === 'Camarilla') return { P: k.P, R1: c + (1.1 * r) / 12, S1: c - (1.1 * r) / 12, R2: c + (1.1 * r) / 6, S2: c - (1.1 * r) / 6, R3: c + (1.1 * r) / 4, S3: c - (1.1 * r) / 4 };
  if (kind === 'DeMark') { const x = c === o ? h + l + 2 * c : c > o ? 2 * h + l + c : 2 * l + h + c; return { P: x / 4, R1: x / 2 - l, S1: x / 2 - h }; }
  return k;
}
const plugin: IndicatorPlugin = {
  id: 'pivots',
  name: 'Pivot points',
  params: [
    { key: 'kind', label: 'Method', type: 'select', default: 'Classic', options: [...PIVOT_KINDS] },
    { key: 'basis', label: 'Worked out from', type: 'select', default: 'day', options: ['day', 'week'] },
    { key: 'count', label: 'How many periods to show', type: 'number', default: 2, min: 1, max: 20 },
    { key: 'third', label: 'Show the third levels (R3, S3)', type: 'boolean', default: false },
    { key: 'pColor', label: 'Pivot colour', type: 'color', default: '#ffffff' },
    { key: 'rColor', label: 'Resistance colour', type: 'color', default: '#ff8a80' },
    { key: 'sColor', label: 'Support colour', type: 'color', default: '#80e8a6' },
  ],
  // On a daily chart, daily pivots cannot be drawn (each would last one candle), so the weekly ones are used.
  needs: (p, tf) => { const src: Tf = p.basis === 'week' || tf === 'D' ? 'W' : 'D'; return TF_SECONDS[tf] < TF_SECONDS[src] ? [src] : []; },
  wantsToday: true,
  compute: ({ candles, tf, params, other }) => {
    const srcTf: Tf = params.basis === 'week' || tf === 'D' ? 'W' : 'D';
    if (!candles.length || TF_SECONDS[tf] >= TF_SECONDS[srcTf]) return {};
    const src = other(srcTf), from = candles[0].time, to = candles[candles.length - 1].time, out: LevelOut[] = [];
    const n = Math.max(1, Math.round(Number(params.count) || 2));
    let shown = 0;
    for (let i = src.length - 1; i >= 1 && shown < n; i--) {
      const start = src[i].time, end = i + 1 < src.length ? src[i + 1].time : start + TF_SECONDS[srcTf];
      if (start > to) continue;
      if (end < from) break;
      const prev = src[i - 1], v = pivotSet(String(params.kind), prev.open, prev.high, prev.low, prev.close, src[i].open); // finished before `start`, so these never change
      const add = (label: string, price: number, color: unknown) => out.push({ price, from: start, to: end, label, color: String(color) });
      add('P', v.P, params.pColor); add('R1', v.R1, params.rColor); add('S1', v.S1, params.sColor);
      if (v.R2 !== undefined && v.S2 !== undefined) { add('R2', v.R2, params.rColor); add('S2', v.S2, params.sColor); }
      if (params.third && v.R3 !== undefined && v.S3 !== undefined) { add('R3', v.R3, params.rColor); add('S3', v.S3, params.sColor); }
      shown++;
    }
    return { levels: out };
  },
};
export default plugin;
