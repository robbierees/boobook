import { STC } from 'trading-signals';
import { signalPlugin } from '../signals';

// Schaff trend cycle (STC), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-stc', name: 'Schaff trend cycle (STC)', group: 'Momentum', pane: 'sub',
  about: 'A fast 0 to 100 trend cycle. Above 75 strong, below 25 weak.',
  nums: [],
  make: (p) => new STC(), guides: [25, 75],
});
