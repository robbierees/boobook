import { NVI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Negative volume index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-nvi', name: 'Negative volume index', group: 'Volume', pane: 'sub',
  about: 'Moves only on quieter days, when the patient money is said to trade.',
  nums: [],
  make: (p) => new NVI(),
});
