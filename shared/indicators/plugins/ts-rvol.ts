import { RVOL } from 'trading-signals';
import { signalPlugin } from '../signals';

// Relative volume, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rvol', name: 'Relative volume', group: 'Volume', pane: 'sub',
  about: 'Volume of this candle against the usual. 2 = twice the normal volume.',
  nums: [['n', 'Length', 20, 2, 500]],
  make: (p) => new RVOL(p.n), guides: [1],
});
