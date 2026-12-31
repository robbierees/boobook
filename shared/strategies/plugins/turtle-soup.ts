import type { StrategyPlugin, StrategySignal } from '../api';

// Turtle soup (Linda Raschke): fade a failed 20-candle breakout.
const plugin: StrategyPlugin = {
  id: 'turtle-soup', name: 'Turtle soup (failed breakout)', group: 'Reversal',
  rule: 'Price makes a new 20-candle low, the earlier 20-candle low was made at least four candles before, and the candle closes back above that earlier low: buy at that close with the stop just under the candle\'s low (0.05 ATR). Mirror for a new 20-candle high that closes back below the earlier high: sell with the stop just over the candle\'s high.',
  about: 'Trades against breakout traders who got trapped. It goes against the last move, so the with-trend switch is ignored.',
  ownTrend: true,
  signals: ({ candles: c, atr }) => {
    const out: StrategySignal[] = [];
    for (let i = 20; i < c.length; i++) {
      let lo = Infinity, loAt = -1, hi = -Infinity, hiAt = -1;
      for (let k = i - 20; k < i; k++) { if (c[k].low <= lo) { lo = c[k].low; loAt = k; } if (c[k].high >= hi) { hi = c[k].high; hiAt = k; } }
      if (c[i].low < lo && i - loAt >= 4 && c[i].close > lo) out.push({ index: i, long: true, entry: c[i].close, stop: c[i].low - 0.05 * atr[i] });
      else if (c[i].high > hi && i - hiAt >= 4 && c[i].close < hi) out.push({ index: i, long: false, entry: c[i].close, stop: c[i].high + 0.05 * atr[i] });
    }
    return out;
  },
};
export default plugin;
