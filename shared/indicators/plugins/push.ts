import type { IndicatorPlugin } from '../api';
import { col, int, num } from '../make';
import { marketTz } from '../../analytics';
import { TF_SECONDS } from '../../timeframes';
import { PUSH, pushBase, pushRead } from '../../engine/boobook';

// Push: who is moving price, and whether the candle is big for the time of day. Our own design. The bar of a candle still forming moves until it closes; finished bars never change.
const plugin: IndicatorPlugin = {
  id: 'push', name: 'Push', group: 'Momentum',
  about: 'A bar under every candle. Above the middle buyers are pushing price up, below it sellers are pushing it down, and taller is stronger. Bright means the candle is big for that time of day; dark means it is normal or small. Price jumping between candles counts too. It is worked out from price, not from orders. It shows what price is doing now and does not predict.',
  params: [num('length', 'Candles blended together', PUSH.length, 2, 50), { key: 'big', label: 'Bright from (times the normal size)', type: 'number', default: PUSH.big, min: 1, max: 4 },
    col('up', 'Buyers, big candle', '#3ee08f'), col('upQuiet', 'Buyers, normal candle', '#1d6b46'), col('down', 'Sellers, big candle', '#ff6b81'), col('downQuiet', 'Sellers, normal candle', '#7d3441')],
  needs: (_p, tf) => (TF_SECONDS[tf] < 86400 ? [pushBase(tf)] : []), needsCount: 2500,
  compute: ({ symbol, candles, tf, params, other }) => {
    const read = pushRead(candles, TF_SECONDS[tf] < 86400 ? other(pushBase(tf)) : [], tf, marketTz(symbol), { ...PUSH, length: int(params.length, PUSH.length, 2, 50), big: Math.max(1, Number(params.big) || PUSH.big) });
    return { lines: [{ name: 'Push', color: String(params.up), pane: 'sub', bars: [-100, 100], points: read.map((r) => ({ time: r.time, value: r.push, color: String(r.push >= 0 ? (r.big ? params.up : params.upQuiet) : r.big ? params.down : params.downQuiet), note: `${r.push >= 0 ? 'buyers' : 'sellers'}, candle ${r.size.toFixed(1)}x normal for this time${r.big ? ', big' : ''}` })) }], guides: [0] };
  },
};
export default plugin;
