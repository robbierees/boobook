import type { StrategyPlugin, StrategySignal } from '../api';

// An engulfing candle at a 20-candle extreme.
const plugin: StrategyPlugin = {
  id: 'engulfing-extreme', name: 'Engulfing candle at an extreme', group: 'Reversal',
  rule: 'A falling candle is followed by a rising candle whose body covers the whole body of the falling one (bullish engulfing), and the lower of the two lows is the lowest low of the last 20 candles: buy at that close with the stop at that low. Mirror for a bearish engulfing whose high is the highest high of the last 20 candles: sell with the stop at that high.',
  about: 'A reversal candle only means something where a reversal could matter, so it is only taken at a fresh 20-candle extreme. It goes against the last move, so the with-trend switch is ignored.',
  ownTrend: true,
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [];
    for (let i = 19; i < c.length; i++) {
      const a = c[i - 1], b = c[i];
      let lo = Infinity, hi = -Infinity;
      for (let k = i - 19; k <= i; k++) { lo = Math.min(lo, c[k].low); hi = Math.max(hi, c[k].high); }
      if (a.close < a.open && b.close > b.open && b.close >= a.open && b.open <= a.close && Math.min(a.low, b.low) === lo) out.push({ index: i, long: true, entry: b.close, stop: lo });
      else if (a.close > a.open && b.close < b.open && b.close <= a.open && b.open >= a.close && Math.max(a.high, b.high) === hi) out.push({ index: i, long: false, entry: b.close, stop: hi });
    }
    return out;
  },
};
export default plugin;
