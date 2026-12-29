import { CVI } from 'trading-signals';
import { signalPlugin } from '../signals';

// Chaikin volatility, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-chaikin-vol', name: 'Chaikin volatility', group: 'Volatility', pane: 'sub',
  about: 'How much the average candle range has grown or shrunk over the last N candles, in per cent. A sharp rise means ranges are widening fast; a fall means the market is going quiet.',
  nums: [['n', 'Length', 10, 2, 200]],
  make: (p) => new CVI(p.n), guides: [0],
});
