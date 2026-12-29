import type { StrategyPlugin, StrategySignal } from '../api';
import { adx } from '../../indicators/plugins/adx';

// Wilder's directional movement: the +DI and -DI lines cross while the ADX says there is a trend.
const plugin: StrategyPlugin = {
  id: 'adx-di-cross', name: 'ADX and DI cross', group: 'Trend following',
  rule: 'With the 14-candle ADX above 20, buy when +DI crosses above -DI and sell when -DI crosses above +DI. Enter at that close. The stop is 2 ATR away.',
  about: 'Wilder\'s own trend system. The ADX test keeps it out of flat markets, at the cost of getting in late.',
  signals: ({ candles: c, atr }) => {
    const out: StrategySignal[] = [], d = adx(c, 14);
    for (let i = 1; i < c.length; i++) {
      if (!(d.adx[i] > 20) || !Number.isFinite(d.plus[i - 1]) || !Number.isFinite(d.minus[i - 1]) || !Number.isFinite(atr[i])) continue;
      if (d.plus[i] > d.minus[i] && d.plus[i - 1] <= d.minus[i - 1]) out.push({ index: i, long: true, entry: c[i].close, stop: c[i].close - 2 * atr[i] });
      else if (d.minus[i] > d.plus[i] && d.minus[i - 1] <= d.plus[i - 1]) out.push({ index: i, long: false, entry: c[i].close, stop: c[i].close + 2 * atr[i] });
    }
    return out;
  },
};
export default plugin;
