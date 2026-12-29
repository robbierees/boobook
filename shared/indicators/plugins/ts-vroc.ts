import { VROC } from 'trading-signals';
import { signalPlugin } from '../signals';

// Volume rate of change, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-vroc', name: 'Volume rate of change', group: 'Volume', pane: 'sub',
  about: 'How much volume has changed over N candles, in percent.',
  nums: [['n', 'Length', 14, 1, 500]],
  make: (p) => new VROC(p.n), guides: [0],
});
