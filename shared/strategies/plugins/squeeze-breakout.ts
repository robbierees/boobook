import type { StrategyPlugin, StrategySignal } from '../api';
import { squeeze } from '../../indicators/extra';

// Squeeze breakout (after John Carter / LazyBear): the bands pinch inside the channel, then let go.
const plugin: StrategyPlugin = {
  id: 'squeeze-breakout', name: 'Squeeze breakout', group: 'Breakout',
  rule: 'The Bollinger bands (20, 2) sit inside the Keltner channel (20-candle average plus and minus 1.5 ATR (20)) for at least five candles in a row: that is the squeeze. On the first candle where the squeeze ends, buy if the squeeze momentum is above zero and sell if it is below. Enter at that close. The stop is 2 ATR away.',
  about: 'Looks for a market coiling up before it moves. The momentum reading picks the side, and it can be wrong when the release is a fake-out.',
  signals: ({ candles: c, atr }) => {
    const out: StrategySignal[] = [], s = squeeze(c, 20, 2, 1.5, true);
    let run = 0;
    for (let i = 0; i < c.length; i++) {
      if (s.on[i]) { run++; continue; }
      if (run >= 5 && Number.isFinite(s.mom[i]) && Number.isFinite(atr[i]) && s.mom[i] !== 0) { const long = s.mom[i] > 0; out.push({ index: i, long, entry: c[i].close, stop: long ? c[i].close - 2 * atr[i] : c[i].close + 2 * atr[i] }); }
      run = 0;
    }
    return out;
  },
};
export default plugin;
