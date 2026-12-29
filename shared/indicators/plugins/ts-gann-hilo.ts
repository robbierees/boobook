import { GannHiLo } from 'trading-signals';
import { signalPlugin } from '../signals';

// Gann HiLo, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-gann-hilo', name: 'Gann HiLo', group: 'Trend', pane: 'main',
  about: 'A stepped line that flips sides when the trend flips.',
  nums: [['n', 'Length', 13, 2, 500]],
  make: (p) => new GannHiLo({ highInterval: p.n, lowInterval: p.n }),
});
