import type { IndicatorPlugin } from '../api';
import type { Candle } from '../../types';
import { toPoints } from '../math';

/** ADX with +DI and -DI (Welles Wilder). ADX measures how strong a trend is, whichever way it points. */
export function adx(c: Candle[], n: number): { adx: number[]; plus: number[]; minus: number[] } {
  const len = c.length, plus = c.map(() => NaN), minus = c.map(() => NaN), out = c.map(() => NaN);
  let tr = 0, pd = 0, md = 0, dxSum = 0, dxCount = 0, prev = NaN;
  for (let i = 1; i < len; i++) {
    const upMove = c[i].high - c[i - 1].high, downMove = c[i - 1].low - c[i].low;
    const p = upMove > downMove && upMove > 0 ? upMove : 0, m = downMove > upMove && downMove > 0 ? downMove : 0;
    const t = Math.max(c[i].high - c[i].low, Math.abs(c[i].high - c[i - 1].close), Math.abs(c[i].low - c[i - 1].close));
    if (i <= n) { tr += t; pd += p; md += m; if (i < n) continue; }
    else { tr = tr - tr / n + t; pd = pd - pd / n + p; md = md - md / n + m; }
    plus[i] = tr ? (100 * pd) / tr : 0; minus[i] = tr ? (100 * md) / tr : 0;
    const sum = plus[i] + minus[i], dx = sum ? (100 * Math.abs(plus[i] - minus[i])) / sum : 0;
    if (dxCount < n) { dxSum += dx; dxCount++; if (dxCount === n) { prev = dxSum / n; out[i] = prev; } }
    else { prev = (prev * (n - 1) + dx) / n; out[i] = prev; }
  }
  return { adx: out, plus, minus };
}
const plugin: IndicatorPlugin = {
  id: 'adx',
  name: 'ADX and DI (trend strength)',
  params: [
    { key: 'period', label: 'Length', type: 'number', default: 14, min: 2, max: 200 },
    { key: 'di', label: 'Show the +DI and -DI lines', type: 'boolean', default: true },
    { key: 'color', label: 'ADX colour', type: 'color', default: '#ffffff' },
    { key: 'plusColor', label: '+DI colour', type: 'color', default: '#3ee08f' },
    { key: 'minusColor', label: '-DI colour', type: 'color', default: '#ff6b81' },
  ],
  compute: ({ candles, params }) => {
    const n = Math.max(2, Math.round(Number(params.period) || 14)), v = adx(candles, n);
    const lines = [{ name: `ADX ${n}`, color: String(params.color), pane: 'sub' as const, points: toPoints(candles, v.adx) }];
    if (params.di) lines.push({ name: '+DI', color: String(params.plusColor), pane: 'sub', points: toPoints(candles, v.plus) }, { name: '-DI', color: String(params.minusColor), pane: 'sub', points: toPoints(candles, v.minus) });
    return { lines, guides: [25] };
  },
};
export default plugin;
