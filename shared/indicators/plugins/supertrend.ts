import type { IndicatorPlugin, LineOut } from '../api';
import type { Candle } from '../../types';
import { atr } from '../math';

/** Supertrend (Olivier Seban): a trailing line that sits under price in an up-trend and over it in a down-trend. dir 1 = up. */
export function supertrend(c: Candle[], period: number, mult: number): { value: number; dir: 1 | -1 }[] {
  const a = atr(c, period), out: { value: number; dir: 1 | -1 }[] = c.map(() => ({ value: NaN, dir: 1 }));
  let up = NaN, dn = NaN, dir: 1 | -1 = 1;
  for (let i = 0; i < c.length; i++) {
    if (!Number.isFinite(a[i])) continue;
    const mid = (c[i].high + c[i].low) / 2, bu = mid + mult * a[i], bl = mid - mult * a[i], pc = c[i - 1]?.close ?? c[i].close;
    const first = !Number.isFinite(up);
    up = first || bu < up || pc > up ? bu : up;   // the upper band only ever tightens while price stays below it
    dn = first || bl > dn || pc < dn ? bl : dn;   // and the lower band while price stays above it
    if (first) dir = c[i].close >= mid ? 1 : -1;
    else if (dir === 1 && c[i].close < dn) dir = -1;
    else if (dir === -1 && c[i].close > up) dir = 1;
    out[i] = { value: dir === 1 ? dn : up, dir };
  }
  return out;
}
const plugin: IndicatorPlugin = {
  id: 'supertrend',
  name: 'Supertrend',
  params: [
    { key: 'period', label: 'ATR length', type: 'number', default: 10, min: 1, max: 200 },
    { key: 'mult', label: 'Distance (× ATR)', type: 'number', default: 3, min: 0.5, max: 10 },
    { key: 'upColor', label: 'Up-trend colour', type: 'color', default: '#3ee08f' },
    { key: 'downColor', label: 'Down-trend colour', type: 'color', default: '#ff6b81' },
  ],
  compute: ({ candles, params }) => {
    const st = supertrend(candles, Math.max(1, Math.round(Number(params.period) || 10)), Number(params.mult) || 3);
    const lines: LineOut[] = [];
    let cur: LineOut | null = null, curDir = 0;
    for (let i = 0; i < candles.length; i++) {
      const s = st[i];
      if (!Number.isFinite(s.value)) continue;
      if (!cur || s.dir !== curDir) { cur = { name: `Supertrend ${s.dir === 1 ? 'up' : 'down'} from ${candles[i].time}`, title: 'Supertrend', // each stretch needs its own name, or the chart treats them as one line
         color: String(s.dir === 1 ? params.upColor : params.downColor), pane: 'main', points: [] }; curDir = s.dir; lines.push(cur); }
      cur.points.push({ time: candles[i].time, value: s.value });
    }
    return { lines: lines.slice(-60) }; // one line per stretch of trend; the oldest stretches are left out to keep the chart quick
  },
};
export default plugin;
