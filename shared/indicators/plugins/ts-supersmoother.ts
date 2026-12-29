import { SuperSmoother } from 'trading-signals';
import { signalPlugin } from '../signals';

// Super smoother, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-supersmoother', name: 'Super smoother', group: 'Trend', pane: 'main',
  about: 'Ehlers filter: removes noise with less lag than an average.',
  nums: [['n', 'Length', 10, 2, 500]],
  make: (p) => new SuperSmoother(p.n),
});
