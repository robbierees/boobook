import type { StrategyPlugin, StrategySignal } from '../api';
import { ema } from '../../indicators/math';

/** TRIX as the published page uses it: the one-candle change of a 9-candle average smoothed three times, and its own 3-candle average. */
export function trix(close: number[], n = 9, signal = 3) {
  const flat = close.map(() => NaN), over = (v: number[], p: number) => { const at = v.findIndex(Number.isFinite); return at < 0 ? flat : [...v.slice(0, at), ...ema(v.slice(at), p)]; };
  const smooth = over(over(over(close, n), n), n), line = smooth.map((v, i) => (i ? 100 * (v / smooth[i - 1] - 1) : NaN));
  return { line, signal: over(line, signal) };
}

// Three-bar pullback, entered when price gets back past the last of the three (Trading Setups Review).
const plugin: StrategyPlugin = {
  id: 'three-bar-pullback', name: 'Three-candle pullback', group: 'Trend following',
  rule: 'Three candles in a row close below their own open while TRIX (9) stays above its 3-candle signal line, so the trend is still up. Buy when a candle closes above the high of the third one, as long as that happens within five candles, with the stop at the lowest low since the pullback began. Mirror for a sell: three candles in a row that close above their open while TRIX is below its signal line, then a close below the low of the third, with the stop at the highest high.',
  about: 'Buys a dip in an up-trend only once the dip has stopped. It has its own trend test (TRIX), so the with-trend switch is ignored.',
  ownTrend: true,
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [], t = trix(c.map((x) => x.close));
    for (let i = 30; i < c.length; i++) for (const long of [true, false]) {
      // k = the third candle of the newest pullback that is still waiting
      const k = [1, 2, 3, 4, 5].map((back) => i - back).find((q) => [q - 2, q - 1, q].every((j) => (long ? c[j].close < c[j].open : c[j].close > c[j].open)) && (long ? t.line[q] > t.signal[q] : t.line[q] < t.signal[q]));
      if (k === undefined) continue;
      const past = (x: { close: number }) => (long ? x.close > c[k].high : x.close < c[k].low), run = c.slice(k - 2, i + 1);
      if (!past(c[i]) || c.slice(k + 1, i).some(past)) continue; // not there yet, or it already went
      out.push({ index: i, long, entry: c[i].close, stop: long ? Math.min(...run.map((x) => x.low)) : Math.max(...run.map((x) => x.high)) });
      break;
    }
    return out;
  },
};
export default plugin;
