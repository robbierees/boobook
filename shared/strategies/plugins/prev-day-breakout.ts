import type { StrategyPlugin, StrategySignal } from '../api';
import { DAY_ANCHOR, TF_SECONDS } from '../../timeframes';

/** Which trading day a candle belongs to (the broker's day, which rolls over at 22:00 UTC). */
export const tradingDay = (time: number) => Math.floor((time - DAY_ANCHOR) / 86400);

// Break of yesterday's high or low, on an intraday chart.
const plugin: StrategyPlugin = {
  id: 'prev-day-breakout', name: 'Break of yesterday\'s high or low', group: 'Breakout',
  rule: 'Take the high and low of the trading day before. The first candle today to close above yesterday\'s high is a buy; the first to close below yesterday\'s low is a sell. Enter at that close. The stop is 1.5 ATR away. One trade a day, the first break only. Charts under one day only.',
  about: 'Yesterday\'s high and low are the levels most traders watch. A close beyond one can start a trend day, but many breaks are traps, so check it against the daily trend.',
  signals: ({ candles: c, tf, atr }) => {
    const out: StrategySignal[] = [];
    if (TF_SECONDS[tf] >= 86400) return out;
    let day = NaN, hi = -Infinity, lo = Infinity, prevHi = NaN, prevLo = NaN, done = false;
    for (let i = 0; i < c.length; i++) {
      const d = tradingDay(c[i].time);
      if (d !== day) { prevHi = Number.isNaN(day) ? NaN : hi; prevLo = Number.isNaN(day) ? NaN : lo; day = d; hi = -Infinity; lo = Infinity; done = false; }
      if (!done && Number.isFinite(prevHi) && Number.isFinite(atr[i])) {
        if (c[i].close > prevHi) { out.push({ index: i, long: true, entry: c[i].close, stop: c[i].close - 1.5 * atr[i] }); done = true; }
        else if (c[i].close < prevLo) { out.push({ index: i, long: false, entry: c[i].close, stop: c[i].close + 1.5 * atr[i] }); done = true; }
      }
      hi = Math.max(hi, c[i].high); lo = Math.min(lo, c[i].low);
    }
    return out;
  },
};
export default plugin;
