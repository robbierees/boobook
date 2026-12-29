import { TRIMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Triangular average (TRIMA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-trima', name: 'Triangular average (TRIMA)', group: 'Trend', pane: 'main',
  about: 'A double-smoothed average that weights the middle of the window most.',
  nums: [['n', 'Length', 20, 2, 500]],
  make: (p) => new TRIMA(p.n),
});
