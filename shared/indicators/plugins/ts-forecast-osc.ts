import { CFO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Chande forecast oscillator, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-forecast-osc', name: 'Chande forecast oscillator', group: 'Momentum', pane: 'sub',
  about: 'How far the close is from where a straight line through the previous N closes said it would be, in per cent of price. Above zero, price is running ahead of its recent trend.',
  nums: [['n', 'Length', 14, 2, 400]],
  make: (p) => new CFO(p.n), guides: [0],
});
