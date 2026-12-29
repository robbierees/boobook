import { CMO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Chande momentum (CMO), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-cmo', name: 'Chande momentum (CMO)', group: 'Momentum', pane: 'sub',
  about: 'Momentum from -100 to 100. Beyond 50 either way is stretched.',
  nums: [['n', 'Length', 9, 2, 500]],
  make: (p) => new CMO(p.n), guides: [-50, 50],
});
