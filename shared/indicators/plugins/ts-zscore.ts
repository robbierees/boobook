import { ZScore } from 'trading-signals';
import { signalPlugin } from '../signals';

// Z-score, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-zscore', name: 'Z-score', group: 'Volatility', pane: 'sub',
  about: 'How many standard deviations price is from its average.',
  nums: [['n', 'Length', 20, 2, 500]],
  make: (p) => new ZScore(p.n), guides: [-2, 2],
});
