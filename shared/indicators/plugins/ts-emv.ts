import { EMV } from 'trading-signals';
import { signalPlugin } from '../signals';

// Ease of movement, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-emv', name: 'Ease of movement', group: 'Volume', pane: 'sub',
  about: 'How easily price moves for the volume traded.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new EMV(p.n), guides: [0],
});
