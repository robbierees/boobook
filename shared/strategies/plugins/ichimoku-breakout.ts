import type { StrategyPlugin, StrategySignal } from '../api';
import { highest, lowest } from '../../indicators/math';

// Ichimoku cloud breakout: a close out of the cloud with the fast line on the right side of the slow line.
const plugin: StrategyPlugin = {
  id: 'ichimoku-breakout', name: 'Ichimoku cloud breakout', group: 'Trend following',
  rule: 'Standard Ichimoku (9, 26, 52, cloud drawn 26 candles ahead). Buy when a candle closes above the top of the cloud, the candle before it did not, and the conversion line (9) is above the base line (26). Sell on the mirror: a close below the bottom of the cloud with the conversion line below the base line. Enter at that close. The stop is at the base line.',
  about: 'A trend-following entry used on daily and 4-hour charts. Slow to get in and slow to get out; poor in sideways markets where price keeps crossing the cloud.',
  ownTrend: true,
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [], hi = c.map((x) => x.high), lo = c.map((x) => x.low);
    const mid = (p: number) => { const h = highest(hi, p), l = lowest(lo, p); return h.map((v, i) => (v + l[i]) / 2); };
    const conv = mid(9), base = mid(26), b52 = mid(52);
    const top = (i: number) => Math.max((conv[i - 26] + base[i - 26]) / 2, b52[i - 26]), bottom = (i: number) => Math.min((conv[i - 26] + base[i - 26]) / 2, b52[i - 26]);
    for (let i = 79; i < c.length; i++) {
      if (!Number.isFinite(top(i)) || !Number.isFinite(top(i - 1))) continue;
      if (c[i].close > top(i) && c[i - 1].close <= top(i - 1) && conv[i] > base[i]) out.push({ index: i, long: true, entry: c[i].close, stop: base[i] });
      else if (c[i].close < bottom(i) && c[i - 1].close >= bottom(i - 1) && conv[i] < base[i]) out.push({ index: i, long: false, entry: c[i].close, stop: base[i] });
    }
    return out;
  },
};
export default plugin;
