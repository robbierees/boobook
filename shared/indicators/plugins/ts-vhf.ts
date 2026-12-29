import { VHF } from 'trading-signals';
import { signalPlugin } from '../signals';

// Vertical horizontal filter, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-vhf', name: 'Vertical horizontal filter', group: 'Trend', pane: 'sub',
  about: 'Tells trending from ranging. Rising = trending.',
  nums: [['n', 'Length', 28, 2, 500]],
  make: (p) => new VHF(p.n),
});
