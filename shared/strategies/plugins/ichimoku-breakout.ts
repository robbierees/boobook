import type { StrategyPlugin, StrategySignal } from '../api';
import { highest, lowest } from '../../indicators/math';

// Ichimoku cloud breakout: a close out of the cloud with the fast line on the right side of the slow line.
const plugin: StrategyPlugin = {
  id: 'ichimoku-breakout', name: 'Ichimoku cloud breakout', group: 'Trend following',
  rule: 'Settings 9, 26, 52. Buy on the first close where everything agrees: price is above the cloud, the conversion line is above the base line, the cloud ahead is rising (its first line above its second), and the close is above the high of the candle 26 back, counting this one (the lagging line is clear). No second buy until price has closed back in or below the cloud. Sell on the mirror. The stop is at the base line.',
  about: 'A trend-following entry used on daily and 4-hour charts. Slow to get in and slow to get out; poor in sideways markets where price keeps crossing the cloud.',
  ownTrend: true,
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [], hi = c.map((x) => x.high), lo = c.map((x) => x.low);
    const mid = (p: number) => { const h = highest(hi, p), l = lowest(lo, p); return h.map((v, i) => (v + l[i]) / 2); };
    // the cloud is drawn 26 candles ahead counting the candle itself, so today's cloud was worked out 25 candles ago
    const conv = mid(9), base = mid(26), b52 = mid(52);
    const top = (i: number) => Math.max((conv[i - 25] + base[i - 25]) / 2, b52[i - 25]), bottom = (i: number) => Math.min((conv[i - 25] + base[i - 25]) / 2, b52[i - 25]);
    let wait = 0; // the side already taken: no new trade that way until price has closed back in the cloud
    for (let i = 78; i < c.length; i++) {
      const T = top(i), B = bottom(i), k = c[i], a = (conv[i] + base[i]) / 2;
      if (!Number.isFinite(T) || !Number.isFinite(b52[i])) continue;
      if (wait === 1 ? k.close <= T : wait === -1 ? k.close >= B : false) wait = 0;
      if (wait !== 1 && k.close > T && conv[i] > base[i] && a > b52[i] && k.close > hi[i - 25]) { out.push({ index: i, long: true, entry: k.close, stop: base[i] }); wait = 1; }
      else if (wait !== -1 && k.close < B && conv[i] < base[i] && a < b52[i] && k.close < lo[i - 25]) { out.push({ index: i, long: false, entry: k.close, stop: base[i] }); wait = -1; }
    }
    return out;
  },
};
export default plugin;
