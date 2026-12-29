import { GAPO } from 'trading-signals';
import { signalPlugin } from '../signals';

// Gopalakrishnan range index, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-gopalakrishnan', name: 'Gopalakrishnan range index', group: 'Volatility', pane: 'sub',
  about: 'The size of the high-to-low range of the last N candles on a log scale. Higher means price has been erratic and wide-ranging; lower means steady.',
  nums: [['n', 'Length', 14, 2, 400]],
  make: (p) => new GAPO(p.n),
});
