import type { IndicatorPlugin, LevelOut } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { sessionsBetween } from '../../sessions';

// High and low of the first hour of the cash session. The lines only appear once that hour has
// finished, so they never move afterwards.
const plugin: IndicatorPlugin = {
  id: 'first-hour',
  name: 'First-hour range',
  params: [{ key: 'color', label: 'Colour', type: 'color', default: '#a5d6a7' }],
  needs: (_p, tf) => (TF_SECONDS[tf] > 900 ? ['15m'] : []),
  compute: ({ candles, tf, params, other, session }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return {};
    const src = TF_SECONDS[tf] > 900 ? other('15m') : candles;
    const s = TF_SECONDS[tf] > 900 ? 900 : TF_SECONDS[tf];
    const last = candles[candles.length - 1].time + TF_SECONDS[tf];
    const sess = sessionsBetween(candles[0].time, last, session.tz, session.open, session.close);
    const out: LevelOut[] = [];
    let i = 0;
    for (let k = 0; k < sess.length; k++) {
      const o = sess[k].open, hourEnd = o + 3600;
      let hi = -Infinity, lo = Infinity;
      while (i < src.length && src[i].time < o) i++;
      let j = i;
      for (; j < src.length && src[j].time < hourEnd; j++) { hi = Math.max(hi, src[j].high); lo = Math.min(lo, src[j].low); }
      // complete only when a candle that starts after the first hour exists (the hour has finished)
      const complete = hi > -Infinity && j < src.length;
      void s; void last;
      if (!complete) continue;
      const to = k + 1 < sess.length ? sess[k + 1].open : undefined;
      out.push({ price: hi, from: hourEnd, to, label: '1H High', color: String(params.color) });
      out.push({ price: lo, from: hourEnd, to, label: '1H Low', color: String(params.color) });
    }
    return { levels: out };
  },
};
export default plugin;
