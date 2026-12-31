import type { IndicatorPlugin, MarkOut } from '../api';
import { tdSequential } from '../../engine/patterns';

// TD Sequential counts. Setup: 9 closes in a row below (buy side) or above (sell side) the close 4 candles
// earlier: a sign the move is tired. Countdown: after a finished setup, 13 further closes beyond the low/high
// of 2 candles earlier, starting from the ninth itself: a sign it is exhausted. The 13 waits for a low (high) beyond the eighth's close. Closed candles only.
const plugin: IndicatorPlugin = {
  id: 'td-sequential',
  name: 'TD Sequential counts (9 and 13)',
  params: [
    { key: 'all', label: 'Show every count from 1 (off = only the 9s and 13s)', type: 'boolean', default: false },
    { key: 'countdown', label: 'Show the 13 countdown', type: 'boolean', default: true },
    { key: 'max', label: 'Most marks shown', type: 'number', default: 80, min: 5, max: 400 },
    { key: 'buy', label: 'Buy-side colour', type: 'color', default: '#00e676' },
    { key: 'sell', label: 'Sell-side colour', type: 'color', default: '#ff5252' },
  ],
  compute: ({ candles, params }) => {
    const c = candles.slice(0, -1);
    const marks: MarkOut[] = tdSequential(c)
      .filter((t) => (t.phase === 'setup' ? params.all || t.count === 9 : params.countdown && (params.all || t.count === 13)))
      .slice(-Math.max(5, Math.round(Number(params.max)) || 80))
      .map((t) => ({ time: c[t.index].time, price: t.side === 'buy' ? c[t.index].low : c[t.index].high, above: t.side === 'sell', text: t.phase === 'countdown' ? `C${t.count}` : String(t.count), color: String(params[t.side]) }));
    return { marks };
  },
};
export default plugin;
