import { PVI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Positive volume index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-pvi', name: 'Positive volume index', group: 'Volume', pane: 'sub',
  about: 'Moves only on busier days, when the crowd trades.',
  nums: [],
  make: (p) => new PVI(),
});
