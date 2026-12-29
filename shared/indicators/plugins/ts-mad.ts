import { MAD } from 'trading-signals';
import { signalPlugin } from '../signals';

// Mean absolute deviation, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-mad', name: 'Mean absolute deviation', group: 'Volatility', pane: 'sub',
  about: 'The average distance of the last N closes from their own average, in price points. A plain measure of how spread out price has been.',
  nums: [['n', 'Length', 20, 2, 400]],
  make: (p) => new MAD(p.n),
});
