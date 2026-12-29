import type { StrategyPlugin, StrategySignal } from '../api';
import { sma } from '../../indicators/math';

// Three-candle pullback in a trend, entered when the pullback ends.
const plugin: StrategyPlugin = {
  id: 'three-bar-pullback', name: 'Three-candle pullback', group: 'Trend following',
  rule: 'Price is above its 100-candle simple average. Three candles in a row each close lower than the one before. The next candle to close above the high of the candle before it is a buy at that close, with the stop at the lowest low of those four candles. Mirror below the 100 average: three higher closes in a row, then a close below the previous candle\'s low is a sell, with the stop at the highest high of the four.',
  about: 'Buys a dip in an up-trend only once the dip has stopped. It has its own trend test (the 100 average), so the with-trend switch is ignored.',
  ownTrend: true,
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [], m = sma(c.map((x) => x.close), 100);
    for (let i = 100; i < c.length; i++) {
      if (!Number.isFinite(m[i])) continue;
      const down = c[i - 1].close < c[i - 2].close && c[i - 2].close < c[i - 3].close && c[i - 3].close < c[i - 4].close;
      const up = c[i - 1].close > c[i - 2].close && c[i - 2].close > c[i - 3].close && c[i - 3].close > c[i - 4].close;
      if (c[i].close > m[i] && down && c[i].close > c[i - 1].high) out.push({ index: i, long: true, entry: c[i].close, stop: Math.min(c[i].low, c[i - 1].low, c[i - 2].low, c[i - 3].low) });
      else if (c[i].close < m[i] && up && c[i].close < c[i - 1].low) out.push({ index: i, long: false, entry: c[i].close, stop: Math.max(c[i].high, c[i - 1].high, c[i - 2].high, c[i - 3].high) });
    }
    return out;
  },
};
export default plugin;
