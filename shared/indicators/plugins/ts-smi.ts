import { SMI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Stochastic momentum (SMI), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-smi', name: 'Stochastic momentum (SMI)', group: 'Momentum', pane: 'sub',
  about: 'Where the close sits against the middle of the recent range.',
  nums: [],
  make: (p) => new SMI(), guides: [-40, 40],
});
