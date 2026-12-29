import { WMA } from 'trading-signals';
import { signalPlugin } from '../signals';

// Weighted moving average (WMA), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-wma', name: 'Weighted moving average (WMA)', group: 'Trend', pane: 'main',
  about: 'An average that counts recent closes more than old ones.',
  nums: [['n', 'Length', 20, 2, 500]],
  make: (p) => new WMA(p.n),
});
