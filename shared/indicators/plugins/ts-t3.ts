import { T3 } from 'trading-signals';
import { signalPlugin } from '../signals';

// T3 average, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-t3', name: 'T3 average', group: 'Trend', pane: 'main',
  about: 'A very smooth average that still turns quickly.',
  nums: [['n', 'Length', 5, 2, 500]],
  make: (p) => new T3(p.n),
});
