import type { StrategyPlugin, StrategySignal } from '../api';

// NR7 (Toby Crabel): the narrowest candle of the last seven, then a close out of it.
const plugin: StrategyPlugin = {
  id: 'nr7', name: 'NR7 narrow-range breakout', group: 'Breakout',
  rule: 'A candle has the smallest range (high minus low) of the last seven candles, itself included. If the next candle closes above its high, buy at that close with the stop at the narrow candle\'s low. If it closes below its low, sell with the stop at its high.',
  about: 'Quiet tends to be followed by movement. The stop is tight, so the risk is small but it is hit often.',
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [];
    for (let i = 7; i < c.length; i++) {
      const n = c[i - 1], range = n.high - n.low;
      let narrowest = true;
      for (let k = i - 7; k < i - 1; k++) if (c[k].high - c[k].low <= range) narrowest = false;
      if (!narrowest) continue;
      if (c[i].close > n.high) out.push({ index: i, long: true, entry: c[i].close, stop: n.low });
      else if (c[i].close < n.low) out.push({ index: i, long: false, entry: c[i].close, stop: n.high });
    }
    return out;
  },
};
export default plugin;
