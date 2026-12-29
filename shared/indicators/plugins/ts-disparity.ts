import { DisparityIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Disparity index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-disparity', name: 'Disparity index', group: 'Momentum', pane: 'sub',
  about: 'How far price is from its average, in percent.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new DisparityIndex(p.n), guides: [0],
});
