import type { IndicatorPlugin, LevelOut } from '../api';
import { TF_SECONDS } from '../../timeframes';
import { OPEN_CHOICES, OWN_OPEN, opensOf } from '../../opens';

// Opening gap: the last price before the market shut against the first price when it opened again. A market that trades round the
// clock only shuts at weekends and holidays, so that is where its gaps are.
const plugin: IndicatorPlugin = {
  id: 'gap',
  name: 'Opening gap',
  params: [{ key: 'starts', label: 'Starts with', type: 'select', default: OWN_OPEN, options: OPEN_CHOICES }, { key: 'color', label: 'Colour', type: 'color', default: '#fff59d' }],
  needs: (_p, tf) => (TF_SECONDS[tf] > 900 ? ['15m'] : []),
  compute: ({ symbol, candles, tf, params, other, session }) => {
    if (!candles.length || TF_SECONDS[tf] > 3600) return {};
    const src = TF_SECONDS[tf] > 900 ? other('15m') : candles;
    const sess = opensOf(symbol, src, Math.min(900, TF_SECONDS[tf]), 'gap', params.starts, session);
    const out: LevelOut[] = [];
    const at = (t: number) => { // last candle starting before t
      let lo = 0, hi = src.length - 1, r = -1;
      while (lo <= hi) { const m = (lo + hi) >> 1; if (src[m].time < t) { r = m; lo = m + 1; } else hi = m - 1; }
      return r;
    };
    for (let k = 0; k < sess.length; k++) {
      const openIdx = at(sess[k].open) + 1; let b = k - 1, prevCloseIdx = b < 0 ? openIdx - 1 : at(sess[b].close!);
      while (b > 0 && b > k - 6 && prevCloseIdx >= 0 && src[prevCloseIdx].time < sess[b].open) prevCloseIdx = at(sess[--b].close!); // a holiday: go back to the last session that had prices
      if (prevCloseIdx < 0 || openIdx >= src.length || src[openIdx].time >= sess[k].open + 3600) continue;
      if (b >= 0 && src[prevCloseIdx].time < sess[b].open) continue; // no prices in the sessions before
      const pc = src[prevCloseIdx].close, op = src[openIdx].open;
      const pct = (100 * (op - pc)) / pc;
      const color = String(params.color);
      out.push({ price: pc, from: sess[k].open, to: sess[k].close, label: 'Prev close', color });
      out.push({ price: op, from: sess[k].open, to: sess[k].close, label: `Open (gap ${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%)`, color });
    }
    return { levels: out };
  },
};
export default plugin;
