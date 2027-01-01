import type { IndicatorPlugin } from '../api';
import { num, col, int, lineIndicator } from '../make';
import { histVol, closes } from '../standard';

// The spread of the last N moves, scaled to a year. TradingView uses 365 on every chart up to daily, whatever the
// candle length, and a seventh of that above daily, and so does this. So it is a true yearly figure on a daily chart only. Our own code.
const plugin = lineIndicator({
  id: 'hist-vol', name: 'Historical volatility', pane: 'sub',
  params: [num('n', 'Length', 10, 2, 400), num('year', 'Candles in a year', 365, 1, 600000), col('color', 'Colour', '#4fc3f7')],
  lines: (c, p) => { return [{ name: 'Historical volatility %', color: String(p.color), values: histVol(closes(c), int(p.n, 10, 2), Number(p.year) || 365) }]; },
});
export default { ...plugin, compute: (ctx) => plugin.compute({ ...ctx, params: { ...ctx.params, year: (Number(ctx.params.year) || 365) / (ctx.tf === 'W' || ctx.tf === 'M' ? 7 : 1) } }) } satisfies IndicatorPlugin;
