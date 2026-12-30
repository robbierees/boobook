import type { IndicatorPlugin, LevelOut } from '../api';
import type { Candle, Tf } from '../../types';
import { TF_SECONDS } from '../../timeframes';

// Previous day / previous week high and low, taken from the broker's own finished D and W candles.
function levels(src: Candle[], srcTf: Tf, from: number, to: number, tag: string, color: string): LevelOut[] {
  const out: LevelOut[] = [];
  const s = TF_SECONDS[srcTf];
  for (let i = 1; i < src.length; i++) {
    const start = src[i].time;
    const end = i + 1 < src.length ? src[i + 1].time : start + s;
    if (end < from || start > to) continue;
    const prev = src[i - 1]; // finished before `start`, so it never changes afterwards
    out.push({ price: prev.high, from: start, to: end, label: `${tag}H`, color });
    out.push({ price: prev.low, from: start, to: end, label: `${tag}L`, color });
  }
  return out;
}

const plugin: IndicatorPlugin = {
  id: 'prev-levels',
  name: 'Previous day / week high & low',
  params: [
    { key: 'day', label: 'Previous day', type: 'boolean', default: true },
    { key: 'week', label: 'Previous week', type: 'boolean', default: true },
    { key: 'dayColor', label: 'Day colour', type: 'color', default: '#90caf9' },
    { key: 'weekColor', label: 'Week colour', type: 'color', default: '#ffcc80' },
  ],
  needs: (p, tf) => {
    const n: Tf[] = [];
    if (p.day && TF_SECONDS[tf] < 86400) n.push('D');
    if (p.week && TF_SECONDS[tf] < 604800) n.push('W');
    return n;
  },
  wantsToday: true,
  compute: ({ candles, tf, params, other }) => {
    if (!candles.length) return {};
    const from = candles[0].time, to = candles[candles.length - 1].time;
    const out: LevelOut[] = [];
    if (params.day && TF_SECONDS[tf] < 86400) out.push(...levels(other('D'), 'D', from, to, 'PD', String(params.dayColor)));
    if (params.week && TF_SECONDS[tf] < 604800) out.push(...levels(other('W'), 'W', from, to, 'PW', String(params.weekColor)));
    return { levels: out };
  },
};
export default plugin;
