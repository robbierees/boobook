import { AccelerationBands } from 'trading-signals';
import { signalPlugin } from '../signals';

// Acceleration bands, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-accel-bands', name: 'Acceleration bands', group: 'Volatility', pane: 'main',
  about: 'Bands that widen with the candle range. A close outside them shows acceleration.',
  nums: [['n', 'Length', 20, 2, 500], ['w', 'Width', 4, 1, 20]],
  make: (p) => new AccelerationBands(p.n, p.w),
});
