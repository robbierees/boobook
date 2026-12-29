import { DPO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Detrended price (DPO), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-dpo', name: 'Detrended price (DPO)', group: 'Momentum', pane: 'sub',
  about: 'Price with the trend removed, to show the cycles.',
  nums: [['n', 'Length', 20, 2, 500]],
  make: (p) => new DPO(p.n), guides: [0],
});
