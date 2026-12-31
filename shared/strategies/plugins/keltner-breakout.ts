import type { StrategyPlugin, StrategySignal } from '../api';
import { atr as atrOf, ema } from '../../indicators/math';

// Keltner channel breakout: a close outside the channel, stop at the middle line.
const plugin: StrategyPlugin = {
  id: 'keltner-breakout', name: 'Keltner channel breakout', group: 'Breakout',
  rule: 'The channel is the 20-candle EMA plus and minus 2 ATR (10). Buy when a candle closes above the upper line and the candle before it did not close above its upper line. Sell on the mirror below the lower line. Enter at that close. The stop is at the 20 EMA.',
  about: 'A volatility breakout: price has moved further than usual from its average. Strong in trends; in a range it buys the top and sells the bottom.',
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [], atr = atrOf(c, 10), e = ema(c.map((x) => x.close), 20);
    for (let i = 21; i < c.length; i++) {
      if (!Number.isFinite(e[i - 1]) || !Number.isFinite(atr[i - 1])) continue;
      if (c[i].close > e[i] + 2 * atr[i] && c[i - 1].close <= e[i - 1] + 2 * atr[i - 1]) out.push({ index: i, long: true, entry: c[i].close, stop: e[i] });
      else if (c[i].close < e[i] - 2 * atr[i] && c[i - 1].close >= e[i - 1] - 2 * atr[i - 1]) out.push({ index: i, long: false, entry: c[i].close, stop: e[i] });
    }
    return out;
  },
};
export default plugin;
