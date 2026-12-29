import { PercentB } from 'trading-signals';
import { signalPlugin } from '../signals';

// Bollinger %B, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-percent-b', name: 'Bollinger %B', group: 'Volatility', pane: 'sub',
  about: 'Where price sits inside the Bollinger bands: 1 = upper band, 0 = lower band.',
  nums: [['n', 'Length', 20, 2, 500]],
  make: (p) => new PercentB({ interval: p.n }), guides: [0, 1],
});
