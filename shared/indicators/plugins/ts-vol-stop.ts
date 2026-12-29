import { VolatilityStop } from 'trading-signals';
import { signalPlugin } from '../signals';

// Volatility stop, calculated by the trading-signals library (MIT licence).
export default signalPlugin({
  id: 'ts-vol-stop', name: 'Volatility stop', group: 'Trend', pane: 'main',
  about: 'A trailing stop set by how much price normally moves.',
  nums: [['n', 'Length', 20, 2, 500], ['m', 'Multiplier', 2, 0.5, 10]],
  make: (p) => new VolatilityStop({ interval: p.n, multiplier: p.m }),
});
