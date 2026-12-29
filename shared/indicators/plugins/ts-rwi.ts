import { RandomWalkIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Random walk index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rwi', name: 'Random walk index', group: 'Trend', pane: 'sub',
  about: 'Is the move more than chance? Above 1 = a real trend.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new RandomWalkIndex(p.n), guides: [1],
});
