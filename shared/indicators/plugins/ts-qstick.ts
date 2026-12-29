import { Qstick } from 'trading-signals';
import { signalPlugin } from '../signals';

// Qstick, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-qstick', name: 'Qstick', group: 'Momentum', pane: 'sub',
  about: 'The average candle body. Above zero = candles closing up.',
  nums: [['n', 'Length', 8, 2, 500]],
  make: (p) => new Qstick(p.n), guides: [0],
});
