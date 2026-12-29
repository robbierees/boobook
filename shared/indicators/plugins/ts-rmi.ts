import { RMI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Relative momentum (RMI), calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-rmi', name: 'Relative momentum (RMI)', group: 'Momentum', pane: 'sub',
  about: 'RSI measured over several candles instead of one.',
  nums: [],
  make: (p) => new RMI(), guides: [30, 70],
});
