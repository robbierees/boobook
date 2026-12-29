import type { StrategyPlugin, StrategySignal } from '../api';
import { psar } from '../../indicators/extra';

// Parabolic SAR flip (Wilder): the dots change side.
const plugin: StrategyPlugin = {
  id: 'psar-flip', name: 'Parabolic SAR flip', group: 'Trend following',
  rule: 'Parabolic SAR (step 0.02, maximum 0.2). When the dots move from above price to below it, buy at that close; when they move from below to above, sell. The stop is at the SAR dot of that candle.',
  about: 'Always-in-the-market trend following. Good in long trends, whipsawed badly in ranges.',
  signals: ({ candles: c }) => {
    const out: StrategySignal[] = [], p = psar(c, 0.02, 0.2);
    for (let i = 1; i < c.length; i++) {
      if (!Number.isFinite(p[i].value) || !Number.isFinite(p[i - 1].value) || p[i].dir === p[i - 1].dir) continue;
      out.push({ index: i, long: p[i].dir === 1, entry: c[i].close, stop: p[i].value });
    }
    return out;
  },
};
export default plugin;
