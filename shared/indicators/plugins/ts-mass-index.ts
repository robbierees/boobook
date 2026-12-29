import { MassIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Mass index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-mass-index', name: 'Mass index', group: 'Volatility', pane: 'sub',
  about: 'Widening candle ranges. A rise above 27 then a fall below 26.5 warns of a reversal.',
  nums: [['n', 'Length', 25, 2, 500]],
  make: (p) => new MassIndex(p.n), guides: [26.5, 27],
});
