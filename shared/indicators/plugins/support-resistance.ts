import type { IndicatorPlugin } from '../api';
import { finished, TF_SECONDS } from '../../timeframes';
import { levelsFor } from '../../engine/reallevels';

// Support and resistance: the few prices where the weekly, daily, 4-hour and 1-hour charts clearly turned. Each chart shows the ones
// that suit it (see levelsFor), always at the same price, and the 4-hour and 1-hour ones are those the breakout messages use.
/** Your own thickness setting, kept to something sensible. */
const thickness = (x: unknown) => Math.max(0.5, Math.min(3, Number(x) || 1));
const LOOK = {
  W: { key: 'colorW', color: '#ff7a1a', width: 1.67, name: 'Weekly' },
  D: { key: 'color', color: '#ffd166', width: 1.33, name: 'Daily' },
  '4h': { key: 'color4h', color: '#22d3ee', width: 1.15, name: '4h' },
  '1h': { key: 'color1h', color: '#c084fc', width: 1, name: '1h' },
};
const plugin: IndicatorPlugin = {
  id: 'support-resistance',
  name: 'Support and resistance',
  group: 'Structure',
  about: 'The prices where the market really turned. Weekly, daily, 4-hour and 1-hour levels each have their own colour, and the bigger ones are a little thicker. A chart shows only the major ones around price: its own nearest and the nearest bigger one, above and below.',
  params: [
    { key: 'each', label: 'How many of each, above and below price', type: 'number', default: 1, min: 1, max: 4 },
    { key: 'labels', label: 'Show labels', type: 'boolean', default: true },
    { key: 'thick', label: 'Line thickness (1 is normal, 2 is double)', type: 'number', default: 1, min: 0.5, max: 3 },
    { key: 'colorW', label: 'Weekly colour', type: 'color', default: '#ff7a1a' },
    { key: 'color', label: 'Daily colour', type: 'color', default: '#ffd166' },
    { key: 'color4h', label: '4-hour colour', type: 'color', default: '#22d3ee' },
    { key: 'color1h', label: '1-hour colour', type: 'color', default: '#c084fc' },
  ],
  needs: (_p, tf) => (TF_SECONDS[tf] > 86400 ? ['W'] : tf === 'D' ? ['W', 'D'] : ['W', 'D', '4h', '1h']),
  needsCount: 401,
  compute: ({ candles, tf, params, other }) => {
    if (!candles.length) return {};
    // the newest candle of each may still be forming, so it is left out: a line never moves because of an unfinished candle
    const done = (t: 'W' | 'D' | '4h' | '1h', n: number) => finished(other(t), t, candles).slice(-n), price = candles[candles.length - 1].close;
    const sec = TF_SECONDS[tf], small = sec < 86400;
    return { levels: levelsFor(sec, price, { W: done('W', 208), D: sec <= 86400 ? done('D', 400) : [], h4: small ? done('4h', 200) : [], h1: small ? done('1h', 300) : [] }, Math.max(1, Math.min(4, Math.round(Number(params.each)) || 1))).map((l) => ({
      price: l.price, from: candles[0].time, solid: true, width: LOOK[l.tf].width * thickness(params.thick), color: String(params[LOOK[l.tf].key] || LOOK[l.tf].color),
      label: params.labels === false ? '' : `${LOOK[l.tf].name} ${price >= l.price ? 'support' : 'resistance'}`,
    })) };
  },
};
export default plugin;
