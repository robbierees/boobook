import type { StrategyPlugin, StrategySignal } from '../api';
import { sma } from '../../indicators/math';

// Golden cross and death cross: the 50 average crossing the 200 average.
const plugin: StrategyPlugin = {
  id: 'golden-cross', name: 'Golden cross (50 and 200 average)', group: 'Trend following',
  rule: 'Buy when the 50-candle simple average crosses above the 200-candle simple average (the golden cross). Sell when it crosses below (the death cross). Enter at that close. The stop is 3 ATR away.',
  about: 'The best-known long-term trend signal, mostly used on daily charts. Very few trades and always late, so the sample is usually too small to judge.',
  ownTrend: true,
  signals: ({ candles: c, atr }) => {
    const out: StrategySignal[] = [], cl = c.map((x) => x.close), a = sma(cl, 50), b = sma(cl, 200);
    for (let i = 200; i < c.length; i++) {
      if (!Number.isFinite(b[i - 1]) || !Number.isFinite(atr[i])) continue;
      if (a[i] > b[i] && a[i - 1] <= b[i - 1]) out.push({ index: i, long: true, entry: cl[i], stop: cl[i] - 3 * atr[i] });
      else if (a[i] < b[i] && a[i - 1] >= b[i - 1]) out.push({ index: i, long: false, entry: cl[i], stop: cl[i] + 3 * atr[i] });
    }
    return out;
  },
};
export default plugin;
