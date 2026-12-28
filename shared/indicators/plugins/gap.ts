import type { IndicatorPlugin, LevelOut } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { sessionsBetween } from '../../sessions';

// Opening gap: yesterday's cash-session closing price against today's cash-session opening price.
const plugin: IndicatorPlugin = {
  id: 'gap',
  name: 'Opening gap',
  params: [{ key: 'color', label: 'Colour', type: 'color', default: '#fff59d' }],
  needs: (_p, tf) => (TF_SECONDS[tf] > 900 ? ['15m'] : []),
  compute: ({ candles, tf, params, other, session }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return {};
    const src = TF_SECONDS[tf] > 900 ? other('15m') : candles;
    const sess = sessionsBetween(candles[0].time - 4 * 86400, candles[candles.length - 1].time, session.tz, session.open, session.close);
    const out: LevelOut[] = [];
    const at = (t: number) => { // last candle starting before t
      let lo = 0, hi = src.length - 1, r = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (src[m].time < t) { r = m; lo = m + 1; } else hi = m - 1; }
      return r;
    };
    for (let k = 1; k < sess.length; k++) {
      const prevCloseIdx = at(sess[k - 1].close);
      const openIdx = at(sess[k].open) + 1;
      if (prevCloseIdx < 0 || openIdx >= src.length || src[openIdx].time >= sess[k].open + 3600) continue;
      if (src[prevCloseIdx].time < sess[k - 1].open) continue; // no data inside the previous session
      const pc = src[prevCloseIdx].close, op = src[openIdx].open;
      const diff = op - pc;
      const color = String(params.color);
      out.push({ price: pc, from: sess[k].open, to: sess[k].close, label: 'Prev close', color });
      out.push({ price: op, from: sess[k].open, to: sess[k].close, label: `Open (gap ${diff >= 0 ? '+' : ''}${diff.toFixed(1)})`, color });
    }
    return { levels: out };
  },
};
export default plugin;
