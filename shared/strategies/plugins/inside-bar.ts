import type { StrategyPlugin, StrategySignal } from '../api';

// Inside bar breakout: a quiet candle that sits wholly inside the one before it, then a close out of that bigger candle.
const plugin: StrategyPlugin = {
  id: 'inside-bar', name: 'Inside bar breakout', group: 'Breakout',
  rule: 'A candle sits wholly inside the candle before it (the "mother" candle): its high is no higher and its low no lower. The next candle to close above the mother candle\'s high is a buy, with the stop at the mother candle\'s low. A close below the mother candle\'s low is a sell, with the stop at its high. Only the candle straight after the inside bar counts.',
  about: 'A pause, then a push. Works best when the pause comes during a trend; in a sideways market the breaks often fail.',
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [];
    for (let i = 2; i < c.length; i++) {
      const m = c[i - 2], inside = c[i - 1];
      if (!(inside.high <= m.high && inside.low >= m.low)) continue;
      if (c[i].close > m.high) out.push({ index: i, long: true, entry: c[i].close, stop: m.low });
      else if (c[i].close < m.low) out.push({ index: i, long: false, entry: c[i].close, stop: m.high });
    }
    return out;
  },
};
export default plugin;
