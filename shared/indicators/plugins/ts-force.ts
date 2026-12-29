import { ForceIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Force index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-force', name: 'Force index', group: 'Volume', pane: 'sub',
  about: 'Price change times volume. Above zero = buyers in control.',
  nums: [['n', 'Length', 13, 2, 500]],
  make: (p) => new ForceIndex(p.n), guides: [0],
});
