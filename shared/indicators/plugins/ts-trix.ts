import { TRIX } from 'trading-signals';
import { signalPlugin } from '../signals';

// TRIX, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-trix', name: 'TRIX', group: 'Momentum', pane: 'sub',
  about: 'The rate of change of a triple-smoothed average. Above zero = rising.',
  nums: [['n', 'Length', 15, 2, 500]],
  make: (p) => new TRIX(p.n), guides: [0],
});
