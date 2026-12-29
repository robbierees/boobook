import { ZLEMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Zero-lag EMA (ZLEMA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-zlema', name: 'Zero-lag EMA (ZLEMA)', group: 'Trend', pane: 'main',
  about: 'An EMA adjusted to remove most of its lag.',
  nums: [['n', 'Length', 20, 2, 500]],
  make: (p) => new ZLEMA(p.n),
});
