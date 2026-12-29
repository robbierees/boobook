import { UlcerIndex } from 'trading-signals';
import { signalPlugin } from '../signals';

// Ulcer index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-ulcer', name: 'Ulcer index', group: 'Volatility', pane: 'sub',
  about: 'How deep and long the recent pullbacks were. Higher = more painful to hold.',
  nums: [['n', 'Length', 14, 2, 500]],
  make: (p) => new UlcerIndex(p.n),
});
